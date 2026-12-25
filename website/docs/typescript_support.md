---
sidebar_position: 12
title: Typescript Support
description: Use Vest with the safety Typescript Provides you.
keywords: [Vest, Typescript, Typescript support]
---

import { SchemaTypedSandpack, ConfigTypedSandpack } from '@site/src/components/Sandpack/TypedSuites';

# TypeScript Support

Vest is written fully in TypeScript and provides first-class typing for suites, schemas, and custom rules. There are four ways to create a typed suite, each offering a different level of control.

## Schema-Aware Suite Creation

Passing an `n4s` schema as the second argument to `create` automatically types your suite callback, `.run()` calls, and all suite-level APIs. The schema is enforced at runtime and the suite result records the validated `input` and `output` in `result.types`.

```typescript
import { create, test, enforce } from 'vest';

const userSchema = enforce.shape({
  username: enforce.isString(),
  age: enforce.isNumber(),
  tags: enforce.isArrayOf(enforce.isString()),
});

const suite = create(data => {
  // data is typed as: { username: string; age: number; tags: string[] }
  test('username', () => {
    enforce(data.username).isNotBlank();
  });
}, userSchema);

suite.run({ username: 'alice', age: 30, tags: [] }); // ✅
// suite.run({ username: 'alice' }); // ❌ Property 'age' is missing
// suite.run({ username: 42, age: 30, tags: [] }); // ❌ Type mismatch

// Field names are inferred from schema keys
suite.remove('username'); // ✅
suite.resetField('age'); // ✅
suite.focus({ only: 'username' }); // ✅
suite.only('tags'); // ✅
suite.afterField('username', () => {}); // ✅

// suite.remove('email'); // ❌ compile-time error
// suite.focus({ only: 'email' }); // ❌ compile-time error

const result = suite.get();
result.hasErrors('username'); // ✅
// result.hasErrors('email'); // ❌ compile-time error
```

Works with `enforce.shape`, `enforce.loose`, and `enforce.partial`.

### Try it

<SchemaTypedSandpack />

## Config Generic

Use `create<SuiteConfig>` when you want to declare field and group names explicitly without a schema. This gives you full type safety over all suite APIs.

```typescript
import { create, test, enforce } from 'vest';

const suite = create<{
  fields: 'username' | 'email' | 'password';
  groups: 'auth' | 'profile';
}>(data => {
  test('username', () => {}); // ✅
  test('email', () => {}); // ✅
  // test('phone', () => {}); // ❌ compile-time error
});

// All suite-level APIs are typed
suite.remove('username'); // ✅
suite.resetField('email'); // ✅
suite.focus({ only: 'password', onlyGroup: 'auth' }); // ✅
suite.only('username'); // ✅
suite.afterField('email', () => {}); // ✅

// suite.remove('phone'); // ❌ compile-time error
// suite.focus({ onlyGroup: 'billing' }); // ❌ compile-time error

const result = suite.get();
result.getErrors('username'); // ✅
// result.getErrors('phone'); // ❌ compile-time error
```

The `SuiteConfig` type is exported from Vest for reuse:

```typescript
import type { SuiteConfig } from 'vest';
```

### Try it

<ConfigTypedSandpack />

## Escape Hatch

Use `create<null>()` when you need to opt out of field typing entirely. All APIs accept any string, which is useful for dynamic field generation or migration scenarios.

```typescript
import { create, test } from 'vest';

const suite = create<null>((data: any) => {
  test('dynamic_field', () => {});
});

// All APIs accept any string
suite.remove('anything');
suite.focus({ only: 'anything', onlyGroup: 'any_group' });
suite.only('anything');
suite.get().hasErrors('anything');
```

The escape hatch also works with a schema for runtime validation while keeping field names open:

```typescript
const suite = create<null>((data: any) => {
  test('anything', () => {});
}, schema);
```

## Untyped Fallback

When no generic is provided and no schema is passed, the suite accepts any string for field and group names. This is the default behavior and matches pre-typed Vest usage.

```typescript
import { create, test } from 'vest';

const suite = create((data: any) => {
  test('whatever', () => {});
});

suite.remove('whatever'); // any string accepted
suite.focus({ only: 'whatever' }); // any string accepted
```

## Typed Suite-Level APIs

When a suite is typed (via schema or config generic), the following APIs all enforce field and group names at compile time:

| API                                                 | Accepts                                    |
| --------------------------------------------------- | ------------------------------------------ |
| `suite.test(fieldName, ...)`                        | Field names                                |
| `suite.only(field)`                                 | Field names                                |
| `suite.skip(field)`                                 | Field names                                |
| `suite.include(field)`                              | Field names                                |
| `suite.optional(field)`                             | Field names                                |
| `suite.group(groupName, cb)`                        | Group names                                |
| `suite.remove(field)`                               | Field names                                |
| `suite.resetField(field)`                           | Field names                                |
| `suite.afterField(field, cb)`                       | Field names                                |
| `suite.focus({ only, skip, onlyGroup, skipGroup })` | Field and group names                      |
| `suite.changed(field)`                              | Field names suggested; any string accepted |
| `result.hasErrors(field)`                           | Field names                                |
| `result.getErrors(field)`                           | Field names                                |
| `result.hasWarnings(field)`                         | Field names                                |
| `result.getWarnings(field)`                         | Field names                                |
| `result.isValid(field)`                             | Field names                                |
| `result.isTested(field)`                            | Field names                                |

You can also destructure typed helpers from the suite:

```typescript
const { test, group, only, skip, include, optional } = suite;
// These inherit the suite's field/group types
```

## Suite Result Types

Use exported types to annotate variables and APIs:

- `Suite<FieldName, GroupName, Callback>` - a suite instance.
- `SuiteResult<FieldName, GroupName>` - the result returned from `run`, `runStatic`, or `get`.
- `SuiteSummary<FieldName, GroupName>` - the static snapshot of all test results.

`SuiteResult` also carries `types.input` and `types.output` when a schema is present. When the schema uses parser chains (e.g., `isNumeric().toNumber()`), the input and output types are distinct:

```typescript
const schema = enforce.shape({
  age: enforce.isNumeric().toNumber(),
  name: enforce.isString().trim(),
});

const suite = create(data => {
  test('age', () => {
    enforce(data.age).greaterThan(0);
  });
}, schema);

// suite.run() accepts the input type: { age: string | number; name: string }
const result = suite.run({ age: '25', name: '  alice  ' });

// result.value is typed as the output type: { age: number; name: string }
result.value; // { age: 25, name: 'alice' }
```

`result.value` is typed as the schema output and is only available when the suite is valid (`result.valid === true`).

## Typed Relationships

With [schema relationships](./guides/schema-relationships.md), TypeScript checks the declarations as well:

```typescript
import { enforce } from 'vest';
import { create } from 'vest/relationships';

const schema = enforce
  .shape({
    password: enforce.isString(),
    confirm: enforce.isString(),
    amount: enforce.isNumeric().toNumber(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
    // @ts-expect-error 'pasword' is not a field of the schema
    $.confirm.dependsOn($.pasword);
  });

const suite = create(() => {}, schema);
suite.changed('password'); // RelationshipSuite has changed()
```

- `$` in `.dependencies()` is typed against the schema, so paths autocomplete across nesting levels, and Rename Symbol updates them.
- The builder must be synchronous: an `async` builder is a type error.
- `create` from `vest/relationships` returns a `RelationshipSuite`, which has `changed()`. A suite from `create` in `vest` has no `changed()` in its type.
- `suite.changed(field)` suggests the suite's field names but accepts any string, because names you pass always run, including tests for fields outside the schema.
- The callback's `data` is typed as a deep partial of the schema's input or output, because a run may validate only part of the input. Guard and convert what a test reads. Suites from `vest` keep their callback type.
- To name that type, for a helper that receives `data`, import `RelationshipCallbackData` from `vest/relationships`: `RelationshipCallbackData<typeof schema>`.
- `changed()` is a type error when the suite's schema isn't an Enforce rule.
- `result.value` keeps the complete schema output type on every run, because it is set only when the suite is valid. Check `result.valid === true` before reading it.
- Explicit generics (`compose<string>(rule)`, `lazy<string>(...)`) and widened or dynamic paths erase the declarations from the type. Then only the runtime check at `create()` catches an unknown reference.

The honest callback type has two costs:

```typescript
// A converted number needs converting (or a guard) before you compare it.
enforce(data.max).greaterThan(Number(data.min));

// A list may be missing.
data.rows?.map(row => row?.name);
```

`data.min!` also satisfies the compiler. Use it only where `data.min` is a declared dependency of the field under test, so that `run()` and `changed()` block the test while it fails: `only()` and `focus()` don't block, and there `data.min` can still be missing or unparsed.

## Custom Enforce Rules

Extend `enforce` with value-first signatures so TypeScript can map them into both eager and lazy APIs.

```typescript
import { enforce } from 'vest';

const customRules = {
  isValidEmail: (value: string) => value.includes('@'),
  isWithinRange: (value: number, min: number, max: number) =>
    value >= min && value <= max,
};

enforce.extend(customRules);

declare global {
  namespace n4s {
    interface EnforceMatchers {
      isValidEmail: (value: string) => boolean;
      isWithinRange: (value: number, min: number, max: number) => boolean;
    }
  }
}

enforce('test@example.com').isValidEmail();
enforce(10).isWithinRange(5, 15);
```

[Read more about custom rule typing](./enforce/creating_custom_rules.md#typescript-support).
