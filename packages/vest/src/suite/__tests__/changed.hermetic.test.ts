import { enforce } from 'n4s';
import { describe, expect, it, vi } from 'vitest';

import { create as createPlain, test } from 'vest';
import { create } from 'vest/relationships';

// Regression tests for the hermetic changed() contract: a run validates only
// the changed paths, their dependents and the values those depend on.

const rowsSchema = enforce
  .shape({
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString().longerThan(1),
        state: enforce.isString(),
      }),
    ),
  })
  .dependencies($ => {
    $.rows.$item.state.dependsOn($.rows.$item.country);
  });

describe('changed(): hermetic execution', () => {
  it('does not surface failures of an unrelated row', () => {
    const suite = create(() => {}, rowsSchema);
    const result = suite.changed('rows.0.country').run({
      rows: [
        { country: 'US', state: 'NY' },
        { country: 'X', state: 'Y' },
      ],
    });
    expect(result.hasErrors('rows.1.country' as never)).toBe(false);
    expect(result.getErrors()).toEqual({});
    expect(result.valid).toBe(false);
  });

  it('keeps a failing row that the run did not evaluate', () => {
    const suite = create(() => {}, rowsSchema);
    const data = {
      rows: [
        { country: 'US', state: 'NY' },
        { country: 'X', state: 'Y' },
      ],
    };
    suite.run(data);
    expect(suite.hasErrors('rows.1.country' as never)).toBe(true);

    const result = suite.changed('rows.0.country').run(data);
    expect(result.hasErrors('rows.1.country' as never)).toBe(true);
    expect(result.valid).toBe(false);
  });

  it('applies an ancestor message without widening the run', () => {
    const schema = enforce
      .shape({
        a: enforce.isString().longerThan(2),
        b: enforce.isString().longerThan(2),
      })
      .message('Invalid form');
    const suite = create(() => {}, schema);
    const result = suite.changed('a').run({ a: 'x', b: 'y' });
    expect(result.getErrors()).toEqual({ a: ['Invalid form'] });
    expect(result.run.mode).toBe('changed');
    expect(result.run.changed).toEqual(['a']);
  });

  it('blocks a dependent whose dependency fails its schema', () => {
    const schema = enforce
      .shape({
        password: enforce.isString().longerThan(5),
        confirm: enforce.isString(),
      })
      .dependencies($ => {
        $.confirm.dependsOn($.password);
      });
    const confirm = vi.fn();
    const suite = create((data: { password: string; confirm: string }) => {
      test('confirm', 'Passwords must match', () => {
        confirm();
        enforce(data.confirm).equals(data.password);
      });
    }, schema);

    const result = suite.changed('password').run({
      confirm: 'abc',
      password: 'abc',
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(result.run.blocked).toEqual(['confirm']);
    expect(result.hasErrors('password')).toBe(true);
    expect(result.hasErrors('confirm')).toBe(false);
    expect(result.isTested('confirm')).toBe(false);

    const fixed = suite
      .changed('password')
      .run({ confirm: 'abcdef', password: 'abcdef' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fixed.run.blocked).toEqual([]);
    expect(fixed.valid).toBe(true);
  });

  it('blocks dependents in full runs too', () => {
    const schema = enforce
      .shape({
        password: enforce.isString().longerThan(5),
        confirm: enforce.isString(),
      })
      .dependencies($ => {
        $.confirm.dependsOn($.password);
      });
    const confirm = vi.fn();
    const suite = create(() => {
      test('confirm', () => void confirm());
    }, schema);
    const result = suite.run({ confirm: 'abc', password: 'abc' });
    expect(result.run.blocked).toEqual(['confirm']);
    expect(confirm).not.toHaveBeenCalled();
  });

  describe('focused runs', () => {
    const schema = enforce
      .shape({
        confirm: enforce.isString(),
        nickname: enforce.isString().longerThan(2),
        password: enforce.isString().longerThan(5),
      })
      .dependencies($ => {
        $.confirm.dependsOn($.password);
      });
    const data = { confirm: 'abc', nickname: 'x', password: 'abc' };

    it('reports a failing dependency of an only() field and blocks it', () => {
      const confirm = vi.fn();
      const suite = create(() => {
        test('confirm', () => void confirm());
      }, schema);
      const result = suite.only('confirm').run(data);
      expect(confirm).not.toHaveBeenCalled();
      expect(result.run.blocked).toEqual(['confirm']);
      expect(result.hasErrors('password')).toBe(true);
      expect(result.hasErrors('nickname')).toBe(false);
    });

    it('reports every focused failure when skip() focuses the run', () => {
      const suite = create(() => {}, schema);
      const result = suite.focus({ skip: 'confirm' }).run(data);
      expect(result.run.mode).toBe('focused');
      expect(result.run.blocked).toEqual([]);
      // The fail-fast parse reports nickname, its first failure; the
      // dependency check adds password. Neither is left out by focus.
      expect(Object.keys(result.getErrors()).sort()).toEqual([
        'nickname',
        'password',
      ]);
    });

    it('keeps the verdicts of fields outside an only() focus', () => {
      const suite = create(() => {}, schema);
      suite.run({ ...data, password: 'abcdef' });
      expect(suite.hasErrors('nickname')).toBe(true);
      const result = suite.only('confirm').run(data);
      expect(result.hasErrors('nickname')).toBe(true);
      expect(result.hasErrors('password')).toBe(true);
    });
  });

  it('agrees on validity across result, get() and isValid()', () => {
    const schema = enforce.shape({
      a: enforce.isString(),
      b: enforce.isString(),
    });
    const suite = create(() => {}, schema);
    const first = suite.changed('a').run({ a: 'x' } as any);
    expect([first.valid, suite.get().valid, suite.isValid()]).toEqual([
      false,
      false,
      false,
    ]);
    const second = suite.changed('b').run({ a: 'x', b: 'y' });
    expect([second.valid, suite.get().valid, suite.isValid()]).toEqual([
      true,
      true,
      true,
    ]);
    expect(second.value).toEqual({ a: 'x', b: 'y' });
    expect(second.run.parseCoverage).toBe('complete');
  });

  it('passes parsed values of the evaluated paths to the callback', () => {
    const schema = enforce.shape({
      max: enforce.isNumeric().toNumber(),
      min: enforce.isNumeric().toNumber(),
      name: enforce.isString().longerThan(3),
    });
    let seen: unknown;
    const suite = create((data: unknown) => {
      seen = data;
    }, schema);
    const result = suite.changed('min').run({
      max: '9',
      min: '3',
      name: 'x',
    } as any);
    expect(seen).toEqual({ max: '9', min: 3, name: 'x' });
    expect(result.run.data.parsed).toEqual({ min: 3 });
    expect(result.run.parseCoverage).toBe('partial');
  });

  it('clears the verdicts of a removed array member', () => {
    const suite = create(() => {}, rowsSchema);
    suite.run({
      rows: [
        { country: 'US', state: 'NY' },
        { country: 'X', state: 'Y' },
      ],
    });
    expect(suite.hasErrors('rows.1.country' as never)).toBe(true);
    const result = suite
      .changed('rows.1')
      .run({ rows: [{ country: 'US', state: 'NY' }] });
    expect(result.hasErrors('rows.1.country' as never)).toBe(false);
    expect(result.valid).toBe(true);
  });

  it('reports an unknown key of a strict shape at any depth', () => {
    const schema = enforce.shape({
      user: enforce.shape({ name: enforce.isString() }),
    });
    const suite = create(() => {}, schema);
    const result = suite
      .changed('user.extra')
      .run({ user: { extra: 1, name: 'x' } } as any);
    expect(result.hasErrors('user.extra' as never)).toBe(true);
  });

  it('leaves suites from vest without changed()', () => {
    const suite = createPlain(
      () => {},
      enforce.shape({ a: enforce.isString() }),
    );
    expect('changed' in suite).toBe(false);
  });
});

describe('blocked verdicts', () => {
  const schema = enforce
    .shape({
      confirm: enforce.isString(),
      password: enforce.isString().longerThan(3),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
    });
  const suite = () =>
    create(data => {
      test('confirm', 'mismatch', () => data.confirm === data.password);
    }, schema);

  it('drops the earlier verdict of a field that becomes blocked', () => {
    const s = suite();
    expect(s.run({ confirm: 'x', password: 'abcd' }).hasErrors('confirm')).toBe(
      true,
    );
    const result = s.run({ confirm: 'x', password: 'a' });
    expect(result.run.blocked).toEqual(['confirm']);
    expect(result.hasErrors('confirm')).toBe(false);
    expect(result.isTested('confirm')).toBe(false);
    expect(result.valid).toBe(false);
  });

  it('drops it in a changed run too, and tests again once unblocked', () => {
    const s = suite();
    s.run({ confirm: 'x', password: 'abcd' });
    const blocked = s.changed('password').run({ confirm: 'x', password: 'a' });
    expect(blocked.isTested('confirm')).toBe(false);
    const again = s.changed('password').run({ confirm: 'x', password: 'efgh' });
    expect(again.run.blocked).toEqual([]);
    expect(again.getErrors('confirm')).toEqual(['mismatch']);
  });
});

describe('parsed operands with an unrelated invalid field', () => {
  const schema = enforce
    .shape({
      max: enforce.isNumeric().toNumber(),
      min: enforce.isNumeric().toNumber(),
      name: enforce.isString().longerThan(3),
    })
    .dependencies($ => {
      $.max.dependsOn($.min);
    });
  const input = { max: '5', min: '10', name: 'x' };

  function setup() {
    const seen: unknown[][] = [];
    const suite = create(data => {
      test('max', 'max must exceed min', () => {
        seen.push([data.max, data.min]);
        enforce(data.max).greaterThan(data.min);
      });
    }, schema);
    return { seen, suite };
  }

  it.each([
    ['run()', (s: ReturnType<typeof setup>['suite']) => s.run(input)],
    [
      'only()',
      (s: ReturnType<typeof setup>['suite']) => s.only('max').run(input),
    ],
    [
      'changed()',
      (s: ReturnType<typeof setup>['suite']) => s.changed('max').run(input),
    ],
    [
      'changed() with the source skipped',
      (s: ReturnType<typeof setup>['suite']) =>
        s.changed('max').focus({ skip: 'min' }).run(input),
    ],
  ])('%s gives the test both operands as numbers', (_, runIt) => {
    const { seen, suite } = setup();
    const result = runIt(suite);
    expect(seen).toEqual([[5, 10]]);
    expect(result.getErrors('max')).toEqual(['max must exceed min']);
  });

  it('still passes raw input for a field that fails its own rule', () => {
    const seen: unknown[] = [];
    const suite = create(data => {
      test('name', () => void seen.push(data.name));
    }, schema);
    suite.run({ ...input, min: 'abc' });
    expect(seen).toEqual(['x']);
  });
});

describe('blocking applies to user tests only', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.a.dependsOn($.b);
      $.b.dependsOn($.a);
    });
  const input = { a: 1, b: 2 } as never;

  it.each([
    ['full', (suite: any) => suite.run(input)],
    ['changed', (suite: any) => suite.changed('a').run(input)],
    ['focused', (suite: any) => suite.only(['a', 'b']).run(input)],
  ])('keeps both schema failures visible in a %s run', (_, run) => {
    const business = vi.fn();
    const suite = create(() => {
      test('a', 'a business rule', business);
      test('b', 'b business rule', business);
    }, schema);
    const result = run(suite);
    expect(business).not.toHaveBeenCalled();
    expect([...result.run.blocked].sort()).toEqual(['a', 'b']);
    expect(result.hasErrors('a')).toBe(true);
    expect(result.hasErrors('b')).toBe(true);
    expect(result.valid).toBe(false);
  });

  it('keeps a blocked field schema failure when its dependency fails too', () => {
    const suite = create(() => {
      test('b', 'b business rule', () => true);
    }, schema);
    suite.run({ a: 'x', b: 'y' });
    const result = suite.changed('a').run({ a: 1, b: 2 } as never);
    expect(result.run.blocked).toEqual(['a', 'b']);
    expect(result.hasErrors('a')).toBe(true);
    expect(result.hasErrors('b')).toBe(true);
    expect(result.valid).toBe(false);
  });
});
