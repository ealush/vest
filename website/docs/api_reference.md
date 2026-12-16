---
sidebar_position: 4
title: Api reference
description: Reference to All Vest's exported functions
keywords:
  [
    Vest,
    API,
    Reference,
    create,
    changed,
    describeSuite,
    dependsOn,
    dependencies,
    describeSchema,
    resolveAffected,
    suite.get,
    suite.remove,
    suite.reset,
    suite.resetField,
    test,
    warn,
    useWarn,
    enforce,
    enforce.extend,
    compose,
    debounce,
    only,
    skip,
    include,
    include.when,
    skipWhen,
    omitWhen,
    optional,
    group,
    each,
    mode,
    hasErrors,
    hasWarnings,
    getError,
    getWarning,
    getMessage,
    getErrors,
    getWarnings,
    hasErrorsByGroup,
    hasWarningByGroup,
    getErrorsByGroup,
    getWarningsByGroup,
    isPending,
    isTested,
    isValid,
    isValidByGroup,
    classnames,
    memo,
    SuiteSerializer,
    runStatic,
    validate,
    subscribe,
  ]
---

# API Reference

Below is a list of all the API functions exposed by Vest.

## Vest's main export API

### `create(callback, schema?)`

Creates a new validation suite. Returns a **Suite Object**.

- [Read more about `create`](./writing_your_suite/vests_suite.md)
- [Read more about Schema Validation](./writing_your_suite/schema_validation.md)

- `callback`: The validation logic.
- `schema` (Optional): An `enforce` schema definition.

### Suite Object Methods

#### `suite.run(...args)`

Runs the suite. Passes arguments to the suite callback.

- **Returns**: A `SuiteResult` object.
  - If the suite contains async tests, the result object **also implements the Promise interface**, allowing you to `await` it.
  - You can always access synchronous result data immediately (e.g., `result.hasErrors()`), even if the promise is pending.
  - If another `suite.run()` of the same suite starts while an earlier run is pending, awaiting the earlier result resolves with the newer run's result instead of waiting on work the newer run replaced. `runStatic()` runs are independent of each other.
- [Read more about `suite.run`](./writing_your_suite/vests_suite.md#running-validations)

#### `suite.runStatic(...args)`

Runs the suite in stateless mode. Useful for server-side validation.

- [Read more about Server Side Validation](./server_side_validations.md)

#### `suite.reset()`

Resets the suite state (clears all results).

- [Read more about `suite.reset`](./writing_your_suite/vests_suite.md#resetting-the-suite)

#### `suite.remove(fieldName)`

Removes a specific field from the suite result state. On a top-level schema field this also withdraws the field's schema verdict: `get().valid` is `false` until the next run validates it, as after `resetField()`.

- [Read more about `suite.remove`](./writing_your_suite/vests_suite.md#removing-a-field)

#### `suite.resetField(fieldName)`

Resets the state of a specific field (clears errors/warnings but keeps it in the result). On a top-level schema field this also withdraws the field's schema verdict: `get().valid` is `false` until the next run validates it.

- [Read more about `suite.resetField`](./writing_your_suite/vests_suite.md#resetting-a-single-field)

#### `suite.focus(config)`

Prepares a focused run with combined modifiers. Use this when you need to combine `only`, `skip`, `skipGroup`, or `onlyGroup` in a single call.

- `config`: `{ only?: string | string[], skip?: string | string[], skipGroup?: string | string[], onlyGroup?: string | string[] }`
- With an Enforce schema, the suite callback and a successful `value` get the complete parsed output when the whole input passes the schema; otherwise the output is best effort, with the focused fields parsed. See [focused runs and best-effort output](./guides/typed-schemas.md#focused-runs-and-best-effort-output). The same applies to `only()`.
- [Read more about Focused Updates](./writing_your_suite/focused_updates.md)

#### `suite.only(fieldName)`

Shorthand for `suite.focus({ only: fieldName })`. Restricts the next run to the specified field(s).

- `fieldName`: `string | string[]`
- Returns a chainable suite with `run`, `afterEach`, `afterField`, `focus` and `only`, plus `changed` on a suite created with `create` from `vest/relationships`.
- [Read more about Focused Updates](./writing_your_suite/focused_updates.md#running-only-specific-fields)

#### `suite.changed(fields)`

Available on suites created with [`create` from `vest/relationships`](#vestrelationships-exports). A dependency describes which input values a field's validation result depends on. `changed()` prepares a run that validates the named paths, their direct dependents and the values those depend on, and keeps every other result. Call `.run(data)` on the returned suite.

- `fields`: `string | readonly string[]`, as dotted paths (`rows.5.state`; `rows[5].state` also works). `changed([])` runs no user test and keeps every result; `changed(undefined)` runs as if `changed()` weren't called.
- Selection: the named paths and their direct dependents, minus `focus({ skip })` paths and their descendants. Their user tests run, and `result.run.focus.only` lists them. Names outside the schema still run their tests. `only()` names join the selection; `skip()` inside the callback wins over it.
- Each selected path is validated on its own sub-rule. A parent `.message()` decorates its failures but never widens the run. Results outside the validated subtrees are kept, including failures on containers, which are replaced when the container itself is validated.
- The values the selected paths depend on are validated too, without running their tests. A failing value is reported, and its dependents are blocked: their tests don't run, their earlier verdicts are dropped, and they are listed in `result.run.blocked`. Their own schema failures are still reported. Blocking applies to every run of the suite, including `run()`, `only()` and `focus()`.
- Callback data: the complete parsed output when the whole input passes the schema; otherwise the input with each validated path replaced by its parsed value.
- Strict `shape()` and `partial()` report a changed unknown key at any depth. A removed collection member, such as `changed('rows.2')` after removing the last row, clears that member's results and selects its dependents outside it.
- When no schema failure remains, Vest parses the whole input; `result.run.parseCoverage` is then `'complete'`. `result.valid` is true only when every top-level schema field has passed, in this run or the run that last validated it, and those inputs pass the schema together.
- A schema that isn't an Enforce rule is parsed whole, with failures filtered to the changed paths. Its parsing must be synchronous.
- [Read the relationships guide](./guides/schema-relationships.md).

#### `describeSuite(suite)`

From `vest/relationships`. Returns a suite's relationships and test coverage as versioned data (`version: 1`): `hasRun` (whether the suite has run since creation or reset), the schema's `relationships`, the `tests` (with groups) and `include().when()` declarations (`includes`, plus `dynamicIncludes` for non-field conditions) of the last run, and the relationship targets no test covers (`untested`). It runs no tests. The coverage is structural: it shows which targets have a test, not that the tests are correct. It throws for a suite that wasn't created with `create` from `vest/relationships`.

- [Read more about describing a suite](./guides/schema-relationships.md#describe-a-suite).

#### `suite.afterEach(callback)`

Registers a callback to run after each test completes (including the initial sync run and every async completion). The callback receives **no arguments**; you should access the result using `suite.get()`.

- [Read more about `suite.afterEach`](./writing_your_suite/handling_completion.md#2-using-suiteaftereachcallback)

#### `suite.afterField(fieldName, callback)`

Registers a callback to run when a specific field finishes execution. The callback receives **no arguments**; you should access the result using `suite.get()`.

- [Read more about `suite.afterField`](./writing_your_suite/handling_completion.md#3-using-suiteafterfieldfieldname-callback)

#### `suite.get()`

Returns the current result object of the suite without running it. Useful for accessing the state inside UI components or subscribers.

- [Read more about `suite.get`](./writing_your_suite/vests_suite.md#accessing-results-without-running)

#### `SuiteSerializer.serialize(result)`

Returns a minified, serialized representation of a validation result. Useful for SSR hydration.

- [Read more about SSR Hydration](./server_side_validations.md#ssr--hydration)

#### `SuiteSerializer.resume(suite, data)`

Hydrates the suite with a serialized state.

- `suite`: The suite to resume.
- `data`: The serialized state string.
- [Read more about SSR Hydration](./server_side_validations.md#ssr--hydration)

#### `suite['~standard'].validate(data)`

Implements the [Standard Schema](https://standardschema.dev/) interoperability contract. Compatible consumers invoke this hook automatically. For application code, use the primary `suite.run(data)` stateful API or `suite.runStatic(data)` stateless API.

- [Read more about Standard Schema Support](./community_resources/standard_schema.md)

### Top-Level Exports

#### `enforce.context()`

Retrieves the current validation context during a suite run. Useful within custom rules to access other fields in the data object.

- **Returns**: `{ data: Object, value: any, ... }`
- [Read more about Context Aware Rules](./enforce/creating_custom_rules.md#context-aware-rules)

#### `enforce.extend(customRules)`

Extends Vest's enforce with custom validation rules.

- **Tip**: To add TypeScript support for your custom rules, see [TypeScript Support](./typescript_support.md#custom-enforce-rules).

#### `schema.dependencies(builder)`

Declares relationships on `shape()`, `loose()`, `partial()`, `pick()` or `omit()`, and returns a new schema without changing the original. A dependency describes which input values a field's validation result depends on. Inside the synchronous builder, `$.target.dependsOn($.source)` declares one dependency; pass an array for several sources. `$` is typed against the schema, so paths autocomplete and Rename Symbol updates them. Use `$item` for array and record members. Paths are relative to the schema the builder is on, so a reusable nested schema keeps its relationships wherever it is mounted. Repeated calls add up. Declaring relationships needs no import; only suites created with `create` from `vest/relationships` follow them.

TypeScript checks literal paths against the schema's keys. References are also checked at runtime by `create()` from `vest/relationships`, `describeSchema()` and `resolveAffected()`. See [Schema Relationships](./guides/schema-relationships.md).

#### `describeSchema(schema)` and `resolveAffected(schema, changed, data)`

From `vest/relationships` or `n4s/relationships`. `describeSchema(schema)` returns the declared graph as versioned JSON (`{ version: 1, relationships }`) with `source`, `target`, and `effect: 'invalidate'` entries. A path segment is a string (a shape key or tuple position) or `{ type: 'item', binding }` for every member of an `isArrayOf` or `record` collection; a source and target sharing a path up to an item segment refer to the same member. `resolveAffected(schema, changed, data)` computes the concrete paths a change selects for the current data; `changed` is a field name or an array of names, as in `suite.changed()`. Array indexes are numbers, while shape keys and tuple positions are strings. Neither runs validation rules or parsers.

- [Read the relationships guide](./guides/schema-relationships.md#inspect-the-graph).

#### `EnforceSchemaError`

From `vest/relationships` or `n4s/relationships`. Thrown when a relationship declaration is invalid: by `create()` from `vest/relationships`, by `describeSchema()` and by `resolveAffected()`. Match on the stable `error.code` rather than the message:

| `code`                    | Meaning                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `'UNKNOWN_REFERENCE'`     | A declaration names a field that the schema doesn't have.                            |
| `'ROOT_DECLARATION'`      | `dependsOn()` was called on `$`, the root schema, instead of a field.                |
| `'RECURSIVE_DECLARATION'` | A declaration is inside a recursive `lazy()` schema.                                 |
| `'LAZY_DEPTH'`            | Graph discovery exceeded 32 nested `lazy()` expansions.                              |
| `'LAZY_FACTORY'`          | A `lazy()` factory threw or returned no schema. The original error is `error.cause`. |
| `'ASYNC_BUILDER'`         | A `dependencies()` builder is `async` or returned a promise.                         |
| `'BUILDER_FAILED'`        | A `dependencies()` builder threw. The original error is `error.cause`.               |
| `'INVALID_ARGUMENTS'`     | Wrong arguments, or `dependencies()` on a rule that doesn't support it.              |
| `'INVALID_REFERENCE'`     | A value that is not a `$` field reference, or an unsafe key such as `__proto__`.     |
| `'AMBIGUOUS_COLLECTION'`  | A field named `$item` clashes with the collection-member reference.                  |

The `EnforceSchemaErrorCode` type lists the codes.

#### `vest/relationships` exports

The opt-in entry for schema relationships. Suites created with `create` from `vest` don't follow relationships and don't bundle this code. The entry exports:

- `create(callback, schema?)`: the same arguments as `create` from `vest`. The returned suite (type `RelationshipSuite`) has `changed()` and blocks fields whose dependencies fail. It checks the schema's declarations when created.
- `describeSuite(suite)` and its `SuiteDescription` type.
- `describeSchema(schema)` and `resolveAffected(schema, changed, data)`, with the `Description` and `ConcretePath` types.
- `EnforceSchemaError` and its `EnforceSchemaErrorCode` type.
- The graph and reference types from `n4s/relationships` (`Relationship`, `RelationshipEffect`, `SchemaPath`, `DependencyScope`, `DependencyRefNode`, `DependencyRefTarget`, `SchemaDependenciesBuilder`), so applications that depend on `vest` alone don't need to import `n4s`.

Import `enforce`, `test` and the other suite APIs from `vest` as usual.

#### `memo(callback, deps, options?)`

Memoizes a block of tests.

- `callback`: The function to execute if dependencies change.
- `deps`: Array of dependencies determining if the callback executes.
- `options` (Optional): Configuration object with `cacheSize` (max cached results) and `ttl` (Time-to-Live in ms).

- [Read more about `memo`](./writing_tests/advanced_test_features/memo.md)

#### `compose(...rules)`

Combines multiple enforce rules.

- [Read more about `compose`](./enforce/composing_enforce_rules.md)

#### `test(fieldName, message, callback)`

A single validation test inside your suite.

- [Read more about `test`](./writing_tests/the_test_function.md)

#### `enforce(value)`

Asserts that a value matches your desired result.

- [Read more about `enforce`](./enforce/enforce.md)

#### `warn()`

Sets the test's severity to warning in the synchronous part of a test.

- [Read more about `warn`](./writing_tests/warn_only_tests.md)

#### `useWarn()`

Returns a setter function that marks the current test as warning severity, including async flows after an `await`.

- [Read more about `useWarn`](./writing_tests/warn_only_tests.md)

#### `only(fieldName)`

Makes Vest only run the provided field names.

- [Read more about `only`](./writing_your_suite/including_and_excluding/skip_and_only.md#only-running-specific-fields)

#### `skip(fieldName)`

Makes Vest skip the provided field names.

- [Read more about `skip`](./writing_your_suite/including_and_excluding/skip_and_only.md#skipping-fields)

#### `include(fieldName).when(condition)`

Link fields by running them together based on a criteria.

- [Read more about `include`](./writing_your_suite/including_and_excluding/include.md)

#### `skipWhen(condition, callback)`

Skips a portion of the suite when the provided condition is met.

- [Read more about `skipWhen`](./writing_your_suite/including_and_excluding/skipWhen.md)

#### `omitWhen(condition, callback)`

Omits a portion of the suite when the provided condition is met.

- [Read more about `omitWhen`](./writing_your_suite/including_and_excluding/omitWhen.md)

#### `optional(fieldName)`

Allows you to mark a field as optional.

- [Read more about `optional`](./writing_your_suite/optional_fields.md)

#### `group(groupName, callback)`

Allows grouping multiple tests with a given name.

- [Read more about `group`](./writing_tests/advanced_test_features/grouping_tests.md)

#### `each(list, callback)`

Allows iteration over an array of values to dynamically run tests.

- [Read more about `each`](./writing_tests/advanced_test_features/dynamic_tests.md)

#### `mode(mode)`

Determines whether Vest should continue running tests after a field has failed.

- [Read more about `mode`](./writing_your_suite/execution_modes.md)

## Suite Result API

After running your suite, the results object is returned. It has the following functions:

- [Read more about the Result Object](./writing_your_suite/accessing_the_result.md)

- `hasErrors(fieldName?)`: Returns true if the suite or the provided field has errors.
- `hasWarnings(fieldName?)`: Returns true if the suite or the provided field has warnings.
- `getError(fieldName?)`: Without a field, returns the first summary object (`{ fieldName, message, groupName }`). With a field, returns that field's first error message string. Returns `undefined` when none exists.
- `getWarning(fieldName?)`: Without a field, returns the first summary object. With a field, returns that field's first warning message string. Returns `undefined` when none exists.
- `getMessage(fieldName)`: Returns the field's first error or warning message string, preferring an error when both exist.
- `getErrors(fieldName?)`: Without a field, returns an object whose keys are field names and values are arrays of message strings. With a field, returns that field's array of error message strings.
- `getWarnings(fieldName?)`: Without a field, returns an object whose keys are field names and values are arrays of message strings. With a field, returns that field's array of warning message strings.
- `hasErrorsByGroup(groupName)`: Returns true if the provided group has errors.
- `hasWarningByGroup(groupName)`: Returns true if the provided group has warnings.
- `getErrorsByGroup(groupName)`: Returns an object with errors in the provided group.
- `getWarningsByGroup(groupName)`: Returns an object with warnings in the provided group.
- `isPending(fieldName?)`: Returns true if the suite has pending async tests.
- `isTested(fieldName)`: Returns true if the provided field has been tested.
- `isValid(fieldName?)`: Returns true if the suite or the provided field is valid.
- `isValidByGroup(groupName)`: Returns true if a certain group or a field in a group is valid or not.
- `value`: The parsed schema output when the suite is valid. Typed as the schema's output type. `undefined` when invalid or when no schema is used.
- `types`: When a schema is present, an object with `input` and `output` properties typed from the schema. `undefined` when no schema is used.
- `run`: Metadata about the latest run: `run.mode` (`'full' | 'focused' | 'changed'`), `run.parseCoverage` (`'complete'` when `run.data.parsed` is the complete parsed output of this input, otherwise `'partial'`), `run.changed` (the names passed to `changed()`), `run.blocked` (fields whose tests didn't run because a value they depend on failed its schema), `run.data.raw` (current run data), `run.data.parsed` (parsed data for the current run), `run.focus` (active focus modifiers, if any), and `run.time` (timestamp).
