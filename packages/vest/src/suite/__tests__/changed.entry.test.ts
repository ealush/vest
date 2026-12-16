import { expect, it } from 'vitest';

import * as relationships from '../../exports/relationships';
import {
  create,
  describeSchema,
  describeSuite,
  EnforceSchemaError,
  resolveAffected,
} from '../../exports/relationships';
import { create as createPlain, enforce, test } from '../../vest';

it('exposes the n4s relationship helpers to Vest consumers', () => {
  expect(relationships).not.toHaveProperty('checkRelationshipPaths');
  expect(relationships).not.toHaveProperty('resolveRelationships');
  expect(relationships).not.toHaveProperty('FIELD');

  const schema = enforce
    .shape({ root: enforce.isString(), mirror: enforce.isString() })
    .dependencies($ => {
      $.mirror.dependsOn($.root);
    });
  expect(resolveAffected(schema, ['root'], {})).toEqual([['root'], ['mirror']]);
  expect(describeSchema(schema).relationships).toEqual([
    { effect: 'invalidate', source: ['root'], target: ['mirror'] },
  ]);
});

it('gives changed() only to suites from vest/relationships', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const plain = createPlain(() => test('a', () => true), schema);
  expect('changed' in plain).toBe(false);
  expect('changed' in plain.only('a')).toBe(false);
  expect('changed' in plain.afterEach(() => {})).toBe(false);

  const planned = create(() => test('a', () => true), schema);
  expect(typeof planned.changed).toBe('function');
  expect(typeof planned.only('a').changed).toBe('function');
  expect(typeof planned.afterEach(() => {}).changed).toBe('function');
});

it('ignores declared relationships in suites from vest', () => {
  // Plain suites neither resolve the graph nor block dependents.
  const schema = enforce
    .shape({ a: enforce.isString().longerThan(3), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  let ran = false;
  const suite = createPlain(() => {
    test('b', () => {
      ran = true;
    });
  }, schema);
  const result = suite.run({ a: 'x', b: 'y' });
  expect(ran).toBe(true);
  expect(result.run.blocked).toEqual([]);
});

it('works whatever order the entries are imported in', async () => {
  const late = await import('../../exports/relationships');
  const schema = enforce
    .shape({ source: enforce.isString(), dependent: enforce.isString() })
    .dependencies($ => {
      $.dependent.dependsOn($.source);
    });
  const suite = late.create(() => test('source', () => true), schema);
  expect(
    suite
      .changed('source')
      .run({ source: 'ok', dependent: 1 } as never)
      .hasErrors('dependent'),
  ).toBe(true);
});

it('reports a root schema failure from a changed fallback run under the root name', () => {
  for (const path of [[], undefined]) {
    const suite = create(() => test('a', () => true), {
      run: () => ({ pass: false, path, message: 'root failed' }),
    } as any);
    const result = suite.changed('a').run({ a: 1 } as never);
    expect(result.valid).toBe(false);
    expect(result.errors.map(error => error.fieldName)).toEqual(['__root__']);
  }
});

it('reports an unknown reference when the suite is created', () => {
  let validated = 0;
  const schema = enforce
    .shape({
      password: enforce.condition(() => {
        validated++;
        return true;
      }),
      confirm: enforce.isString(),
    })
    .dependencies($ => {
      $.confirm.dependsOn(($ as any).pasword);
    });
  expect(() => create(() => {}, schema)).toThrow(EnforceSchemaError);
  expect(() => create(() => {}, schema)).toThrow(
    '"confirm" depends on unknown field "pasword". Did you mean "password"?',
  );
  // Resolving the graph runs no validation rule.
  expect(validated).toBe(0);
  // A plain suite does not resolve the graph at create().
  expect(() => createPlain(() => {}, schema)).not.toThrow();
});

it('creates suites without a schema or with a foreign schema', () => {
  expect(() => create(() => {})).not.toThrow();
  expect(() =>
    create(() => {}, { run: () => ({ pass: true }) } as any),
  ).not.toThrow();
});

it('runs the changed tests of a suite without a schema', () => {
  const ran: string[] = [];
  const suite = create(() => {
    test('a', () => void ran.push('a'));
    test('b', () => void ran.push('b'));
  });
  const result = suite.changed('a').run();
  expect(ran).toEqual(['a']);
  expect(result.run.mode).toBe('changed');
  expect(result.run.changed).toEqual(['a']);
  expect(result.run.parseCoverage).toBe('complete');
});

it('does not report a skipped field twice in a changed fallback run', async () => {
  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  process.on('uncaughtException', onError);
  const suite = create(
    () => {},
    enforce.partial({ a: enforce.isString(), b: enforce.isString() }),
  );
  const data = { a: 'x', b: 1 } as never;
  suite.run(data);
  const result = suite.changed('a').focus({ skip: 'b' }).run(data);
  await new Promise(resolve => setTimeout(resolve, 10));
  process.off('uncaughtException', onError);

  expect(errors).toEqual([]);
  expect(result.hasErrors('b')).toBe(true);
  expect(result.errors.filter(error => error.fieldName === 'b')).toHaveLength(
    1,
  );
});

it('defers a failing lazy() factory at create() to the first run', () => {
  let ready = false;
  const schema = enforce
    .shape({
      child: enforce.lazy(() => {
        if (!ready) throw new ReferenceError("Cannot access 'later'");
        return enforce.shape({ name: enforce.isString() });
      }),
      other: enforce.isString(),
    })
    .dependencies($ => {
      $.other.dependsOn(($.child as any).name);
    });
  const suite = create(() => test('other', () => true), schema);

  expect(() => suite.changed('other').run({} as never)).toThrow(
    EnforceSchemaError,
  );
  ready = true;
  expect(() =>
    suite.changed('other').run({ child: { name: 'x' }, other: 'y' }),
  ).not.toThrow();
});

it('does not report a skipped nested path twice in a changed run', async () => {
  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  process.on('uncaughtException', onError);
  const suite = create(
    () => {},
    enforce.shape({
      address: enforce.shape({
        city: enforce.isString(),
        zip: enforce.isString(),
      }),
    }),
  );
  const data = { address: { city: 'c', zip: 1 } } as never;
  suite.run(data);
  const result = suite
    .changed('address.city')
    .focus({ skip: 'address.zip' as never })
    .run(data);
  await new Promise(resolve => setTimeout(resolve, 10));
  process.off('uncaughtException', onError);

  expect(errors).toEqual([]);
  expect(result.hasErrors('address.zip' as never)).toBe(true);
  expect(
    result.errors.filter(
      error => (error.fieldName as string) === 'address.zip',
    ),
  ).toHaveLength(1);
});

it('reports a throwing dependencies() builder when the suite is created', () => {
  expect(() =>
    create(
      () => {},
      enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies(() => {
          throw new Error('broken builder');
        }),
    ),
  ).toThrow(/dependencies\(\) builder failed/);
});

it('describes the relationships and tests of a suite', () => {
  const suite = create(
    () => test('a', () => true),
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  suite.run({ a: 'x', b: 'y' });
  expect(describeSuite(suite)).toMatchObject({
    hasRun: true,
    relationships: [{ source: ['a'], target: ['b'] }],
    tests: [{ fieldName: 'a' }],
    untested: [['b']],
  });
});

it('describes only suites from vest/relationships', () => {
  const plain = createPlain(() => {});
  expect(() => describeSuite(plain)).toThrow(
    "describeSuite() expects a suite from create() in 'vest/relationships'",
  );
});
