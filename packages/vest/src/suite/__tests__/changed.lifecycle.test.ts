import { withResolvers } from 'vest-utils';
import { describe, expect, it, vi } from 'vitest';

import { create } from '../../exports/relationships';
import * as summaries from '../../suiteResult/selectors/useProduceSuiteSummary';
import { enforce, group, test } from '../../vest';

const schema = enforce.shape({ a: enforce.isString(), b: enforce.isString() });
const data = { a: 'A', b: 'B' };

it.each([
  ['full', 'changed'],
  ['changed', 'full'],
  ['changed', 'changed'],
  ['focused', 'changed'],
] as const)(
  'settles a pending %s handle after a %s run',
  async (first, second) => {
    const gate = withResolvers<void>();
    const suite = create(input => {
      test('a', async () => {
        if (input.a === 'A') await gate.promise;
      });
    }, schema);
    const start =
      first === 'focused'
        ? suite.only('a')
        : first === 'changed'
          ? suite.changed('a')
          : suite;
    const pending = start.run(data);
    const latest = await (
      second === 'changed' ? suite.changed('a') : suite
    ).run({ ...data, a: 'new' });
    expect(latest.valid).toBe(true);
    // A superseded handle settles with the latest outcome, whatever the
    // kind of either run.
    expect(await pending).toBe(latest);
    gate.resolve();
  },
);

it('retains unrelated pending work and shares the settled metadata with afterEach', async () => {
  const gate = withResolvers<void>();
  const suite = create(() => {
    test('a', () => gate.promise);
    test('b', () => true);
  }, schema);
  const pending = suite.run(data);
  const observed: unknown[] = [];
  const latest = suite
    .changed('b')
    .afterEach(() => observed.push(suite.get()))
    .run(data);
  expect(latest.isPending('a')).toBe(true);
  gate.resolve();
  const result = await latest;
  // No schema failure remains, so the run parses the whole input.
  expect(result.value).toEqual(data);
  expect(result.run.parseCoverage).toBe('complete');
  expect((await pending).valid).toBe(true);
  expect(observed.at(-1)).toBe(suite.get());
  expect(suite.get().run).toBe(result.run);
  expect(suite.get().run.data.parsed).toEqual(data);
});

it('builds one summary shared by changed(), afterEach, field and group selectors', () => {
  const suite = create(() => group('g', () => test('a', () => true)), schema);
  const summarize = vi.spyOn(summaries, 'useProduceSuiteSummary');
  const observed: unknown[] = [];
  try {
    const result = suite
      .changed('a')
      .afterEach(() => observed.push(suite.get()))
      .run(data);
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(observed[0]).toBe(suite.get());
    expect(suite.get().tests).toBe(result.tests);
    expect(suite.get().groups).toBe(result.groups);
    expect(suite.get().valid).toBe(true);
    expect(result.valid).toBe(true);
    expect(suite.isValid()).toBe(true);
    expect(suite.isValid('a')).toBe(true);
    expect(suite.isValidByGroup('g', 'a')).toBe(true);
  } finally {
    summarize.mockRestore();
  }
});

it.each(['resetField', 'remove'] as const)(
  'withdraws complete output after %s on a schema field without tests',
  op => {
    const suite = create(() => test('a', () => true), schema);
    suite.run(data);
    suite[op]('b');
    expect(suite.get().valid).toBe(false);
    expect(suite.get()).not.toHaveProperty('value');
    expect(suite.isValid('a')).toBe(true);
  },
);

describe('resetField and remove agree on schema fields', () => {
  const runs = {
    full: (suite: any) => suite.run(data),
    changed: (suite: any) => suite.changed('a').run(data),
  };

  it.each([
    [[], 'full', 'a'],
    [[], 'full', 'b'],
    [[], 'changed', 'a'],
    [['a'], 'full', 'a'],
    [['a'], 'full', 'b'],
    [['a'], 'changed', 'a'],
    [['a'], 'changed', 'b'],
    [['a', 'c'], 'full', 'a'],
    [['a', 'c'], 'changed', 'b'],
  ] as const)('tests %j, %s run, field %s', (tests, run, field) => {
    const outcomes = (['resetField', 'remove'] as const).map(op => {
      const suite = create(() => {
        tests.forEach(name => test(name, () => true));
      }, schema);
      runs[run](suite);
      suite[op](field);
      const result = suite.get();
      return [result.valid, suite.isValid(), 'value' in result];
    });
    expect(outcomes[0]).toEqual(outcomes[1]);
    expect(outcomes[0]).toEqual([false, false, false]);
  });
});

it('gives schema-only changed runs one validity everywhere', () => {
  const suite = create(() => {}, schema);
  const partial = suite.changed('a').run({ a: 'A' } as never);
  // b has never passed, so the whole input does not parse.
  expect([partial.valid, suite.get().valid, suite.isValid()]).toEqual([
    false,
    false,
    false,
  ]);
  expect(partial).not.toHaveProperty('value');
  expect(partial.run.parseCoverage).toBe('partial');

  const complete = suite.changed('a').run(data);
  expect([complete.valid, suite.get().valid, suite.isValid()]).toEqual([
    true,
    true,
    true,
  ]);
  expect(complete.value).toEqual(data);

  suite.run(data);
  suite.changed('a').run(data);
  expect(suite.get().valid).toBe(true);
});
