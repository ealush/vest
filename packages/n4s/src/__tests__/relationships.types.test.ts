import { expect, expectTypeOf, it } from 'vitest';

import {
  describeSchema,
  EnforceSchemaError,
  type DependencyScope,
  type SchemaDependenciesBuilder,
} from '../exports/relationships';
import { compose, enforce } from '../n4s';

// Compile-time contracts, checked by `tsc`. Runtime bodies only make sure the
// declarations themselves do not throw.

it('type-checks builder references against the schema fields', () => {
  enforce
    .shape({ password: enforce.isString(), confirm: enforce.isString() })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
      // @ts-expect-error unknown source
      $.confirm.dependsOn($.pasword);
      // @ts-expect-error unknown target
      $.confrim.dependsOn($.password);
    });
  enforce
    .loose({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
      // @ts-expect-error loose() checks references too
      $.b.dependsOn($.missing);
    });
  enforce
    .partial({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
      // @ts-expect-error partial() checks references too
      $.b.dependsOn($.missing);
    });
});

it('checks every reference of an array of sources', () => {
  enforce
    .shape({
      a: enforce.isString(),
      b: enforce.isString(),
      c: enforce.isString(),
    })
    .dependencies($ => {
      $.c.dependsOn([$.a, $.b]);
      // @ts-expect-error one unknown reference in an array
      $.c.dependsOn([$.a, $.zzz]);
    });
});

it('accepts only field references as sources', () => {
  enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      // @ts-expect-error a string is not a field reference
      $.b.dependsOn('a');
      // @ts-expect-error a plain object is not a field reference
      $.b.dependsOn({});
      // @ts-expect-error a single source or an array, not several arguments
      $.b.dependsOn($.a, $.a);
    });
});

it('checks nested paths against the referenced field data', () => {
  enforce
    .shape({
      address: enforce.shape({ city: enforce.isString() }),
      zip: enforce.isString(),
      contact: enforce.anyOf(
        enforce.shape({ email: enforce.isString() }),
        enforce.shape({ phone: enforce.isString() }),
      ),
      rows: enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.zip.dependsOn($.address.city);
      // @ts-expect-error unknown nested key
      $.zip.dependsOn($.address.citee);
      // a key of any union member is accepted
      $.zip.dependsOn($.contact.phone);
      $.total.dependsOn($.rows.$item.a);
      // @ts-expect-error list members cannot be named, use $item
      $.total.dependsOn($.rows['0'].a);
    });
});

it('accepts only real tuple positions and numeric shape keys', () => {
  enforce
    .shape({
      pair: enforce.tuple(enforce.isString(), enforce.isString()),
      1: enforce.shape({ city: enforce.isString() }),
      ok: enforce.isString(),
    })
    .dependencies($ => {
      $.ok.dependsOn($.pair['1']);
      $.ok.dependsOn($[1].city);
      // @ts-expect-error a 2-tuple has no position 7
      $.ok.dependsOn($.pair['7']);
      // @ts-expect-error unknown nested key under numeric key 1
      $.ok.dependsOn($[1].typo);
    });
  const valid = enforce
    .shape({
      1: enforce.shape({ city: enforce.isString() }),
      target: enforce.isString(),
    })
    .dependencies($ => {
      $.target.dependsOn($[1].city);
    });
  expect(describeSchema(valid).relationships).toEqual([
    { source: ['1', 'city'], target: ['target'], effect: 'invalidate' },
  ]);
});

it('scopes a nested schema builder to its own fields', () => {
  const row = enforce
    .shape({ state: enforce.isString(), tax: enforce.isString() })
    .dependencies($ => {
      $.tax.dependsOn($.state);
      // @ts-expect-error country is a field of the outer shape
      $.tax.dependsOn($.country);
    });
  // Cross-level relations are declared on the outer schema.
  enforce
    .shape({ country: enforce.isString(), rows: enforce.isArrayOf(row) })
    .dependencies($ => {
      $.rows.$item.tax.dependsOn($.country);
    });
});

it('exposes the fields of optional, compound and lazy members to the outer builder', () => {
  const inner = enforce.shape({ x: enforce.isString(), y: enforce.isString() });
  enforce
    .shape({
      optional: enforce.optional(inner),
      either: enforce.anyOf(inner, enforce.isNumber()),
      one: enforce.oneOf(inner, enforce.isNumber()),
      deferred: enforce.lazy(() => inner),
    })
    .dependencies($ => {
      $.optional.y.dependsOn($.optional.x);
      $.either.y.dependsOn($.one.x);
      $.deferred.y.dependsOn($.deferred.x);
      // @ts-expect-error optional() exposes only the inner fields
      $.optional.z.dependsOn($.optional.x);
      // @ts-expect-error anyOf() exposes only the members' fields
      $.either.z.dependsOn($.either.x);
      // @ts-expect-error lazy() exposes only the factory schema's fields
      $.deferred.z.dependsOn($.deferred.x);
    });
  // compose() and allOf() erase their output type, so their fields are not
  // typed; the runtime still checks the references.
  const composed = enforce
    .shape({ composed: compose(inner), every: enforce.allOf(inner) })
    .dependencies($ => {
      ($.composed as any).y.dependsOn(($.composed as any).x);
      ($.every as any).y.dependsOn(($.every as any).x);
    });
  expect(describeSchema(composed).relationships).toHaveLength(2);
});

it('scopes pick() and omit() builders to their retained keys', () => {
  const fields = {
    a: enforce.isString(),
    b: enforce.isString(),
    c: enforce.isString(),
  };
  enforce.pick(fields, ['a', 'b']).dependencies($ => {
    $.b.dependsOn($.a);
    // @ts-expect-error unpicked key "c" is not in the picked scope
    $.b.dependsOn($.c);
  });
  enforce.omit(fields, 'c').dependencies($ => {
    $.b.dependsOn($.a);
    // @ts-expect-error omitted key "c" is not in the omitted scope
    $.b.dependsOn($.c);
  });
  // A non-literal key list keeps every key in scope.
  const keys: string[] = ['a'];
  enforce.pick(fields, keys).dependencies($ => {
    $.c.dependsOn($.a);
  });
});

it('keeps .dependencies() typed after .message() and .message() typed after .dependencies()', () => {
  const fields = { password: enforce.isString(), confirm: enforce.isString() };
  const messaged = enforce
    .shape(fields)
    .message('Required')
    .dependencies($ => {
      $.confirm.dependsOn($.password);
      // @ts-expect-error a typo after .message() is still reported
      $.confirm.dependsOn($.pasword);
    })
    .message('Still required');
  expectTypeOf(messaged.infer).toEqualTypeOf<{
    password: string;
    confirm: string;
  }>();
  enforce
    .loose(fields)
    .message('m')
    .dependencies($ => {
      // @ts-expect-error a typo after loose().message() is still reported
      $.confirm.dependsOn($.pasword);
    });
  enforce
    .partial(fields)
    .message('m')
    .dependencies($ => {
      // @ts-expect-error a typo after partial().message() is still reported
      $.confirm.dependsOn($.pasword);
    });
  enforce
    .pick(fields, ['password', 'confirm'])
    .message('m')
    .dependencies($ => {
      // @ts-expect-error a typo after pick().message() is still reported
      $.confirm.dependsOn($.pasword);
    });
  enforce
    .omit(fields, [])
    .message('m')
    .dependencies($ => {
      // @ts-expect-error a typo after omit().message() is still reported
      $.confirm.dependsOn($.pasword);
    });
});

it('keeps output types and chains through a plain .message()', () => {
  const messaged = enforce.isString().message('Required').longerThan(3);
  expectTypeOf(messaged.infer).toEqualTypeOf<string>();
  expectTypeOf(
    enforce
      .lazy(() => enforce.isNumber())
      .message('m')
      .run(1).type,
  ).toEqualTypeOf<number>();
  expectTypeOf(
    enforce.anyOf(enforce.isString(), enforce.isNumber()).message('m').infer,
  ).toEqualTypeOf<string | number>();
  expectTypeOf(
    enforce.isArrayOf(enforce.isString()).minLength(1).message('m').infer,
  ).toEqualTypeOf<string[]>();
  // Like the legacy untyped method, a primitive rule accepts any input after
  // .message().
  expect(enforce.isString().message('Required').run(5).pass).toBe(false);
});

it('accepts a prebuilt builder typed with the exported scope types', () => {
  type Data = { password: string; confirm: string };
  const builder: SchemaDependenciesBuilder<Data> = $ => {
    $.confirm.dependsOn($.password);
  };
  const scoped = ($: DependencyScope<Data>) => {
    $.confirm.dependsOn($.password);
    // @ts-expect-error unknown field
    $.confirm.dependsOn($.pasword);
  };
  const fields = { password: enforce.isString(), confirm: enforce.isString() };
  expect(
    describeSchema(enforce.shape(fields).dependencies(builder)).relationships,
  ).toHaveLength(1);
  expect(() =>
    describeSchema(enforce.shape(fields).dependencies(scoped)),
  ).toThrow(EnforceSchemaError);
});

it('rejects builders that may return a promise', () => {
  const flag = true as boolean;
  function typeChecks() {
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies(
        // @ts-expect-error conditional Promise return is rejected
        $ => {
          $.b.dependsOn($.a);
          return flag ? Promise.resolve() : undefined;
        },
      );
  }
  void typeChecks;
  // A non-promise return value is allowed and ignored.
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => $.b.dependsOn($.a));
  expect(describeSchema(schema).relationships).toHaveLength(1);
});

it('provides typed autocomplete and compile-time checks across a full schema', () => {
  const schema = enforce
    .shape({
      accountType: enforce.isString(),
      password: enforce.isString(),
      confirm: enforce.isString(),
      company: enforce.optional(
        enforce.shape({
          country: enforce.isString(),
          taxId: enforce.isString(),
        }),
      ),
      rows: enforce.isArrayOf(
        enforce.shape({
          country: enforce.isString(),
          state: enforce.isString(),
        }),
      ),
      prices: enforce.record(enforce.isNumber()),
      pair: enforce.tuple(enforce.isString(), enforce.isNumber()),
      contact: enforce.anyOf(
        enforce.shape({ email: enforce.isString() }),
        enforce.shape({ phone: enforce.isString() }),
      ),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
      $.company.taxId.dependsOn([$.company.country, $.accountType]);
      $.rows.$item.state.dependsOn($.rows.$item.country);
      $.prices.$item.dependsOn($.accountType);
      $.pair['1'].dependsOn($.pair['0']);
      $.contact.phone.dependsOn($.contact.email);
      // @ts-expect-error unknown sibling field on $
      $.confirm.dependsOn($.pasword);
      // @ts-expect-error unknown nested field on $.company
      $.company.taxId.dependsOn($.company.citee);
      // @ts-expect-error tuple position 7 does not exist
      $.pair['7'].dependsOn($.pair['0']);
    });

  expect(() => describeSchema(schema)).toThrow(EnforceSchemaError);
});
