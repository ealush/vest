import { expect, expectTypeOf, it } from 'vitest';

import {
  describeSchema,
  resolveAffected,
  type ConcretePath,
  type DependencyRefNode,
  type DependencyRefTarget,
  type DependencyScope,
  type Description,
  type EnforceSchemaError,
  type EnforceSchemaErrorCode,
  type Relationship,
  type RelationshipEffect,
  type SchemaPath,
} from '../exports/relationships';
import { enforce } from '../n4s';
import type { RuleInstance } from '../utils/RuleInstance';

// Compile-time contracts, checked by `tsc`. Runtime bodies only make sure the
// declarations themselves do not throw.

it('exposes stable public relationship types', () => {
  expectTypeOf<RelationshipEffect>().toEqualTypeOf<'invalidate'>();
  expectTypeOf<EnforceSchemaError['code']>().toEqualTypeOf<
    EnforceSchemaErrorCode | undefined
  >();
  expectTypeOf<EnforceSchemaErrorCode>().toEqualTypeOf<
    | 'UNKNOWN_REFERENCE'
    | 'ROOT_DECLARATION'
    | 'RECURSIVE_DECLARATION'
    | 'LAZY_DEPTH'
    | 'LAZY_FACTORY'
    | 'ASYNC_BUILDER'
    | 'INVALID_ARGUMENTS'
    | 'INVALID_REFERENCE'
    | 'BUILDER_FAILED'
    | 'AMBIGUOUS_COLLECTION'
  >();
  expectTypeOf<SchemaPath[number]>().toEqualTypeOf<
    string | { readonly type: 'item'; readonly binding: 'array' | 'record' }
  >();
  expectTypeOf<EnforceSchemaError>().not.toHaveProperty('lazyFactory');
  expectTypeOf<
    ReturnType<typeof describeSchema>
  >().toEqualTypeOf<Description>();
  expectTypeOf<ReturnType<typeof resolveAffected>>().toEqualTypeOf<
    ConcretePath[]
  >();
  expectTypeOf<ConcretePath[number]>().toEqualTypeOf<string | number>();
  expectTypeOf<DependencyScope<{ a: string }>['a']>().toEqualTypeOf<
    DependencyRefNode<string>
  >();
  expectTypeOf<
    DependencyRefNode<string>
  >().toMatchTypeOf<DependencyRefTarget>();

  // Type-only: never called.
  function readOnlyGraph(description: Description, edge: Relationship) {
    // @ts-expect-error the description is read-only
    description.relationships.push(edge);
    // @ts-expect-error edges are read-only
    edge.effect = 'invalidate';
    // @ts-expect-error paths are read-only
    edge.target[0] = 'a';
    // @ts-expect-error a plain object is not a field reference node
    const target: DependencyRefTarget = {};
    void target;
  }
  void readOnlyGraph;
  const description: Description = describeSchema(
    enforce.shape({ a: enforce.isString() }),
  );
  expectTypeOf(description.version).toEqualTypeOf<1>();
  expect(description.version).toBe(1);
  expect(description.relationships).toEqual([]);
});

it('reads declared keys of nested loose() schemas', () => {
  enforce
    .shape({
      meta: enforce.loose({
        country: enforce.isString(),
        state: enforce.isString(),
      }),
    })
    .dependencies($ => {
      $.meta.state.dependsOn($.meta.country);
      // @ts-expect-error loose() fields are not collection members
      void $.meta.$item;
      // @ts-expect-error unknown loose() field
      void $.meta.typo;
    });
  // A record still exposes its members as $item.
  enforce
    .shape({ dict: enforce.record(enforce.shape({ a: enforce.isString() })) })
    .dependencies($ => {
      $.dict.$item.a.dependsOn($.dict.$item.a);
      // @ts-expect-error record members are not named fields
      void $.dict.someKey;
    });
});

it('exposes $item on unions that contain collections', () => {
  const row = enforce.shape({ a: enforce.isString(), b: enforce.isNumber() });
  enforce
    .shape({
      rows: enforce.anyOf(enforce.isArrayOf(row), enforce.isString()),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.total.dependsOn($.rows.$item.a);
      // @ts-expect-error Array.prototype members are not fields
      void $.rows.map;
      // @ts-expect-error string members are not fields
      void $.rows.length;
    });
  enforce
    .shape({
      rows: enforce.anyOf(enforce.isArrayOf(row), enforce.record(row)),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.total.dependsOn([$.rows.$item.a, $.rows.$item.b]);
      $.rows.$item.b.dependsOn($.total);
      // @ts-expect-error unknown member field
      void $.rows.$item.c;
    });
});

it('does not traverse built-in objects', () => {
  const isDate = enforce.isNumber() as unknown as RuleInstance<Date, [Date]>;
  const isPattern = enforce.isNumber() as unknown as RuleInstance<
    RegExp,
    [RegExp]
  >;
  enforce
    .shape({ d: isDate, p: isPattern, n: enforce.isNumber() })
    .dependencies($ => {
      $.n.dependsOn([$.d, $.p]);
      // @ts-expect-error Date methods are not fields
      void $.d.getTime;
      // @ts-expect-error RegExp properties are not fields
      void $.p.source;
    });
});

it('accepts the extra keys pick() and omit() keep at runtime', () => {
  const fields = { a: enforce.isString(), b: enforce.isNumber() };
  const picked = enforce.pick(fields, ['a']);
  const omitted = enforce.omit(fields, 'b');
  expect(picked.run({ a: 'x', b: 1 }).pass).toBe(true);
  expect(omitted.run({ a: 'x', b: 1 }).pass).toBe(true);
  expectTypeOf(picked.infer).toEqualTypeOf<{ a: string }>();
  expectTypeOf(omitted.infer).toEqualTypeOf<{ a: string }>();
  picked.dependencies($ => {
    // @ts-expect-error pick() keeps only "a"
    void $.b;
  });
  omitted.dependencies($ => {
    // @ts-expect-error omit() drops "b"
    void $.b;
  });

  const none = enforce.pick(fields, []);
  const all = enforce.omit(fields, []);
  expectTypeOf(none.infer).toEqualTypeOf<{}>();
  expectTypeOf(all.infer).toEqualTypeOf<{ a: string; b: number }>();
  expect(none.run({ a: 1 }).pass).toBe(true);
});

it('describes a root schema with nested and own builder declarations', () => {
  const fields = { a: enforce.isString(), b: enforce.isString() };
  const nested = enforce
    .shape({
      ...fields,
      c: enforce.shape(fields).dependencies($ => $.b.dependsOn($.a)),
    })
    .dependencies($ => $.b.dependsOn($.a));
  expect(describeSchema(nested).relationships).toEqual([
    { source: ['a'], target: ['b'], effect: 'invalidate' },
    { source: ['c', 'a'], target: ['c', 'b'], effect: 'invalidate' },
  ]);
});
