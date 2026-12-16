import { describe, expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';

const schema = enforce.shape({
  name: enforce.isString(),
  age: enforce.isNumeric().toNumber(),
});

function createSuite(seen: unknown[] = []) {
  return create((data: unknown) => {
    seen.push(data);
    test('name', () => true);
    test('age', () => true);
  }, schema);
}

describe('focused runs output the complete parsed data', () => {
  it('parses unfocused fields when the whole input passes', () => {
    const seen: unknown[] = [];
    const suite = createSuite(seen);
    suite.run({ name: 'Ann', age: '42' });

    const focused = suite.only('name').run({ name: 'Bob', age: '43' });
    expect(focused.valid).toBe(true);
    expect(focused.value).toEqual({ name: 'Bob', age: 43 });
    expect(suite.get().value).toEqual({ name: 'Bob', age: 43 });
    expect(seen.at(-1)).toEqual({ name: 'Bob', age: 43 });

    const skipped = suite
      .focus({ skip: 'name' })
      .run({ name: 'Cy', age: '44' });
    expect(skipped.value).toEqual({ name: 'Cy', age: 44 });
  });

  it('keeps the parsed value an unfocused field had when it was last validated', () => {
    const seen: unknown[] = [];
    const suite = createSuite(seen);
    suite.run({ name: 'Ann', age: '42' });

    const focused = suite
      .only('name')
      .run({ name: 'Bob', age: 'not a number' } as never);
    // The unfocused field keeps its previous verdict and, with it, the value
    // it was validated with, so value matches its declared type.
    expect(focused.valid).toBe(true);
    expect(focused.hasErrors('age')).toBe(false);
    expect(focused.run.parseCoverage).toBe('partial');
    expect(focused.value).toEqual({ name: 'Bob', age: 42 });
    expect(suite.get().value).toEqual({ name: 'Bob', age: 42 });
    // The callback still receives this run's input.
    expect(seen.at(-1)).toEqual({ name: 'Bob', age: 'not a number' });
  });

  it('builds value from fields validated one at a time', () => {
    const suite = createSuite();
    const first = suite.focus({ only: 'name' }).run({ name: 'Ann' });
    expect(first.valid).toBe(false);
    expect(first.value).toBeUndefined();

    const second = suite.focus({ only: 'age' }).run({ age: '7' });
    expect(second.valid).toBe(true);
    expect(second.value).toEqual({ name: 'Ann', age: 7 });
  });

  it('drops a kept value when its field fails or is reset', () => {
    const suite = createSuite();
    suite.run({ name: 'Ann', age: '42' });

    const failed = suite.only('age').run({ name: 'Ann', age: 'x' } as never);
    expect(failed.valid).toBe(false);
    const repaired = suite.only('name').run({ name: 'Bo' } as never);
    // age failed in its last validation, so it has no value to keep.
    expect(repaired.valid).toBe(false);
    expect(repaired.value).toBeUndefined();

    suite.run({ name: 'Ann', age: '42' });
    suite.resetField('age');
    expect(suite.only('name').run({ name: 'Cy' } as never).valid).toBe(false);
  });

  it('passes the raw input when a focused field fails', () => {
    const seen: unknown[] = [];
    const suite = createSuite(seen);
    const focused = suite.only('age').run({ name: 1, age: 'x' } as never);
    expect(focused.valid).toBe(false);
    expect(seen.at(-1)).toEqual({ name: 1, age: 'x' });
  });
});

// docs/focus.md specifies how often a focused run parses the input.
describe('focused schema cost', () => {
  function countingSuite() {
    const calls = { name: 0 };
    const suite = create(
      () => test('name', () => true),
      enforce.shape({
        name: enforce.condition((value: unknown) => {
          calls.name++;
          return typeof value === 'string';
        }),
        age: enforce.isNumeric().toNumber(),
      }),
    );
    return { calls, suite };
  }

  it('parses the whole input once when it passes', () => {
    const { calls, suite } = countingSuite();
    suite.only('name').run({ name: 'Ann', age: '42' });
    expect(calls.name).toBe(1);
  });

  it('parses again for the focused fields when an unfocused field fails', () => {
    const { calls, suite } = countingSuite();
    suite.only('name').run({ name: 'Ann', age: 'x' } as never);
    expect(calls.name).toBe(2);
  });

  it('parses, then runs for failure details, without focus', () => {
    const { calls, suite } = countingSuite();
    suite.run({ name: 'Ann', age: 'x' } as never);
    expect(calls.name).toBe(2);
  });
});

it('keeps a retained unfocused failure when the complete parse now passes', () => {
  const suite = createSuite();
  suite.run({ name: 'Ann', age: 'x' } as never);
  const focused = suite.only('name').run({ name: 'Bob', age: '43' });
  // The unfocused field is not revalidated, so its earlier error stays.
  expect(focused.hasErrors('age')).toBe(true);
  expect(focused.valid).toBe(false);
});

it('parses a schema that is not an Enforce schema once, as before', () => {
  let parses = 0;
  const schema = {
    parse: (data: { a: string }) => {
      parses++;
      return data;
    },
  };
  const suite = create(() => test('a', () => true), schema);
  suite.only('a').run({ a: 'x' } as never);
  expect(parses).toBe(1);
});
