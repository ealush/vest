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

## Resetting a field with pending validation

`resetField(fieldName)` cancels pending async tests for that field. Late results cannot restore its errors, including after repeated resets. The field can be validated normally on the next run.

## Field names for retained keyed tests

Keyed tests retain their verdict under their current field name after reordering, including when focus leaves the test out of the run. Reusing a key for a different field moves the retained verdict to that field. Use stable keys for the validation identity you intend to preserve.

## Custom validation rules must be functions

`enforce.extend()` now rejects non-function rules immediately. Valid custom rules continue to work as before; malformed extensions throw when registered instead of failing later during validation.

## Composed validation rules

Rules returned by `compose()` now also support `.validate()`, `.parse()`, and the Standard Schema `~standard.validate` interface, in addition to `.run()` and `.test()`.

## Validator type dependency

The `n4s` package now includes `@types/validator` as a regular dependency because its emitted TypeScript declarations import types from `validator/es/lib`. Consumers receive those types when installing `n4s`.

## Schema errors outside focused runs

Focused runs retain schema errors outside their focus. After a failing full run, `only()` on another field still reports the failing field and keeps `valid: false` until that error is cleared. Repeated parent skips preserve nested schema failures.

## Complete and consistent validation issues

Schema and user-test failures without a message, or with an empty one, are included in `result.issues` with `Validation failed`. Nested issue paths use the same segments as the Standard Schema adapter: a failure named `rows.0.name`, whether from the schema or a user test, now has the path `['rows', '0', 'name']` instead of `['rows.0.name']`. Prefer ordinary keys over field names that contain literal dots.

A failure of the input as a whole (for example, a non-object passed to an object schema) is still reported in `errors` under the `__root__` test name, but its issue now has no `path` instead of the internal `['__root__']` segment. A user test or schema key that reuses the `__root__` name is reported the same way.

## Schema-only validity

A complete passing schema can now make a suite valid even when its callback declares no user tests. A suite with no tests is invalid by default, so a focused run counts only when its schema parse of the whole input passes (this is what `only()` and `focus()` try first). When that complete parse fails, the focused fields are checked instead, and a passing focused check cannot establish validity on its own: it keeps an earlier complete pass, as focus keeps the verdicts of the tests it leaves out. A failing run drops it until the next complete pass.

## Complete parsed output from focused runs

`only()` and `focus()` runs now give the suite callback and `result.value` the complete parsed output when the whole input passes the schema, matching their types. Previously, fields outside the focus kept their input form, so a field parsed with `toNumber()` could still be a string. When a field outside the focus fails the schema, the output stays best effort, as before: focused fields parsed and the others as they were passed in. A passing focused run now parses the whole input once. For wide schemas a focused run therefore costs about as much schema work as a complete run, and when the complete parse fails the focused fields are parsed again. Reusing the parsed output of unchanged fields is tracked in [#1362](https://github.com/ealush/vest/issues/1362).

## Reserved rule names: `describe` and `dependsOn`

Rule chains now provide `dependsOn()` and `describe()` methods for schema relationships. These names are reserved on chains: a custom rule registered with `enforce.extend({ describe })` or `enforce.extend({ dependsOn })` is shadowed by the built-in method. Rename such rules before upgrading.

## Schema relationships

Import `vest/relationships` to use `suite.changed(field).run(data)`. Rules can declare direct dependencies with `.dependsOn($ => $('other'))`; the containing shape type-checks direct and nested references with literal names when `dependsOn()` is the field's outermost call (declarations inside `optional()`, `compose()` or compound rules, `$.root`, dynamic names, `record()` members and spread `Record<string, …>` shapes are checked at runtime by `create()`), so a changed run checks the named field and its dependents while keeping unrelated results. `schema.describe()` is available after importing `n4s/relationships`. Without the opt-in imports, `changed()` and `describe()` give a setup error when called. With `vest/relationships` imported, `create()` resolves the schema's relationships, so an unknown or misplaced reference throws an `EnforceSchemaError` when the suite is created. `describeSuite(suite)` from `vest/relationships` returns a suite's full invalidation graph: its schema relationships, the tests and `include().when()` declarations of its last run, and relationship targets no test covers. Changed runs currently validate each affected top-level schema field; [the relationships guide](./guides/schema-relationships.md) explains nested paths and focus behavior.

`dependsOn()` returns an independent rule, including its validation chain and message. A changed result contains only validated output fields. Changed results are typed with partial parsed output. Ordinary focused results, `suite.get()`, `run()` and `runStatic()` keep their output types; clearing changed focus returns the ordinary focused types. After a changed run, `suite.get()` returns that run's partial result under its complete type, so read `value` from the changed run's own result. Resolve schemas once their definitions and dependency callbacks are finalized.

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
