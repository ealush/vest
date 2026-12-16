import 'n4s/date';
import 'n4s/email';
import 'n4s/isURL';
import 'vest/date';
import 'vest/email';
import 'vest/isURL';
import { SuiteSerializer } from 'vest/SuiteSerializer';
import {
  EnforceSchemaError,
  create,
  describeSchema as vestDescribeSchema,
  describeSuite,
  resolveAffected as vestResolveAffected,
  type DependencyRefTarget,
  type EnforceSchemaErrorCode,
  type RelationshipEffect,
  type RelationshipSuite,
} from 'vest/relationships';
import * as vest from 'vest';
import { enforce, test } from 'vest';
import {
  EnforceSchemaError as N4sSchemaError,
  describeSchema,
  resolveAffected,
  // @ts-expect-error internal graph resolution is not exported from public n4s/relationships
  resolveRelationships as _PrivateResolve,
} from 'n4s/relationships';

// Exported schemas with declarations must emit .d.ts cleanly (no TS4023).
export const exportedSchema = enforce
  .shape({
    password: enforce.isString(),
    nested: enforce.shape({ confirm: enforce.isString() }),
  })
  .dependencies($ => {
    $.nested.confirm.dependsOn($.password);
  });
export const exportedSuite = create(() => {}, exportedSchema);

// Verify date/email/isURL subpath augmentations work at runtime and under NodeNext ESM.
enforce('https://vestjs.dev').isURL();
enforce('ada@example.com').isEmail();
enforce('2026-01-01').isDate();

export const schema = enforce
  .shape({
    password: enforce.isString().longerThan(2),
    confirm: enforce.isString(),
    age: enforce.isNumeric().toNumber(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });
export const nested = enforce.shape({ user: schema });

// Plain vest suites have no changed(), in types and at runtime.
const plain = vest.create(() => {}, schema);
if ('changed' in plain) throw new Error('plain vest suite has changed()');

const suite = create(
  (data: { password: string; confirm: string }) =>
    test('confirm', 'Passwords do not match', () => {
      enforce(data.confirm).equals(data.password);
    }),
  schema,
);
const result = suite
  .changed('password')
  .run({ password: 'abc', confirm: 'abc', age: '1' });
if (
  result.run.mode !== 'changed' ||
  result.run.changed.join() !== 'password' ||
  String(result.run.focus?.only) !== 'password,confirm' ||
  result.hasErrors()
)
  throw new Error('changed selection');
// One validity: the run's verdict, get() and isValid() agree.
if (result.valid !== suite.get().valid || result.valid !== suite.isValid())
  throw new Error('validity agreement');

// A failing dependency blocks its dependent in every run.
const fresh = create(
  (data: { password: string; confirm: string }) =>
    test('confirm', () => {
      enforce(data.confirm).equals(data.password);
    }),
  schema,
);
const blocked = fresh.run({ password: 'a', confirm: 'b', age: '1' });
if (
  blocked.run.blocked.join() !== 'confirm' ||
  !blocked.hasErrors('password') ||
  blocked.isTested('confirm')
)
  throw new Error('blocked dependent');

const complete = suite.run({ password: 'abc', confirm: 'abc', age: '42' });
if (
  !complete.valid ||
  complete.value.age !== 42 ||
  complete.run.parseCoverage !== 'complete' ||
  complete.run.blocked.length !== 0
)
  throw new Error('parsed complete output');

// The callback gets the parsed values of the paths a changed run validated.
const numeric = create(
  (data: { amount: number; confirm: number }) =>
    test('confirm', () => {
      enforce(data.confirm).equals(data.amount);
    }),
  enforce
    .shape({
      amount: enforce.isNumeric().toNumber(),
      confirm: enforce.isNumeric().toNumber(),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.amount);
    }),
);
const dependent = numeric
  .changed('confirm')
  .run({ amount: '42', confirm: '42' });
if (!dependent.valid || dependent.value.confirm !== 42)
  throw new Error('dependent callback input or output');

const builderSchema = enforce
  .shape({
    accountType: enforce.isString(),
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString(),
        state: enforce.isString(),
      }),
    ),
  })
  .dependencies($ => {
    $.rows.$item.state.dependsOn([$.rows.$item.country, $.accountType]);
  });
const builderDesc = describeSchema(builderSchema);
const firstTarget = builderDesc.relationships[0].target[1];
if (
  builderDesc.version !== 1 ||
  builderDesc.relationships.length !== 2 ||
  typeof firstTarget !== 'object' ||
  firstTarget.binding !== 'array'
)
  throw new Error('dependencies() builder or array binding');
const rows = vestResolveAffected(builderSchema, 'rows.0.country', {
  accountType: 'a',
  rows: [{ country: 'US', state: 'CA' }],
});
if (JSON.stringify(rows) !== '[["rows",0,"country"],["rows",0,"state"]]')
  throw new Error('resolveAffected concrete paths');
if (resolveAffected(schema, ['password'], {}).length !== 2)
  throw new Error('planner export');
// vest/relationships re-exports the same n4s instance the suite plans with.
if (
  vestResolveAffected !== resolveAffected ||
  vestDescribeSchema !== describeSchema ||
  EnforceSchemaError !== N4sSchemaError
)
  throw new Error('vest/relationships re-exports');

const description = describeSuite(suite);
if (
  description.version !== 1 ||
  !description.hasRun ||
  description.relationships.length !== 1 ||
  description.tests[0]?.fieldName !== 'confirm' ||
  description.untested.length !== 0
)
  throw new Error('describeSuite');

function errorCode(run: () => unknown): EnforceSchemaErrorCode | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof EnforceSchemaError) return error.code;
    throw error;
  }
  return undefined;
}
if (
  errorCode(() =>
    describeSchema(
      enforce.shape({ a: enforce.isString() }).dependencies(($: any) => {
        $.dependsOn($.a);
      }),
    ),
  ) !== 'ROOT_DECLARATION'
)
  throw new Error('root declaration error class or code');
if (
  errorCode(() =>
    create(
      () => {},
      enforce.shape({ a: enforce.isString() }).dependencies(($: any) => {
        $.a.dependsOn($.missing);
      }),
    ),
  ) !== 'UNKNOWN_REFERENCE'
)
  throw new Error('unknown reference at create()');

// Resuming serialized verdicts keeps them, but kept values are not
// serialized: a resumed schema suite is valid again after a run.
const hydrated = create(() => test('confirm', () => true), schema);
SuiteSerializer.resume(hydrated, SuiteSerializer.serialize(suite));
if (hydrated.get().valid !== hydrated.isValid())
  throw new Error('SuiteSerializer.resume() validity agreement');

function typeContracts() {
  // @ts-expect-error plain vest suites have no changed()
  plain.changed('password');
  const typed: RelationshipSuite<string, string> | undefined = undefined;
  void typed;
  // @ts-expect-error a complete run still requires all input fields
  suite.run({ password: 'a' });
  if (complete.valid) {
    const age: number = complete.value.age;
    void age;
  }
  // value keeps the complete output type on changed runs too.
  if (result.valid) {
    const age: number = result.value.age;
    void age;
  }
  const single: readonly (string | number)[][] = vestResolveAffected(
    schema,
    'password',
    {},
  ).map(path => [...path]);
  void single;
  enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
      // @ts-expect-error unknown key in .dependencies()
      $.b.dependsOn($.typo);
    });
  const flag = true as boolean;
  enforce.shape({ a: enforce.isString(), b: enforce.isString() }).dependencies(
    // @ts-expect-error conditional async builder is rejected
    $ => {
      $.b.dependsOn($.a);
      return flag ? Promise.resolve() : undefined;
    },
  );
  enforce
    .shape({ 123: enforce.isNumber(), dependsOn: enforce.isString() })
    .dependencies($ => {
      $.dependsOn.dependsOn($[123]);
    });
  // Nested loose() exposes declared fields in .dependencies() and rejects $item.
  enforce
    .shape({
      meta: enforce.loose({
        country: enforce.isString(),
        state: enforce.isString(),
      }),
    })
    .dependencies($ => {
      $.meta.state.dependsOn($.meta.country);
      // @ts-expect-error loose() is not a record collection
      $.meta.$item.dependsOn($.meta.country);
    });
  const changed = suite.changed('password');
  // @ts-expect-error changed builders do not expose stateless execution
  changed.runStatic({ password: 'a', confirm: 'a', age: '42' });
  // @ts-expect-error describeSuite() rejects SuiteResult
  describeSuite(result);
  const _exportedTypes: [
    DependencyRefTarget?,
    EnforceSchemaErrorCode?,
    RelationshipEffect?,
  ] = [];
  void _exportedTypes;
}
void typeContracts;

// Declaration emit (declaration: true) must be able to name the inferred
// types of exported suite chains and changed-run results.
export const exportedOnlyChain = suite.only('confirm');
export const exportedChangedChain = suite.changed('password');
export const exportedChangedResult = suite
  .changed('password')
  .run({ password: 'abc', confirm: 'abc', age: '1' });
export function exportedChangedHandler(name: 'password' | 'confirm') {
  return suite
    .changed(name)
    .focus({ skip: [] })
    .run({ password: 'abc', confirm: 'abc', age: '1' });
}
