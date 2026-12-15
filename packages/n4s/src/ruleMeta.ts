import { type DynamicValue, isFunction, type Stringable } from 'vest-utils';

import type { RuleInstance } from './utils/RuleInstance';

/**
 * A structural, JSON-serializable location in a schema.
 *
 * - A string is a property key: a shape key or a tuple position (`'0'`).
 * - An item segment stands for every member of a collection. `binding` names
 *   the collection kind: `array` members (`isArrayOf`, `list`) have numeric
 *   indexes, `record` members have string keys.
 *
 * Item identity is positional: when a source and a target share the same
 * path up to and including an item segment, they refer to the same member.
 * `['rows', item, 'country'] → ['rows', item, 'state']` relates each row's
 * country to the state of that same row.
 */
export type SchemaPath = readonly (
  | string
  | { readonly type: 'item'; readonly binding: 'array' | 'record' }
)[];

/**
 * What a relationship does to its target. `invalidate` (the target's current
 * validation result may be stale) is the only effect today; other effects can
 * join the same graph later.
 */
export type RelationshipEffect = 'invalidate';

/**
 * A directed edge of the relationship graph: when the value at `source`
 * changes, `effect` applies to the validation result at `target`.
 */
export type Relationship = {
  readonly source: SchemaPath;
  readonly target: SchemaPath;
  readonly effect: RelationshipEffect;
};

/** The versioned relationship graph of a schema, as returned by `describeSchema()`. */
export type Description = {
  readonly version: 1;
  readonly relationships: readonly Relationship[];
};

type IsAny<T> = 0 extends 1 & T ? true : false;

/** A custom failure message, or a function that builds one. */
export type RuleMessageValue = DynamicValue<
  Stringable,
  [value: any, originalMessage?: Stringable]
>;

/**
 * `.message()` on a schema rule. The result is the same rule type, so a
 * typed `.dependencies()` stays available after it.
 */
export interface SchemaRuleMessage {
  message(msg: RuleMessageValue): this;
}

/**
 * `.message()` on `lazy()` and compound rules. Like the untyped legacy
 * method, the result accepts any input, but it keeps its output type.
 */
export type LooseRuleMessage<T> = {
  message(msg: RuleMessageValue): RuleInstance<T, [any]> & LooseRuleMessage<T>;
};

/**
 * Built-in objects are values, not schema containers: their methods and
 * internal properties are not fields a relationship can reference.
 */
type OpaqueObject =
  | Date
  | RegExp
  | Map<any, any>
  | Set<any>
  | WeakMap<any, any>
  | WeakSet<any>
  | PromiseLike<any>
  | ((...args: any[]) => any);

// Keys declared by name, without index signatures. `loose()` data is its
// declared fields plus a string index signature; a `record()` has only the
// index signature.
type KnownKey<K> = string extends K
  ? never
  : number extends K
    ? never
    : symbol extends K
      ? never
      : K;

type KnownKeys<D> = keyof { [K in keyof D as KnownKey<K>]: 0 };

/** Index-signature-only objects: `record()` data. */
type IsRecord<D> = D extends readonly unknown[] | OpaqueObject
  ? false
  : D extends object
    ? string extends keyof D
      ? [KnownKeys<D>] extends [never]
        ? true
        : false
      : false
    : false;

type StringKey<K> = K extends readonly (infer U)[] ? U & string : K & string;

type IsUnion<T, U = T> = T extends unknown
  ? [U] extends [T]
    ? false
    : true
  : false;

// One literal key, not a union of keys and not a wide string.
type IsOneKey<K> = [K] extends [string]
  ? string extends K
    ? false
    : true extends IsUnion<K>
      ? false
      : true
  : false;

// Whether the key list says exactly which keys it holds: one literal key, or
// one tuple of them. `'a' | 'b'` or `('a' | 'b')[]` hold only some at run time.
type IsExactKeys<K> =
  true extends IsUnion<K>
    ? false
    : K extends readonly unknown[]
      ? number extends K['length']
        ? false
        : false extends { [I in keyof K]: IsOneKey<K[I]> }[number]
          ? false
          : true
      : IsOneKey<K>;

/**
 * The keys a `.dependencies()` builder on `pick()` or `omit()` can name. It
 * narrows the builder only: the rule's own types keep every key, and so does
 * a builder whose key list is not known exactly.
 */
export type PickedSchema<S, K> =
  IsExactKeys<K> extends true ? Pick<S, Extract<keyof S, StringKey<K>>> : S;

export type OmittedSchema<S, K> =
  IsExactKeys<K> extends true ? Omit<S, Extract<keyof S, StringKey<K>>> : S;

// Objects a reference can step into: no primitives, no built-in objects.
type ObjectMembers<T> = T extends OpaqueObject
  ? never
  : T extends object
    ? T
    : never;

// The members of the collections in T: list items and record values.
// Tuples are not collections; their positions are fields.
type ItemOf<T> = T extends readonly unknown[]
  ? number extends T['length']
    ? T[number]
    : never
  : true extends IsRecord<T>
    ? T[string & keyof T]
    : never;

// The members of T with named fields: shapes, loose objects and tuples.
type FieldOwners<T> = T extends readonly unknown[]
  ? number extends T['length']
    ? never
    : T
  : true extends IsRecord<T>
    ? never
    : T;

type FieldKeys<T> = T extends readonly unknown[]
  ? Exclude<keyof T, keyof unknown[]> & string
  : `${Extract<KnownKeys<T>, string | number>}`;

type FieldValue<T, K extends string> = T extends unknown
  ? K extends keyof T
    ? T[K]
    : K extends `${infer N extends number}`
      ? N extends keyof T
        ? T[N]
        : never
      : never
  : never;

type DependencyRefChildren<T> =
  IsAny<T> extends true ? unknown : RefChildren<ObjectMembers<T>>;

// Collections expose `$item`, combining the members of every collection in a
// union (`anyOf(isArrayOf(row), record(row))`); named fields are exposed
// alongside it.
type RefChildren<M> = [M] extends [never]
  ? unknown
  : ItemChildren<ItemOf<M>> & FieldChildren<FieldOwners<M>>;

type ItemChildren<I> = [I] extends [never]
  ? unknown
  : { readonly $item: DependencyRefNode<I> };

type FieldChildren<F> = [F] extends [never]
  ? unknown
  : true extends IsUnion<F>
    ? {
        readonly [K in FieldKeys<F>]: DependencyRefNode<FieldValue<F, K>>;
      }
    : F extends readonly unknown[]
      ? {
          readonly [K in Exclude<keyof F, keyof unknown[]> &
            string]: DependencyRefNode<F[K]>;
        }
      : {
          // Homomorphic, so each reference links to its declaration for
          // Rename Symbol and Go to Definition.
          readonly [K in keyof F as KnownKey<K>]-?: DependencyRefNode<F[K]>;
        };

/**
 * Branded base type accepted by `$.field.dependsOn(...)` so arbitrary strings
 * or plain objects are rejected at compile time. The phantom key
 * follows Standard Schema's '~standard': unlike an unexported unique symbol,
 * a string key can be named in emitted declarations, so exported schemas
 * compile with `declaration: true`.
 */
export type DependencyRefTarget = {
  readonly '~n4s.target': true;
};

/**
 * A typed reference node inside `schema.dependencies($ => ...)`.
 * Call `.dependsOn(source)` or `.dependsOn([source1, source2])` to declare
 * that this field's validation result may be stale when the referenced
 * field(s) change.
 */
export type DependencyRefNode<T = unknown> = DependencyRefTarget & {
  dependsOn: (
    sources: DependencyRefTarget | readonly DependencyRefTarget[],
  ) => void;
} & DependencyRefChildren<NonNullable<T>>;

/**
 * Root scope passed to `schema.dependencies($ => ...)`. Exposes the schema's
 * fields with full autocomplete and IDE rename-symbol support; array and
 * record collections expose `$item` for same-item scoped relationships.
 */
export type DependencyScope<T> = DependencyRefChildren<NonNullable<T>>;

export type SchemaDependenciesBuilder<T = any> = (
  scope: DependencyScope<T>,
) => unknown;

/**
 * Schema-level dependency builder attached to `shape`, `loose`, `partial`,
 * `pick` and `omit`. Paths are relative to the schema it is called on, with
 * full IDE autocomplete, compile-time checking and rename-symbol support.
 */
export interface SchemaDependenciesMethod<T> {
  /**
   * Only for a custom rule named `dependencies`, registered with
   * `enforce.extend()`, which takes the builder's place. Without one, a call
   * with no builder fails when the schema's relationships are read.
   */
  dependencies(): any;
  dependencies<R>(
    builder: (scope: DependencyScope<T>) => R & SynchronousBuilderResult<R>,
  ): this;
}

/**
 * The graph is read when the builder returns, so an async builder would
 * declare nothing. Rejected at compile time here and at runtime by the graph.
 */
type SynchronousBuilderResult<R> =
  IsAny<R> extends true
    ? unknown
    : [Extract<R, PromiseLike<unknown>>] extends [never]
      ? unknown
      : 'dependencies() builders must be synchronous';

export type RuleMeta = {
  kind?: string;
  children?: unknown;
  /** The `.dependencies($ => ...)` builders declared on the rule. */
  declarations: readonly unknown[];
  /** The rule's `.message()`, so a field can be checked on its own. */
  message?: unknown;
};

// Stored on the rule itself, under a registry symbol, so every copy of n4s
// in a process (ESM and CJS builds, duplicated installs) reads the same
// metadata. Non-enumerable, so Object.assign() and spreading never copy it.
const META = Symbol.for('n4s.ruleMeta');
// Fallback for rules frozen before n4s could write their latest metadata.
// It takes precedence over the rule's own copy, which a rule frozen after
// its first write still carries but can no longer update.
const frozenRules = new WeakMap<object, RuleMeta>();
// What a rule n4s never registered reads as. Never written to.
const EMPTY_META: RuleMeta = Object.freeze({
  declarations: Object.freeze([]),
});

/** Reads a rule's metadata. Reading never attaches anything to the rule. */
export function meta(rule: object): RuleMeta {
  return storedMeta(rule) ?? EMPTY_META;
}

function storedMeta(rule: object): RuleMeta | undefined {
  const frozen = frozenRules.get(rule);
  if (frozen) return frozen;
  const descriptor = Object.getOwnPropertyDescriptor(rule, META);
  return descriptor ? (descriptor.value as RuleMeta) : undefined;
}

function writeMeta(rule: object, value: RuleMeta): void {
  if (!Object.isExtensible(rule)) {
    frozenRules.set(rule, value);
    return;
  }
  Object.defineProperty(rule, META, {
    configurable: true,
    enumerable: false,
    value,
    writable: false,
  });
}

/** Records a rule's `.message()`. Messages decorate; they change no scope. */
export function setRuleMessage(rule: object, message: unknown): void {
  writeMeta(rule, { ...meta(rule), message });
}

export function registerRule(
  rule: object,
  kind: string,
  children: unknown,
): void {
  writeMeta(rule, { ...meta(rule), kind, children });
}

/**
 * Returns a rule that behaves like `base` and adds one `.dependencies($ =>
 * ...)` builder. `base` is left untouched, so a schema constant reused in
 * several places does not carry one mount's dependencies into the others.
 * Extra arguments are kept, not dropped, so the relationship graph rejects
 * them with the other declaration errors without adding that code to every
 * rule.
 */
export function deriveRule<T extends object>(
  base: T,
  builder: unknown,
  extra: unknown[],
  derived: T = copyRule(base),
): T {
  const baseMeta = meta(base);
  Object.assign(derived, base);
  writeMeta(derived, {
    ...baseMeta,
    declarations: [
      ...baseMeta.declarations,
      extra.length ? new DeclarationArguments([builder, ...extra]) : builder,
    ],
  });
  return derived;
}

function copyRule<T extends object>(base: T): T {
  return (
    isFunction(base)
      ? (...args: unknown[]) => Reflect.apply(base, undefined, args)
      : {}
  ) as T;
}

/** Arguments a `dependencies()` call received past its builder. */
export class DeclarationArguments {
  constructor(readonly args: readonly unknown[]) {}
}
