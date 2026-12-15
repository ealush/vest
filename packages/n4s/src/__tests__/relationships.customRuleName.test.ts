import { describe, expect, it } from 'vitest';

import { enforce } from 'n4s';

// A registry is global to its module, so this file registers the rule alone.
describe('a custom rule named dependencies', () => {
  it('registers and runs as released, in place of the builder', () => {
    enforce.extend({
      dependencies: (value: unknown) => value === 'ok',
    });
    const rule = (enforce as any).isString().dependencies();
    expect(rule.test('ok')).toBe(true);
    expect(rule.test('no')).toBe(false);
    expect((enforce as any).dependencies().test('ok')).toBe(true);
    expect(() => (enforce as any)('ok').dependencies()).not.toThrow();
    expect(() => (enforce as any)('no').dependencies()).toThrow();
  });

  it('is still accepted by the types on every object schema', () => {
    const fields = { a: enforce.isString() };
    for (const rule of [
      enforce.shape(fields).dependencies(),
      enforce.loose(fields).dependencies(),
      enforce.partial(fields).dependencies(),
      enforce.pick(fields, ['a']).dependencies(),
      enforce.omit(fields, ['b']).dependencies(),
    ]) {
      expect(rule.test({ a: 'x' })).toBe(false);
    }
  });
});
