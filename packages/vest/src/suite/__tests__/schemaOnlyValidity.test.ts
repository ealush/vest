import { expect, it } from 'vitest';

import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create, enforce, omitWhen, test } from '../../vest';
import { createSuiteWith } from '../createSuite';

// Strict schema validity, as vest/relationships suites have.
const createStrict: typeof create = ((callback: any, schema?: any) =>
  createSuiteWith(callback, schema, { strict: true })) as typeof create;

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

it('treats a fresh focused run as valid when the complete parse passes', () => {
  const schema = enforce.shape({
    age: enforce.isNumeric().toNumber(),
    name: enforce.isString(),
  });
  const result = create(() => {}, schema)
    .only('age')
    .run({ age: '42', name: 'x' });

  expect(result.valid).toBe(true);
  expect(result.value).toEqual({ age: 42, name: 'x' });
});

it('does not treat a focused fallback run as valid on its own', () => {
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
  expect(suite.only('a').run({ a: 'x', b: 'x' }).valid).toBe(true);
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

it('keeps validity through focused runs, and restores it from kept values', () => {
  const suite = create(
    () => {},
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);
  expect(suite.only('a').run({ a: 'z', b: 'y' }).valid).toBe(true);
  expect(suite.focus({ skip: 'a' }).run({ a: 'z', b: 'w' }).valid).toBe(true);
  expect(suite.get().valid).toBe(true);

  // A failing focused run drops a's value. Once a passes again, b's kept
  // value completes the output, even though this input's b would fail.
  expect(suite.only('a').run({ a: 1, b: 'y' } as never).valid).toBe(false);
  const restored = suite.only('a').run({ a: 'x', b: 1 } as never);
  expect(restored.valid).toBe(true);
  expect(restored.value).toEqual({ a: 'x', b: 'w' });
  expect(suite.only('a').run({ a: 'x', b: 'y' }).valid).toBe(true);
});

// Parsed values aren't serialized, so a resumed suite has no output: it
// isn't valid until a run establishes the output again. A valid result
// always has its output.
it('withholds validity after resuming a serialized verdict until a run restores the output', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => {}, schema);
  suite.run({ a: 'x' });

  const resumed = create(() => {}, schema);
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().valid).toBe(false);
  expect(resumed.isValid()).toBe(false);
  expect(resumed.get().value).toBeUndefined();
  const rerun = resumed.run({ a: 'x' });
  expect(rerun.valid).toBe(true);
  expect(rerun.value).toEqual({ a: 'x' });
});

it('keeps the suite verdict after resuming a serialized suite with schema and tests', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => {
    test('a', () => true);
  }, schema);
  suite.run({ a: 'x' });

  const serialized = create(() => {
    test('a', () => true);
  }, schema);
  SuiteSerializer.resume(serialized, SuiteSerializer.serialize(suite));
  // As released: the resumed selectors reflect the serialized verdicts, and
  // the parsed output, which isn't serialized, is absent.
  expect(serialized.isValid('a')).toBe(true);
  expect(serialized.get().valid).toBe(true);
  expect(serialized.isValid()).toBe(true);
  expect(serialized.get().value).toBeUndefined();
  expect(serialized.only('a').run({ a: 'y' }).value).toEqual({ a: 'y' });

  const dumped = create(() => {
    test('a', () => true);
  }, schema);
  dumped.resume(suite.dump());
  // An in-memory dump keeps the established output too.
  expect(dumped.get().valid).toBe(true);
  expect(dumped.get().value).toEqual({ a: 'x' });
});

it('withholds a strict suite verdict after resuming a serialized suite with schema and tests', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = createStrict(() => {
    test('a', () => true);
  }, schema);
  suite.run({ a: 'x' });

  const serialized = createStrict(() => {
    test('a', () => true);
  }, schema);
  SuiteSerializer.resume(serialized, SuiteSerializer.serialize(suite));
  // Field verdicts survive; suite validity waits for the output.
  expect(serialized.isValid('a')).toBe(true);
  expect(serialized.get().valid).toBe(false);
  expect(serialized.isValid()).toBe(false);
  expect(serialized.only('a').run({ a: 'y' }).value).toEqual({ a: 'y' });
  expect(serialized.isValid()).toBe(true);

  const dumped = createStrict(() => {
    test('a', () => true);
  }, schema);
  dumped.resume(suite.dump());
  // An in-memory dump keeps the parsed values, so the output survives too.
  expect(dumped.get().valid).toBe(true);
  expect(dumped.isValid()).toBe(true);
  expect(dumped.get().value).toEqual({ a: 'x' });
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
  expect(resumed.get().valid).toBe(false);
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

it('invalidates bracket-indexed paths on resetField() and ignores extra keys on loose()', () => {
  const arraySuite = create(
    () => {},
    enforce.shape({ rows: enforce.isArrayOf(enforce.isString()) }),
  );
  arraySuite.run({ rows: ['a'] });
  expect(arraySuite.get().valid).toBe(true);
  arraySuite.resetField('rows[0]' as never);
  expect(arraySuite.get().valid).toBe(false);

  const looseSuite = create(() => {}, enforce.loose({ a: enforce.isString() }));
  looseSuite.run({ a: 'x', extra: 1 } as never);
  expect(looseSuite.get().valid).toBe(true);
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
  expect(suite.only('b').run({ a: 1, b: 'z' } as never).valid).toBe(false);
  expect(suite.only('a').run({ a: 'w', b: 1 } as never).valid).toBe(true);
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

it('needs an earlier complete pass when only the focused fallback passes', () => {
  const suite = create(
    () => {},
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  const bad = { a: 'x', b: 1 } as never;
  expect(suite.only('a').run(bad).valid).toBe(false);
  expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(true);
  expect(suite.only('a').run(bad).valid).toBe(true);
});

it('does not throw on a focused run when an unfocused rule throws on partial data', () => {
  const safeLen = enforce.condition((v: unknown) => {
    if (typeof v !== 'string') throw new RangeError(`unexpected ${typeof v}`);
    return v.length < 10;
  });
  const suite = create(
    () => {
      test('a', () => true);
    },
    enforce.shape({ a: enforce.isString(), b: safeLen }),
  );
  const result = suite.only('a').run({ a: 'x', b: 5 } as never);
  expect(result.hasErrors()).toBe(false);
  // As released: focus leaves b out, so the suite's tests decide.
  expect(result.valid).toBe(true);
});

it('keeps a strict suite invalid until every schema field has passed', () => {
  const suite = createStrict(
    () => {
      test('a', () => true);
    },
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  const result = suite.only('a').run({ a: 'x', b: 5 } as never);
  expect(result.hasErrors()).toBe(false);
  // b has never passed, so the suite isn't valid yet.
  expect(result.valid).toBe(false);
  expect(result.value).toBeUndefined();
});

it("gives a plain suite this run's data while no output is established", () => {
  const suite = create(
    () => {
      test('a', () => true);
    },
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  const result = suite.only('a').run({ a: 'x' } as never);
  expect(result.valid).toBe(true);
  expect(result.value).toEqual({ a: 'x' });
});

it('does not throw on a focused run when an unfocused custom rule throws', () => {
  enforce.extend({
    throwsOnNonString: (value: unknown) => {
      if (typeof value !== 'string') throw new RangeError('unexpected');
      return true;
    },
  });
  const suite = create(
    () => {
      test('a', () => true);
    },
    enforce.shape({
      a: enforce.isString(),
      b: (enforce as any).throwsOnNonString(),
    }),
  );
  const result = suite.only('a').run({ a: 'x', b: 5 } as never);
  expect(result.run.parseCoverage).toBe('partial');
  expect(result.hasErrors()).toBe(false);
});

it('whitelists focus() modifiers and tolerates nullish focus configs', () => {
  const suite = create(
    () => {
      test('a', () => true);
    },
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  const res = suite
    .focus({ only: 'a', extra: 'ignored' } as any)
    .run({ a: 'x', b: 'y' });
  expect(res.run.focus).toEqual({ only: ['a'] });
  expect((res.run.focus as any)?.extra).toBeUndefined();

  expect(() =>
    suite.focus(undefined as any).run({ a: 'x', b: 'y' }),
  ).not.toThrow();
  expect(() => suite.focus(null as any).run({ a: 'x', b: 'y' })).not.toThrow();
});

it('preserves non-plain parsed values (Date, Map, Set, RegExp) in snapshots', () => {
  const date = new Date('2026-01-01T00:00:00Z');
  const map = new Map([['k', 1]]);
  const set = new Set(['v']);
  const regex = /abc/;
  const customSchema = {
    parse: () => ({ date, map, set, regex }),
  };
  const res = create((_data: unknown) => {}, customSchema as any).run({});
  expect(res.valid).toBe(true);
  expect(res.value).toEqual({ date, map, set, regex });
  expect(res.value.date).toBe(date);
  expect(res.value.map).toBe(map);
  expect(res.value.set).toBe(set);
  expect(res.value.regex).toBe(regex);
});

it('reports run mode and parse coverage for full, focused, fallback and resumed runs', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString(),
  });
  const suite = create(() => {}, schema);

  const full = suite.run({ a: 'x', b: 'y' });
  expect(full.run).toMatchObject({ mode: 'full', parseCoverage: 'complete' });
  const focused = suite.only('a').run({ a: 'x', b: 'y' });
  expect(focused.run).toMatchObject({
    focus: { only: ['a'] },
    mode: 'focused',
    parseCoverage: 'complete',
  });
  expect(suite.focus({ skip: 'a' }).run({ a: 'x', b: 'y' }).run.mode).toBe(
    'focused',
  );

  const fallback = suite.only('a').run({ a: 'x', b: 1 } as never);
  expect(fallback.run.parseCoverage).toBe('partial');
  expect(suite.get().run.parseCoverage).toBe('partial');

  const resumed = create(() => {}, schema);
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().run.parseCoverage).toBe('partial');
  expect(resumed.get().run.mode).toBe('full');

  const schemaless = create(() => {});
  expect(schemaless.run().run.parseCoverage).toBe('complete');
});

it('keeps a suite invalid after an async test settles when a schema field was reset or removed while pending', async () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString(),
  });
  let finish!: () => void;
  const suite = create(() => {
    test('b', () => new Promise<void>(resolve => void (finish = resolve)));
  }, schema);

  const run = suite.run({ a: 'x', b: 'y' });
  expect(suite.get().isPending()).toBe(true);
  suite.resetField('a');
  expect(suite.get().isPending()).toBe(true);
  finish();
  await run;
  expect(suite.get().isPending()).toBe(false);
  expect(suite.get().valid).toBe(false);

  const removedSuite = create(() => {
    test('b', () => new Promise<void>(resolve => void (finish = resolve)));
  }, schema);
  const run2 = removedSuite.run({ a: 'x', b: 'y' });
  removedSuite.remove('a');
  expect(removedSuite.get().isPending()).toBe(true);
  finish();
  await run2;
  expect(removedSuite.get().isPending()).toBe(false);
  expect(removedSuite.get().valid).toBe(false);
});
