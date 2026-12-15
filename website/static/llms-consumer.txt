# Vest 6 — Consumer Usage Guide

Vest is a validation library that keeps test results between runs and does not depend on a UI framework.

Use Vest when validation unfolds over time: only some fields should run, earlier results must remain available, fields depend on one another, or async checks can overlap.

Full documentation: https://vestjs.dev/docs/get_started

## The core model

- A **suite** contains executable validation rules.
- `suite.run(data)` performs a stateful run and reconciles it with previous results.
- `suite.only(field).run(data)` runs one field while retaining other field results.
- `suite.runStatic(data)` performs an independent stateless run, usually on the server.
- The result distinguishes errors, warnings, pending work, tested fields, and validity.
- Async tests automatically discard stale results when a newer run supersedes them.

Vest manages validation state. It does not own input values, DOM nodes, events, or form submission.

## Installation

```shell
npm i vest
```

## Current Vest 6 syntax

```js
import { create, enforce, test } from 'vest';

export const suite = create((data = {}) => {
  test('username', 'Username is required', () => {
    enforce(data.username).isNotBlank();
  });

  test('username', 'Username must be at least 3 characters', () => {
    enforce(data.username).longerThanOrEquals(3);
  });
});

const result = suite.run({ username: 'evyatar' });
result.isValid('username');
```

## Focused validation and retained state

Use suite-level focus at the call site for user-driven validation:

```js
const result = suite.only('username').run(formData);
```

Only username tests run. Previously established results for other fields remain in the suite.

For combined focus rules:

```js
suite
  .focus({
    only: ['street', 'city'],
    skipGroup: 'billing',
  })
  .run(formData);
```

Available modifiers are `only`, `skip`, `onlyGroup`, and `skipGroup`.

Use top-level `only()` and `skip()` inside the suite only when inclusion depends on business data rather than a UI event.

## Async validation

```js
const suite = create(data => {
  test('username', 'Username is already taken', async ({ signal }) => {
    const response = await fetch('/api/check-username', {
      method: 'POST',
      body: JSON.stringify({ username: data.username }),
      signal,
    });

    const { available } = await response.json();
    enforce(available).isTruthy();
  });
});
```

When username validation runs again, Vest cancels the previous test and ignores its eventual result. Pass the supplied `signal` to `fetch` to stop obsolete network work.

The result is usable immediately and is also awaitable:

```js
const result = suite.only('username').run(formData);

result.isPending('username');
result.hasErrors('username');

await result;
```

Submit with `runStatic()`, awaited. It validates a snapshot of the whole input on its own state, so interactive runs the user starts while it is pending neither change nor supersede it:

```js
const result = await suite.runStatic({ ...formData });

if (result.valid) {
  submit(result.value ?? formData);
}
```

Use `suite.afterEach(callback)` when the UI must update after the synchronous pass and after each async completion. Read the current result with `suite.get()` inside the callback.

## Dependent fields

Use `include` to run a related field when another focused field runs:

```js
import { create, enforce, include, test } from 'vest';

const suite = create(data => {
  include('confirmPassword').when('password');

  test('password', 'Password is required', () => {
    enforce(data.password).isNotBlank();
  });

  test('confirmPassword', 'Passwords do not match', () => {
    enforce(data.confirmPassword).equals(data.password);
  });
});
```

Now `suite.only('password').run(data)` also reevaluates `confirmPassword`.

## Schema relationships and changed runs

A dependency describes which input values a field's validation result depends on. When the suite has an Enforce schema, declare dependencies on the schema and let Vest plan what a change affects. This is opt-in: create the suite with `create` from `vest/relationships`, then call `suite.changed(field).run(data)` at the event boundary.

```js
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

const suite = create(data => {
  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });
}, schema);

const result = suite.changed('password').run(formData); // validates password and confirm
```

- Declarations use only the synchronous builder: `schema.dependencies($ => { $.target.dependsOn($.source); })`. Pass an array for several sources: `$.x.dependsOn([$.a, $.b])`. `$` is typed against the schema, gives IDE autocomplete and Rename Symbol, and has `$item` for `isArrayOf()`/`record()` members. It works on `shape()`, `loose()`, `partial()`, `pick()` and `omit()`. Paths are relative to the schema the builder is on, so a reusable sub-schema keeps its relationships at every mount point.
- `create` from `vest` has no `changed()` and ignores relationships. Import `enforce`, `test` and the other suite APIs from `vest` either way.
- Relationships are direct, not transitive. A dependency on an object or array also reacts to changes inside it.
- A changed run selects the named paths and their direct dependents (minus `focus({ skip })`), and runs their tests (`result.run.focus.only`). It validates each selected path on its own sub-rule, plus the values those paths depend on, and keeps every other result. A parent `.message()` decorates failures but never widens the run.
- When a value a field depends on fails its schema, that failure is reported and the field is blocked: its tests don't run, its earlier verdict is dropped (unlike `skipWhen`, which keeps it), and it is listed in `result.run.blocked`. This applies to `run()`, `only()` and `focus()` too, so a dependent's test always sees a valid, parsed dependency. Only user tests are blocked: a blocked field's own schema failures are still reported. No `skipWhen` guard is needed for that. A dependency on collection members (`$.budget.dependsOn($.rows.$item.amount)`) with no members checks the collection itself: `[]` blocks nothing, a missing, `null` or non-array required collection blocks the dependent. Mutating form state in place is safe: Vest keeps its own copies of validated inputs.
- Callback data: the complete parsed output when the whole input passes; otherwise the input with each validated path replaced by its parsed value. A test should read only the values its field depends on, and every value it reads should be declared with `dependsOn()`.
- Validity is one boolean: `result.valid === suite.get().valid === suite.isValid()`. A schema suite from `vest/relationships` is valid when no failure remains and every top-level schema field has passed, in this run or the run that last validated it, with those inputs passing the schema together. (A suite from `vest` keeps the released rules: its tests decide.) `result.value` is set only when valid. Check `valid === true` before reading it. `result.value` is the suite's accumulated validated output; `result.run.data.parsed` is only what this run parsed (partial when `run.parseCoverage === 'partial'`). Submit `result.value`, not `run.data.parsed`.
- `result.run` reports `mode` (`'full' | 'focused' | 'changed'`), `changed` (names passed to `changed()`), `blocked`, and `parseCoverage` (`'complete' | 'partial'`).
- `describeSchema(schema)` returns the declared graph as versioned JSON (`{ version: 1, relationships }`), and `resolveAffected(schema, changed, data)` returns the concrete paths a change selects. Import both from `vest/relationships` (or `n4s/relationships`). Neither executes validation rules. Read the graph to learn which fields relate instead of reverse-engineering test closures: each `{ source, target }` means the result at `target` depends on the value at `source`, and `{ type: 'item' }` segments that share a path prefix refer to the same array or record member.
- `describeSuite(suite)` (from `vest/relationships`) returns the schema graph plus the last run's `tests`, `include().when()` declarations, and `untested` relationship targets (`version: 1`, `hasRun`). It is structural coverage, not a correctness proof. It accepts only suites from `create` in `vest/relationships`.
- Compose `suite.changed(field).focus({ skip: untouched }).run(data)` to avoid surfacing errors on untouched dependent fields.

### Choosing the right tool

- The suite has an Enforce schema and a field's verdict depends on another field: declare it with `.dependencies()`, create the suite from `vest/relationships`, and call `suite.changed(field).run(data)` on change.
- No schema, or the dependency is a runtime condition (a feature flag, a mode): use `include(field).when(...)` in the callback with `suite.only(field)`.
- Validating one field with no cross-field effect: `suite.only(field)` is enough.
- Interactive validation: `suite.changed(field).run(data)`. Submission: always `await suite.runStatic(snapshot)`, which validates the whole input on its own state. Never submit from a changed or focused result.

### Relationship recipes

```js
// Password confirmation that waits until the user reaches `confirm`
const untouched = ['password', 'confirm'].filter(f => !touched[f]);
suite.changed(name).focus({ skip: untouched }).run(formData);

// Numeric comparison: the dependent's test reads the parsed source
const range = enforce
  .shape({
    min: enforce.isNumeric().message('Enter a number').toNumber(),
    max: enforce.isNumeric().message('Enter a number').toNumber(),
  })
  .dependencies($ => {
    $.max.dependsOn($.min);
  });
// In the suite: test('max', ...) compares data.max with data.min directly.
// A non-numeric min is reported and blocks max (run.blocked: ['max']).

// Aggregate over rows: declare once with $item; key row tests with each()
const report = enforce
  .shape({
    budget: enforce.isNumber(),
    rows: enforce.isArrayOf(
      enforce.shape({ id: enforce.isString(), amount: enforce.isNumber() }),
    ),
  })
  .dependencies($ => {
    $.budget.dependsOn($.rows.$item.amount);
  });
suite.changed(`rows.${i}.amount`).run(data); // that row and budget
suite.changed(`rows.${removedIndex}`).run(data); // after removing a row: budget

// Reusable sub-schema: relationships follow it to every mount point
const address = enforce
  .shape({ country: enforce.isString(), region: enforce.isString() })
  .dependencies($ => {
    $.region.dependsOn($.country);
  });
enforce.shape({ billing: address, shipping: address });

// What will a change select? Runs nothing.
resolveAffected(schema, 'currency', data).map(p => p.join('.'));

// CI guard: every relationship target has a test
suite.run(sampleData);
expect(describeSuite(suite).untested).toEqual([]);
```

### Common mistakes

- Calling `suite.changed()` on a suite from `create` in `vest`: it doesn't exist. Import `create` from `vest/relationships`.
- Using removed forms: inline `rule.dependsOn($ => $('x'))`, `$.root()`, string references, `schema.describe()` or a side-effect `import 'vest/relationships'`. Use the builder and `describeSchema()`.
- Naming a dependent test differently from its data path. Name it `rows.5.state`, not `state` or `rowState`, so `changed()` selects it.
- Expecting transitive selection. If `c` depends on `b` and `b` depends on `a`, changing `a` validates `a` and `b` only. Declare `$.c.dependsOn($.a)` too if `c` is affected by `a`.
- Calling `dependsOn()` on `$` itself or inside a recursive `lazy()` schema: both throw `EnforceSchemaError` (`ROOT_DECLARATION`, `RECURSIVE_DECLARATION`). Match on `error.code`, not the message.
- An `async` builder: relationships are synchronous configuration (`ASYNC_BUILDER`).
- Registering a custom rule named `dependencies` with `enforce.extend()`: it is allowed, as before, but it replaces the `.dependencies()` builder on rule chains, so no schema can declare relationships.

Read the [Schema Relationships guide](https://vestjs.dev/docs/guides/schema-relationships) for focus composition, nested paths and limits, and the [recipes](https://vestjs.dev/docs/recipes/schema_relationships_recipes) for complete examples.

## Groups and multi-step workflows

```js
import { create, enforce, group, test } from 'vest';

const suite = create(data => {
  group('profile', () => {
    test('name', 'Name is required', () => {
      enforce(data.name).isNotBlank();
    });
  });

  group('address', () => {
    test('city', 'City is required', () => {
      enforce(data.city).isNotBlank();
    });
  });
});

suite.focus({ onlyGroup: 'address' }).run(formData);
```

Query group results with `isValidByGroup`, `hasErrorsByGroup`, `hasWarningsByGroup`, `getErrorsByGroup`, and `getWarningsByGroup`.

## Conditional and optional sections

Use `skipWhen` to avoid executing tests that are still required for eventual validity:

```js
skipWhen(
  result => result.hasErrors('username'),
  () => {
    test('username', 'Username is already taken', async () => {
      await checkUsername(data.username);
    });
  },
);
```

Use `omitWhen` when a section is currently irrelevant and should not count against suite validity:

```js
omitWhen(!data.hasShippingAddress, () => {
  test('street', 'Street is required', () => {
    enforce(data.street).isNotBlank();
  });
});
```

Use `optional(field)` for a field that may be empty but must pass its tests when provided.

## Errors, warnings, pending, and tested state

```js
result.isValid();
result.isValid('username');
result.hasErrors('username');
result.getError('username');
result.getErrors('username');
result.hasWarnings('password');
result.getWarning('password');
result.isPending('username');
result.isTested('username');
```

`isValid() === false` can mean the workflow is incomplete or pending; it does not always mean the user caused an error.

Create a non-blocking warning with `warn()`:

```js
import { enforce, test, warn } from 'vest';

test('password', 'Consider a stronger password', () => {
  warn();
  enforce(data.password).matches(/\d/);
});
```

For warnings invoked after an `await`, capture the warning callback with `useWarn()` before leaving the synchronous call stack.

## Dynamic lists

Use `each()` and give every test a stable key as the final argument:

```js
import { each, enforce, test } from 'vest';

each(data.travelers, traveler => {
  test(
    'travelerName',
    'Traveler name is required',
    () => enforce(traveler.name).isNotBlank(),
    traveler.id,
  );
});
```

Do not use an array index as the key when items can be inserted, removed, or reordered.

## Memoization and expensive checks

```js
import { memo } from 'vest/memo';

memo(
  () => {
    test('username', 'Username is already taken', async () => {
      await checkUsername(data.username);
    });
  },
  [data.username],
  { cacheSize: 5, ttl: 30_000 },
);
```

When dependencies match a cached run, Vest restores the earlier test result instead of repeating the work.

## Schema validation and parsing

```js
const accountSchema = enforce.shape({
  username: enforce.isString().trim(),
  age: enforce.isNumeric().toNumber(),
});

const suite = create(data => {
  test('age', 'Must be 18 or older', () => {
    enforce(data.age).greaterThanOrEquals(18);
  });
}, accountSchema);

const result = suite.run({ username: '  evyatar ', age: '30' });
result.value; // { username: 'evyatar', age: 30 } when valid
```

Schema-aware suites infer the run input, parsed callback data, result value, and field-oriented APIs.

Focused runs (`only()`, `focus()`) report only the focused fields but still give the callback and `result.value` the complete parsed output when the whole input passes the schema. If a field outside the focus fails, the output is best effort: focused fields parsed and the others as passed in. Validate the whole input with `await suite.runStatic(snapshot)` before relying on `result.value` for submission.

Vest can also be used alongside Zod: use Vest for progressive interaction and Zod for a final submitted boundary.

## Server and SSR usage

Use stateless execution for independent server requests:

```js
const result = await suite.runStatic(requestBody);
```

Do not retain one user's state in another server request.

For SSR, serialize the server result and resume it in the browser:

```js
import { SuiteSerializer } from 'vest/exports/SuiteSerializer';

const state = SuiteSerializer.serialize(serverResult);
SuiteSerializer.resume(suite, state);
```

Parsed values aren't serialized. A resumed schema suite keeps each field's verdict but is not valid, and has no `value`, until a client run validates its fields again.

Awaiting a superseded pending `run()` yields the latest run's result. For submission while the user may keep editing, use `await suite.runStatic(snapshot)`: it runs on its own state, so interactive runs neither change nor supersede it.

## Standard Schema

Vest suites and Enforce rules implement Standard Schema V1.

Pass the suite itself to a Standard Schema consumer. The consumer invokes the suite's `~standard.validate` contract automatically.

For application code, use `suite.run(data)` for stateful validation or `suite.runStatic(data)` for an independent server run. Do not treat `.validate()` as Vest's general execution API; it exists for Standard Schema interoperability.

If you are implementing or testing a Standard Schema integration directly, invoke the contract explicitly:

```js
const output = await suite['~standard'].validate(data);
```

## State lifecycle

```js
suite.get();
suite.reset();
suite.resetField('email');
suite.remove('removedDynamicField');
```

Reset a suite when beginning a new form transaction. Remove dynamic fields when they no longer exist so they do not affect overall validity.

## When not to use Vest

Vest may be unnecessary for a trivial synchronous form or a one-shot object parse. Use a schema validator when the primary task is defining and parsing a complete data boundary. Use a form manager when the primary task is input registration and value management.

## Obsolete patterns to avoid

Do not generate pre–Vest 6 APIs:

```js
suite(data); // obsolete: use suite.run(data)
result.done(callback); // obsolete: await the run or use suite.afterEach
promisify(suite); // obsolete: suite.run() is awaitable
staticSuite(...); // obsolete: use suite.runStatic(...)
test.memo(...); // obsolete: import memo from 'vest/memo'
```

Prefer `suite.only(field).run(data)` or `suite.focus(...).run(data)` for UI-driven focused validation.
