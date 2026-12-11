import { describe, expect, it } from 'vitest';

import { create, enforce, group, skipWhen, test } from '../../vest';

// #1375: a run that starts while an async test of an earlier run is still
// pending cancels that test. The cancelled test belongs to the earlier tree;
// it must not count toward the suite-level validity of the newer run.

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

function createUsernameSuite(delay = 10) {
  return create(() => {
    test('username', 'Username is taken', async () => {
      await sleep(delay);
    });
  });
}

describe('#1375: a run that overlaps a pending async test', () => {
  it('reports the suite as valid, matching its own fields', async () => {
    const suite = createUsernameSuite();

    suite.run();
    const result = await suite.run();

    expect(result.isPending()).toBe(false);
    expect(result.hasErrors()).toBe(false);
    expect(result.isValid('username')).toBe(true);
    expect(result.tests.username).toMatchObject({
      errorCount: 0,
      pendingCount: 0,
      testCount: 1,
      valid: true,
    });
    expect(result.valid).toBe(true);
    expect(result.isValid()).toBe(true);
  });

  it('keeps the suite valid after the run settles', async () => {
    const suite = createUsernameSuite();

    suite.run();
    await suite.run();
    await sleep(50);

    expect(suite.get().isValid()).toBe(true);
  });

  it.each([
    ['first run slower', 20, 5],
    ['second run slower', 5, 20],
    ['equal timing', 10, 10],
  ])('is valid regardless of timing (%s)', async (_, first, second) => {
    let call = 0;
    const suite = create(() => {
      const delay = call++ === 0 ? first : second;
      test('username', 'Username is taken', async () => {
        await sleep(delay);
      });
    });

    suite.run();
    const result = await suite.run();

    expect(result.isValid()).toBe(true);
    await sleep(40);
    expect(suite.get().isValid()).toBe(true);
  });

  it('is valid with three overlapping runs', async () => {
    const suite = createUsernameSuite();

    suite.run();
    suite.run();
    const result = await suite.run();

    expect(result.isValid()).toBe(true);
    expect(suite.get().isValid()).toBe(true);
  });

  it('is valid when the test rejects on abort', async () => {
    const suite = create(() => {
      test('username', 'Username is taken', ({ signal }) => {
        return new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 10);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
      });
    });

    suite.run();
    const result = await suite.run();

    expect(result.isValid()).toBe(true);
  });

  it('is valid when a focused run is followed by a full run', async () => {
    const suite = createUsernameSuite();

    suite.only('username').run();
    const result = await suite.run();

    expect(result.isValid()).toBe(true);
  });

  it('is valid alongside a field with only sync tests', async () => {
    const suite = create(() => {
      test('username', 'Username is taken', async () => {
        await sleep(10);
      });
      test('password', 'Password is required', () => {});
    });

    suite.run();
    const result = await suite.run();

    expect(result.isValid('username')).toBe(true);
    expect(result.isValid('password')).toBe(true);
    expect(result.isValid()).toBe(true);
  });

  it('is valid for a test inside a group', async () => {
    const suite = create(() => {
      group('account', () => {
        test('username', 'Username is taken', async () => {
          await sleep(10);
        });
      });
    });

    suite.run();
    const result = await suite.run();

    expect(result.isValidByGroup('account')).toBe(true);
    expect(result.isValidByGroup('account', 'username')).toBe(true);
    expect(result.isValid()).toBe(true);
  });

  it('reports a valid suite to afterEach once the run settles', async () => {
    const states: [boolean, boolean][] = [];
    const suite = createUsernameSuite();
    const record = () => {
      const result = suite.get();
      states.push([result.isPending(), result.isValid()]);
    };

    suite.afterEach(record).run();
    await suite.afterEach(record).run();
    await sleep(30);

    expect(states.at(-1)).toEqual([false, true]);
  });
});

describe('overlapping runs: behavior that must not change', () => {
  it('still reports a failing async test of the overlapping run', async () => {
    const suite = create(() => {
      test('username', 'Username is taken', async () => {
        await sleep(10);
        enforce(true).isFalsy();
      });
    });

    suite.run();
    const result = await suite.run();

    expect(result.getErrors('username')).toEqual(['Username is taken']);
    expect(result.isValid('username')).toBe(false);
    expect(result.isValid()).toBe(false);
  });

  it('is pending and invalid while the overlapping test runs', () => {
    const suite = createUsernameSuite();

    suite.run();
    const result = suite.run();

    expect(result.isPending()).toBe(true);
    expect(result.isPending('username')).toBe(true);
    expect(result.isValid()).toBe(false);
  });

  it('counts only the current run tests in the suite summary', async () => {
    const suite = createUsernameSuite();

    suite.run();
    const result = await suite.run();

    expect(result.testCount).toBe(1);
    expect(result.pendingCount).toBe(0);
    expect(result.errorCount).toBe(0);
  });

  it('stays invalid when the overlapping run skips the test', async () => {
    let skip = false;
    const suite = create(() => {
      skipWhen(skip, () => {
        test('username', 'Username is taken', async () => {
          await sleep(10);
        });
      });
    });

    suite.run();
    skip = true;
    const result = await suite.run();
    await sleep(30);

    expect(result.isValid()).toBe(false);
    expect(suite.get().isValid()).toBe(false);
  });

  describe('a pending test carried over into a focused run', () => {
    function createCarryOverSuite(shouldFail: boolean) {
      return create(() => {
        test('username', 'Username is taken', async () => {
          await sleep(20);
          if (shouldFail) enforce(true).isFalsy();
        });
        test('password', 'Password is required', () => {});
      });
    }

    it('counts toward the suite once it passes', async () => {
      const suite = createCarryOverSuite(false);

      suite.run();
      const focused = suite.only('password').run();

      expect(focused.isPending('username')).toBe(true);
      expect(focused.isValid()).toBe(false);

      await sleep(40);
      const settled = suite.get();

      expect(settled.isPending()).toBe(false);
      expect(settled.isValid('username')).toBe(true);
      expect(settled.isValid()).toBe(true);
    });

    it('reports its error once it fails', async () => {
      const suite = createCarryOverSuite(true);

      suite.run();
      suite.only('password').run();
      await sleep(40);
      const settled = suite.get();

      expect(settled.isPending()).toBe(false);
      expect(settled.getErrors('username')).toEqual(['Username is taken']);
      expect(settled.isValid()).toBe(false);
    });
  });
});
