import { expect, it } from 'vitest';

import { compose, enforce } from '../n4s';

it('stores builders without running them or changing validation', () => {
  let calls = 0;
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      calls++;
      $.b.dependsOn($.a);
    });
  expect(schema.test({ a: 'a', b: 'b' })).toBe(true);
  expect(schema.test({ a: 'a', b: 1 } as never)).toBe(false);
  expect(calls).toBe(0);
});

it('adds no describe() or dependsOn() method to rules', () => {
  const shape = enforce.shape({ a: enforce.isString() });
  for (const rule of [
    shape,
    shape.dependencies(() => undefined),
    enforce.isString(),
    enforce.lazy(() => shape),
    enforce.anyOf(shape),
    compose(shape),
  ]) {
    expect('describe' in rule).toBe(false);
    expect('dependsOn' in rule).toBe(false);
    expect((rule as any).describe).toBeUndefined();
    expect((rule as any).dependsOn).toBeUndefined();
  }
});
