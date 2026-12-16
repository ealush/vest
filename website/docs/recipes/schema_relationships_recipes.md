---
sidebar_position: 4
title: Recipe - Schema relationships and changed runs
description: Copy-ready patterns for declaring field relationships on a schema and validating what a change affects with suite.changed().
keywords:
  [
    Recipe,
    schema relationships,
    dependsOn,
    dependencies,
    changed,
    describeSchema,
    describeSuite,
    resolveAffected,
    cross-field validation,
  ]
---

# Schema Relationships Recipes

These recipes put [schema relationships](../guides/schema-relationships.md) to work in common form problems. Each one has the same three parts:

1. **The schema** declares which fields relate, with `.dependencies($ => ...)`.
2. **The suite** holds the business rules, as ordinary `test()` calls named after the data path they check.
3. **The event boundary** calls `suite.changed(field).run(data)` when a field changes, and `await suite.runStatic(snapshot)` on submit.

Each suite is created with `create` from `vest/relationships`. A dependency describes which input values a field's validation result depends on, so Vest validates those values with the field, and blocks the field while one of them fails its schema.

## Confirm a password without nagging

A changed `password` should recheck `confirm`, but only once the user has typed in `confirm`. Vest doesn't track touched state, so pass the untouched fields to `focus({ skip })`:

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

export const suite = create(data => {
  test('password', 'Password must be at least 8 characters', () => {
    enforce(data.password).longerThanOrEquals(8);
  });

  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
}, schema);

type Signup = { password: string; confirm: string };

const fields = ['password', 'confirm'] as const;
const touched = new Set<string>();

export function onFieldChange(name: keyof Signup, formData: Signup) {
  touched.add(name);
  const untouched = fields.filter(field => !touched.has(field));

  return suite.changed(name).focus({ skip: untouched }).run(formData);
}

export async function onSubmit(formData: Signup) {
  // A snapshot, validated on its own state: later edits can't change it.
  return suite.runStatic({ ...formData });
}
```

- Typing in `password` first checks `password` only. `confirm` is skipped and keeps its untested state, so no mismatch error appears.
- Once `confirm` is touched, every `password` change rechecks `confirm` too.
- `onSubmit` validates the whole input with `runStatic()`, touched or not. It runs on its own state, so changes the user makes while it is pending neither alter nor supersede it.

## Compare against a parsed value

When both fields parse their input, the test for the dependent field gets the parsed value of the field it depends on. Here `min` and `max` arrive as strings from inputs and are compared as numbers:

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    min: enforce.isNumeric().message('Enter a number').toNumber(),
    max: enforce.isNumeric().message('Enter a number').toNumber(),
  })
  .dependencies($ => {
    $.max.dependsOn($.min);
  });

export const priceFilter = create(data => {
  test('max', 'Maximum must be greater than the minimum', () => {
    enforce(data.max).greaterThan(data.min);
  });
}, schema);

export const tooLow = priceFilter.changed('min').run({ min: '10', max: '5' });
// tooLow.getErrors('max') → ['Maximum must be greater than the minimum']
```

- `changed('min')` validates `min` and its dependent `max`, so both are numbers in the callback.
- `changed('max')` runs only the `max` test, but validates `min` too, because `max` depends on it. `data.min` is a number there as well.
- When `min` isn't numeric, `min` reports `Enter a number` and `max` is blocked: its test doesn't compare against an invalid value, and `result.run.blocked` is `['max']`. No guard is needed in the callback.

## Recheck a total when a row changes or is removed

An aggregate such as a budget check depends on every row. Declare it with `$item`, give each row's tests a stable key with `each()`, and name the removed row when a row is deleted:

```ts
import { each, enforce, test } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    budget: enforce.isNumber(),
    rows: enforce.isArrayOf(
      enforce.shape({
        id: enforce.isString(),
        amount: enforce.isNumber(),
      }),
    ),
  })
  .dependencies($ => {
    $.budget.dependsOn($.rows.$item.amount);
  });

export const expenses = create(data => {
  // The callback also runs on input that fails the schema.
  const rows = Array.isArray(data.rows) ? data.rows : [];

  each(rows, (row, index) => {
    test(
      `rows.${index}.amount`,
      'Amount must be positive',
      () => {
        enforce(row.amount).greaterThan(0);
      },
      `${row.id}:amount`,
    );
  });

  test('budget', 'The report exceeds the budget', () => {
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    enforce(total).lessThanOrEquals(data.budget);
  });
}, schema);

export function onAmountChange(index: number, report: Report) {
  return expenses.changed(`rows.${index}.amount`).run(report); // the row and budget
}

export function onRowRemoved(index: number, report: Report) {
  return expenses.changed(`rows.${index}`).run(report); // budget, and the row now at that index
}

type Report = {
  budget: number;
  rows: { id: string; amount: number }[];
};
```

- Editing one amount validates that row and `budget`, and every row's amount, because `budget` depends on all of them. Only the row's and `budget`'s tests run, and errors from other rows' tests stay as they were.
- Removing the last row clears its results (the keyed test is gone) and validates `budget` again.
- A report with no rows is valid: `[]` blocks nothing. A missing, `null` or malformed `rows` fails its schema and blocks `budget`, so the budget test never runs on it. The callback still runs, which is why it iterates `rows` only when it is an array.
- Removing a middle row shifts later rows down. `changed('rows.1')` then validates the row that now sits at index 1, and the keys keep each row's verdict with its row.

## Reuse a sub-schema and its tests

A nested schema carries its own relationships wherever it is mounted. Pair it with a test helper that takes the path prefix:

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

const REGIONS: Record<string, string[]> = {
  US: ['CA', 'NY', 'TX'],
  CA: ['BC', 'ON', 'QC'],
};

const address = enforce
  .shape({
    country: enforce.isString(),
    region: enforce.isString(),
  })
  .dependencies($ => {
    $.region.dependsOn($.country);
  });

function addressTests(
  prefix: 'billing' | 'shipping',
  value: { country: string; region: string },
) {
  test(`${prefix}.region`, 'Choose a region in the selected country', () => {
    enforce(REGIONS[value.country] ?? []).includes(value.region);
  });
}

export const checkout = create(
  data => {
    addressTests('billing', data.billing);
    addressTests('shipping', data.shipping);
  },
  enforce.shape({ billing: address, shipping: address }),
);

export const changedCountry = checkout.changed('shipping.country').run({
  billing: { country: 'US', region: 'CA' },
  shipping: { country: 'CA', region: 'TX' },
});
// changedCountry.getErrors('shipping.region') → ['Choose a region in the selected country']
// billing.region is not validated: its country did not change.
```

## Show which fields a change will recheck

`resolveAffected()` answers "what does this change touch?" without running anything. Use it to show a "rechecking" indicator, or to log what a change invalidates:

```ts
import { enforce } from 'vest';
import { resolveAffected } from 'vest/relationships';

const schema = enforce
  .shape({
    currency: enforce.isString(),
    rows: enforce.isArrayOf(enforce.shape({ price: enforce.isNumber() })),
  })
  .dependencies($ => {
    $.rows.$item.price.dependsOn($.currency);
  });

const data = { currency: 'EUR', rows: [{ price: 5 }, { price: 7 }] };

export const affected = resolveAffected(schema, 'currency', data).map(path =>
  path.join('.'),
);
// ['currency', 'rows.0.price', 'rows.1.price']
```

Paths come back as arrays, with numbers for array indexes. Join them with `.` to get the test names Vest uses.

## Catch untested relationships in CI

A relationship target that no test checks is usually a mistake: the schema says `confirm` depends on `password`, but no suite test compares them. `describeSuite()` lists those targets in `untested`. Assert that the list is empty in your unit tests:

```ts
import { enforce, test } from 'vest';
import { create, describeSuite } from 'vest/relationships';

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

const suite = create(data => {
  test('password', 'Password is required', () => {
    enforce(data.password).isNotBlank();
  });
  // Missing: a 'confirm' test that compares it to the password.
}, schema);

it('tests every relationship target', () => {
  suite.run({ password: 'secret', confirm: 'secret' });
  const description = describeSuite(suite);

  expect(description.hasRun).toBe(true);
  expect(description.untested).toEqual([]); // fails: [['confirm']]
});
```

Run the suite with representative data first. `describeSuite()` describes the tests of the last run, so a test inside `skipWhen()` or a condition only shows up when that branch ran. The check is structural: it shows that a target has a test, not that the test is right.

## Move a dependency from `include().when()` to the schema

`include().when()` still works and is the right tool for suites without a schema. When the suite has an Enforce schema, moving the dependency onto the schema makes it typed, makes it work for every member of a collection, and lets tools read it.

Before, the relationship lives in the callback and `only()` is used at the event boundary:

```ts
import { create, enforce, include, test } from 'vest';

export const before = create(data => {
  include('confirm').when('password');

  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
});

before.only('password').run({ password: 'a', confirm: 'b' }); // checks password and confirm
```

After, the schema declares it and `changed()` is used at the event boundary:

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

export const after = create(data => {
  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
}, schema);

after.changed('password').run({ password: 'a', confirm: 'b' }); // checks password and confirm
```

Keep `include().when()` for conditions the schema can't express, such as "recheck `confirm` only when this feature flag is on". The two can be mixed: `describeSuite()` reports both, under `relationships` and `includes`. Note the one difference in behavior: a suite from `vest/relationships` blocks `confirm` while `password` fails its schema, where `include().when()` runs it anyway.

## Wire it into a React form

The interactive example below combines the patterns above: two relationships, touched-aware skipping, a `runStatic()` submission, and a live view of `run.mode`, `run.focus`, `run.blocked`, `run.parseCoverage` and `describeSuite()`.

import SchemaRelationshipsSandpack from '@site/src/components/Sandpack/SchemaRelationships';

<SchemaRelationshipsSandpack />

See also:

- [Schema Relationships and Changed Runs](../guides/schema-relationships.md) for the full contract.
- [Validate Dynamic Lists and Arrays](../guides/dynamic-lists.md) for keyed tests.
- [Dependent and Cross-Field Validation](../guides/dependent-fields.md) for `include().when()`.
