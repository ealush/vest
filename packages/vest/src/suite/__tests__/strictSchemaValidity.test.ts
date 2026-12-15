import { expect, it } from 'vitest';

import { create as createStrict } from '../../exports/relationships';
import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { enforce, test } from '../../vest';

// Strict schema validity, as vest/relationships suites have it.
const pair = enforce.shape({ a: enforce.isString(), b: enforce.isString() });

it('withholds a verdict after resuming a serialized suite until a run restores the output', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const make = () =>
    createStrict(() => {
      test('a', () => true);
    }, schema);
  const suite = make();
  suite.run({ a: 'x' });

  const serialized = make();
  SuiteSerializer.resume(serialized, SuiteSerializer.serialize(suite));
  // Field verdicts survive; suite validity waits for the output.
  expect(serialized.isValid('a')).toBe(true);
  expect(serialized.get().valid).toBe(false);
  expect(serialized.isValid()).toBe(false);
  expect(serialized.only('a').run({ a: 'y' }).value).toEqual({ a: 'y' });
  expect(serialized.isValid()).toBe(true);

  const dumped = make();
  dumped.resume(suite.dump());
  // An in-memory dump keeps the output.
  expect(dumped.get().valid).toBe(true);
  expect(dumped.get().value).toEqual({ a: 'x' });
});

it('stays invalid until every schema field has passed', () => {
  const suite = createStrict(() => {
    test('a', () => true);
  }, pair);
  const result = suite.only('a').run({ a: 'x', b: 5 } as never);
  expect(result.hasErrors()).toBe(false);
  expect(result.valid).toBe(false);
  expect(result.value).toBeUndefined();
});

it('builds its value from fields validated one at a time', () => {
  const suite = createStrict(() => {}, pair);
  suite.only('a').run({ a: 'x' } as never);
  const result = suite.only('b').run({ b: 'y' } as never);
  expect(result.valid).toBe(true);
  expect(result.value).toEqual({ a: 'x', b: 'y' });
});

it('drops a kept input when its field is reset', () => {
  const suite = createStrict(() => {}, pair);
  suite.run({ a: 'x', b: 'y' });
  suite.resetField('a');
  const result = suite.only('b').run({ b: 'z' } as never);
  expect(result.valid).toBe(false);
});
