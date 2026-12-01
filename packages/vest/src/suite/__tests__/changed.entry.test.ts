import { expect, it } from 'vitest';

import * as relationships from '../../exports/relationships';
import {
  EnforceSchemaError,
  resolveAffected,
} from '../../exports/relationships';
import { create, enforce, test } from '../../vest';

it('exposes the n4s relationship helpers to Vest consumers', () => {
  expect(relationships).not.toHaveProperty('validateRelationshipFields');
  expect(relationships).not.toHaveProperty('resolveRelationships');
  expect(relationships).not.toHaveProperty('FIELD');

  const schema = enforce.shape({
    root: enforce.isString(),
    mirror: enforce.isString().dependsOn($ => $('root')),
  });
  expect(resolveAffected(schema, ['root'], {})).toEqual([['root'], ['mirror']]);
  expect(() =>
    create(
      () => {},
      enforce.shape({ a: enforce.isString() }).dependsOn($ => $('a')),
    )
      .changed('a')
      .run({ a: 'x' }),
  ).toThrow(EnforceSchemaError);
});

it('reports a root schema failure from a changed fallback run under the root name', () => {
  for (const path of [[], undefined]) {
    const suite = create(() => test('a', () => true), {
      run: () => ({ pass: false, path, message: 'root failed' }),
    });
    const result = suite.changed('a').run({ a: 1 });
    expect(result.valid).toBe(false);
    expect(result.errors.map(error => error.fieldName)).toEqual(['__root__']);
  }
});

it('reports an unknown reference when the suite is created', () => {
  let validated = 0;
  const schema = enforce.shape({
    password: enforce.condition(() => {
      validated++;
      return true;
    }),
    // @ts-expect-error the shape also reports the typo at compile time
    confirm: enforce.isString().dependsOn($ => $('pasword')),
  });
  expect(() => create(() => {}, schema)).toThrow(EnforceSchemaError);
  expect(() => create(() => {}, schema)).toThrow(
    '"confirm" depends on unknown field "pasword". Did you mean "password"?',
  );
  // Resolving the graph runs no validation rule.
  expect(validated).toBe(0);
});

it('reports a root declaration when the suite is created', () => {
  expect(() =>
    create(
      () => {},
      enforce.shape({ a: enforce.isString() }).dependsOn($ => $('a')),
    ),
  ).toThrow(/root schema cannot depend on "a"/);
});

it('creates suites without a schema or with a foreign schema as before', () => {
  expect(() => create(() => {})).not.toThrow();
  expect(() =>
    create(() => {}, { run: () => ({ pass: true }) } as never),
  ).not.toThrow();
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
});

it('defers a failing lazy() factory at create() to the first changed() call', () => {
  let ready = false;
  const schema = enforce.shape({
    child: enforce.lazy(() => {
      if (!ready) throw new ReferenceError("Cannot access 'later'");
      return enforce.shape({ name: enforce.isString() });
    }),
    other: enforce.isString().dependsOn($ => $.root('child', 'name')),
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

it('does not report a skipped nested path twice in a validated changed run', async () => {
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
});

it('still reports a throwing dependency resolver when the suite is created', () => {
  expect(() =>
    create(
      () => {},
      enforce.shape({
        a: enforce.isString(),
        b: enforce.isString().dependsOn(() => {
          throw new Error('broken resolver');
        }),
      }),
    ),
  ).toThrow(/dependency resolver failed/);
});
