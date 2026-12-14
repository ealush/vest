import { expect, it } from 'vitest';

import { create, enforce, test } from '../../vest';

it('includes message-free schema failures in result.issues', () => {
  const suite = create(() => {}, enforce.shape({ name: enforce.isString() }));
  const result = suite.run({ name: 42 } as never);

  expect(result.valid).toBe(false);
  expect(result.issues).toEqual([
    { message: 'Validation failed', path: ['name'] },
  ]);
  expect(suite['~standard'].validate({ name: 42 })).toEqual({
    issues: [{ message: 'Validation failed', path: ['name'] }],
  });
});

it('includes message-free user-test failures in result.issues', () => {
  const result = create(() => test('name', () => false)).run();
  expect(result.issues).toEqual([
    { message: 'Validation failed', path: ['name'] },
  ]);
});

it('keeps the released nested paths in SuiteResult and Standard Schema issues', () => {
  const suite = create(
    () => {},
    enforce.shape({
      rows: enforce.isArrayOf(enforce.shape({ name: enforce.isString() })),
    }),
  );
  const data = { rows: [{ name: 1 }] };
  const result = suite.run(data as never);
  // result.issues names the field; the adapter splits it into segments.
  expect(result.issues).toEqual([
    { message: 'Validation failed', path: ['rows.0.name'] },
  ]);
  expect(suite['~standard'].validate(data)).toEqual({
    issues: [{ message: 'Validation failed', path: ['rows', '0', 'name'] }],
  });
});

it('reports a failure of the whole input without a path', () => {
  const suite = create(() => {}, enforce.shape({ name: enforce.isString() }));
  const result = suite.run(null as never);
  expect(result.errors.map(error => error.fieldName)).toEqual(['__root__']);
  expect(result.issues).toStrictEqual([{ message: 'Validation failed' }]);
  expect(suite['~standard'].validate(null)).toStrictEqual({
    issues: result.issues,
  });
});

it('splits dotted user-test names only in the Standard Schema adapter', () => {
  const suite = create(() => {
    test('profile.name', 'Name is required', () => false);
  });
  const result = suite.run();
  expect(result.issues).toEqual([
    { message: 'Name is required', path: ['profile.name'] },
  ]);
  expect(suite['~standard'].validate(undefined)).toEqual({
    issues: [{ message: 'Name is required', path: ['profile', 'name'] }],
  });
});

it('reports a user test named after the root sentinel without a path', () => {
  const result = create(() => {
    test('__root__', 'Whole form is invalid', () => false);
  }).run();
  expect(result.issues).toStrictEqual([{ message: 'Whole form is invalid' }]);
});

it('uses the default message for an empty failure message', () => {
  const suite = create(() => {
    test('name', '', () => false);
  });
  const result = suite.run();
  expect(result.issues).toEqual([
    { message: 'Validation failed', path: ['name'] },
  ]);
  expect(suite['~standard'].validate(undefined)).toEqual({
    issues: result.issues,
  });
});

it('keeps the path of a field named with an empty string', () => {
  const schemaSuite = create(
    () => {},
    enforce.shape({ '': enforce.isString() }),
  );
  expect(schemaSuite.run({ '': 1 } as never).issues).toEqual([
    { message: 'Validation failed', path: [''] },
  ]);

  const suite = create(() => test('', 'msg', () => false));
  expect(suite.run().issues).toEqual([{ message: 'msg', path: [''] }]);
  // The adapter reports an unnamed test as a form-level issue.
  expect(suite['~standard'].validate(undefined)).toStrictEqual({
    issues: [{ message: 'msg' }],
  });
});
