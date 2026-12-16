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
> = C extends true ? { changed: ChangedMethod<F, G, T, S> } : unknown;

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
