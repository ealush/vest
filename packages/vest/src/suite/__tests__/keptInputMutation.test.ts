import { describe, expect, it } from 'vitest';

import { create, enforce } from '../../vest';
import { sameInput, snapshotInput } from '../keptSchemaValues';

// Vest doesn't require immutable form state: callers may mutate the object
// they validated and run again with the same references.
const schema = enforce.shape({
  amount: enforce.isArrayOf(enforce.isNumeric().toNumber()),
  other: enforce.isString(),
});

describe('kept inputs are the suite’s own copies', () => {
  it('parses a focused field’s array again after the caller mutates it in place', () => {
    const suite = create(() => {}, schema);
    const amount = ['1'];
    suite.run({ amount, other: 'ok' });
    amount[0] = '2';
    const result = suite.only('amount').run({ amount } as never);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ amount: [2], other: 'ok' });
  });

  it('parses a fresh array the same way', () => {
    const suite = create(() => {}, schema);
    suite.run({ amount: ['1'], other: 'ok' });
    const result = suite.only('amount').run({ amount: ['2'] } as never);
    expect(result.value).toEqual({ amount: [2], other: 'ok' });
  });

  it('keeps an unfocused field’s validated input when the caller mutates it', () => {
    const suite = create(() => {}, schema);
    const amount = ['1'];
    suite.run({ amount, other: 'ok' });
    amount[0] = 'not a number';
    const result = suite.only('other').run({ amount, other: 'next' });
    expect(result.hasErrors('amount')).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ amount: [1], other: 'next' });
  });

  it('keeps a nested object’s validated input when the caller mutates it', () => {
    const nested = enforce.shape({
      profile: enforce.shape({ age: enforce.isNumeric().toNumber() }),
      other: enforce.isString(),
    });
    const suite = create(() => {}, nested);
    const profile = { age: '30' };
    suite.run({ profile, other: 'ok' });
    profile.age = '31';
    const result = suite.only('profile').run({ profile } as never);
    expect(result.value).toEqual({ profile: { age: 31 }, other: 'ok' });
  });

  it('reuses the established output while an array input is unchanged', () => {
    const suite = create(() => {}, schema);
    suite.run({ amount: ['1'], other: 'ok' });
    const first = suite.only('amount').run({ amount: ['1'] } as never);
    const second = suite.only('amount').run({ amount: ['1'] } as never);
    expect(first.valid).toBe(true);
    expect(second.value).toBe(first.value);
  });
});

describe('snapshotInput and sameInput', () => {
  it('copies arrays, plain objects and dates deeply', () => {
    const date = new Date(0);
    const input = { list: [{ when: date }] };
    const copy = snapshotInput(input) as typeof input;
    expect(copy).toEqual(input);
    expect(copy.list).not.toBe(input.list);
    expect(copy.list[0]).not.toBe(input.list[0]);
    expect(copy.list[0].when).not.toBe(date);
    expect(sameInput(copy, input)).toBe(true);
    date.setTime(1);
    expect(sameInput(copy, input)).toBe(false);
  });

  it('keeps primitives and other objects as they are', () => {
    const map = new Map();
    class Money {}
    const money = new Money();
    expect(snapshotInput(map)).toBe(map);
    expect(snapshotInput(money)).toBe(money);
    expect(snapshotInput('x')).toBe('x');
    expect(sameInput(Number.NaN, Number.NaN)).toBe(true);
  });

  it('handles cyclic and shared inputs', () => {
    const shared = { n: 1 };
    const cyclic: Record<string, unknown> = { a: shared, b: shared };
    cyclic.self = cyclic;
    const copy = snapshotInput(cyclic) as Record<string, unknown>;
    expect(copy.self).toBe(copy);
    expect(copy.a).toBe(copy.b);
    expect(sameInput(copy, cyclic)).toBe(true);
    expect(sameInput(copy, { ...cyclic, b: { n: 2 } })).toBe(false);
  });

  it('tells arrays, objects and key sets apart', () => {
    expect(sameInput(snapshotInput([1]), { 0: 1 })).toBe(false);
    expect(sameInput(snapshotInput({ a: 1 }), { a: 1, b: 2 })).toBe(false);
    expect(sameInput(snapshotInput({ a: undefined }), { b: undefined })).toBe(
      false,
    );
  });
});
