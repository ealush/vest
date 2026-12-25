import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  create,
  EnforceSchemaError,
  type RelationshipSuite,
} from '../../exports/relationships';
import type { RunMode } from '../../suiteResult/SuiteResultTypes';
import { create as createPlain, enforce, test, type Suite } from '../../vest';

describe('changed() types', () => {
  it('types a valid changed result with the complete schema output', () => {
    const schema = enforce.shape({
      first: enforce.isString(),
      second: enforce.isNumber(),
    });
    const suite = create(() => test('first', () => true), schema);
    // Like only(), a changed run accepts partial data.
    const result = suite.changed('first').run({ first: 'a' });
    if (result.valid) {
      expectTypeOf(result.value).toEqualTypeOf<{
        first: string;
        second: number;
      }>();
      expectTypeOf(result.types.output).toEqualTypeOf<{
        first: string;
        second: number;
      }>();
    }
    expectTypeOf(result.run.mode).toEqualTypeOf<RunMode>();
    expectTypeOf(result.run.changed).toEqualTypeOf<readonly string[]>();
    expectTypeOf(result.run.blocked).toEqualTypeOf<readonly string[]>();
    expectTypeOf(result.run.parseCoverage).toEqualTypeOf<
      'complete' | 'partial'
    >();
  });

  it('keeps coercing output types through changed chains', () => {
    const schema = enforce.shape({
      age: enforce.isNumeric().toNumber(),
      active: enforce.isNumeric().toBoolean(),
    });
    const suite = create(() => test('active', () => true), schema);
    const input = { age: '42', active: '1' };
    type Complete = { age: number; active: boolean };
    const chained = suite.changed('active').only('active').run(input);
    if (chained.valid) expectTypeOf(chained.value).toEqualTypeOf<Complete>();
    const cleared = suite.changed('active').changed().run(input);
    if (cleared.valid) expectTypeOf(cleared.value).toEqualTypeOf<Complete>();
    function dynamicSelection(fields: string | readonly string[] | undefined) {
      return suite.changed(fields).run(input);
    }
    const dynamic = dynamicSelection('active');
    if (dynamic.valid) expectTypeOf(dynamic.value).toEqualTypeOf<Complete>();
  });

  it('suggests the suite field names and accepts nested paths', () => {
    const suite = create(
      () => test('first', () => true),
      enforce.shape({ first: enforce.isString(), second: enforce.isString() }),
    );
    type Fields = Parameters<typeof suite.changed>[0];
    expectTypeOf<'first'>().toMatchTypeOf<Fields>();
    expectTypeOf<'second'>().toMatchTypeOf<Fields>();
    expectTypeOf<'rows.0.state'>().toMatchTypeOf<Fields>();
    expectTypeOf<readonly ('first' | 'other')[]>().toMatchTypeOf<Fields>();
  });

  it('adds changed() to relationship suites and their chains only', () => {
    const schema = enforce.shape({ a: enforce.isString() });
    const planned = create(() => {}, schema);
    expectTypeOf(planned).toHaveProperty('changed');
    expectTypeOf(planned.only('a')).toHaveProperty('changed');
    expectTypeOf(planned.focus({ skip: 'a' })).toHaveProperty('changed');
    expectTypeOf(planned.afterEach(() => {})).toHaveProperty('changed');
    expectTypeOf(planned.changed('a').only('a')).toHaveProperty('changed');
    expectTypeOf(planned).toMatchTypeOf<
      RelationshipSuite<'a', string, any, typeof schema>
    >();

    const plain = createPlain(() => {}, schema);
    expectTypeOf(plain).not.toHaveProperty('changed');
    expectTypeOf(plain.only('a')).not.toHaveProperty('changed');
    expectTypeOf(plain.afterEach(() => {})).not.toHaveProperty('changed');
    expectTypeOf(plain).toMatchTypeOf<Suite<'a', string, any, typeof schema>>();
    // @ts-expect-error plain suites have no changed()
    void plain.changed;
  });

  it('types the typed builder through message()', () => {
    const messaged = enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .message('m');
    expectTypeOf(messaged).not.toBeAny();
    messaged.dependencies($ => {
      expectTypeOf($).not.toBeAny();
      $.b.dependsOn($.a);
      // @ts-expect-error unknown field on the typed builder scope
      $.c.dependsOn($.a);
    });
    expect(() =>
      create(
        () => {},
        enforce.shape({ a: enforce.isString() }).dependencies($ => {
          ($ as any).b.dependsOn($.a);
        }),
      ),
    ).toThrow(EnforceSchemaError);
  });
});
