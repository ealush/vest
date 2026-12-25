import { CB } from 'vest-utils';
import { StandardSchemaV1 } from 'vest-utils/standardSchemaSpec';

import { Subscribe } from '../core/VestBus/VestBus';
import { TIsolateSuite } from '../core/isolate/IsolateSuite/IsolateSuite';
import { FieldExclusion } from '../hooks/focused/focused';
import {
  SuiteResult,
  TFieldName,
  TGroupName,
  InferSchemaData,
  InferSchemaOutput,
  TSchema,
} from '../suiteResult/SuiteResultTypes';
import { SuiteSelectors } from '../suiteResult/selectors/suiteSelectors';

import { TTypedMethods } from './getTypedMethods';

export type SuiteCallbackWithSchema<
  S extends TSchema,
  T extends CB,
> = S extends undefined
  ? T
  : (data: InferSchemaOutput<S>, ...args: any[]) => void;

export type Suite<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB = CB,
  S extends TSchema = undefined,
> = SuiteMethods<F, G, T, S, false> &
  StandardSchemaV1<InferSchemaData<S>, InferSchemaOutput<S>>;

// Values a partial view does not reach into.
type OpaqueValue =
  | Date
  | RegExp
  | Map<any, any>
  | Set<any>
  | WeakMap<any, any>
  | WeakSet<any>
  | PromiseLike<any>
  | ((...args: any[]) => any)
  // Blob and File, without requiring the DOM library.
  | { readonly size: number; arrayBuffer(): PromiseLike<ArrayBuffer> };

type DeepPartialData<T> = 0 extends 1 & T
  ? T
  : T extends OpaqueValue
    ? T
    : T extends readonly unknown[]
      ? number extends T['length']
        ? DeepPartialItems<T>
        : DeepPartialMembers<T>
      : T extends object
        ? DeepPartialMembers<T>
        : T;

// A list holds the items it holds: each may be partial, none is made optional.
type DeepPartialItems<T> = { [K in keyof T]: DeepPartialData<T[K]> };
type DeepPartialMembers<T> = { [K in keyof T]?: DeepPartialData<T[K]> };

/**
 * The callback data of a `vest/relationships` suite. A run that could not
 * parse the whole input passes what it has: any value may be missing, and each
 * may be the input or the parsed output, whatever the values beside it are.
 */
export type RelationshipCallbackData<S extends TSchema> = InputOrOutput<
  InferSchemaData<S>,
  InferSchemaOutput<S>
>;

// One type when both say the same, so hovers and errors name it once.
type InputOrOutput<I, O> = 0 extends 1 & (I | O)
  ? any
  : [I] extends [O]
    ? [O] extends [I]
      ? DeepPartialData<O>
      : MixedData<I, O>
    : MixedData<I, O>;

// Containers are mixed member by member; everything else is one or the other.
type MixedData<I, O> = [Container<I | O>] extends [never]
  ? I | O
  :
      | DeepPartialData<Exclude<I, Container<I>> | Exclude<O, Container<O>>>
      | MixedContainers<Container<I>, Container<O>>;

type Container<T> = T extends OpaqueValue
  ? never
  : T extends object
    ? T
    : never;

// The members of a union can't be paired, so each stays whole.
type MixedContainers<I, O> = [
  IsSingle<I>,
  IsSingle<O>,
  IsList<I>,
  IsList<O>,
] extends [true, true, infer A, infer B]
  ? [A, B] extends [false, false]
    ? MixedMembers<I, O>
    : [A, B] extends [true, true]
      ? MixedItems<I, O>
      : DeepPartialData<I | O>
  : DeepPartialData<I | O>;

type MixedMembers<I, O> = {
  [K in keyof I | keyof O]?: InputOrOutput<Member<I, K>, Member<O, K>>;
};
type MixedItems<I, O> =
  number extends Member<I, 'length'>
    ? { [K in keyof I]: InputOrOutput<I[K], Member<O, K>> }
    : { [K in keyof I]?: InputOrOutput<I[K], Member<O, K>> };

type Member<T, K> = K extends keyof T ? T[K] : never;
type IsList<T> = T extends readonly unknown[] ? true : false;
// Neither `never` nor a union.
type IsSingle<T, All = T> = [T] extends [never]
  ? false
  : T extends unknown
    ? [All] extends [T]
      ? true
      : false
    : never;

export type RelationshipCallbackWithSchema<
  S extends TSchema,
  T extends CB,
> = S extends undefined
  ? T
  : (data: RelationshipCallbackData<S>, ...args: any[]) => void;

/** A suite from `create` in `vest/relationships`: it adds `changed()`. */
export type RelationshipSuite<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB = CB,
  S extends TSchema = undefined,
> = SuiteMethods<F, G, T, S, true> &
  StandardSchemaV1<InferSchemaData<S>, InferSchemaOutput<S>>;

export type SuiteRuntimeModifiers<
  F extends TFieldName,
  G extends TGroupName,
> = SuiteModifiers<F, G> & {
  changed?: string | readonly string[];
};

type SuiteMethods<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB,
  S extends TSchema,
  C extends boolean,
> = {
  dump: CB<TIsolateSuite>;

  get: CB<SuiteResult<F, G, S>>;
  resume: CB<void, [TIsolateSuite]>;
  reset: CB<void>;
  remove: CB<void, [fieldName: F]>;
  resetField: CB<void, [fieldName: F]>;
  run: (
    ...args: S extends undefined
      ? Parameters<T>
      : [data: InferSchemaData<S>, ...args: any[]]
  ) => SuiteResult<F, G, S>;
  runStatic: (
    ...args: S extends undefined
      ? Parameters<T>
      : [data: InferSchemaData<S>, ...args: any[]]
  ) => SuiteResult<F, G, S>;
  validate: (
    ...args: S extends undefined
      ? Parameters<T>
      : [data: InferSchemaData<S>, ...args: any[]]
  ) => SuiteResult<F, G, S>;
  subscribe: Subscribe;
} & AfterMethods<F, G, T, S, C> &
  TTypedMethods<F, G> &
  SuiteSelectors<F, G>;

export type FocusedMethods<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB,
  S extends TSchema,
  C extends boolean = false,
> = {
  afterEach: CB<FocusedMethods<F, G, T, S, C>, [callback: CB]>;
  afterField: CB<FocusedMethods<F, G, T, S, C>, [fieldName: F, callback: CB]>;
  focus: CB<FocusedMethods<F, G, T, S, C>, [config: SuiteModifiers<F, G>]>;
  only: CB<FocusedMethods<F, G, T, S, C>, [onlyField: FieldExclusion<F>]>;
  // run is included but runStatic is intentionally omitted: runStatic is stateless
  // and does not carry focus modifiers, so it is not part of the focused API surface.
  run: (
    ...args: S extends undefined
      ? Parameters<T>
      : [data: Partial<InferSchemaData<S>>, ...args: any[]]
  ) => SuiteResult<F, G, S>;
} & ChangedMember<F, G, T, S, C>;

export type AfterMethods<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB,
  S extends TSchema,
  C extends boolean = false,
> = {
  afterEach: CB<AfterMethods<F, G, T, S, C>, [callback: CB]>;
  afterField: CB<AfterMethods<F, G, T, S, C>, [fieldName: F, callback: CB]>;
  focus: CB<FocusedMethods<F, G, T, S, C>, [config: SuiteModifiers<F, G>]>;
  only: CB<FocusedMethods<F, G, T, S, C>, [onlyField: FieldExclusion<F>]>;
  run: (
    ...args: S extends undefined
      ? Parameters<T>
      : [data: InferSchemaData<S>, ...args: any[]]
  ) => SuiteResult<F, G, S>;
} & ChangedMember<F, G, T, S, C>;

type ChangedMember<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB,
  S extends TSchema,
  C extends boolean,
> = C extends true
  ? SupportsChanged<S> extends true
    ? { changed: ChangedMethod<F, G, T, S> }
    : unknown
  : unknown;

// changed() follows the relationships of an Enforce schema, so a suite with
// another kind of schema does not have it. A suite without a schema does.
type SupportsChanged<S> = 0 extends 1 & S
  ? true
  : [S] extends [EnforceSchema | undefined]
    ? true
    : false;

type EnforceSchema = {
  infer: unknown;
  parse: (...args: any[]) => unknown;
  run: (...args: any[]) => unknown;
  test: (...args: any[]) => boolean;
};

/**
 * Runs the tests of the changed fields and of the fields that depend on
 * them, and validates those paths with the values they depend on. Any name
 * is accepted: a changed name always runs, schema field or not.
 */
export type ChangedMethod<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB,
  S extends TSchema,
> = (
  fields?: ChangedFieldName<F> | readonly ChangedFieldName<F>[],
) => FocusedMethods<F, G, T, S, true>;

// The suite's field names are suggested; nested paths are accepted too.
type ChangedFieldName<F extends TFieldName> = F | (string & {});

/**
 * Modifiers that control which fields and groups are included or excluded
 * during a focused suite run. These can be provided either via
 * `suite.focus(modifiers)` or via shorthand methods:
 *   - `suite.only(field)` is a shortcut for `suite.focus({ only: field })`
 *
 * - `only` — Run only the specified field(s). All others are excluded unless
 *   explicitly included via `include()`.
 * - `skip` — Skip the specified field(s). All others run as usual.
 * - `skipGroup` — Skip all tests inside the named group(s). Tests outside the
 *   matched groups are unaffected.
 * - `onlyGroup` — Run only tests inside the named group(s). Top-level tests
 *   outside any group are also excluded.
 */
export type SuiteModifiers<
  F extends TFieldName,
  G extends TGroupName = TGroupName,
> = {
  only?: FieldExclusion<F>;
  onlyGroup?: G | G[];
  skip?: FieldExclusion<F>;
  skipGroup?: G | G[];
};
