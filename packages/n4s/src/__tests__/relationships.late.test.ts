import { expect, it } from 'vitest';

import { enforce } from '../n4s';

it('describes declarations made before the opt-in entry is imported', async () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  const { describeSchema } = await import('../exports/relationships');
  expect(describeSchema(schema).relationships).toEqual([
    { source: ['a'], target: ['b'], effect: 'invalidate' },
  ]);
});

it('has no import-time side effects on rules', async () => {
  await import('../exports/relationships');
  const schema = enforce.shape({ a: enforce.isString() });
  expect('describe' in schema).toBe(false);
  expect((schema as any).describe).toBeUndefined();
});
