import { enforce } from 'n4s';
import {
  assign,
  asArray,
  CB,
  freezeAssign,
  hasOwnProperty,
  isArray,
  isFunction,
  isObject,
  isStringValue,
  withResolvers,
} from 'vest-utils';

import { useIsStrictSchemaSuite, useRunPlanner } from '../core/Runtime';
import { useEmit } from '../core/VestBus/VestBus';

import { SuiteContext } from '../core/context/SuiteContext';
import { IsolateReorderable, VestRuntime } from 'vestjs-runtime';
import { IsolateSuite } from '../core/isolate/IsolateSuite/IsolateSuite';
import { test } from '../core/test/test';
import { only, skip } from '../hooks/focused/focused';
import {
  SuiteResult,
  TFieldName,
  TGroupName,
  InferSchemaData,
  TSchema,
  InferSchemaOutput,
  ParseCoverage,
  RunMode,
} from '../suiteResult/SuiteResultTypes';
import { useSchemaIsolate } from '../suiteResult/schemaIsolate';
import {
  useCreateSuiteResult,
  useSetRunData,
} from '../suiteResult/suiteResult';

import {
  SuiteModifiers,
  SuiteCallbackWithSchema,
  SuiteRuntimeModifiers,
} from './SuiteTypes';
import {
  RetainedSchemaFailure,
  schemaFieldName,
  schemaFocusOf,
  useRetainedSchemaFailures,
} from './retainedSchemaFailures';
import {
  assembleKeptValue,
  isPlainObject,
  KEPT_OUTPUT,
  KEPT_VALUES,
  KeptValues,
  keptOutputOf,
  keptValuesOf,
  nextKeptValues,
} from './keptSchemaValues';
import type { RelationshipPlan, SchemaRunResult } from './runPlanner';

export type { SchemaRunResult };

// An empty changed selection runs no user test; an empty only() runs them all.
const NO_FIELD = '\0vest.changed.none';

/**
 * Pending runs per suite, keyed by (suite callback, suite state).
 *
 * Every focus/only chain of a suite shares its callback, and the state
 * object keeps separate suites apart. Neither key works alone: one callback
 * can back several suites (and every runStatic call), while a persisted
 * wrapper can reuse a state object.
 *
 * When a newer run of the same suite starts while older runs are still
 * pending, each older run's promise adopts the newer run's promise. Awaiting
 * a superseded handle therefore settles with the latest outcome instead of
 * hanging when the reconciler cancels the older run's pending tests.
 */
const pendingRuns = new WeakMap<CB, WeakMap<object, unknown>>();

function pendingRunsFor(suiteCallback: CB): WeakMap<object, unknown> {
  const existing = pendingRuns.get(suiteCallback);
  if (existing !== undefined) return existing;
  const created = new WeakMap<object, unknown>();
  pendingRuns.set(suiteCallback, created);
  return created;
}

/**
 * Registers this run as the latest pending run of its suite and hands every
 * older pending run the latest promise. Returns a cleanup that unregisters
 * this run once it settles.
 */
function chainSupersededRuns<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema,
>(
  suiteCallback: CB,
  state: object,
  latest: Promise<SuiteResult<F, G, S>>,
  ownResolve: (
    value: SuiteResult<F, G, S> | PromiseLike<SuiteResult<F, G, S>>,
  ) => void,
): () => void {
  const byState = pendingRunsFor(suiteCallback);
  const previous = byState.get(state);
  // Only the latest resolver is needed: older promises already adopt it.
  byState.set(state, ownResolve);
  if (previous !== undefined) {
    // A callback/state pair belongs to this runner's suite result type.
    (previous as (value: Promise<SuiteResult<F, G, S>>) => void)(latest);
  }
  return () => {
    if (byState.get(state) === ownResolve) {
      byState.delete(state);
    }
  };
}

/**
 * Creates the suite runner bound to a callback, modifiers and (optional) schema.
 *
 * The runner performs schema preprocessing once per run, stores the original input
 * and parsed output, and then executes the suite callback within SuiteContext.
 */
// eslint-disable-next-line max-lines-per-function
export function useCreateSuiteRunner<
  F extends TFieldName,
  G extends TGroupName,
  T extends CB = CB,
  S extends TSchema = undefined,
>(
  suiteCallback: SuiteCallbackWithSchema<S, T>,
  modifiers: SuiteRuntimeModifiers<F, G>,
  schema?: S,
) {
  const transformedModifiers = useTransformedModifiers<F, G>(modifiers);

  // eslint-disable-next-line complexity
  return function runSuite(
    ...args: S extends undefined
      ? Parameters<T>
      : [data: InferSchemaData<S>, ...args: any[]]
  ): SuiteResult<F, G, S> {
    const runTime = new Date();
    const { resolve: rawResolve, promise } =
      withResolvers<SuiteResult<F, G, S>>();
    const suiteState = VestRuntime.useXAppData();

    // Registration waits until synchronous setup succeeds: if the callback
    // throws, an older pending run must stay owned by itself rather than
    // adopt a promise that will never settle.
    let forgetPendingRun = (): void => {};
    const resolve = (
      result: SuiteResult<F, G, S> | PromiseLike<SuiteResult<F, G, S>>,
    ): void => {
      forgetPendingRun();
      rawResolve(result);
    };

    const schemaInput = args[0];
    // A vest/relationships suite plans each run; its hooks replace focus's
    // defaults below.
    const plan = useRunPlanner()?.(schema, schemaInput, transformedModifiers);
    const focus = schemaFocusOf(transformedModifiers, isN4sSchema(schema));
    // Schema failures outside this run's focus keep their previous verdict,
    // like user tests that focus leaves out. Read before the new root exists.
    const schemaFocus = plan ? plan.evaluated(focus) : focus;
    const retainedSchemaFailures = shouldRunSchema(schema)
      ? useRetainedSchemaFailures(schemaFocus)
      : [];
    const parse = () =>
      runFocusedSchema(schema, schemaInput, transformedModifiers, schemaFocus);
    const [schemaRunResult, coverage] = plan
      ? plan.results(
          parse,
          () => tryCompleteParse(schema, schemaInput),
          retainedSchemaFailures.length > 0,
        )
      : parse();
    const { state: schemaState, value: schemaValue } = useSchemaState({
      coverage,
      input: schemaInput,
      modifiers: transformedModifiers,
      plan,
      schema,
      schemaFocus,
      schemaRunResult,
    });
    // Without a passing complete parse, a planned suite gives its tests the
    // values its checks parsed.
    // Built only when used: a complete pass gives the whole parsed output.
    const planned =
      coverage === 'complete' && isPassing(schemaRunResult)
        ? undefined
        : plan?.data?.();
    const parsedData = (
      schema
        ? snapshotParsedData(
            planned ? planned.parsed : getParsedDataChunk(schemaRunResult),
          )
        : undefined
    ) as Partial<InferSchemaOutput<S>> | undefined;

    const callbackInput = planned
      ? planned.input
      : getCallbackInput(schemaRunResult, schemaInput);
    const callbackArgs = [callbackInput, ...args.slice(1)] as Parameters<T>;
    const runData = callbackInput;
    const mode = plan?.changed ? 'changed' : runMode(transformedModifiers);
    const runModifiers = plan?.only
      ? { ...transformedModifiers, only: plan.only as F[] }
      : transformedModifiers;

    const run = {
      blocked: Object.freeze([...(plan?.blocked ?? [])]),
      changed: Object.freeze([...(plan?.changed ?? [])]),
      data: { raw: runData, parsed: parsedData },
      focus: snapshotFocus(runModifiers),
      mode,
      parseCoverage: (!schema || schemaState.schemaCompletePassed
        ? 'complete'
        : 'partial') as ParseCoverage,
      time: runTime,
    };

    const suiteResult = SuiteContext.run(
      {
        blocked: plan?.blocked,
        modifiers: runModifiers,
        schema,
        suiteParams: callbackArgs,
      },
      () => {
        useEmit('SUITE_RUN_STARTED');

        const useResolver = () => {
          const result = useCreateSuiteResult<F, G, S>(schema);

          if (!result.isPending()) {
            resolve(result);
          }

          return result;
        };

        return IsolateSuite(
          useRunSuiteCallback<F, T, S, G>({
            args: callbackArgs,
            changed: !!plan?.changed,
            modifiers: runModifiers,
            reportOutsideFocus: !!plan && mode !== 'full',
            retainedSchemaFailures,
            runData: {
              output: schema ? schemaValue : callbackInput,
              run,
              schema,
            },
            schema,
            schemaRunResult,
            schemaState,
            suiteCallback,
            useResolver,
          }),
          useResolver,
        ).output;
      },
    );

    const boundResult = bindSuiteResultMethods(
      promise,
      suiteResult,
      runData,
      runTime,
    );
    forgetPendingRun = chainSupersededRuns(
      suiteCallback,
      suiteState,
      promise,
      rawResolve,
    );
    if (!suiteResult.isPending()) forgetPendingRun();
    return boundResult;
  };
}

function runMode(modifiers: {
  only?: unknown;
  skip?: unknown;
  onlyGroup: Set<unknown>;
  skipGroup: Set<unknown>;
}): RunMode {
  return buildArrayProp(modifiers.only) ||
    buildArrayProp(modifiers.skip) ||
    modifiers.onlyGroup.size ||
    modifiers.skipGroup.size
    ? 'focused'
    : 'full';
}

function usePreviousSchemaData(): Record<string, unknown> {
  return useSchemaIsolate()?.data ?? {};
}

type SchemaStateOptions = {
  coverage: 'complete' | 'focused';
  input: unknown;
  modifiers: { only?: unknown; skip?: unknown };
  plan: RelationshipPlan | undefined;
  schema: unknown;
  schemaFocus: ReturnType<typeof schemaFocusOf>;
  schemaRunResult: SchemaRunResult[] | undefined;
};

function useSchemaState(options: SchemaStateOptions): {
  state: Record<PropertyKey, unknown>;
  value?: unknown;
} {
  if (!options.schema) return { state: {} };
  const previous = usePreviousSchemaData();
  const passing = isPassing(options.schemaRunResult);
  const complete = passing && options.coverage === 'complete';
  const fields = schemaFieldsOf(options);
  const kept = keptAfterRun(previous, options, fields);
  const remaining = complete ? [] : remainingWithdrawals(previous, kept);
  const output = schemaOutputOf(options, {
    complete,
    fields,
    kept,
    passing,
    previous,
  });
  return {
    state: {
      [KEPT_OUTPUT]: keptOutput(output),
      [KEPT_VALUES]: kept,
      schemaCompletePassed: complete,
      schemaFields: fields,
      schemaPassed: !remaining.length && output.established,
      schemaValidation: true,
      schemaWithdrawn: remaining.length > 0,
      withdrawnSchemaFields: remaining,
    },
    value: useValueOf(options, output),
  };
}

/**
 * The suite's value: its established output. Without one, a strict suite has
 * none (it isn't valid); a suite from `vest` gets this run's data, as
 * released, so a focused run on a partial input is valid with a partial value.
 */
function useValueOf(
  { input, schemaRunResult }: SchemaStateOptions,
  output: { established: boolean; value?: unknown },
): unknown {
  if (output.established || useIsStrictSchemaSuite()) return output.value;
  return getCallbackInput(schemaRunResult, input);
}

/** The output an in-memory dump restores, kept only once established. */
function keptOutput(output: { established: boolean; value?: unknown }) {
  return output.established ? { value: output.value } : undefined;
}

function keptAfterRun(
  previous: object,
  options: SchemaStateOptions,
  fields: string[],
) {
  const complete = options.coverage === 'complete';
  const { plan } = options;
  const kept = nextKeptValues(
    keptValuesOf(previous),
    complete,
    keysParsedBy(complete, plan, fields, options.modifiers),
    { input: options.input, results: options.schemaRunResult },
  );
  return plan && !complete ? plan.kept(kept) : kept;
}

function keysParsedBy(
  complete: boolean,
  plan: RelationshipPlan | undefined,
  fields: string[],
  modifiers: { only?: unknown; skip?: unknown },
): string[] {
  if (complete) return fields;
  return plan?.changed ? [] : parsedKeysOf(fields, modifiers);
}

/**
 * The suite's validated output: the whole input's parse when it passed, or a
 * complete parse of the input each field had when it last passed. Focus keeps
 * those inputs as it keeps the fields' verdicts. Field passes alone never
 * establish the output: the kept inputs must pass as a whole, so rules over
 * the whole object hold. Not established while a field has none. A schema
 * whose output is undefined still establishes it.
 */
function schemaOutputOf(
  { input, schema, schemaRunResult }: SchemaStateOptions,
  run: {
    complete: boolean;
    fields: string[];
    kept: KeptValues;
    passing: boolean;
    previous: Record<PropertyKey, unknown>;
  },
): { established: boolean; value?: unknown } {
  if (run.complete) {
    return {
      established: true,
      value: getCallbackInput(schemaRunResult, input),
    };
  }
  if (!run.passing) return { established: false };
  return keptOutputFor(schema, run);
}

/**
 * The output of the kept inputs. Unchanged kept inputs keep the output they
 * established; others are parsed as a whole.
 */
function keptOutputFor(
  schema: unknown,
  run: { fields: string[]; kept: KeptValues; previous: object },
): { established: boolean; value?: unknown } {
  const established = keptOutputOf(run.previous);
  if (established && run.kept === keptValuesOf(run.previous)) {
    return { established: true, value: established.value };
  }
  const assembled = assembleKeptValue(run.kept, run.fields);
  if (assembled === undefined) return { established: false };
  const results = tryCompleteParse(schema, assembled);
  return isPassing(results)
    ? { established: true, value: getCallbackInput(results, assembled) }
    : { established: false };
}

/** The top-level fields a focused parse covers: picked, minus skipped. */
function parsedKeysOf(
  fields: readonly string[],
  modifiers: { only?: unknown; skip?: unknown },
): string[] {
  const only = buildArrayProp(modifiers.only);
  const skip = new Set(buildArrayProp(modifiers.skip) ?? []);
  return fields.filter(
    field => (!only || only.includes(field)) && !skip.has(field),
  );
}

function runFocusedSchema(
  schema: unknown,
  data: unknown,
  modifiers: { only?: unknown; skip?: unknown },
  schemaFocus: ReturnType<typeof schemaFocusOf>,
): [SchemaRunResult[] | undefined, 'complete' | 'focused'] {
  if (!shouldRunSchema(schema)) return [undefined, 'complete'];
  if (schemaFocus === null) {
    return [runSchemaWithParse(schema, data, modifiers), 'complete'];
  }
  const complete = tryCompleteParse(schema, data);
  if (isPassing(complete)) return [complete, 'complete'];
  return [runSchemaWithParse(schema, data, modifiers), 'focused'];
}

export function tryCompleteParse(
  schema: unknown,
  data: unknown,
): SchemaRunResult[] | null {
  try {
    return tryParseSchema(schema, data);
  } catch {
    return null;
  }
}

function isPassing(
  results: SchemaRunResult[] | null | undefined,
): results is SchemaRunResult[] {
  return !!results?.every(result => result.pass);
}

// A withdrawn field is back once a run validates it and keeps its value.
function remainingWithdrawals(
  previous: Record<string, unknown>,
  kept: object,
): string[] {
  const withdrawn = (previous.withdrawnSchemaFields as string[]) ?? [];
  return withdrawn.filter(field => !hasOwnProperty(kept, field));
}

/**
 * Top-level declared keys, falling back to the input's keys for opaque
 * schemas of plain objects. Other roots (arrays, scalars) have no fields, so
 * their output is never assembled from kept values: only a passing complete
 * parse establishes it.
 */
function schemaFieldsOf({ input, plan, schema }: SchemaStateOptions): string[] {
  if (plan?.fields) return plan.fields;
  const { __schema } = schema as { __schema?: unknown };
  if (isObject(__schema)) return Object.keys(__schema);
  return plainObjectKeys(input);
}

function plainObjectKeys(value: unknown): string[] {
  return isObject(value) && !Array.isArray(value) ? Object.keys(value) : [];
}

/**
 * Resolves the partial parsed data chunk from the schema run payload.
 */
function getParsedDataChunk(
  schemaRunResult: SchemaRunResult[] | undefined,
): unknown {
  if (!schemaRunResult || schemaRunResult.some(result => !result.pass)) {
    return {};
  }

  return parsedOutput(schemaRunResult, {});
}

// A parse may pass with null or undefined; only a missing result falls back.
function parsedOutput(results: SchemaRunResult[], fallback: unknown): unknown {
  const [first] = results;
  return first && hasOwnProperty(first, 'type') ? first.type : fallback;
}

/**
 * Creates a defensive snapshot of the parsed data to prevent mutations
 * in the suite callback from affecting the result object.
 */
function snapshotParsedData(data: unknown): unknown {
  if (isArray(data)) {
    return Object.freeze([...(data as unknown[])]);
  }
  if (isPlainObject(data)) {
    return freezeAssign({}, data as object);
  }
  return data;
}

/**
 * Resolves the value that should be passed into the suite callback.
 */
function getCallbackInput(
  schemaRunResult: SchemaRunResult[] | undefined,
  fallback: unknown,
): unknown {
  if (!schemaRunResult || schemaRunResult.some(result => !result.pass)) {
    return fallback;
  }

  return parsedOutput(schemaRunResult, fallback);
}

/**
 * Wraps suite callback execution and schema failure emission into an isolate callback.
 */
function useRunSuiteCallback<
  F extends TFieldName,
  T extends CB = CB,
  S extends TSchema = undefined,
  G extends TGroupName = TGroupName,
  D = unknown,
>(params: {
  args: any[];
  changed: boolean;
  modifiers: ReturnType<typeof useTransformedModifiers<F, G>>;
  reportOutsideFocus: boolean;
  retainedSchemaFailures: RetainedSchemaFailure[];
  runData: Parameters<typeof useSetRunData>[0];
  schema: S | undefined;
  schemaRunResult?: SchemaRunResult[];
  schemaState: Record<PropertyKey, unknown>;
  suiteCallback: SuiteCallbackWithSchema<S, T>;
  useResolver: () => SuiteResult<F, G, S, D>;
}) {
  const {
    args,
    changed,
    modifiers,
    reportOutsideFocus,
    retainedSchemaFailures,
    runData,
    schema,
    schemaRunResult,
    schemaState,
    suiteCallback,
    useResolver,
  } = params;

  return () => {
    // Focused modifiers are applied before user callback so every test in this run
    // observes the same focus context.
    const changedFocus = only(
      changed && !asArray(modifiers.only).length ? NO_FIELD : modifiers.only,
    );
    skip(modifiers.skip);
    if (changed) {
      // The changed selection is a default: only()/skip() in the callback win.
      SuiteContext.run({ changedFocus }, () => (suiteCallback as CB)(...args));
    } else {
      (suiteCallback as CB)(...args);
    }

    IsolateReorderable(
      runSchemaValidation(
        schema,
        schemaRunResult,
        retainedSchemaFailures,
        reportOutsideFocus,
      ),
      undefined,
      {
        ...schemaState,
        tests: [],
      },
    );

    useSetRunData(runData);
    useEmit('SUITE_CALLBACK_RUN_FINISHED');
    return useResolver();
  };
}

/**
 * Normalizes user-provided modifiers into deterministic sets for O(1) membership checks.
 */
function useTransformedModifiers<F extends TFieldName, G extends TGroupName>(
  modifiers: SuiteRuntimeModifiers<F, G>,
) {
  return {
    ...modifiers,
    onlyGroup: new Set(modifiers.onlyGroup ? asArray(modifiers.onlyGroup) : []),
    skipGroup: new Set(modifiers.skipGroup ? asArray(modifiers.skipGroup) : []),
  };
}

/**
 * Normalizes internal focus Sets back into the external Array representation
 * and freezes the structure explicitly for immutability in the results.
 */
function snapshotFocus<F extends TFieldName, G extends TGroupName>(
  modifiers: ReturnType<typeof useTransformedModifiers<F, G>>,
): SuiteModifiers<F, G> {
  return freezeAssign<SuiteModifiers<F, G>>(
    {},
    snapshotField(modifiers, 'only'),
    snapshotField(modifiers, 'skip'),
    snapshotGroup(modifiers, 'onlyGroup'),
    snapshotGroup(modifiers, 'skipGroup'),
  );
}

function snapshotField<F extends TFieldName, G extends TGroupName>(
  modifiers: ReturnType<typeof useTransformedModifiers<F, G>>,
  key: 'only' | 'skip',
): Partial<SuiteModifiers<F, G>> {
  const original = modifiers[key];

  if (!original) {
    return {};
  }
  const value = asArray(original);
  return value.length > 0 ? { [key]: Object.freeze([...value]) } : {};
}

function snapshotGroup<F extends TFieldName, G extends TGroupName>(
  modifiers: ReturnType<typeof useTransformedModifiers<F, G>>,
  key: 'onlyGroup' | 'skipGroup',
): Partial<SuiteModifiers<F, G>> {
  const value = modifiers[key];
  return value.size > 0 ? { [key]: Object.freeze([...value]) } : {};
}

/**
 * Emits schema failures into vest test tree.
 */
function runSchemaValidation<S extends TSchema = undefined>(
  schema: S | undefined,
  schemaRunResult?: SchemaRunResult[],
  retainedSchemaFailures: RetainedSchemaFailure[] = [],
  reportOutsideFocus = false,
) {
  // eslint-disable-next-line complexity
  return () => {
    if (!shouldRunSchema(schema) || !schemaRunResult) {
      return;
    }

    // A planned run reports failures of values outside its test focus (the
    // values its fields depend on) without running their user tests. Every
    // failure of the run is named, so focus leaves none of them out.
    const reported = reportOutsideFocus
      ? schemaRunResult.flatMap(result =>
          result.pass ? [] : [schemaFieldName(result.path)],
        )
      : [];
    if (reported.length) only(reported);

    for (let i = 0; i < schemaRunResult.length; i++) {
      const error = schemaRunResult[i];
      if (error.pass) {
        continue;
      }

      emitSchemaFailure(error, JSON.stringify([error.path, i]));
    }

    // Retained tests keep both identity and source path, including when
    // focus causes the reconciler to create a replacement test.
    for (const failure of retainedSchemaFailures) {
      emitSchemaFailure(failure, failure.key);
    }
  };
}

function emitSchemaFailure(
  { path, message }: { path?: readonly string[]; message?: string },
  key: string,
) {
  // Blocking skips user tests only: a schema failure is the reason a
  // dependent is blocked, so it stays visible even on a blocked field.
  const schemaTest = SuiteContext.run({ blocked: undefined }, () =>
    test(schemaFieldName(path), message, () => false, key),
  );
  (schemaTest.data as { schemaPath?: readonly string[] }).schemaPath = path;
}

/**
 * Attempts to parse the schema. Returns null if parse fails gracefully,
 * so the caller can fall back to schema.run.
 */
function tryParseSchema(
  executableSchema: any,
  data: unknown,
): SchemaRunResult[] | null {
  if (!isFunction(executableSchema.parse)) return null;

  try {
    const parsedValue = executableSchema.parse(data);

    return shouldRunAfterParse(executableSchema)
      ? normalizeSchemaRunResult(executableSchema.run(parsedValue), parsedValue)
      : [{ pass: true, type: parsedValue }];
  } catch (error) {
    if (!isExpectedSchemaParseError(error)) throw error;
    return parseFailure(executableSchema, data, error);
  }
}

/**
 * Runs schema parsing/validation in a safe order:
 * 1) try parse
 * 2) if parse succeeds, treat it as the authoritative validation output
 * 3) on expected parse validation failures, fallback to run(raw)
 */
export function runSchemaWithParse(
  schema: any,
  data: unknown,
  modifiers: { only?: unknown; skip?: unknown },
): SchemaRunResult[] {
  const executableSchema = applySchemaFocus(schema, modifiers);

  const parseResult = tryParseSchema(executableSchema, data);
  if (parseResult) {
    return parseResult;
  }

  if (isFunction(executableSchema.run)) {
    return normalizeSchemaRunResult(executableSchema.run(data), data);
  }

  return schemaFailure(data);
}

function parseFailure(schema: any, data: unknown, error: unknown) {
  return isFunction(schema.run) ? null : schemaFailure(data, error);
}

function schemaFailure(data: unknown, error?: unknown): SchemaRunResult[] {
  const candidate = isObject(error)
    ? (error as { message?: unknown }).message
    : undefined;
  const message =
    isStringValue(candidate) && candidate ? candidate : 'Validation failed';
  return [{ pass: false, message, type: data }];
}

const N4S_VENDOR = 'n4s';

function isN4sSchema(schema: any): boolean {
  return schema?.['~standard']?.vendor === N4S_VENDOR && !!schema?.__schema;
}

function applySchemaFocus(
  schema: any,
  modifiers: { only?: unknown; skip?: unknown },
): any {
  if (!isN4sSchema(schema)) {
    return schema;
  }

  const only = buildArrayProp(modifiers.only);
  const skip = buildArrayProp(modifiers.skip);

  return buildFocusedSchemaInstance(schema, only, skip);
}

function buildArrayProp(prop: unknown): string[] | null {
  if (!prop) return null;
  const arr = asArray(prop) as string[];
  return arr.length > 0 ? arr : null;
}

function buildIntersectedSchemaInstance(
  schema: any,
  only: string[],
  skip: string[],
): any {
  const skipSet = new Set(skip);
  return enforce.pick(
    schema.__schema,
    only.filter(f => !skipSet.has(f)),
  );
}

function buildFocusedSchemaInstance(
  schema: any,
  only: string[] | null,
  skip: string[] | null,
): any {
  if (only) {
    return skip
      ? buildIntersectedSchemaInstance(schema, only, skip)
      : enforce.pick(schema.__schema, only);
  }

  return skip ? enforce.omit(schema.__schema, skip) : schema;
}

/**
 * Converts unknown schema.run return value into a stable internal representation.
 */
function normalizeSchemaRunResult(
  candidate: unknown,
  fallbackType: unknown,
): SchemaRunResult[] {
  if (isArray(candidate)) {
    return candidate.map(entry =>
      normalizeSingleSchemaRunResult(entry, fallbackType),
    );
  }

  return [normalizeSingleSchemaRunResult(candidate, fallbackType)];
}

/**
 * Converts a single unknown run payload into a safe result shape.
 */
function normalizeSingleSchemaRunResult(
  candidate: unknown,
  fallbackType: unknown,
): SchemaRunResult {
  if (!isSchemaRunResult(candidate)) {
    return {
      pass: false,
      type: fallbackType,
    };
  }

  return {
    message: candidate.message,
    pass: candidate.pass,
    path: candidate.path,
    type: candidate.type ?? fallbackType,
  };
}

/**
 * Runtime type guard for schema run payloads.
 */
function isSchemaRunResult(candidate: unknown): candidate is SchemaRunResult {
  if (!isObject(candidate)) {
    return false;
  }

  const value = candidate as Partial<SchemaRunResult>;

  const hasPass = typeof value.pass === 'boolean';
  const hasPath =
    value.path === undefined ||
    (isArray(value.path) && value.path.every(item => typeof item === 'string'));

  return hasPass && hasPath;
}

/**
 * Detects parse errors that represent expected validation failures.
 */
function isExpectedSchemaParseError(error: unknown): boolean {
  if (error instanceof TypeError) {
    return true;
  }

  if (!isObject(error)) {
    return false;
  }

  const typedError = error as { isValidation?: unknown; name?: unknown };
  return typedError.isValidation === true || typedError.name === 'TypeError';
}

/**
 * Determines whether schema.run should execute after a successful parse call.
 *
 * For n4s StandardSchema-backed rules, parse already performs full validation.
 * Re-running run(parsed) can break coercion chains where post-parse types differ
 * from pre-parse input expectations.
 */
function shouldRunAfterParse(schema: any): boolean {
  if (!isFunction(schema.run)) {
    return false;
  }

  return schema?.['~standard']?.vendor !== N4S_VENDOR;
}

function shouldRunSchema(schema: unknown): boolean {
  return !!schema;
}

function bindSuiteResultMethods<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema,
>(
  promise: Promise<SuiteResult<F, G, S>>,
  suiteResult: SuiteResult<F, G, S>,
  runData: unknown,
  runTime: Date,
): SuiteResult<F, G, S> {
  const result = assign(promise, suiteResult);

  Object.defineProperty(result, 'run', {
    configurable: true,
    enumerable: false,
    value: Object.freeze({
      ...suiteResult.run,
      data: Object.freeze({
        raw: runData,
        parsed: suiteResult.run.data.parsed,
      }),
      focus: suiteResult.run.focus,
      time: runTime,
    }),
    writable: true,
  });

  return result;
}
