import { withResolvers } from 'vest-utils';
import { describe, expect, it } from 'vitest';

import { create, enforce, only, test } from '../../vest';

const schema = enforce.shape({ a: enforce.isString(), b: enforce.isString() });
const data = { a: 'A', b: 'B' };

describe('runStatic() runs on its own state', () => {
  it('leaves the stateful suite untouched', () => {
    const suite = create((input: { a: string }) => {
      test('a', 'a fails', () => input.a === 'A');
    });
    suite.run({ a: 'A' });
    const result = suite.runStatic({ a: 'X' });
    expect(result.hasErrors('a')).toBe(true);
    expect(suite.get().hasErrors('a')).toBe(false);
    expect(suite.get().isValid()).toBe(true);
  });

  it('leaves a schema suite untouched, Standard Schema validate() included', async () => {
    const suite = create((input: { a: string; b: string }) => {
      test('a', 'a fails', () => input.a === 'A');
    }, schema);
    suite.run(data);
    suite.runStatic({ ...data, a: 'X' });
    await suite['~standard'].validate({ ...data, a: 'X' });
    expect(suite.get().hasErrors('a')).toBe(false);
    expect(suite.get().value).toEqual(data);
  });

  it.each([
    ['vest', 'run', create],
    ['vest', 'only', create],
  ] as const)(
    'settles a pending %s submission with its own data after a later %s() call',
    async (_, mode, make) => {
      const gate = withResolvers<void>();
      const suite = make((input: { a: string; b: string }) => {
        test('a', async () => {
          if (input.a === 'A') await gate.promise;
        });
        test('b', () => true);
      }, schema);
      const submission = suite.runStatic(data);
      // The user edits another field while the submission's async test runs.
      const edited = { ...data, b: 'edited' };
      const interactive =
        mode === 'only' ? suite.only('b').run(edited) : suite.run(edited);
      gate.resolve();
      const submitted = await submission;
      expect(submitted).not.toBe(await interactive);
      expect(submitted.valid).toBe(true);
      expect(submitted.value).toEqual(data);
      expect((await interactive).run.data.raw).toEqual(edited);
    },
  );
});

it('runs a suite called from inside another suite on its own state', () => {
  const inner = create((input: { b: string }) => {
    test('b', 'b fails', () => input.b === 'B');
  });
  const outer = create((input: { a: string }) => {
    test('a', () => {
      inner.run({ b: 'X' });
      return input.a === 'A';
    });
  });
  outer.run({ a: 'A' });
  expect(inner.get().hasErrors('b')).toBe(true);
  expect(outer.get().hasErrors('b')).toBe(false);
  expect(outer.get().testCount).toBe(1);
  expect(outer.isValid()).toBe(true);
});

it('keeps the outer focus when a nested suite reads the outer suite', () => {
  const inner = create(() => {
    outer.get();
  });
  const outer = create(() => {
    only('a');
    inner.run();
    test('a', () => true);
    test('b', 'b fails', () => false);
  });
  const result = outer.run();
  expect(result.hasErrors('b')).toBe(false);
  expect(result.tests.b.testCount).toBe(0);
  expect(result.tests.a.testCount).toBe(1);
});

it('clears the focus of a previous run when the next run starts', () => {
  const suite = create((focus?: string) => {
    if (focus) only(focus);
    test('a', () => true);
    test('b', 'b fails', () => false);
  });
  suite.run('a');
  expect(suite.run().hasErrors('b')).toBe(true);
});

describe('a suite called back from the suite it runs', () => {
  // outer.run() -> inner.run() -> outer.run()
  function callBack(first: () => void, second: () => void) {
    let depth = 0;
    let nested: any;
    const outer: any = create(() => {
      if (depth++ > 0) return second();
      inner.run();
      first();
    });
    const inner = create(() => {
      test('inner', () => {
        nested = outer.run();
      });
    });
    const result = outer.run();
    return { nested, outer, result };
  }

  it('waits for the async tests of the nested run', async () => {
    const gate = withResolvers<void>();
    const { nested, outer, result } = callBack(
      () => {
        test('sync', () => true);
      },
      () => {
        test('late', 'late fails', async () => {
          await gate.promise;
          throw new Error('late fails');
        });
      },
    );
    expect(outer.get().isPending('late')).toBe(true);
    gate.resolve();
    expect((await nested).getErrors()).toEqual({ late: ['late fails'] });
    expect((await result).getErrors()).toEqual({ late: ['late fails'] });
    expect(outer.get().isValid()).toBe(false);
  });

  // Two suites that keep calling each other, `calls` runs deep.
  it.each([3, 4, 5, 6])(
    'waits for the innermost of %i alternating runs',
    async calls => {
      const gate = withResolvers<void>();
      const handles: any[] = [];
      let depth = 0;
      const step = (other: () => any) => {
        if (++depth === calls) {
          test('late', 'late fails', async () => {
            await gate.promise;
            throw new Error('late fails');
          });
          return;
        }
        test(`call ${depth}`, () => {
          handles.push(other().run());
        });
      };
      const a: any = create(() => step(() => b));
      const b: any = create(() => step(() => a));
      handles.push(a.run());
      const innermost = calls % 2 ? a : b;
      expect(innermost.get().isPending('late')).toBe(true);
      gate.resolve();
      const settled = await Promise.all(handles);
      // Every handle of the suite that ran last reports the late failure.
      const failed = settled.filter(result => result.hasErrors('late'));
      expect(failed).toHaveLength(Math.ceil(calls / 2));
      expect(innermost.get().getErrors('late')).toEqual(['late fails']);
    },
  );

  it('keeps the focus of the run in progress', () => {
    let depth = 0;
    const outer: any = create(() => {
      if (depth++ > 0) return;
      only('a');
      inner.run();
      test('a', () => true);
      test('b', 'b fails', () => false);
    });
    const inner = create(() => {
      test('inner', () => {
        outer.run();
      });
    });
    expect(outer.run().hasErrors('b')).toBe(false);
  });
});
