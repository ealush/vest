---
sidebar_position: 13
title: Upgrade guides
description: Guides for upgrading Vest
keywords: [Vest, Upgrade]
---

# Vest 6 behavior updates

This section covers fixes and additions within Vest 6 for applications already using version 6.

## Awaiting superseded runs

When a new run supersedes a pending run of the same suite, awaiting the older handle now resolves with the newest run's result. Superseded handles previously could remain pending indefinitely.

## runStatic() runs on its own state

`suite.runStatic(data)` and the Standard Schema `validate()` of a suite now always run on their own state. Before, they ran on the stateful suite's state: the static result was written into `suite.get()`, and a later `suite.run()` superseded a pending static run, which then resolved with that run's result. A suite run from inside another suite's test now also uses its own state. Use `runStatic()` to validate a submission while the user keeps editing.

## Resetting a field with pending validation

`resetField(fieldName)` cancels pending async tests for that field. Late results cannot restore its errors, including after repeated resets. The field can be validated normally on the next run.

## Field names for retained keyed tests

Keyed tests retain their verdict under their current field name after reordering, including when focus leaves the test out of the run. Reusing a key for a different field moves the retained verdict to that field. Use stable keys for the validation identity you intend to preserve.

## Custom validation rules must be functions

`enforce.extend()` now rejects non-function rules immediately. Valid custom rules continue to work as before; a malformed extension throws when registered instead of failing later during validation.

## Composed validation rules

Rules returned by `compose()` now also support `.validate()`, `.parse()`, and the Standard Schema `~standard.validate` interface, in addition to `.run()` and `.test()`.

## Validator type dependency

The `n4s` package includes `@types/validator` as a regular dependency because its emitted TypeScript declarations for `date`, `email`, and `isURL` import types from `validator` (compatible with NodeNext ESM and CJS). Consumers receive those types when installing `n4s`.

## Schema errors outside focused runs

Focused runs retain schema errors outside their focus. After a failing full run, `only()` on another field still reports the failing field and keeps `valid: false` until that error is cleared. Repeated parent skips preserve nested schema failures.

## Complete validation issues

Schema and user-test failures without a message, or with an empty one, are included in `result.issues` with `Validation failed`. Issue paths are unchanged: `result.issues` names the field (`['rows.0.name']`), and the Standard Schema adapter splits it into segments (`['rows', '0', 'name']`).

A failure of the input as a whole (for example, a non-object passed to an object schema) is still reported in `errors` under the `__root__` test name, but its issue now omits `path` instead of reporting the internal `['__root__']` segment. A user test or schema key that reuses the `__root__` name is reported the same way.

## Schema-only validity

A complete passing schema can now make a suite valid even when its callback declares no user tests. A schema-only suite is valid only with its parsed output, so one resumed with `SuiteSerializer.resume()` stays invalid until a run establishes it again.

## Complete parsed output from focused runs

When `only()`, `skip()`, or `focus()` runs on a schema suite with a complete, valid input, Vest parses the full schema so `result.value` contains the complete parsed output (`result.run.parseCoverage === 'complete'`). When the full parse fails (for example, on a partial payload), Vest falls back to validating only the focused subset (`result.run.parseCoverage === 'partial'`). `focus()` also whitelists modifier keys (`only`, `skip`, `onlyGroup`, `skipGroup`), and parsed snapshots preserve non-plain objects such as `Date`, `Map`, `Set`, and `RegExp`.

The full parse runs the rules and parsers of fields outside the focus, so a custom rule with side effects, or one that reads `enforce.context()`, now runs on focused runs too.

Focus keeps each unfocused field's verdict, but a suite from `vest` doesn't keep the input it had: when the full parse fails, `result.value` is this run's data with the focused fields parsed, as before. Suite validity is unchanged: with tests, the tests decide it.

- A passing focused run parses the whole input once, so on wide schemas it costs about as much schema work as a complete run. When the complete parse fails, the focused fields are parsed again. Reusing the output of unchanged fields is tracked in [#1362](https://github.com/ealush/vest/issues/1362).

`result.run` also describes each run:

- `mode`: `'full'` for `suite.run()`, `'focused'` for a run started from `only()`, `skip()`, `onlyGroup()`, `skipGroup()` or `focus()`, `'changed'` for `suite.changed()`.
- `parseCoverage`: `'complete'` when `run.data.parsed` is the complete parsed output of this input (always, without a schema), otherwise `'partial'`.
- `changed` and `blocked`: the names passed to `changed()`, and the fields a failing dependency blocked. Both are empty outside [schema relationships](./guides/schema-relationships.md).

## Resetting or removing a schema field

Calling `resetField()` or `remove()` on a schema field now withdraws that field's schema pass until it is validated again, including for bracket-indexed paths like `rows[0]` (while leaving unvalidated extra keys on `enforce.loose()` schemas unaffected). Resuming a serialized suite via `SuiteSerializer.resume()` also isolates run metadata per suite so resumed results do not leak another suite's parsed `value` (leaving `value` `undefined` until the resumed suite runs).

## Schema relationships

New and opt-in. Relationships change nothing for suites created with `create` from `vest`.

- Declare relationships on a schema with `schema.dependencies($ => { $.confirm.dependsOn($.password); })`. A dependency describes which input values a field's validation result depends on.
- Create the suite with `import { create } from 'vest/relationships'`. That suite adds `suite.changed(field)`, and in `run()` and `changed()` (not `only()` or `focus()`) it blocks a field whose dependency fails its schema (`result.run.blocked`). Its callback `data` is typed as a deep partial of the schema's input or output. `changed()` requires an Enforce schema. Its schema validity is strict: it is valid only once every schema field has passed and their inputs pass the schema together, so a valid result always has its complete `value`, and a suite resumed from serialized state is valid only after a run establishes that output again. Suites from `vest` keep their rules.
- `describeSchema(schema)` returns the graph as versioned JSON (`version: 1`). Import it from `vest/relationships`, or from `n4s/relationships` for standalone schemas.
- A custom rule named `dependencies`, registered with `enforce.extend()`, keeps working and replaces the `.dependencies()` builder on rule chains. Schema fields can use that name either way.
- `EnforceSchemaError` exposes a stable `code` so callers can match on `error.code` instead of parsing messages.

See [Schema Relationships](./guides/schema-relationships.md).

# Upgrading from V5 to V6

Vest brings significant improvements to the API, focusing on better developer experience, type safety, and standard compliance.

## `create` returns a Suite Object

In V5, `create` returned a function that you would call directly to run the suite. In V6, `create` returns a **Suite Object** with methods like `.run()`, `.reset()`, and `.get()`.

```diff
- const suite = create(() => { ... });
- const result = suite(data);

+ const suite = create(() => { ... });
+ const result = suite.run(data);
```

## `suite.run()` returns a Promise-like Result

In V5, `suite()` returned the result object synchronously, and you had to use `promisify` or callbacks for async results. In V6, `suite.run()` returns a result object that is also a Promise.

```diff
- import { promisify } from 'vest';
- const runAsync = promisify(suite);
- const result = await runAsync(data);

+ const result = await suite.run(data);
```

## Removed `promisify` and `staticSuite`

These utilities have been removed in favor of the new Suite Object API.

- **promisify**: Use `await suite.run()` instead.
- **staticSuite**: Use `suite.runStatic()` instead.

```diff
- import { staticSuite } from 'vest';
- const suite = staticSuite(() => { ... });
- suite(data);

+ import { create } from 'vest';
+ const suite = create(() => { ... });
+ suite.runStatic(data);
```

## `test.memo` is now a top-level `memo` export

The memoization API has been promoted to a top-level export and can now wrap any part of the suite, not just single tests.

```diff
- import { create, test } from 'vest';
+ import { create, test } from 'vest';
+ import { memo } from 'vest/memo';

create(data => {
- test.memo('field', 'msg', () => { ... }, [data.field]);

+ memo(() => {
+   test('field', 'msg', () => { ... });
+ }, [data.field]);
});
```

## `done()` callback removed from Result

The `.done()` method on the result object has been removed. Use `suite.afterEach()` or `await suite.run()` instead.

```diff
- suite(data).done(result => { ... });

+ suite.afterEach(() => { ... }).run(data);
// OR
+ const result = await suite.run(data);
```

## Field-Focused Validation with `suite.focus()` and `suite.only()`

V6 introduces `suite.focus()` and `suite.only()` as the recommended way to run validation for specific fields. In V5, you had to pass the field name into the suite callback and call `only()` inside it. In V6, you declare what to focus on externally, keeping focus logic separate from validation logic.

```diff
- const suite = create((data, fieldName) => {
-   only(fieldName);
-   test('username', 'Username is required', () => { ... });
-   test('email', 'Email is required', () => { ... });
- });
- suite(formData, 'email');

+ const suite = create(data => {
+   test('username', 'Username is required', () => { ... });
+   test('email', 'Email is required', () => { ... });
+ });
+ suite.only('email').run(formData);
```

`suite.focus()` accepts a config object with `only`, `skip`, `onlyGroup`, and `skipGroup` modifiers, allowing you to combine multiple criteria in a single call:

```javascript
suite.focus({ only: 'email', skipGroup: 'signUp' }).run(formData);
```

`suite.only(field)` is a shorthand for `suite.focus({ only: field })`.

The V5 pattern of calling `only()` and `skip()` inside the callback still works, but the new suite-level methods are recommended for cleaner separation of concerns.

## Standard Schema Support

Vest implements the [Standard Schema](https://github.com/standard-schema/standard-schema) spec. You can now use Vest suites directly with libraries that support this standard.

```javascript
const result = await suite['~standard'].validate(data);
```

Compatible libraries normally invoke this hook for you. Continue to use `suite.run(data)` for stateful Vest execution and `suite.runStatic(data)` for independent server execution.

---

## Automated Migration Prompt

You can use the following prompt with an LLM (like ChatGPT or Claude) to help migrate your codebase from Vest 5 to Vest 6.

```markdown
I am migrating my Vest validation suites from version 5 to version 6. Please refactor the following code according to these rules:

1.  **Suite Creation**: `create` now returns a Suite Object, not a function.
    - Change `const suite = create(...)` to keep the same variable name.
    - Remove any suite name passed as the first argument to `create`.

2.  **Running Suites**:
    - Change `suite(data)` to `suite.run(data)`.
    - Change `staticSuite(...)` to `create(...)` and run it with `suite.runStatic(data)`.

3.  **Async Handling**:
    - Remove `import { promisify } from 'vest'`.
    - Remove `promisify(suite)`.
    - Change `await suite(data)` or `promisified(data)` to `await suite.run(data)`.
    - Remove `.done()` callbacks. Use `await suite.afterField('fieldName', callback)` or `suite.afterEach(callback)`.

4.  **Memoization**:
    - Change `test.memo(...)` to `memo(() => { test(...) }, deps)`.
    - Ensure `memo` is imported from 'vest/memo': `import { memo } from 'vest/memo';`.

5.  **Field-Focused Validation**:
    - If the suite callback accepts a second argument used with `only(fieldName)` inside the callback, refactor it to use `suite.only(fieldName).run(data)` or `suite.focus({ only: fieldName }).run(data)` at the call site instead.
    - Remove the extra callback parameter and the `only()` / `skip()` call from inside the callback body.
    - For group-level skipping, replace `skip(true)` inside `group()` with `suite.focus({ skipGroup: 'groupName' }).run(data)`.

6.  **General**:
    - Keep all validation logic intact.
    - Preserve comments.
```

---

# Upgrading from V4 to V5

### Migration guide

Vest 5 is mostly compatible with Vest 4, but some changes were made. In most cases, if you do not change anything, vest will keep working as it did before. However, to take advantage of the new features, you'll need to make some changes.

## Eager execution mode is now the default

In previous versions of Vest, Vest continued validating fields even after one of their tests had failed. V5 changes that to improve the runtime performance, and instead, Vest will halt further validations of a given field if it failed. This was an opt-in feature, and it can now be removed. [Read more on execution modes](./writing_your_suite/execution_modes.md).

```diff
- import {create, test, eager} from 'vest';
+ import {create, test} from 'vest';

const suite = create(() => {
- eager();

  test(/*...*/);
});
```

To bring back the previous behavior, use the `mode` function that alters the execution mode:

```diff
- import {create, test} from 'vest';
+ import {create, test, mode, Modes} from 'vest';

const suite = create(() => {
+ mode(Modes.ALL);

  test(/*...*/);
});
```

This also means that if you've used `skipWhen` to avoid running of failing fields, you can now remove it:

```diff
- import {create, test, skipWhen} from 'vest';
+ import {create, test} from 'vest';

const suite = create(() => {

- skipWhen(res => res.hasErrors('username'), () => {
    test('username', 'username already taken', () => {
      // ...
    });
- });
});
```

## All result methods are now available directly on the result object

In previous versions, you had to call `suite.get()` to access the different methods, such as `getErrors` and `isValid`. In V5, these methods are available directly on the result object returned from `suite.run()`. [Read more](./writing_your_suite/accessing_the_result.md).

```diff
- suite.get().getErrors('username');
+ result.getErrors('username');

- suite.get().isValid();
+ result.isValid();
```

## Added `hasError` and `hasWarning` methods

The result object has two new methods: hasError and hasWarning. They return a boolean value indicating whether a given field has an error or a warning. With these new methods, you can display the first error of a field. [Read more](./writing_your_suite/accessing_the_result.md).

```diff
- res.getError('username')
+ res.hasError('username')
```

## Removed skip.group and only.group

Vest 5 removes the dedicated group interface for skip and only, and instead allows you to call skip and only directly within the groups. [Read more](./writing_your_suite/including_and_excluding/skip_and_only.md).

```diff
const suite = create(() => {
- skip.group('group1', 'username');

  group('group1', () => {
+   skip('username');

    test('username', 'message', () => {
      // ...
    });
  });
});
```

```diff
const suite = create(() => {
- skip.group('group1');

  group('group1', () => {
+   skip(true);

    test('field1', 'message', () => {
      // ...
    });
  });
});
```

## Optional fields now take into account the suite params

In previous versions, optional fields only took into consideration whether the tests ran or not. In V5 optional fields also search the data object passed to the suite. If it has an object with the optional field in it, and the optional field is blank - the test will be considered valid even if it is not passing.

[Read more on optional fields](./writing_your_suite/optional_fields.md).

## Server side validations are built-in

In previous versions, as a user of Vest you had to set up your own state-reset mechanism. Vest now has a `staticSuite` export that does that for you. [Read more on Server Side Validations](./server_side_validations.md).

```diff
- import {create} from 'vest';
+ import {staticSuite} from 'vest';

- const suite = create(() => {/*...*/});
+ const suite = staticSuite(() => /*...*/});

- function ServerValidation() {
-  suite.reset();
-  suite.run();
- }
```

## First-Class-Citizen typescript support

All of Vest's methods are now typed and make use of generics to enforce correct usage throughout your suite. [Read More on TypeScript support](./typescript_support.md).

## Dropped support for \<ES2015

Vest 5 uses Javascript Proxies, which were introduced in ES2015. Therefore, Vest 5 no longer supports pre-ES2015 versions of Javascript. If you need to support older browsers, you can still use Vest 4.
