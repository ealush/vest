import { describe, expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';
import { createSuiteWith } from '../createSuite';

// b's rule reads its sibling: a must be below b whenever a is present, so
// each field passes on its own in a partial input.
const aBelowB = enforce.allOf(
  enforce.isNumber(),
  enforce.condition((b: number) => {
    const a = enforce.context()?.parent()?.value?.a;
    return a === undefined || a < b;
  }),
);
const schema = enforce.shape({ a: enforce.isNumber(), b: aBelowB });

describe('focused runs never establish an output the whole schema rejects', () => {
  it('stays invalid when separately passing fields fail together', () => {
    const suite = create(() => {}, schema);
    suite.only('a').run({ a: 2 } as never);
    const result = suite.only('b').run({ b: 1 } as never);
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
  });

  it('becomes valid once the kept inputs pass together', () => {
    const suite = create(() => {}, schema);
    suite.only('a').run({ a: 2 } as never);
    suite.only('b').run({ b: 1 } as never);
    const result = suite.only('b').run({ b: 5 } as never);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ a: 2, b: 5 });
  });

  it('parses the kept inputs, not values parsed one field at a time', () => {
    const transformed = enforce.shape({
      age: enforce.isNumeric().toNumber(),
      name: enforce.isString(),
    });
    const suite = create(() => {}, transformed);
    suite.only('age').run({ age: '7', name: 1 } as never);
    const result = suite.only('name').run({ age: 'x', name: 'N' } as never);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ age: 7, name: 'N' });
  });

  it('keeps the established output while the kept inputs are unchanged', () => {
    const suite = create(() => {}, schema);
    suite.run({ a: 1, b: 2 });
    const first = suite.only('a').run({ a: 1, b: 'x' } as never);
    const second = suite.only('a').run({ a: 1, b: 'y' } as never);
    expect(first.valid).toBe(true);
    expect(second.value).toBe(first.value);
  });

  it('withdraws validity when a focused field change breaks the whole', () => {
    const suite = create(() => {}, schema);
    suite.run({ a: 1, b: 2 });
    const result = suite.only('a').run({ a: 9 } as never);
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
  });
});

describe('suites with tests', () => {
  const body = () => {
    test('a', () => true);
    test('b', () => true);
  };

  it('keeps a strict suite invalid when the kept inputs fail together', () => {
    const suite = createSuiteWith(body, schema, { strict: true });
    suite.only('a').run({ a: 2 } as never);
    const result = suite.only('b').run({ b: 1 } as never);
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
    expect(suite.only('b').run({ b: 5 } as never).value).toEqual({
      a: 2,
      b: 5,
    });
  });

  it('lets the tests decide in a plain suite, as released', () => {
    const suite = create(body, schema);
    suite.only('a').run({ a: 2 } as never);
    const result = suite.only('b').run({ b: 1 } as never);
    expect(result.valid).toBe(true);
    // No output is established, so the value is this run's data.
    expect(result.value).toEqual({ b: 1 });
  });
});
