import { describe, expect, expectTypeOf, it } from 'vitest';
import * as vest from '../../vest';

import {
  create,
  type RelationshipCallbackData,
} from '../../exports/relationships';

const { enforce, test } = vest;

// Compile-time contracts, checked by `tsc`.

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
    qty: enforce.isNumeric().toNumber(),
    since: enforce.isString(),
    profile: enforce.shape({ pin: enforce.isNumeric().toNumber() }),
    rows: enforce.isArrayOf(enforce.shape({ state: enforce.isString() })),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

describe('vest/relationships callback data', () => {
  it('is a deep partial of the input or the parsed output', () => {
    const suite = create(data => {
      test('confirm', 'Passwords do not match', () => {
        enforce(data.confirm).equals(data.password);
      });
      expectTypeOf(data.password).toEqualTypeOf<string | undefined>();
      expectTypeOf(data.qty).toEqualTypeOf<string | number | undefined>();
      expectTypeOf(data.profile?.pin).toEqualTypeOf<
        string | number | undefined
      >();
      expectTypeOf(data.rows?.[0]?.state).toEqualTypeOf<string | undefined>();
      // Type-only: never called.
      function unguarded() {
        // @ts-expect-error a section may be missing
        void data.profile.pin;
        // @ts-expect-error qty may still be the input string
        data.qty?.toFixed();
      }
      void unguarded;
    }, schema);

    const result = suite.changed('password').run({
      password: 'a',
      confirm: 'a',
      qty: '1',
      since: 's',
      profile: { pin: '1' },
      rows: [],
    });
    // The parsed value keeps the whole output type.
    if (result.valid) expectTypeOf(result.value.qty).toEqualTypeOf<number>();
    expect(result.run.mode).toBe('changed');
  });

  it('cannot be annotated as the complete output', () => {
    // Type-only: never called.
    function annotated() {
      // @ts-expect-error data may be partial
      create((data: { password: string }) => void data, schema);
      create((data: RelationshipCallbackData<typeof schema>) => {
        void data.password;
      }, schema);
    }
    expect(annotated).toBeTypeOf('function');
  });

  it('leaves vest create() and schema-less suites as they were', () => {
    vest.create(data => {
      expectTypeOf(data.qty).toEqualTypeOf<number>();
    }, schema);
    const bare = create((data: { a: string }) => void data);
    expectTypeOf(bare.run).parameter(0).toEqualTypeOf<{ a: string }>();
    expectTypeOf(bare).toHaveProperty('changed');
    expect(bare.changed).toBeTypeOf('function');
  });

  it('has changed() only with an Enforce schema', () => {
    const other = {
      '~standard': {
        version: 1 as const,
        vendor: 'other',
        types: undefined as
          | undefined
          | { input: { a: string }; output: { a: string } },
        validate: (value: unknown) => ({ value: value as { a: string } }),
      },
      parse: (value: unknown) => value as { a: string },
    };
    const foreign = create(() => {}, other);
    expect(foreign).toBeDefined();
    expectTypeOf(foreign).not.toHaveProperty('changed');
    expectTypeOf(foreign.only('a')).not.toHaveProperty('changed');
    expectTypeOf(foreign).toHaveProperty('only');
    for (const rule of [
      enforce.loose({ a: enforce.isString() }),
      enforce.lazy(() => schema),
      enforce.isArrayOf(enforce.isString()),
      enforce.anyOf(schema, enforce.isNull()),
      enforce.record(enforce.isString()),
      enforce.isString().message('m'),
    ]) {
      expectTypeOf(create(() => {}, rule)).toHaveProperty('changed');
    }
  });
});

describe('vest/relationships callback data lists', () => {
  it('holds partial items, without making an item optional', () => {
    type Data = RelationshipCallbackData<typeof schema>;
    expectTypeOf<NonNullable<Data['rows']>[number]>().toEqualTypeOf<{
      state?: string;
    }>();
    expect(schema).toBeDefined();
  });

  it('mixes parsed and raw values, at any depth', () => {
    const flag = enforce.isString().toBoolean();
    const mixed = enforce.shape({
      a: flag,
      b: flag,
      either: enforce.anyOf(enforce.isString(), enforce.isNumber()),
      inner: enforce.shape({ deep: enforce.shape({ a: flag, b: flag }) }),
      pair: enforce.tuple(flag, flag),
      rows: enforce.isArrayOf(enforce.shape({ a: flag, b: flag })),
    });
    type Data = RelationshipCallbackData<typeof mixed>;
    type Row = { a?: string | boolean; b?: string | boolean };
    expectTypeOf<Data['a']>().toEqualTypeOf<string | boolean | undefined>();
    expectTypeOf<Data['either']>().toEqualTypeOf<string | number | undefined>();
    expectTypeOf<Data['inner']>().toEqualTypeOf<{ deep?: Row } | undefined>();
    expectTypeOf<Data['rows']>().toEqualTypeOf<Row[] | undefined>();
    const data: Data = {
      a: true,
      b: 'false',
      inner: { deep: { a: 'true', b: false } },
      pair: [true, 'false'],
      rows: [{ a: true, b: 'false' }],
    };
    // @ts-expect-error neither the input nor the output is a number
    const wrong: Data = { a: 1 };
    expect([data, wrong]).toHaveLength(2);
  });

  it('is what an unfinished form gives the callback', () => {
    const flag = enforce.isString().toBoolean();
    const form = enforce.shape({ a: flag, b: flag, z: enforce.isNumber() });
    const seen: RelationshipCallbackData<typeof form>[] = [];
    const suite = create(data => {
      seen.push(data);
    }, form);
    const input = { a: 'true', b: 'false', z: 'bad' } as never;
    suite.run(input);
    suite.changed('a').run(input);
    expect(seen.at(-1)).toEqual({ a: true, b: 'false', z: 'bad' });
  });
});
