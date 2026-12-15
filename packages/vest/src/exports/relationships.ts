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
  resolveNamed,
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
  isStringValue,
} from 'vest-utils';

import type {
  RelationshipCallbackData,
  RelationshipCallbackWithSchema,
  RelationshipSuite,
} from '../suite/SuiteTypes';
import { createSuiteWith } from '../suite/createSuite';
import { fieldSpellings, normalizeFieldName } from '../suite/fieldName';
import {
  isUnreported,
  keepInput,
  sameInput,
  sameLength,
  setOwn,
  settleKeptValues,
  type KeptValues,
} from '../suite/keptSchemaValues';
import { schemaFieldName } from '../suite/retainedSchemaFailures';
import type {
  EarlierRuns,
  RelationshipPlan,
  RetainedFailure,
  RunPlanner,
  SchemaRun,
  SchemaRunResult,
} from '../suite/runPlanner';
import type {
  InferSchemaOutput,
  RunMode,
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
export type {
  RelationshipCallbackData,
  RelationshipSuite,
} from '../suite/SuiteTypes';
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
  T extends (data: RelationshipCallbackData<S>, ...args: any[]) => void = (
    data: RelationshipCallbackData<S>,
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
  suiteCallback: RelationshipCallbackWithSchema<S, T>,
  schema?: S,
): RelationshipSuite<F, G, T, S>;
// @vx-allow use-use
function create(suiteCallback: CB, schema?: unknown): unknown {
  checkSchemaRelationships(schema);
  return createSuiteWith(suiteCallback, schema as TSchema, {
    planner: planRun,
  });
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

// Any n4s rule, including composed roots; the runner's isN4sSchema only
// accepts shapes it can focus.
function isN4sRule(value: unknown): value is object {
  if (!isObject(value) && !isFunction(value)) return false;
  return (
    (value as { '~standard'?: { vendor?: string } })['~standard']?.vendor ===
    'n4s'
  );
}

type Path = readonly string[];

/** A plan before it settles: `kept` applies its checks to the kept inputs. */
type Draft = Omit<RelationshipPlan, 'settle'> & {
  kept: (previous: KeptValues) => KeptValues;
};

const NO_PLAN: Draft = {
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
  kept: Draft['kept'];
  scopes: Path[];
};

const planRun: RunPlanner = (schema, data, modifiers) => {
  const plan = planFor(schema, data, modifiers);
  const { blocked, only } = plan;
  return {
    ...plan,
    blocks: fieldSpellings(blocked),
    only: only && fieldSpellings(only),
    reported: only && { only },
    settle: run => settleKeptValues(run, plan.kept, modeOf(plan, modifiers)),
  };
};

function modeOf(
  { changed }: Draft,
  modifiers: Parameters<RunPlanner>[2],
): RunMode {
  if (changed) return 'changed';
  return isFocused(modifiers) ? 'focused' : 'full';
}

function planFor(
  schema: unknown,
  data: unknown,
  modifiers: Parameters<RunPlanner>[2],
): Draft {
  if (modifiers.changed !== undefined) {
    return changedPlanFor(schema, data, modifiers);
  }
  if (!isN4sRule(schema)) return NO_PLAN;
  // only() and focus() run exactly what they name: nothing is blocked.
  return isFocused(modifiers)
    ? { ...NO_PLAN, fields: declaredFields(schema) }
    : dependencyPlan(planDependencies(schema, data));
}

function changedPlanFor(
  schema: unknown,
  data: unknown,
  modifiers: Parameters<RunPlanner>[2],
): Draft {
  const skip = fieldList(modifiers.skip).map(normalizeFieldName);
  // only() names run as given; only changed names select their dependents.
  const changed = fieldList(modifiers.changed);
  const names = { changed, only: fieldList(modifiers.only) };
  if (!schema) {
    const named = schemalessChange(data, names, skip);
    return changedPlan(undefined, data, changed, skip, named);
  }
  if (!isN4sRule(schema)) throw new Error(FOREIGN_SCHEMA_ERROR);
  const planned = planChange(schema, data, names, skip);
  return changedPlan(schema, data, changed, skip, planned);
}

const FOREIGN_SCHEMA_ERROR =
  'suite.changed() needs an Enforce (n4s) schema. With other schemas, use suite.run(), only() or focus().';

type Names = { changed: string[]; only: string[] };

function isFocused(modifiers: Parameters<RunPlanner>[2]): boolean {
  const names = [modifiers.only, modifiers.skip].flatMap(fieldList);
  const groups = [modifiers.onlyGroup, modifiers.skipGroup];
  return names.length > 0 || groups.some(group => !!group?.size);
}

/** Parses the input, and adds the planned checks of dependencies. */
function dependencyPlan(
  checked: Omit<Checked, 'scopes' | 'root'> & {
    data: RelationshipPlan['data'];
  },
): Draft {
  const { failures } = checked;
  return {
    ...checked,
    evaluated: focus => focus,
    results: parse => {
      const [results, coverage] = parse();
      return [withFailures(results, failures), coverage];
    },
  };
}

/**
 * Reports the planned checks instead of a parse, and parses the whole input
 * when none of them failed: its pass establishes the output and clears every
 * earlier failure.
 */
function changedPlan(
  schema: object | undefined,
  data: unknown,
  changed: string[],
  skip: string[],
  checked: Checked & { data: RelationshipPlan['data']; only: string[] },
): Draft {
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
    results: (parse, tryComplete, retained, earlier) => {
      if (!schema) return parse();
      const change = {
        changed,
        data,
        earlier: earlier(),
        failures,
        retained,
        scopes,
        skip,
      };
      return settleChange(
        schema,
        { ...change, ...recheckEarlier(schema, change) },
        tryComplete,
      );
    },
  };
}

type Change<R> = {
  changed: string[];
  data: unknown;
  earlier: EarlierRuns<R>;
  failures: SchemaRunResult[];
  retained: R[];
  scopes: readonly Path[];
  skip: string[];
};

/**
 * Earlier failures a change can make stale without selecting them: rules of
 * the containers around a checked path, and rows that an insertion or removal
 * moved. Each is checked again.
 */
function recheckEarlier<R extends RetainedFailure>(
  schema: object,
  { changed, data, earlier, failures, retained, scopes, skip }: Change<R>,
): { failures: SchemaRunResult[]; retained: R[] } {
  const stale = retained.filter(
    ({ path = [] }) =>
      !isSkipped(path.join('.'), skip) &&
      scopes.some(scope => isAbove(path, scope)),
  );
  const moved = movedMembers(schema, changed, data, earlier.failures);
  // One at a time: a check drops the paths inside it.
  const checks = [
    ...stale.flatMap(
      ({ path = [] }) => checkRelationshipPaths(schema, data, [path]) ?? [],
    ),
    ...(checkRelationshipPaths(schema, data, moved) ?? []),
  ];
  const added = failuresOf(checks, skip);
  return {
    failures: uniqueFailures([...failures, ...added]),
    retained: retained.filter(
      failure =>
        !stale.includes(failure) &&
        !(
          inScopes(moved, failure.path) &&
          !isSkipped((failure.path ?? []).join('.'), skip)
        ),
    ),
  };
}

/**
 * changed('rows.1') after removing or inserting a row: when an earlier failure
 * sits at that row or later, every row from there on is checked again, and the
 * positions past the end lose their failures.
 */
function movedMembers(
  schema: object,
  changed: string[],
  data: unknown,
  earlier: readonly RetainedFailure[],
): Path[] {
  const named = changed.flatMap(name => namedPaths(schema, name, data));
  return named.flatMap(member => {
    const path = [...member];
    const index = Number(path.pop());
    const list = path.reduce(ownValue, data);
    if (!isArray(list) || !Number.isInteger(index)) return [];
    const last = Math.max(
      -1,
      ...earlier
        .filter(({ path: at = [] }) => isAbove(path, at))
        .map(({ path: at = [] }) => Number(at[path.length])),
    );
    if (last < index) return [];
    const end = Math.max(last + 1, list.length);
    return Array.from({ length: end - index }, (_, i) => [
      ...path,
      String(index + i),
    ]);
  });
}

function settleChange<R extends RetainedFailure>(
  schema: object,
  change: Change<R>,
  tryComplete: () => SchemaRunResult[] | null,
): [...SchemaRun, R[]] {
  const { failures, retained } = change;
  // While a failure remains the input can't pass as a whole.
  if (failures.length || retained.length)
    return [failures, 'focused', retained];
  const complete = tryComplete();
  return complete?.every(result => result.pass)
    ? [complete, 'complete', retained]
    : [remainingFailure(schema, change), 'focused', retained];
}

/**
 * Why the input fails as a whole although every check of the change passed: a
 * rule on the root or on a container around a checked path, which no check of
 * that path runs, or another field's failure.
 */
function remainingFailure<R>(
  schema: object,
  change: Change<R>,
): SchemaRunResult[] {
  const result = runWhole(schema, change.data);
  if (!result || result.pass) return [];
  const path = (result.path ?? []).map(String);
  return isNews(path, change)
    ? [{ message: result.message, pass: false, path }]
    : [];
}

// Before a full run, another field may be one nobody has filled in yet.
function isNews<R>(
  path: Path,
  { data, earlier, scopes, skip }: Change<R>,
): boolean {
  if (scopes.some(scope => isAbove(path, scope))) return true;
  return (
    path.length > 0 &&
    !isSkipped(path.join('.'), skip) &&
    isUnreported(earlier.state, data, path[0])
  );
}

function runWhole(schema: object, data: unknown): SchemaRunResult | undefined {
  const rule = schema as {
    run: (value: unknown) => SchemaRunResult;
  };
  try {
    return rule.run(data);
  } catch {
    // An untouched field's rule may not accept a partial input.
  }
}

/** Whether `path` contains `scope` and is not `scope` itself. */
function isAbove(path: readonly string[], scope: Path): boolean {
  return path.length < scope.length && contains(path, scope);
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
 * A full run parses the whole input. Each value a field depends on is checked
 * on its own as well: a failure is reported and blocks the fields that depend
 * on it.
 */
function planDependencies(
  schema: object,
  data: unknown,
): Omit<Checked, 'scopes' | 'root'> & { data: RelationshipPlan['data'] } {
  const relationships = relationshipsWithin(schema, [], data);
  const sources = checkSources(schema, data, relationships, []);
  const fields = declaredFields(schema);
  return {
    blocked: blockedBy(relationships, sources.all, []),
    data: () =>
      parsedView(data, [
        ...(checkRelationshipPaths(
          schema,
          data,
          (fields ?? []).map(field => [field]),
        ) ?? []),
        ...sources.all,
      ]),
    failures: failuresOf(sources.all, []),
    fields,
    kept: keptAfter(sources.all, data),
  };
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
  const run = (path: string[]) => !isSkipped(path.join('.'), skip);
  const affected = affectedPaths(schema, changed, data).filter(run);
  const paths = [
    ...affected,
    ...only.flatMap(name => namedPaths(schema, name, data)).filter(run),
  ];
  const selected = checkRelationshipPaths(schema, data, paths) ?? [];
  // Only what changed() selects can be blocked; an only() name runs as given.
  const relationships = affected.flatMap(path =>
    relationshipsWithin(schema, path, data),
  );
  const sources = checkSources(schema, data, relationships, skip);
  const checks = [...selected, ...sources.reported];
  return {
    blocked: blockedBy(relationships, sources.all, skip),
    data: () => parsedView(data, [...selected, ...sources.all]),
    failures: failuresOf(checks, skip),
    only: unique([
      ...names.filter(name => !isSkipped(normalizeFieldName(name), skip)),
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
  for (const name of names.map(normalizeFieldName)) {
    if (!resolved.has(name))
      namedPaths(schema, name, data).forEach(path => add(path));
  }
  return [...paths.values()];
}

/** A name's segments: a record key may itself contain dots. */
function namedPaths(schema: object, name: string, data: unknown): string[][] {
  const paths = resolveNamed(schema, name, data);
  return paths.length
    ? paths.map(path => path.map(String))
    : [normalizeFieldName(name).split('.')];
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
  const failures = checks
    .flatMap(check => check.failures)
    .map(failure => ({
      message: failure.message,
      pass: false,
      path: (failure.path ?? []).map(String),
    }));
  return uniqueFailures(
    failures.filter(({ path }) => !isSkipped(path.join('.'), skip)),
  );
}

// The first failure of each path.
function uniqueFailures(results: SchemaRunResult[]): SchemaRunResult[] {
  const failures = new Map<string, SchemaRunResult>();
  for (const failure of results) {
    const name = schemaFieldName(failure.path);
    if (!failures.has(name)) failures.set(name, failure);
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
    setOwn(kept, field, keepInput(kept, field, ownValue(data, field)));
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
    const value = (data as Record<string, unknown>)[key];
    setOwn(kept, key, keepInput(previous, key, value));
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
  return target ? sameLength(copy, target) : copy;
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
  if (isPlainData(descriptor) && key !== '__proto__') {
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

/** Without a schema, changed() selects the named tests. */
function schemalessChange(
  data: unknown,
  names: Names,
  skip: string[],
): Checked & { data: RelationshipPlan['data']; only: string[] } {
  const only = [...names.changed, ...names.only].filter(
    name => !isSkipped(normalizeFieldName(name), skip),
  );
  return {
    blocked: [],
    data: () => ({ input: data, parsed: {} }),
    failures: [],
    kept: NO_PLAN.kept,
    only,
    root: true,
    scopes: only.map(name => normalizeFieldName(name).split('.')),
  };
}

function contains(scope: Path, path: Path): boolean {
  return scope.every((part, i) => part === path[i]);
}

function isSkipped(name: string, skip: string[]): boolean {
  return skip.some(field => name === field || name.startsWith(`${field}.`));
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
