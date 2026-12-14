import { describe, expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';

// A plain suite keeps no copy of an earlier run's input, so nothing from one
// can reach a later result.
describe('a plain schema suite keeps no inputs between runs', () => {
  const schema = enforce.shape({
    meta: enforce.condition((value: any) => value?.a === 1),
    n: enforce.isString(),
  });

  function focusedSequence() {
    const suite = create(() => {
      test('n', () => true);
    }, schema);
    const meta = JSON.parse('{"__proto__":{"admin":true},"a":1,"list":[1]}');
    suite.only('meta').run({ meta, n: 1 } as never);
    return () => suite.only('n').run({ meta: null, n: 'ok' } as never);
  }

  it('never turns a __proto__ key into the value’s prototype', () => {
    const value = focusedSequence()().value as any;
    expect(value.meta?.admin).toBeUndefined();
  });

  it('is not changed by mutating an earlier value', () => {
    const run = focusedSequence();
    (run().value as any).meta?.list.push('mutated');
    expect((run().value as any).meta).toBeNull();
  });
});
