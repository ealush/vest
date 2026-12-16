import { describe, expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';

const schema = enforce.shape({
  a: enforce.isString(),
  b: enforce.isString(),
});

function makeSuite() {
  return create(data => {
    test('a', 'a is required', () => {
      enforce(data.a).isNotBlank();
    });
    test('b', 'b is required', () => {
      enforce(data.b).isNotBlank();
    });
  }, schema);
}

describe('focused runs on a schema suite', () => {
  it('becomes valid after every field passed in its own only() run', () => {
    const suite = makeSuite();
    suite.only('a').run({ a: 'x' });
    const handle = suite.only('b').run({ b: 'y' });

    expect(handle.valid).toBe(true);
    expect(suite.isValid()).toBe(true);
    expect(suite.get().valid).toBe(true);
    expect(suite.get().isValid()).toBe(true);
  });

  it('becomes valid after field-by-field focus() runs', () => {
    const suite = makeSuite();
    suite.focus({ only: 'a' }).run({ a: 'x' });
    suite.focus({ only: 'b' }).run({ b: 'y' });

    expect(suite.isValid()).toBe(true);
  });

  it('agrees between the run handle and get()', () => {
    const suite = makeSuite();
    suite.only('a').run({ a: '' } as any);
    const handle = suite.only('b').run({ b: 'y' });

    expect(handle.valid).toBe(false);
    expect(suite.get().valid).toBe(false);
    expect(suite.isValid()).toBe(false);
    expect(suite.isValid('b')).toBe(true);
  });
});
