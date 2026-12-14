import { describe, expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';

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

  // Fields that passed in separate focused runs don't add up to an output:
  // a plain suite keeps no input for the fields its focus leaves out.
  it('keeps no input from earlier runs', () => {
    const transformed = enforce.shape({
      age: enforce.isNumeric().toNumber(),
      name: enforce.isString(),
    });
    const suite = create(() => {}, transformed);
    suite.only('age').run({ age: '7', name: 1 } as never);
    const result = suite.only('name').run({ age: 'x', name: 'N' } as never);
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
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

  it('lets the tests decide in a plain suite, as released', () => {
    const suite = create(body, schema);
    suite.only('a').run({ a: 2 } as never);
    const result = suite.only('b').run({ b: 1 } as never);
    expect(result.valid).toBe(true);
    // No output is established, so the value is this run's data.
    expect(result.value).toEqual({ b: 1 });
  });
});
