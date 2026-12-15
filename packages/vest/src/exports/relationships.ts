/**
 * Schema relationships for Vest suites: `create()` from this entry returns a
 * suite that knows which values each field depends on. It adds
 * `suite.changed()`, and in every run a field whose dependency fails its
 * schema is blocked rather than tested against an invalid value.
 */
import {
  checkRelationshipPaths,
  declaredFields,
  isLazyFactoryError,
  relationshipsWithin,
  resolveRelationships,
  type ConcreteRelationship,
  type PathCheck,
} from 'n4s/internal';
import { resolveAffected } from 'n4s/relationships';
import {
  asArray,
  CB,
  hasOwnProperty,
  isArray,
  isFunction,
  isObject,
  isPromise,
  isStringValue,
  noop,
} from 'vest-utils';

import type {
  RelationshipSuite,
  SuiteCallbackWithSchema,
} from '../suite/SuiteTypes';
import { createSuiteWith } from '../suite/createSuite';
import { isN4sRule, suiteSchemas } from '../suite/describeSuite';
import {
  keepInput,
  sameInput,
  type KeptValues,
} from '../suite/keptSchemaValues';
import { schemaFieldName } from '../suite/retainedSchemaFailures';
import type {
  RelationshipPlan,
  RunPlanner,
  SchemaRun,
  SchemaRunResult,
} from '../suite/runPlanner';
import { runSchemaWithParse } from '../suite/useCreateSuiteRunner';
import type {
  InferSchemaOutput,
  TFieldName,
  TGroupName,
  TSchema,
} from '../suiteResult/SuiteResultTypes';

// Vest consumers declare and inspect relationships through this entry, so an
// application does not need its own dependency on n4s.
export {
  describeSchema,
  EnforceSchemaError,
  resolveAffected,
} from 'n4s/relationships';
export { describeSuite } from '../suite/describeSuite';
export type { SuiteDescription } from '../suite/describeSuite';
export type { RelationshipSuite } from '../suite/SuiteTypes';
export type {
  ConcretePath,
  DependencyRefNode,
  DependencyRefTarget,
  DependencyScope,
  Description,
  EnforceSchemaErrorCode,
  Relationship,
  RelationshipEffect,
  SchemaDependenciesBuilder,
  SchemaPath,
} from 'n4s/relationships';

/**
 * Creates a suite whose runs follow its schema's declared relationships.
 * Takes the same arguments as `create` from `vest`.
 */
// @vx-allow use-use
function create<
  S extends TSchema,
  T extends (data: InferSchemaOutput<S>, ...args: any[]) => void = (
    data: InferSchemaOutput<S>,
    ...args: any[]
  ) => void,
>(
  suiteCallback: T,
  schema: S,
): RelationshipSuite<
  Extract<keyof InferSchemaOutput<S>, string>,
  TGroupName,
  T,
  S
>;
// @vx-allow use-use
function create<
  F extends TFieldName = TFieldName,
  G extends TGroupName = TGroupName,
  T extends CB = CB,
  S extends TSchema = undefined,
>(
  suiteCallback: SuiteCallbackWithSchema<S, T>,
  schema?: S,
): RelationshipSuite<F, G, T, S>;
// @vx-allow use-use
function create(suiteCallback: CB, schema?: unknown): unknown {
  checkSchemaRelationships(schema);
  const suite = createSuiteWith(suiteCallback, schema as TSchema, {
    planner: planRun,
    strict: true,
  });
  suiteSchemas.set(suite, schema);
  return suite;
}

export { create };

// Resolving the graph at create() reports an invalid declaration before any
// run. A lazy() factory that fails here may refer to a binding that is not
// initialized yet, so that failure waits for the first run.
function checkSchemaRelationships(schema: unknown): void {
  if (!isN4sRule(schema)) return;
  try {
    resolveRelationships(schema);
  } catch (error) {
    if (!isLazyFactoryError(error)) throw error;
  }
}

type Path = readonly string[];

const NO_PLAN: RelationshipPlan = {
  blocked: [],
  evaluated: focus => focus,
  kept: kept => kept,
  results: parse => parse(),
};

type Checked = {
  /** Failures without a path are the run's too (foreign schemas). */
  root?: boolean;
  blocked: string[];
  fields?: string[];
  failures: SchemaRunResult[];
  kept: RelationshipPlan['kept'];
  scopes: Path[];
};

const planRun: RunPlanner = (schema, data, modifiers) => {
  const skip = fieldList(modifiers.skip).map(normalizeName);
  const only = fieldList(modifiers.only);
  if (modifiers.changed === undefined) {
    return isN4sRule(schema)
      ? dependencyPlan(planDependencies(schema, data, focusScopes(only), skip))
      : NO_PLAN;
  }
  // only() names run as given; only changed names select their dependents.
  const changed = fieldList(modifiers.changed);
  const names = { changed, only };
  return isN4sRule(schema)
    ? changedPlan(schema, changed, skip, planChange(schema, data, names, skip))
    : changedPlan(
        schema,
        changed,
        skip,
        foreignChange(schema, data, names, skip),
      );
};

type Names = { changed: string[]; only: string[] };

/** Parses as focus asks, and adds the planned checks of dependencies. */
function dependencyPlan(
  checked: Checked & { data: RelationshipPlan['data'] },
): RelationshipPlan {
  const { failures, scopes } = checked;
  return {
    ...checked,
    evaluated: focus =>
      focus && (path => focus(path) || inScopes(scopes, path)),
    results: parse => {
      const [results, coverage] = parse();
      return [withFailures(results, failures), coverage];
    },
  };
}

/**
 * Reports the planned checks instead of a parse, and parses the whole input
 * only when no schema failure would remain: its pass establishes the output.
 */
function changedPlan(
  schema: unknown,
  changed: string[],
  skip: string[],
  checked: Checked & { data: RelationshipPlan['data']; only: string[] },
): RelationshipPlan {
  const { failures, scopes } = checked;
  // A skipped path inside a checked subtree keeps its earlier verdict.
  const replaces = (path: readonly string[] = []) =>
    (!!checked.root && !path.length) || inScopes(scopes, path);
  return {
    ...checked,
    changed,
    evaluated: () => path =>
      replaces(path) && !isSkipped((path ?? []).join('.'), skip),
    fields: declaredFields(schema),
    results: (parse, tryComplete, retainsFailures) =>
      schema
        ? completeOr(failures, retainsFailures ? null : tryComplete)
        : parse(),
  };
}

function completeOr(
  failures: SchemaRunResult[],
  tryComplete: (() => SchemaRunResult[] | null) | null,
): SchemaRun {
  const complete = failures.length || !tryComplete ? null : tryComplete();
  return complete?.every(result => result.pass)
    ? [complete, 'complete']
    : [failures, 'focused'];
}

function withFailures(
  results: SchemaRunResult[] | undefined,
  failures: SchemaRunResult[],
): SchemaRunResult[] | undefined {
  if (!results || !failures.length) return results;
  const reported = new Set(results.map(failureName));
  return [
    ...results,
    ...failures.filter(failure => !reported.has(failureName(failure))),
  ];
}

function failureName(result: SchemaRunResult): string {
  return result.pass ? '' : schemaFieldName(result.path);
}

/** A failure's path lies in one of the scopes. Root failures need scope []. */
function inScopes(
  scopes: readonly Path[],
  path: readonly string[] | undefined,
): boolean {
  const failure = path ?? [];
  return scopes.some(
    scope => scope.length <= failure.length && contains(scope, failure),
  );
}

/**
 * A run that is not changed() parses as focus asks. Each value a validated
 * field depends on is checked on its own as well: a failure is reported and
 * blocks the fields that depend on it.
 */
function planDependencies(
  schema: object,
  data: unknown,
  scopes: Path[],
  skip: string[],
): Checked & { data: RelationshipPlan['data'] } {
  const relationships = scopes.flatMap(scope =>
    relationshipsWithin(schema, scope, data),
  );
  const sources = checkSources(schema, data, relationships, skip);
  return {
    blocked: blockedBy(relationships, sources.all, skip),
    data: () =>
      parsedView(data, [
        ...(checkRelationshipPaths(
          schema,
          data,
          testedPaths(schema, scopes, skip),
        ) ?? []),
        ...sources.all,
      ]),
    failures: failuresOf(sources.reported, skip),
    fields: declaredFields(schema),
    kept: keptAfter(sources.reported, data),
    scopes: sources.reported.map(check => check.scope),
  };
}

/**
 * The fields whose tests a full or focused run may run: the focused fields,
 * or every declared top-level field for a full run (scope `[]`).
 */
function testedPaths(schema: object, scopes: Path[], skip: string[]): Path[] {
  const fields = scopes.some(scope => !scope.length)
    ? (declaredFields(schema) ?? []).map(field => [field])
    : scopes;
  return fields.filter(path => !isSkipped(path.join('.'), skip));
}

/**
 * Callback data without a complete pass: the input with each passing check's
 * parsed value in place. Sources are included even when skipped, since the
 * tests that run read them.
 */
function parsedView(
  data: unknown,
  checks: PathCheck[],
): { input: unknown; parsed: unknown } {
  return {
    input: overlay(data, data, checks),
    parsed: overlay({}, data, checks),
  };
}

/**
 * changed(): every changed path and each path that depends on one is
 * checked on its own, with the values it depends on. Nothing else is
 * validated, so verdicts outside these subtrees stay as they were.
 */
function planChange(
  schema: object,
  data: unknown,
  { changed, only }: Names,
  skip: string[],
): Checked & { data: RelationshipPlan['data']; only: string[] } {
  const names = [...changed, ...only];
  const paths = [
    ...affectedPaths(schema, changed, data),
    ...only.map(name => normalizeName(name).split('.')),
  ].filter(path => !isSkipped(path.join('.'), skip));
  const selected = checkRelationshipPaths(schema, data, paths) ?? [];
  const relationships = paths.flatMap(path =>
    relationshipsWithin(schema, path, data),
  );
  const sources = checkSources(schema, data, relationships, skip);
  const checks = [...selected, ...sources.reported];
  return {
    blocked: blockedBy(relationships, sources.all, skip),
    data: () => parsedView(data, [...selected, ...sources.all]),
    failures: failuresOf(checks, skip),
    only: unique([
      ...names.filter(name => !isSkipped(normalizeName(name), skip)),
      ...paths.map(path => path.join('.')),
    ]),
    kept: keptAfter(checks, data),
    scopes: checks.map(check => check.scope),
  };
}

function affectedPaths(
  schema: object,
  names: string[],
  data: unknown,
): string[][] {
  if (!names.length) return [];
  const paths = new Map<string, string[]>();
  const add = (path: string[]) => paths.set(JSON.stringify(path), path);
  for (const path of resolveAffected(schema, names, data))
    add(path.map(String));
  // The resolver leaves out paths the schema or input lacks: a removed
  // member or an unknown key is still checked, which clears or reports it.
  const resolved = new Set([...paths.values()].map(path => path.join('.')));
  for (const name of names.map(normalizeName)) {
    if (!resolved.has(name)) add(name.split('.'));
  }
  return [...paths.values()];
}

type SourceChecks = { all: PathCheck[]; reported: PathCheck[] };

// Sources are checked even when skipped, to know what they block, but a
// skipped source keeps its verdict.
function checkSources(
  schema: object,
  data: unknown,
  relationships: ConcreteRelationship[],
  skip: string[],
): SourceChecks {
  const sources = new Map<string, string[]>();
  for (const { source } of relationships) {
    sources.set(JSON.stringify(source), source);
  }
  const all = checkRelationshipPaths(schema, data, [...sources.values()]) ?? [];
  return {
    all,
    reported: all.filter(check => !isSkipped(check.scope.join('.'), skip)),
  };
}

function blockedBy(
  relationships: ConcreteRelationship[],
  sources: PathCheck[],
  skip: string[],
): string[] {
  const failing = sources.filter(check => !check.pass);
  const blocked = relationships
    .filter(({ source }) =>
      failing.some(check => contains(check.scope, source)),
    )
    .map(({ target }) => target.join('.'))
    .filter(target => !isSkipped(target, skip));
  return unique(blocked);
}

// A skipped path inside a checked subtree keeps its earlier verdict.
function failuresOf(checks: PathCheck[], skip: string[]): SchemaRunResult[] {
  const failures = new Map<string, SchemaRunResult>();
  for (const failure of checks.flatMap(check => check.failures)) {
    const path = (failure.path ?? []).map(String);
    const name = schemaFieldName(path);
    if (!failures.has(name) && !isSkipped(path.join('.'), skip)) {
      failures.set(name, { message: failure.message, pass: false, path });
    }
  }
  return [...failures.values()];
}

/**
 * A check of a whole top-level field refreshes its kept input, or drops it on
 * failure. A check inside a field drops the field's input: only a passing
 * parse of the whole input can establish it again. The suite parses the kept
 * inputs as a whole before it establishes an output from them.
 */
function keptAfter(checks: PathCheck[], data: unknown) {
  return (previous: KeptValues): KeptValues => {
    if (!checks.some(check => changesKept(previous, check, data)))
      return previous;
    const next: Record<string, unknown> = { ...previous };
    for (const check of checks) keep(next, check, data);
    return next;
  };
}

// Copy-on-write: a run that refreshes a field to an input equal to the one it
// kept leaves the kept inputs, and the suite's established output, as they
// were. Kept inputs are snapshots, compared by value, so a caller that
// mutates its data in place gets a fresh parse, never a stale output.
function changesKept(
  previous: KeptValues,
  check: PathCheck,
  data: unknown,
): boolean {
  const [field] = check.scope;
  if (field === undefined || !check.pass || check.scope.length > 1) return true;
  return (
    !hasOwnProperty(previous, field) ||
    !sameInput(previous[field], ownValue(data, field))
  );
}

function keep(
  kept: Record<string, unknown>,
  check: PathCheck,
  data: unknown,
): void {
  const [field] = check.scope;
  if (field === undefined) return keepRoot(kept, check, data);
  if (check.pass && check.scope.length === 1)
    kept[field] = keepInput(kept, field, ownValue(data, field));
  else delete kept[field];
}

// A check of the whole input replaces every kept input.
function keepRoot(
  kept: Record<string, unknown>,
  check: PathCheck,
  data: unknown,
): void {
  const previous = { ...kept };
  for (const key of Object.keys(kept)) delete kept[key];
  if (!check.pass || !isObject(data)) return;
  for (const key of Object.keys(data)) {
    kept[key] = keepInput(
      previous,
      key,
      (data as Record<string, unknown>)[key],
    );
  }
}

/** Parsed values to place, by path: each container is copied once. */
type Overlay = {
  has: boolean;
  value?: unknown;
  children: Map<string, Overlay>;
};

/**
 * The input with each passing check's parsed value in place. Containers
 * along a path are copied; the input is not changed.
 */
function overlay(base: unknown, input: unknown, checks: PathCheck[]): unknown {
  const root: Overlay = { children: new Map(), has: false };
  for (const check of checks) {
    if (check.pass && check.present) place(root, check.scope, check.value);
  }
  return applyOverlay(base, input, root);
}

function place(node: Overlay, path: Path, value: unknown): void {
  let current = node;
  for (const key of path) {
    const next = current.children.get(key) ?? {
      children: new Map(),
      has: false,
    };
    current.children.set(key, next);
    current = next;
  }
  // A shallower value is the parsed subtree; a deeper one refines it.
  if (!current.has) Object.assign(current, { has: true, value });
}

function applyOverlay(target: unknown, input: unknown, node: Overlay): unknown {
  const base = node.has ? node.value : target;
  if (!node.children.size) return base;
  const copy = copyContainer(isObject(base) ? base : undefined, input);
  for (const [key, child] of node.children) {
    Object.defineProperty(copy, key, {
      configurable: true,
      enumerable: true,
      value: applyOverlay(ownValue(base, key), ownValue(input, key), child),
      writable: true,
    });
  }
  return copy;
}

// Reads only the keys a check covers, so other getters stay uncalled.
function ownValue(value: unknown, key: string): unknown {
  return isObject(value) ? (value as Record<string, unknown>)[key] : undefined;
}

/**
 * A copy of the target, or a new container shaped like the input's. Own
 * properties are copied by descriptor, so getters of fields the run did not
 * check are not called.
 */
function copyContainer(
  target: object | undefined,
  input: unknown,
): Record<string, unknown> {
  const copy = (isArray(target ?? input) ? [] : {}) as Record<string, unknown>;
  for (const key of ownKeysOf(target)) copyProperty(copy, target!, key);
  return copy;
}

function ownKeysOf(target: object | undefined): PropertyKey[] {
  if (!target) return [];
  const keys = Reflect.ownKeys(target);
  return isArray(target) ? keys.filter(key => key !== 'length') : keys;
}

// Plain data properties are assigned; accessors are copied as they are, so
// a getter of a field the run did not check is never called.
function copyProperty(
  copy: Record<PropertyKey, unknown>,
  target: object,
  key: PropertyKey,
): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
  if (isPlainData(descriptor)) {
    copy[key] = descriptor.value;
  } else {
    Object.defineProperty(copy, key, { ...descriptor, configurable: true });
  }
}

function isPlainData(descriptor: PropertyDescriptor): boolean {
  return (
    'value' in descriptor &&
    !!descriptor.writable &&
    !!descriptor.enumerable &&
    !!descriptor.configurable
  );
}

/**
 * A schema that is not an n4s rule has no relationships: changed() parses it
 * whole and reports only failures inside the changed paths.
 */
function foreignChange(
  schema: unknown,
  data: unknown,
  names: Names,
  skip: string[],
): Checked & { data: RelationshipPlan['data']; only: string[] } {
  const only = [...names.changed, ...names.only].filter(
    name => !isSkipped(normalizeName(name), skip),
  );
  const scopes = only.map(name => normalizeName(name).split('.'));
  const plan = {
    blocked: [],
    data: () => ({ input: data, parsed: {} }),
    failures: [],
    kept: NO_PLAN.kept,
    only,
    root: true,
    scopes,
  };
  if (!schema) return plan;
  const results = parseSynchronously(schema, data);
  return {
    ...plan,
    // A failure without a path belongs to the whole input, so a changed run
    // reports it: no changed path can clear it otherwise.
    failures: results.filter(
      result =>
        !result.pass && (!result.path?.length || inScopes(scopes, result.path)),
    ),
    kept: previous => {
      const next = { ...previous };
      for (const [field] of scopes) delete next[field];
      return next;
    },
  };
}

const ASYNC_SCHEMA_ERROR =
  'suite.changed() does not support asynchronous schema parsing';

// changed() reads its results synchronously: a schema method that returns a
// promise, or a result whose value is one, is a setup error.
function parseSynchronously(schema: unknown, data: unknown) {
  const executable = schema as { parse?: unknown; run?: unknown };
  const results = runSchemaWithParse(
    {
      ...executable,
      parse: synchronous(schema, executable.parse),
      run: synchronous(schema, executable.run),
    },
    data,
    {},
  );
  if (results.some(result => isPromise(result.type))) asyncSchema();
  return results;
}

function synchronous(receiver: unknown, method: unknown) {
  if (!isFunction(method)) return;
  return (value: unknown) => {
    const result = method.call(receiver, value);
    if (isPromise(result)) {
      void Promise.resolve(result).catch(noop);
      asyncSchema();
    }
    return result;
  };
}

function asyncSchema(): never {
  throw new Error(ASYNC_SCHEMA_ERROR);
}

// Focused runs validate top-level fields; a full run validates them all.
function focusScopes(only: string[]): Path[] {
  if (!only.length) return [[]];
  return unique(only.map(name => normalizeName(name).split('.')[0])).map(
    field => [field],
  );
}

function contains(scope: Path, path: Path): boolean {
  return scope.every((part, i) => part === path[i]);
}

function isSkipped(name: string, skip: string[]): boolean {
  return skip.some(field => name === field || name.startsWith(`${field}.`));
}

function normalizeName(name: string): string {
  return name.replace(/\[(\d+)\]/g, '.$1');
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function fieldList(value: unknown): string[] {
  return value === undefined || value === null
    ? []
    : asArray(value).filter(
        (item): item is string => isStringValue(item) && Boolean(item),
      );
}
