import { enforce } from 'n4s';
import { describe, expect, it } from 'vitest';

import { create as createPlain, test } from 'vest';
import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create } from 'vest/relationships';

const schema = enforce.shape({ a: enforce.isString(), b: enforce.isString() });
const body = () => {
  test('a', () => true);
};

describe('suites from vest/relationships are strict', () => {
  it('stay invalid until every schema field has passed', () => {
    const result = create(body, schema)
      .only('a')
      .run({ a: 'x' } as never);
    expect(result.valid).toBe(false);
    expect(result.value).toBeUndefined();
  });

  it('withhold a serialized verdict until a run establishes the output', () => {
    const source = create(body, schema);
    source.run({ a: 'x', b: 'y' });
    const target = create(body, schema);
    SuiteSerializer.resume(target, SuiteSerializer.serialize(source));
    expect(target.isValid('a')).toBe(true);
    expect(target.isValid()).toBe(false);
    expect(target.run({ a: 'x', b: 'y' }).valid).toBe(true);
  });

  it('keep runStatic() strict', () => {
    const result = create(body, schema).runStatic({ a: 'x' } as never);
    expect(result.valid).toBe(false);
  });
});

describe('suites from vest keep the released rules', () => {
  it('let the tests decide a focused run', () => {
    const result = createPlain(body, schema)
      .only('a')
      .run({ a: 'x' } as never);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ a: 'x' });
  });

  it('keep a serialized verdict', () => {
    const source = createPlain(body, schema);
    source.run({ a: 'x', b: 'y' });
    const target = createPlain(body, schema);
    SuiteSerializer.resume(target, SuiteSerializer.serialize(source));
    expect(target.isValid()).toBe(true);
    expect(target.get().value).toBeUndefined();
  });
});
