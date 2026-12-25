import { expect, it } from 'vitest';

import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create, enforce, omitWhen, test } from '../../vest';

it('treats a passing schema-only suite as valid and exposes its parsed value', () => {
  const schema = enforce.shape({ age: enforce.isNumeric().toNumber() });
  const result = create(() => {}, schema).run({ age: '42' });

  expect(result.valid).toBe(true);
  expect(result.isValid()).toBe(true);
  expect(result.value).toEqual({ age: 42 });
  expect(result.testCount).toBe(0);
});

it('keeps a failing schema-only suite invalid', () => {
  const schema = enforce.shape({ age: enforce.isNumber() });
  const result = create(() => {}, schema).run({ age: 'no' } as never);

  expect(result.valid).toBe(false);
  expect(result.isValid()).toBe(false);
});

it('keeps an empty suite without a schema invalid', () => {
  const result = create(() => {}).run();
  expect(result.valid).toBe(false);
});

it('does not treat a focused schema-only run as valid', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString(),
  });
  const result = create(() => {}, schema)
    .only('a')
    .run({ a: 'ok', b: 1 } as never);

  expect(result.valid).toBe(false);
  expect(result.isValid()).toBe(false);
});

it('recomputes schema-only validity after a failed or focused run', () => {
  const suite = create(
    () => {},
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  expect(suite.run({ a: 1, b: 'x' } as never).valid).toBe(false);
  expect(suite.only('a').run({ a: 'x', b: 'x' }).valid).toBe(false);
  expect(suite.run({ a: 'x', b: 'x' }).valid).toBe(true);
});

it('keeps schema-only validity when the result is rebuilt', () => {
  const suite = create(() => {}, enforce.shape({ a: enforce.isString() }));
  expect(suite.run({ a: 'x' }).valid).toBe(true);

  suite.resetField('unrelated' as never);
  expect(suite.get().valid).toBe(true);
  expect(suite.isValid()).toBe(true);

  suite.reset();
  expect(suite.get().valid).toBe(false);
});

it('keeps an earlier complete pass through passing focused runs', () => {
  const suite = create(
    () => {},
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);
  expect(suite.only('a').run({ a: 'z', b: 'y' }).valid).toBe(true);
  expect(suite.focus({ skip: 'a' }).run({ a: 'z', b: 'w' }).valid).toBe(true);
  expect(suite.get().valid).toBe(true);

  // A failing focused run drops it; a passing focused run cannot restore it.
  expect(suite.only('a').run({ a: 1, b: 'y' } as never).valid).toBe(false);
  expect(suite.only('a').run({ a: 'x', b: 'y' }).valid).toBe(false);
  expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);
});

it('keeps schema-only validity through serialize and resume', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => {}, schema);
  suite.run({ a: 'x' });

  const resumed = create(() => {}, schema);
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().valid).toBe(true);
});

it('treats omitted user tests like a test-free suite', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => {
    omitWhen(true, () => {
      test('a', () => false);
    });
  }, schema);
  expect(suite.run({ a: 'x' }).valid).toBe(true);
  expect(suite.run({ a: 1 } as never).valid).toBe(false);
});

it('invalidates a schema-only suite when a schema field is reset or removed', () => {
  const schema = enforce.shape({ a: enforce.isString() });

  const reset = create(() => {}, schema);
  reset.run({ a: 'x' });
  expect(reset.get().valid).toBe(true);
  reset.resetField('a');
  expect(reset.get().valid).toBe(false);

  const removed = create(() => {}, schema);
  removed.run({ a: 'x' });
  removed.remove('a');
  expect(removed.get().valid).toBe(false);
});

it('isolates resumed suites from the serialized suite parsed output', () => {
  const schema = enforce.shape({ age: enforce.isNumeric().toNumber() });
  const original = create(() => {}, schema);
  original.run({ age: '42' });

  const resumed = create(() => {}, schema);
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(original));
  expect(resumed.get().valid).toBe(true);
  expect(resumed.get().value).toBeUndefined();
  expect(resumed.get().types?.output).toBeUndefined();
});

it('omits types.output at runtime when the suite is invalid', () => {
  const schema = enforce.shape({ age: enforce.isNumber() });
  const result = create(() => {}, schema).run({ age: 'no' } as never);
  expect(result.valid).toBe(false);
  expect(result.types?.output).toBeUndefined();
});

it('handles parse-only and unsupported foreign schemas without silently passing', () => {
  const plainErrorSchema = {
    parse: () => {
      throw { isValidation: true, message: 'Custom validation error' };
    },
  };
  const failed = create((_data: unknown) => {}, plainErrorSchema as any).run(
    {},
  );
  expect(failed.valid).toBe(false);
  expect(failed.issues).toEqual([{ message: 'Custom validation error' }]);

  const unsupported = create((_data: unknown) => {}, {} as any).run({});
  expect(unsupported.valid).toBe(false);
  expect(unsupported.issues).toEqual([{ message: 'Validation failed' }]);
});

it('withdraws bracket-indexed rows and loose extra keys on resetField/remove', () => {
  const arraySchema = enforce.shape({
    rows: enforce.isArrayOf(enforce.isString()),
  });
  const arraySuite = create(() => {}, arraySchema);
  arraySuite.run({ rows: ['a'] });
  arraySuite.resetField('rows[0]' as never);
  expect(arraySuite.get().valid).toBe(false);

  const looseSuite = create(() => {}, enforce.loose({ a: enforce.isString() }));
  looseSuite.run({ a: 'x', extra: 1 } as never);
  looseSuite.remove('extra' as never);
  expect(looseSuite.get().valid).toBe(true);
  looseSuite.remove('a');
  expect(looseSuite.get().valid).toBe(false);
});

it('preserves parsed output for unchanged unfocused fields when retaining a complete schema pass', () => {
  const schema = enforce.shape({
    name: enforce.isString(),
    age: enforce.isNumeric().toNumber(),
  });
  const suite = create(() => {}, schema);
  expect(suite.run({ name: 'a', age: '42' }).value).toEqual({
    name: 'a',
    age: 42,
  });

  const focused = suite.only('name').run({ name: 'b', age: '42' });
  expect(focused.valid).toBe(true);
  expect(focused.value).toEqual({ name: 'b', age: 42 });
  expect(focused.types?.output).toEqual({ name: 'b', age: 42 });
});

it('restores schema-only validity after revalidating all withdrawn fields via only()', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString(),
  });
  const suite = create(() => {}, schema);
  expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);

  suite.resetField('a');
  expect(suite.get().valid).toBe(false);
  expect(suite.only('b').run({ a: 'x', b: 'z' }).valid).toBe(false);
  expect(suite.only('a').run({ a: 'w', b: 'z' }).valid).toBe(true);
  expect(suite.get().valid).toBe(true);
});

it('matches literal dotted top-level schema keys before splitting on resetField() and remove()', () => {
  const schema = enforce.shape({ 'a.b': enforce.isString() });

  const resetSuite = create(() => {}, schema);
  expect(resetSuite.run({ 'a.b': 'ok' }).valid).toBe(true);
  resetSuite.resetField('a.b');
  expect(resetSuite.get().valid).toBe(false);
  expect(resetSuite.only('a.b').run({ 'a.b': 'ok' }).valid).toBe(true);

  const removeSuite = create(() => {}, schema);
  expect(removeSuite.run({ 'a.b': 'ok' }).valid).toBe(true);
  removeSuite.remove('a.b');
  expect(removeSuite.get().valid).toBe(false);
});
