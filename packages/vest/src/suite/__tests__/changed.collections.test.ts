import { enforce } from 'n4s';
import { describe, expect, it, vi } from 'vitest';

import { test } from 'vest';
import { create } from 'vest/relationships';

// The aggregate recipe: a budget computed over every row's amount.
const row = enforce.shape({ amount: enforce.isNumber() });
const required = enforce
  .shape({ budget: enforce.isNumber(), rows: enforce.isArrayOf(row) })
  .dependencies($ => {
    $.budget.dependsOn($.rows.$item.amount);
  });
const optional = enforce
  .shape({
    budget: enforce.isNumber(),
    rows: enforce.optional(enforce.isArrayOf(row)),
  })
  .dependencies($ => {
    $.budget.dependsOn($.rows.$item.amount);
  });

function budgetSuite(schema: typeof required) {
  const total = vi.fn((rows: { amount?: number }[] = []) =>
    rows.reduce((sum, { amount = 0 }) => sum + amount, 0),
  );
  const suite = create(data => {
    test('budget', 'over budget', () => {
      enforce(total(data.rows) <= data.budget!).isTruthy();
    });
  }, schema);
  return { suite, total };
}

describe('a collection dependency with no members', () => {
  it.each([
    ['an object', {}],
    ['null', null],
    ['undefined', undefined],
  ])('blocks the dependent when a required collection is %s', (_, rows) => {
    for (const mode of ['full', 'changed'] as const) {
      const { suite, total } = budgetSuite(required);
      const data = { budget: 10, rows } as never;
      const result =
        mode === 'full' ? suite.run(data) : suite.changed('budget').run(data);
      expect(total).not.toHaveBeenCalled();
      expect(result.run.blocked).toEqual(['budget']);
      expect(result.hasErrors('rows')).toBe(true);
      expect(result.valid).toBe(false);
    }
  });

  it('keeps an empty array valid and runs the dependent', () => {
    for (const mode of ['full', 'changed'] as const) {
      const { suite, total } = budgetSuite(required);
      const data = { budget: 10, rows: [] } as never;
      const result =
        mode === 'full' ? suite.run(data) : suite.changed('budget').run(data);
      expect(total).toHaveBeenCalledTimes(1);
      expect(result.run.blocked).toEqual([]);
      expect(result.valid).toBe(true);
    }
  });

  it('respects an optional collection that is absent', () => {
    const suite = create(() => {
      test('budget', () => {});
    }, optional);
    for (const rows of [undefined, null]) {
      const result = suite.changed('budget').run({ budget: 10, rows } as never);
      expect(result.run.blocked).toEqual([]);
      expect(result.hasErrors('rows')).toBe(false);
    }
  });

  it('blocks on an optional collection that is malformed', () => {
    const suite = create(() => {
      test('budget', () => {});
    }, optional);
    const result = suite
      .changed('budget')
      .run({ budget: 10, rows: {} } as never);
    expect(result.run.blocked).toEqual(['budget']);
    expect(result.hasErrors('rows')).toBe(true);
  });

  it('still expands members, blocking on a failing one', () => {
    const { suite, total } = budgetSuite(required);
    const result = suite
      .changed('budget')
      .run({ budget: 10, rows: [{ amount: 1 }, { amount: 'x' }] } as never);
    expect(total).not.toHaveBeenCalled();
    expect(result.run.blocked).toEqual(['budget']);
    expect(result.hasErrors('rows.1.amount' as never)).toBe(true);
  });
});

describe('changed runs keep snapshots of mutable inputs', () => {
  const schema = enforce.shape({
    amount: enforce.isArrayOf(enforce.isNumeric().toNumber()),
    other: enforce.isString(),
  });

  it('parses a changed array again after the caller mutates it in place', () => {
    const suite = create(() => {}, schema);
    suite.run({ amount: ['0'], other: 'ok' });
    // A changed run keeps this array: the planner's own kept-input path.
    const amount = ['1'];
    suite.changed('amount').run({ amount } as never);
    amount[0] = '2';
    const result = suite.changed('amount').run({ amount } as never);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ amount: [2], other: 'ok' });
  });

  it('keeps an unchanged field’s validated input when the caller mutates it', () => {
    const suite = create(() => {}, schema);
    suite.run({ amount: ['0'], other: 'ok' });
    const amount = ['1'];
    suite.changed('amount').run({ amount } as never);
    amount[0] = 'not a number';
    const result = suite.changed('other').run({ amount, other: 'next' });
    expect(result.hasErrors('amount')).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ amount: [1], other: 'next' });
  });

  it('reuses the established output while an array input is unchanged', () => {
    const suite = create(() => {}, schema);
    suite.run({ amount: ['1'], other: 'ok' });
    const first = suite.changed('amount').run({ amount: ['1'] } as never);
    const second = suite.changed('amount').run({ amount: ['1'] } as never);
    expect(first.valid).toBe(true);
    expect(second.value).toEqual(first.value);
  });
});
