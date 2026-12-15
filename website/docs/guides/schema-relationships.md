---
title: Schema Relationships and Changed Runs
description: Declare which input values each field's result depends on, and validate exactly what a change affects.
keywords:
  [
    schema relationships,
    dependsOn,
    dependencies,
    changed,
    describeSchema,
    describeSuite,
    resolveAffected,
    dependent validation,
    cross-field validation,
  ]
---

# Schema Relationships and Changed Runs

A dependency describes which input values a field's validation result depends on. Declare dependencies on your Enforce schema, create the suite from `vest/relationships`, and call `suite.changed(field)` when a field changes. Vest then validates the changed field, the fields that depend on it, and the values those depend on. Nothing else is validated, and every other result stays as it was.

## Why schema relationships

Most forms have cross-field rules. A confirmation must match the password. A region must belong to the selected country. A list of expenses must stay within a budget. A username must be free within the selected organization.

Vest keeps forms responsive by validating one field at a time ([focused updates](../writing_your_suite/focused_updates.md)). A cross-field rule complicates that: when `password` changes, the verdict on `confirm` may be wrong now, even though `confirm` itself did not change. And when `confirm` is checked, its test needs a valid `password` to compare against.

You can already handle the first part inside the suite callback with [`include('confirm').when('password')`](./dependent-fields.md). That still works, but the relationship then:

- lives in code, so the only way to find it is to read or run the callback;
- names fields as untyped strings, so renaming a field quietly breaks it;
- has to be written for every member of a list (`rows.0.state` when `rows.0.country` changes, and so on);
- can't be seen by UIs, devtools, CI checks or coding agents that need to know what a change affects.

Schema relationships move the declaration to the Enforce schema, where the shape of the data is already described. The schema says **which** values a result depends on. The suite still says **how** they are validated.

## What you get

- **Typed declarations.** `.dependencies($ => ...)` paths autocomplete, TypeScript checks them, and Rename Symbol updates them.
- **Collections.** `$item` declares a relationship once for every array or record member, and each row's fields relate within that same row.
- **Reusable sub-schemas.** A nested schema keeps its relationships wherever it is mounted.
- **Changed runs.** `suite.changed(field).run(data)` validates the changed paths, their dependents and the values they depend on, and keeps every other result.
- **Blocked dependents.** When a value a field depends on fails its schema, the field's tests don't run against it. The field is reported in `result.run.blocked`. This applies to every run of the suite.
- **Early errors.** `create()` checks every declaration and throws an `EnforceSchemaError` with a stable `code` for a field that doesn't exist.
- **An inspectable graph.** `describeSchema()`, `resolveAffected()` and `describeSuite()` return the relationships as versioned JSON for UIs, devtools, CI checks and agents.
- **Opt-in.** Only suites created with `create` from `vest/relationships` use relationships. Suites created with `create` from `vest` behave as before and don't bundle the relationship code.

## Quick start

The schema declares which fields are related. Keep the assertions in your suite callback.

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

export const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

export const suite = create(data => {
  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
}, schema);

export const result = suite.changed('password').run(formData);
```

The changed run validates `password` and `confirm`. An error on an unrelated field stays in the result until that field is validated again.

User tests are selected by name, so name each test after the data path it validates (`confirm`, `rows.5.state`). The names passed to `changed()` always run, even when they are not schema fields, so a test for a field outside the schema still runs when that field changes.

`result.valid` is `true` only when every field of the suite is valid, including fields this run did not validate (see [Validity and output](#validity-and-output)). For final submission, validate the whole input with `suite.runStatic()`, and await it if the suite has async tests. It runs on its own state, so interactive runs the user starts while it is pending neither change nor supersede it. Submit a stable snapshot of the data:

```ts
export async function submit(formData) {
  const result = await suite.runStatic(formData);
  if (result.valid) await save(result.value);
  return result;
}
```

### Two kinds of output

A result carries parsed data in two places, and they answer different questions:

- **`result.value`** is the suite's validated output: the parse of a complete input: this run's input, or each top-level field's input from the run where it last passed, parsed together. It is set only when `result.valid` is `true`, so it is what you submit or store.
- **`result.run.data.parsed`** is what this run parsed. After a changed or focused run that didn't parse the whole input, it holds only the paths the run validated, and `result.run.parseCoverage` is `'partial'`. Use it to see what this run did, not as the form's output.

```ts
export const edit = suite.changed('password').run(formData);
edit.run.data.parsed; // the paths this run validated, if coverage is partial
edit.value; // the whole validated output, or undefined until the suite is valid
```

### Skipping untouched dependent fields

Because `suite.changed('password')` also validates `confirm`, editing `password` before the user has reached `confirm` would show a mismatch error too early. Vest doesn't track UI interaction state ("touched" or "dirty"), so compose `changed()` with `focus({ skip })` at the event boundary:

```ts
// Pass the fields the user has not interacted with yet (from your form state):
const untouched = ['confirm'].filter(field => !touched[field]);
export const untouchedResult = suite
  .changed('password')
  .focus({ skip: untouched })
  .run(formData);
```

`focus({ skip })` wins over `changed()`: `confirm` is skipped and keeps its previous result while untouched, and it is validated with every `password` change once the user has touched it. On submit, `await suite.runStatic(snapshot)` validates every field on its own state (see [Quick start](#quick-start)).

### Blocked dependents

A test that compares `confirm` with `password` is only meaningful when `password` itself is valid. When a value a field depends on fails its schema, Vest blocks the field: its tests are skipped and its earlier verdict is dropped, so the field is untested. That verdict was reached against a dependency value that now fails, so keeping it would show a stale error. This differs from `skipWhen(true)`, which keeps a skipped field's earlier result. The failure of the value it depends on is reported. Blocking skips your tests only: a blocked field's own schema failures are still reported, so when two fields depend on each other and both fail their schema, both failures show.

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    password: enforce
      .isString()
      .longerThanOrEquals(8)
      .message('Use at least 8 characters'),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

export const signup = create(data => {
  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
}, schema);

export const short = signup.changed('confirm').run({
  password: 'abc',
  confirm: 'abd',
});
// short.getErrors() → { password: ['Use at least 8 characters'] }
// short.run.blocked → ['confirm']
// short.isTested('confirm') → false
```

`changed('confirm')` validated `confirm`, and with it `password`, the value `confirm` depends on. `password` failed, so the `confirm` test did not run. Once `password` passes, `confirm` runs again. Blocking applies in every run of the suite: `suite.run()`, `only()` and `focus()` runs block a field whose dependency fails, too.

A dependency on collection members, such as `$.budget.dependsOn($.rows.$item.amount)`, covers every member the input has. When the collection has no members, Vest checks the collection itself: an empty array is valid and blocks nothing, while a required `rows` that is missing, `null` or an object fails and blocks `budget`, so a `budget` test that reduces over `data.rows` only runs on an array. An optional collection that is absent passes.

### Try it

Change the password after typing a confirmation, or switch the country after picking a region. The panel shows each run's `run.mode`, `run.focus`, `run.blocked` and `run.parseCoverage`, and the suite's graph from `describeSuite()`.

import SchemaRelationshipsSandpack from '@site/src/components/Sandpack/SchemaRelationships';

<SchemaRelationshipsSandpack />

More complete patterns (parsed comparisons, totals over rows, reusable sub-schemas, CI checks and migrating from `include().when()`) are in the [schema relationships recipes](../recipes/schema_relationships_recipes.md).

## API at a glance

| API                                      | Import from                                 | What it does                                                                                                                       |
| ---------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `schema.dependencies($ => ...)`          | `vest` or `n4s` (`enforce`)                 | Declares relationships on a `shape()`, `loose()`, `partial()`, `pick()` or `omit()` schema. Returns a new schema.                  |
| `$.target.dependsOn($.source)`           | inside the builder                          | One dependency: the result at `target` depends on the value at `source`. Pass an array for several sources. `$item` is any member. |
| `create(callback, schema)`               | `vest/relationships`                        | Creates a suite that follows the schema's relationships. Same arguments as `create` from `vest`.                                   |
| `suite.changed(fields).run(data)`        | a suite from `vest/relationships`           | Validates the named paths, their dependents and the values those depend on, and keeps every other result.                          |
| `result.run.mode`, `changed`, `blocked`  | `vest`                                      | How the run started (`'changed'` for changed runs), the names passed to `changed()`, and the fields a failing dependency blocked.  |
| `result.run.parseCoverage`               | `vest`                                      | `'complete'` when the run parsed the whole input, otherwise `'partial'`.                                                           |
| `describeSchema(schema)`                 | `vest/relationships` or `n4s/relationships` | The declared graph as JSON: `{ version: 1, relationships: [{ source, target, effect }] }`.                                         |
| `resolveAffected(schema, changed, data)` | `vest/relationships` or `n4s/relationships` | The concrete paths a change selects for the current data. Runs no validation.                                                      |
| `describeSuite(suite)`                   | `vest/relationships`                        | The schema graph plus the suite's tests, `include().when()` declarations and the relationship targets no test covers.              |
| `EnforceSchemaError`                     | `vest/relationships` or `n4s/relationships` | Thrown for an invalid declaration. Match on `error.code` (see [Troubleshooting](#troubleshooting)).                                |

Every entry is described below and in the [API reference](../api_reference.md#suitechangedfields).

## Declare relationships

Call `.dependencies($ => ...)` on a `shape()`, `loose()`, `partial()`, `pick()` or `omit()` schema. `$` is typed against the schema, so paths autocomplete, TypeScript checks them across nesting levels, and Rename Symbol updates them. Use `.$item` for the members of `isArrayOf()` and `record()`, and numeric keys (`['0']`, `['1']`) for tuple positions:

```ts
export const schema = enforce
  .shape({
    currency: enforce.isString(),
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString(),
        state: enforce.isString(),
        price: enforce.isNumber(),
      }),
    ),
  })
  .dependencies($ => {
    $.rows.$item.state.dependsOn($.rows.$item.country);
    $.rows.$item.price.dependsOn($.currency);
  });

export const rowSuite = create(() => {}, schema);
rowSuite.changed('rows.5.country').run(data); // validates country and state in row 5
rowSuite.changed('currency').run(data); // validates currency and every row's price
```

- Paths are relative to the schema `.dependencies()` is called on. A builder on a nested schema follows that sub-schema wherever it is mounted.
- `.dependencies()` returns a new schema and doesn't change the original. It can be called more than once; the declarations add up.
- The builder must be synchronous. TypeScript rejects an `async` builder, and Vest rejects a builder that returns a promise.
- A field named `dependsOn` is still accessible: `$.confirm.dependsOn($.dependsOn)` reads that field as the source.
- Item identity is positional. In `$.rows.$item.state.dependsOn($.rows.$item.country)`, each row's state depends on the country of the same row.

Relationships are **direct**. If `c` depends on `b` and `b` depends on `a`, changing `a` validates `a` and `b`. Declare `c`'s dependency on `a` when a change to `a` can affect `c` too. A dependency on an object or array covers the values inside it: a field that depends on `$.address` is selected by `changed('address.city')`.

For an aggregate such as `$.total.dependsOn($.rows.$item.amount)`, changing `rows` selects `total` even when the last row was removed. A per-row remove button can name the row it removed: `changed('rows.2')` (or `rows[2]`) on data that no longer has row 2 clears that row's schema results and selects everything that depends on the row from outside it, such as `total`. Removing a middle row shifts later rows down, so `changed('rows.1')` then validates the row that now sits at index 1. The same applies to a deleted `record()` key.

Keep schemas stable once they are used:

- Finalize a schema before its first suite or `describeSchema()` call. Graphs are cached per schema instance; create a new schema to change its declarations.
- Use own enumerable data properties for schema definitions. Accessor-defined rules are ignored.
- Describing a graph resolves `lazy()` factories once, but runs no validation rules, parsers or input getters. A factory that throws is reported as an `EnforceSchemaError` naming its path, with the original error as its `cause`.
- A schema path cannot describe unbounded depth, so `.dependencies()` inside a recursive `lazy()` schema throws. Graph discovery follows at most 32 nested `lazy()` expansions.

## Relationship patterns

A reusable nested schema declares its relationships relative to itself, and they follow it wherever it is mounted:

```ts
import { enforce } from 'vest';

const address = enforce
  .shape({
    country: enforce.isString(),
    state: enforce.isString(),
  })
  .dependencies($ => {
    $.state.dependsOn($.country);
  });

export const checkout = enforce.shape({
  billing: address,
  shipping: address,
});
// billing.country → billing.state, shipping.country → shipping.state
```

Nested collections keep each relationship inside its own member. Combine `$item` paths with top-level references:

```ts
import { enforce } from 'vest';

export const cart = enforce
  .shape({
    promoCode: enforce.isString(),
    orders: enforce.isArrayOf(
      enforce.shape({
        items: enforce.isArrayOf(
          enforce.shape({
            price: enforce.isNumber(),
            discount: enforce.isNumber(),
          }),
        ),
      }),
    ),
  })
  .dependencies($ => {
    $.orders.$item.items.$item.discount.dependsOn([
      $.orders.$item.items.$item.price,
      $.promoCode,
    ]);
  });
// orders.*.items.*.price → the same item's discount
// promoCode → every item's discount
```

Relationships may form cycles. They describe dependencies, not calls, so a change still selects one hop:

```ts
import { enforce } from 'vest';

export const stay = enforce
  .shape({
    checkIn: enforce.isString(),
    checkOut: enforce.isString(),
  })
  .dependencies($ => {
    $.checkIn.dependsOn($.checkOut);
    $.checkOut.dependsOn($.checkIn);
  });
// changed('checkIn') validates checkIn and checkOut, and so does changed('checkOut')
```

A section that may be absent declares its relationships the same way:

```ts
import { enforce } from 'vest';

export const account = enforce
  .shape({
    accountType: enforce.isString(),
    company: enforce.optional(
      enforce.shape({
        country: enforce.isString(),
        taxId: enforce.isString(),
      }),
    ),
  })
  .dependencies($ => {
    $.company.taxId.dependsOn([$.company.country, $.accountType]);
  });
// company.country → company.taxId, accountType → company.taxId
```

A dependency doesn't need a schema rule that reads the related value. Here the username's schema rule only checks its type, while an async suite test asks the server whether the name is free in the selected organization. The schema records that the result depends on the organization; the suite says how:

```ts
import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

export const signup = enforce
  .shape({
    organizationId: enforce.isString(),
    username: enforce.isString(),
  })
  .dependencies($ => {
    $.username.dependsOn($.organizationId);
  });

export const signupSuite = create(data => {
  test('username', 'Username is taken', async () => {
    const { available } = await checkUsername(
      data.organizationId,
      data.username,
    );
    enforce(available).isTruthy();
  });
}, signup);
// changed('organizationId') reruns the username availability check
```

## How a changed run validates

`changed()` accepts a field name or an array of names, as dotted paths (`rows.5.state`; numeric brackets such as `rows[5].state` work too). A run then:

1. **Selects** the changed paths and their direct dependents, minus anything `focus({ skip })` skips (a skipped path also skips the paths inside it). Their user tests run, and `result.run.focus.only` lists them.
2. **Validates each selected path on its own.** The rule at that path runs on the value at that path, with the same `enforce.context()` and messages it gets in a full parse. A `.message()` on a parent schema still decorates the failure; it never makes the run validate more. When a path can't be validated on its own (it lies inside `anyOf()`, `allOf()`, `oneOf()`, `noneOf()`, a multi-rule `isArrayOf()`, or a `record()` with a key rule), the nearest container that can is validated instead.
3. **Validates the values the selected paths depend on**, without running their user tests. A failing value is reported, and the fields that depend on it are [blocked](#blocked-dependents).
4. **Keeps every other result.** Schema results are replaced only inside the subtrees the run validated. Errors elsewhere, including errors in other rows of the same list, stay until those paths are validated again. A path that `focus({ skip })` skips keeps its earlier result even when it lies inside a container the run validated.

Some consequences:

- A strict `shape()` or `partial()` reports an unknown key when that key is changed, at any depth: `changed('user.extra')` reports `user.extra` while the input has it, and clears the error once the key is gone.
- A failure on a container itself, such as "`rows` must be an array", is replaced when the run validates that container: `changed('rows')` or a full run.
- `changed([])` selects nothing: it runs no user test and keeps every result. `changed(undefined)` runs as if `changed()` weren't called.
- `changed()` composes with `only()` and `focus()` in either order. A later `changed()` call replaces the earlier selection. `only()` names join the selection. Inside the callback, `skip()` wins over the selection for user tests, and `only()` adds to it.
- Group focus keeps Vest's ordinary reporting rules. Schema failures have no group, so `onlyGroup` can filter their reporting.
- The rules inside a validated path still fail fast, so a run doesn't promise a list of every failing descendant.
- A schema that isn't an Enforce rule (for example a Zod schema) has no relationships. A changed run parses it whole and reports the failures inside the changed paths, plus any failure that has no path. Its parsing must be synchronous: an async `parse()` or `run()`, or a result whose value is a promise, throws `suite.changed() does not support asynchronous schema parsing`.

### Callback data

The suite callback receives the complete parsed output when the whole input passes the schema. Otherwise, it receives the input with each validated path replaced by its parsed value: the selected paths and the values they depend on. Values the run didn't validate keep their input form, so a test should read only the values its field depends on. Declare every value a test reads with `dependsOn()`. Vest builds this data by copying own properties without reading accessors, so getters on fields the run didn't validate are not called. A passing parse that returns `null` or `undefined` is passed to the callback, and used as `value`, as it is.

Because a dependency that fails its schema blocks its dependents, a dependent's test always sees the dependency's parsed value. For example, if `min` and `max` both use `isNumeric().toNumber()` and `max` depends on `min`, `changed('max')` gives the `max` test two numbers, and `changed('max')` with `min: 'abc'` reports `min` and blocks `max`.

### Validity and output

Validity is one boolean, and it means the same thing everywhere: `result.valid`, `suite.get().valid` and `suite.isValid()` agree after every run.

A schema suite from `vest/relationships` is valid when it has no failing results and its output is established. (A suite from `vest` keeps the released rules: its tests decide, so a focused run can be valid before every schema field has passed.) This run's input establishes it when the input passes a complete parse. Otherwise each top-level field's input is kept from the run where it last passed, and the kept inputs establish it once every field has one and they pass a complete parse together. Fields that passed separately never make the suite valid on their own, so a rule over the whole object (a root rule, a field rule that reads a sibling) always holds for `value`. Focus keeps each field's input with its verdict, so validating a form one field at a time makes the suite valid once every field has passed and the fields pass together:

- An `only()` or `focus()` run keeps the inputs of the top-level fields it parsed and passed.
- A changed run keeps a top-level field's input when it validated the whole field. A run that validated a path inside a field (such as `rows.5.country`) doesn't vouch for the whole field, so the field needs a complete parse again.
- When the kept inputs change, Vest parses them together once before it sets `value`; unchanged kept inputs keep the output they established.
- Kept inputs are Vest's own copies (arrays, plain objects and dates are copied deeply), so form state you mutate in place is safe: a field you change in place is parsed again, and a field this run didn't validate keeps the input its verdict was reached on.
- When no schema failure remains after a changed run, Vest parses the whole input once more. If that passes, `result.run.parseCoverage` is `'complete'`, the callback received the complete output, and every field's value is refreshed. A passing changed run therefore costs about one schema parse plus its selected checks: what it saves is the tests it doesn't run, not schema work.
- `result.value` is the suite's parsed output and is set only when `valid` is `true`.
- Kept inputs are not serialized. A suite resumed with `SuiteSerializer.resume()` keeps each field's verdict (`suite.isValid('email')`), but, unlike a suite from `vest`, it isn't valid and has no `value` until its fields are validated again or a full run passes. A suite resumed from an in-memory `suite.dump()` keeps its inputs and output, and its validity.
- `resetField(name)` and `remove(name)` on a schema field withdraw its verdict and kept input. The field comes back once a run validates it again. This applies to the declared fields of `partial()`, `pick()` and `omit()` schemas too.

### Run summary

`result.run` describes what a run did:

- `mode` is `'full'` for `suite.run()`, `'focused'` for `only()`, `skip()`, `onlyGroup()`, `skipGroup()` or `focus()`, and `'changed'` for `changed()`.
- `changed` lists the names passed to `changed()` (empty for other runs).
- `focus.only` lists the fields whose tests a changed run selected.
- `blocked` lists the fields whose tests didn't run because a value they depend on failed its schema.
- `parseCoverage` is `'complete'` when `run.data.parsed` is the complete parsed output of this input, otherwise `'partial'`. In a partial changed run, `run.data.parsed` holds only the parsed values of the paths the run validated.

Await async results before applying them. A pending result follows the latest run on the same suite, including pending tests kept from outside the new selection. For submission, use `suite.runStatic(data)`: it validates that data on its own state, so later interactive runs don't change its result.

## Inspect the graph

`describeSchema(schema)` returns the declared graph, and `resolveAffected(schema, changed, data)` returns the paths a change selects for the current data. Both run no validation. Import them from `vest/relationships`, or from `n4s/relationships` for code that uses Enforce without Vest:

```ts
import { enforce } from 'n4s';
import { describeSchema, resolveAffected } from 'n4s/relationships';

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
  });

export const description = describeSchema(schema);
// {
//   version: 1,
//   relationships: [{ source: ['password'], target: ['confirm'], effect: 'invalidate' }],
// }

export const affected = resolveAffected(schema, ['password'], {
  password: 'a',
  confirm: 'a',
});
// [['password'], ['confirm']]
```

The description is versioned plain JSON (`version: 1`). Each relationship reads "the result at `target` depends on the value at `source`", so a change at `source` invalidates `target`. In a path, a string is a shape key or tuple position, and `{ type: 'item', binding }` stands for every member of a collection: `binding` is `'array'` for `isArrayOf()` and `list()` (numeric indexes) and `'record'` for `record()` (string keys). A source and target that share a path up to and including an item segment refer to the same member.

`resolveAffected()` accepts a field name or an array of names and ignores names that are not schema paths. Static paths are planned from the schema, so `company.country` is selected even when `company` is absent from the data; array and record members come from the current data. It reads own enumerable data properties and skips getters, so planning triggers no getter side effects. Array indexes come back as numbers, while shape keys and tuple positions are strings.

## Describe a suite

`describeSchema()` covers the relationships declared on the schema. A suite adds its own: the tests it registers and the `include().when()` declarations in its callback. `describeSuite(suite)` returns both, for tools, devtools and coding agents:

```ts
import { describeSuite } from 'vest/relationships';

signupSuite.run(formData);
export const description = describeSuite(signupSuite);
// {
//   version: 1,
//   hasRun: true,
//   relationships: [{ source: ['organizationId'], target: ['username'], effect: 'invalidate' }],
//   tests: [{ fieldName: 'username' }],
//   includes: [],
//   dynamicIncludes: [],
//   untested: [],
// }
```

- `hasRun` is `false` before the first run and after `suite.reset()`, so an unrun suite isn't mistaken for one with no tests.
- `relationships` is the schema's graph, as `describeSchema()` returns it.
- `tests` lists the tests of the last run, with the group each belongs to.
- `includes` lists `include(target).when(source)` declarations; `dynamicIncludes` lists the targets of `include()` declarations whose condition is a function or value.
- `untested` lists relationship targets that no test of the last run covers.

`describeSuite()` describes structure: which relationship targets have a test. It doesn't check that a test is correct. It describes the last run and runs no tests, so a test inside `skipWhen()` or a condition shows up only when that branch ran. It accepts suites created with `create` from `vest/relationships`.

## What changed for existing suites

Relationships are opt-in. Suites created with `create` from `vest` have no `changed()` method, don't block fields, keep the released validity rules, and don't bundle the relationship code. Declaring `.dependencies()` on a schema doesn't change how those suites run.

This release also makes behavior updates that apply to every suite. Read the [upgrade guide](../upgrade_guide.md#vest-6-behavior-updates) for details:

- Passing `only()` and `focus()` runs give the callback and `result.value` the complete parsed output. Focus keeps each field's input with its verdict, so a focused run's `value` is complete once every field has passed and their inputs pass the schema together.
- `result.run` reports `mode` and `parseCoverage`.
- A passing schema can make a suite valid even when its callback declares no tests. `resetField()` and `remove()` on a schema field withdraw its schema verdict.
- Message-free failures appear in `result.issues` with `Validation failed`, and a failure of the whole input has no path. Issue paths are otherwise unchanged.
- `enforce.extend()` rejects non-function rules when they're registered. A custom rule named `dependencies` keeps working and replaces the `.dependencies()` builder.

## Troubleshooting

| Symptom                                                        | Cause                                                                                                    | Fix                                                                                                                          |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `suite.changed` is not a function                              | The suite was created with `create` from `vest`.                                                         | Import `create` from `vest/relationships`.                                                                                   |
| `EnforceSchemaError` with `code: 'UNKNOWN_REFERENCE'`          | A declaration names a field the schema doesn't have. The message suggests the closest field name.        | Fix the path. TypeScript catches most typos in `.dependencies()`.                                                            |
| `code: 'ROOT_DECLARATION'`                                     | `dependsOn()` was called on `$` itself, the root schema.                                                 | Declare it on the field whose result depends on the value.                                                                   |
| `code: 'RECURSIVE_DECLARATION'` or `'LAZY_DEPTH'`              | A declaration sits inside a recursive `lazy()` schema, or `lazy()` nests more than 32 levels deep.       | Move the declaration out of the recursive part, and reuse a schema instance for recursion.                                   |
| `code: 'LAZY_FACTORY'`                                         | A `lazy()` factory threw or returned no schema while the graph was described.                            | Read `error.cause`, and make sure the factory returns a schema.                                                              |
| `code: 'ASYNC_BUILDER'`                                        | A `dependencies()` builder is `async` or returns a promise.                                              | Make it synchronous. Relationships are configuration, so they never need to await.                                           |
| `code: 'BUILDER_FAILED'`                                       | The `dependencies()` builder threw.                                                                      | Read `error.cause`.                                                                                                          |
| `code: 'INVALID_ARGUMENTS'` or `'INVALID_REFERENCE'`           | Wrong arguments, `dependencies()` on a schema type that doesn't support it, or a reference not from `$`. | Follow the message. Use `$` references only, and call `.dependencies()` on the object schema that contains the fields.       |
| `code: 'AMBIGUOUS_COLLECTION'`                                 | A field is named `$item`, which clashes with the collection-member reference.                            | Rename the field.                                                                                                            |
| A dependent field's test doesn't run on a changed run          | The test name doesn't match the data path, or a value it depends on failed (see `result.run.blocked`).   | Name tests after dotted paths, such as `rows.5.state`. Fix the failing dependency.                                           |
| An error appears on a field the user hasn't reached yet        | `changed()` validated a dependent the user hasn't touched.                                               | Pass untouched fields to `focus({ skip })`. See [Skipping untouched dependent fields](#skipping-untouched-dependent-fields). |
| `suite.changed() does not support asynchronous schema parsing` | A schema that isn't an Enforce rule parses asynchronously.                                               | Use a synchronous schema with `changed()`, or validate it with `await suite.run(data)`.                                      |
| `valid` is `false` after a passing changed run                 | Another field has a failing result, or has never been validated.                                         | Validate the remaining fields, or run the whole suite before submission.                                                     |
