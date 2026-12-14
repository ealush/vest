import { describe, expect, it } from 'vitest';

import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create, enforce } from '../../vest';

// A Zod-style schema whose parse() transforms its input, for roots n4s
// doesn't express.
function transforming<T>(map: (input: unknown) => T) {
  return { parse: (input: unknown) => map(input) };
}

const at = new Date('2026-12-16T00:00:00Z');

// Each root kind, the input it parses and the output it establishes.
const roots: [string, any, unknown, unknown][] = [
  [
    'object',
    enforce.shape({ name: enforce.isString() }),
    { name: 'foo' },
    { name: 'foo' },
  ],
  ['array', enforce.isArrayOf(enforce.isString()), ['x', 'y'], ['x', 'y']],
  ['empty array', enforce.isArrayOf(enforce.isString()), [], []],
  ['transformed scalar', enforce.isNumeric().toNumber(), '42', 42],
  ['empty object', enforce.shape({}), {}, {}],
  [
    'date',
    transforming(input => new Date(input as string)),
    at.toISOString(),
    at,
  ],
  [
    'transformed object',
    transforming(input => ({ ...(input as object), checked: true })),
    { a: 1 },
    { a: 1, checked: true },
  ],
];

describe.each(roots)('a %s root', (_, schema, input, output) => {
  it('is restored by an in-memory dump with its exact output', () => {
    const suite = create(() => {}, schema);
    const original = suite.run(input as never);
    expect(original.valid).toBe(true);
    expect(original.value).toEqual(output);

    const resumed = create(() => {}, schema);
    resumed.resume(suite.dump());
    const result = resumed.get();
    expect(result.valid).toBe(true);
    expect(result.value).toEqual(output);
    expect(Array.isArray(result.value)).toBe(Array.isArray(output));
    expect(Object.prototype.toString.call(result.value)).toBe(
      Object.prototype.toString.call(output),
    );
  });

  it('is not valid after serialization until a run establishes its output', () => {
    const suite = create(() => {}, schema);
    suite.run(input as never);

    const resumed = create(() => {}, schema);
    SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
    expect(resumed.get().valid).toBe(false);
    expect(resumed.get().value).toBeUndefined();
    expect(resumed.run(input as never).value).toEqual(output);
  });
});

it('never assembles an array root from kept values', () => {
  const schema = enforce.isArrayOf(enforce.isString());
  const suite = create(() => {}, schema);
  suite.run(['x', 'y']);
  // A focused run that doesn't parse the whole input can't build the array
  // from per-index values, so it doesn't establish an output.
  const focused = suite.only('0' as never).run(['x', 1] as never);
  expect(focused.valid).toBe(false);
  expect(focused.value).toBeUndefined();
});

it('drops the restored output of a withdrawn field', () => {
  const schema = enforce.shape({ name: enforce.isString() });
  const suite = create(() => {}, schema);
  suite.run({ name: 'foo' });
  suite.resetField('name');
  const resumed = create(() => {}, schema);
  resumed.resume(suite.dump());
  expect(resumed.get().valid).toBe(false);
  expect(resumed.get().value).toBeUndefined();
});
