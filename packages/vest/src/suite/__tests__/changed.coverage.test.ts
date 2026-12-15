import { compose } from 'n4s';
import { expect, it } from 'vitest';

import { create } from '../../exports/relationships';
import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create as createPlain, enforce, test } from '../../vest';

const schema = enforce.shape({
  a: enforce.isString().trim(),
  b: enforce.isString(),
});
const data = { a: ' A ', b: 'B' };

function makeSuite() {
  return create(() => test('a', () => true), schema);
}

it('reports parse coverage on handles, settled results, get() and serialized runs', async () => {
  const suite = makeSuite();
  // Nothing is parsed before the first run.
  expect(suite.get().run.parseCoverage).toBe('partial');
  expect(suite.run(data).run.parseCoverage).toBe('complete');
  expect(suite.only('a').run(data).run.parseCoverage).toBe('complete');
  const focused = suite.only('a').run({ a: 'x' } as never);
  expect(focused.run.parseCoverage).toBe('partial');
  expect((await focused).run.parseCoverage).toBe('partial');
  const resumed = makeSuite();
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().run.parseCoverage).toBe('partial');

  // A changed run parses the whole input once no schema failure remains.
  const complete = suite.changed('a').run(data);
  expect(complete.run.parseCoverage).toBe('complete');
  expect(complete.run.mode).toBe('changed');
  expect(suite.changed([]).run(data).run.parseCoverage).toBe('complete');

  const partial = suite.changed('a').run({ a: 'x' } as never);
  expect(partial.run.parseCoverage).toBe('partial');
  expect((await partial).run.parseCoverage).toBe('partial');
  expect(suite.get().run.parseCoverage).toBe('partial');
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().run.parseCoverage).toBe('partial');
  // Serialization drops parsed values, so the resumed suite has no output
  // and isn't valid until a run establishes it.
  expect(resumed.get().valid).toBe(false);
  expect(resumed.get().value).toBeUndefined();
});

it.each([makeSuite, () => create(() => {}, schema)])(
  'withholds validity after serialization and keeps it, with its output, after a dump transfer (%#)',
  factory => {
    const suite = factory();
    suite.run(data);
    // Kept values: b keeps its value from the full run.
    expect(suite.changed('a').run({ a: ' A ' } as never).valid).toBe(true);
    const serialized = factory();
    SuiteSerializer.resume(serialized, SuiteSerializer.serialize(suite));
    const dumped = factory();
    dumped.resume(suite.dump());
    for (const target of [serialized, dumped]) {
      const result = target.get();
      expect(result.run.parseCoverage).toBe('partial');
      expect(result.run.data.parsed).toBeUndefined();
    }
    // A valid result always has its output.
    expect(serialized.get().valid).toBe(false);
    expect(serialized.isValid()).toBe(false);
    expect(serialized.get().value).toBeUndefined();
    expect(dumped.get().valid).toBe(true);
    expect(dumped.isValid()).toBe(true);
    expect(dumped.get().value).toEqual(suite.get().value);
    expect(dumped.get().types.output).toEqual(suite.get().value);
    // Serialization drops kept values: b must be validated again. A dump
    // stays in memory and keeps them.
    expect(serialized.changed('a').run({ a: ' A ' } as never).valid).toBe(
      false,
    );
    expect(dumped.changed('a').run({ a: ' A ' } as never).valid).toBe(true);
    expect(serialized.changed('b').run(data).valid).toBe(true);
    expect(serialized.get().value).toEqual({ a: 'A', b: 'B' });
  },
);

it('keeps live run data local when another suite resumes the same root', () => {
  const a = makeSuite();
  const b = makeSuite();
  const original = a.run(data);
  expect(original.value).toEqual({ a: 'A', b: 'B' });
  b.resume(a.dump());
  const result = b.get();
  // The dump keeps the established output, so b restores it; the run data
  // stays with the suite that ran.
  expect(result.valid).toBe(true);
  expect(result.value).toEqual(original.value);
  expect(result.types.output).toEqual(original.value);
  expect(result.run.data).toEqual({ raw: undefined, parsed: undefined });
  expect(a.get().value).toBe(original.value);
});

it.each(['resetField', 'remove'] as const)(
  'keeps %s withdrawals until the field is validated again',
  operation => {
    const suite = makeSuite();
    suite.run(data);
    suite[operation]('b');
    suite[operation]('b');
    expect(suite.only('a').run({ a: 'ok' } as never).valid).toBe(false);
    expect(suite.changed([]).run({ a: 'ok' } as never).valid).toBe(false);
    expect(suite.get().valid).toBe(false);
    const restored = makeSuite();
    SuiteSerializer.resume(restored, SuiteSerializer.serialize(suite));
    expect(restored.get().valid).toBe(false);
    expect(restored.changed('a').run({ a: 'ok' } as never).valid).toBe(false);
    expect(restored.changed('b').run({ b: 1 } as never).valid).toBe(false);
    expect(restored.changed('b').run(data).valid).toBe(true);
    expect(restored.get().valid).toBe(true);
    expect(restored.run(data).valid).toBe(true);
  },
);

it('restores every withdrawal with a passing parse of the whole input', () => {
  const suite = create(() => {}, schema);
  suite.run(data);
  suite.resetField('a');
  suite.remove('b');
  expect(suite.changed('a').run({ a: 'x' } as never).valid).toBe(false);
  // No schema failure remains, so the whole input is parsed and passes.
  expect(suite.changed('a').run(data).valid).toBe(true);
  expect(suite.get().valid).toBe(true);
});

it('restores a withdrawal through a root that changed() runs as a whole', () => {
  const fields = { a: enforce.isString(), b: enforce.isString() };
  for (const root of [
    enforce.shape(fields).message('m'),
    compose(enforce.shape(fields)),
  ]) {
    const suite = create(() => {}, root);
    expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);
    suite.resetField('a');
    expect(suite.changed('a').run({ a: 1, b: 'y' } as never).valid).toBe(false);
    expect(suite.get().valid).toBe(false);
    expect(suite.changed('a').run({ a: 'x', b: 'y' }).valid).toBe(true);
    expect(suite.get().valid).toBe(true);
  }
});

it('recognizes missing declared partial fields and ignores excluded pick and omit keys', () => {
  const fields = { a: enforce.isString(), b: enforce.isString() };
  const partial = create(() => {}, enforce.partial(fields));
  expect(partial.run({ a: 'x' }).valid).toBe(true);
  partial.resetField('b');
  expect(partial.get().valid).toBe(false);
  for (const projected of [
    enforce.pick(fields, ['a']),
    enforce.omit(fields, 'b'),
  ]) {
    const suite = create(() => {}, projected);
    expect(suite.run(data).valid).toBe(true);
    suite.remove('b' as never);
    expect(suite.get().valid).toBe(true);
    suite.resetField('a');
    expect(suite.get().valid).toBe(false);
  }
});

it('restores an independently passing field even when a sibling fails', () => {
  const suite = makeSuite();
  suite.run(data);
  suite.resetField('a');
  suite.resetField('b');
  expect(suite.changed(['a', 'b']).run({ a: 'x', b: 1 } as never).valid).toBe(
    false,
  );
  expect(suite.changed('b').run(data).valid).toBe(true);
});

it('keeps a withdrawal when a skipped nested failure prevents parsing the field', () => {
  const suite = create(
    () => test('a', () => true),
    enforce.shape({
      a: enforce.isString(),
      box: enforce.shape({ b: enforce.isString() }),
    }),
  );
  suite.run({ a: 'x', box: { b: 'y' } });
  suite.resetField('box');
  const result = suite
    .changed('box')
    .focus({ skip: 'box.b' as never })
    .run({ box: { b: 1 } } as never);
  expect(result.hasErrors()).toBe(false);
  expect(result.valid).toBe(false);
  expect(suite.get().valid).toBe(false);
});

it('restores a changed run into a suite from vest', () => {
  const source = makeSuite();
  source.changed('a').run({ a: 'x' } as never);
  const serialized = SuiteSerializer.serialize(source);

  const target = createPlain(() => test('a', () => true), schema);
  SuiteSerializer.resume(target, serialized);
  expect(target.get().run.parseCoverage).toBe('partial');
  // A suite from vest applies the released rules: its tests decide.
  expect(target.get().valid).toBe(true);
  expect(target.isValid()).toBe(true);
  expect(target.get().value).toBeUndefined();
  expect(target.isValid('a')).toBe(true);
  expect('changed' in target).toBe(false);
});
