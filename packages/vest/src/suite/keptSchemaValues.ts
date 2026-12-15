import { asArray, hasOwnProperty, isArray, isObject } from 'vest-utils';

import { KEPT_VALUES, schemaOutputOfData } from '../suiteResult/schemaIsolate';

import type { RunMode } from '../suiteResult/SuiteResultTypes';

import type { SchemaSettlement, SettledRun } from './runPlanner';

/**
 * Focus keeps the verdicts of the fields it leaves out, and with them the
 * input each top-level field had when it last passed. When a run does not
 * pass a complete parse of its own input, the suite's `value` comes from a
 * complete parse of these kept inputs together: field passes alone never
 * establish it, so whole-object rules (a root rule, a field rule that reads
 * a sibling, a foreign schema's refinement) always hold for the output.
 *
 * Only `vest/relationships` suites keep inputs. They live on the schema
 * isolate's data under a symbol key, so they follow the suite from run to run
 * but are never serialized: a resumed suite validates its fields again before
 * it can be valid.
 */
/** A field's own key means it passed; its input may be undefined. */
export type KeptValues = Readonly<Record<string, unknown>>;

export function keptValuesOf(data: object | undefined): KeptValues {
  return ((data as Record<symbol, KeptValues> | undefined)?.[KEPT_VALUES] ??
    {}) as KeptValues;
}

/**
 * The inputs kept after a run that parsed `keys`: every field for a complete
 * parse, the focused fields otherwise. A pass keeps their inputs. A failure
 * drops them; a complete parse fails fast and does not say which fields
 * passed, so its failure drops every input. Copy-on-write: a run that keeps
 * every field's input as it was returns `previous` itself.
 *
 * Kept inputs are snapshots (see `snapshotInput`), so form state the caller
 * mutates in place never changes the input a verdict was reached on. A field
 * whose new input equals its snapshot keeps that snapshot, and with it the
 * output the kept inputs established.
 */
export function nextKeptValues(
  previous: KeptValues,
  complete: boolean,
  keys: readonly string[],
  run: { input: unknown; results?: readonly { pass: boolean }[] },
): KeptValues {
  if (parsedNothing(run.results, complete, keys)) return previous;
  const input = passingInput(run.results, run.input);
  const next: Record<string, unknown> = complete ? {} : { ...previous };
  for (const key of keys) setKept(next, previous, key, input);
  return sameKept(previous, next) ? previous : next;
}

// A run that parsed no field leaves the kept inputs as they were.
function parsedNothing(
  results: readonly unknown[] | undefined,
  complete: boolean,
  keys: readonly string[],
): results is undefined {
  return !results || !(complete || keys.length);
}

function setKept(
  next: Record<string, unknown>,
  previous: KeptValues,
  key: string,
  input: Record<string, unknown> | undefined,
): void {
  if (input) setOwn(next, key, keepInput(previous, key, input[key]));
  else delete next[key];
}

/**
 * The snapshot to keep for a field's passing input: its current snapshot when
 * the input still equals it, a new one otherwise.
 */
export function keepInput(
  previous: KeptValues,
  key: string,
  value: unknown,
): unknown {
  return hasOwnProperty(previous, key) && sameInput(previous[key], value)
    ? previous[key]
    : snapshotInput(value);
}

/**
 * A copy of an input that the caller can't change afterwards: arrays, plain
 * objects and dates are copied deeply. Primitives and other objects (`Map`,
 * `Set`, class instances) are kept as they are.
 */
export function snapshotInput(
  value: unknown,
  seen: Map<object, unknown> = new Map(),
): unknown {
  if (value instanceof Date) return new Date(value.getTime());
  if (!isContainer(value)) return value;
  return seen.get(value) ?? copyContainer(value, seen);
}

type Container = Record<string, unknown>;

/**
 * Sets an own property of a plain copy. Assigning `__proto__` would set a
 * prototype, so that key is defined; defining every key is much slower.
 */
export function setOwn(target: object, key: string, value: unknown) {
  if (key !== '__proto__') {
    (target as Record<string, unknown>)[key] = value;
    return;
  }
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

function isContainer(value: unknown): value is Container {
  return isArray(value) || isPlainObject(value);
}

function copyContainer(
  value: Container,
  seen: Map<object, unknown>,
): Container {
  const copy = (isArray(value) ? [] : {}) as Container;
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const item = readOwn(value, key);
    if (item === UNREADABLE) copyUnread(copy, value, key);
    else setOwn(copy, key, snapshotInput(item, seen));
  }
  return sameLength(copy, value);
}

const UNREADABLE = Symbol();

/**
 * Getters are read, since a form library may keep its live state behind them.
 * One that throws can't have been read by a rule that passed.
 */
function readOwn(value: Container, key: string): unknown {
  try {
    return value[key];
  } catch {
    return UNREADABLE;
  }
}

function copyUnread(copy: Container, value: Container, key: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  Object.defineProperty(copy, key, { ...descriptor, configurable: true });
}

/** Gives an array copy the empty slots its original ends with. */
export function sameLength<T extends object>(copy: T, original: object): T {
  if (isArray(copy) && isArray(original)) copy.length = original.length;
  return copy;
}

/** Compared pairs, so cyclic inputs terminate. */
type Compared = Map<object, Set<object>>;

/** Whether an input equals a snapshot `snapshotInput` made. */
export function sameInput(
  kept: unknown,
  value: unknown,
  seen: Compared = new Map(),
): boolean {
  if (Object.is(kept, value)) return true;
  return kept instanceof Date
    ? sameDate(kept, value)
    : sameContainers(kept, value, seen);
}

function sameContainers(kept: unknown, value: unknown, seen: Compared) {
  return (
    isContainer(kept) && isContainer(value) && sameContainer(kept, value, seen)
  );
}

function sameDate(kept: Date, value: unknown): boolean {
  return value instanceof Date && Object.is(kept.getTime(), value.getTime());
}

function sameContainer(
  kept: Container,
  value: Container,
  seen: Compared,
): boolean {
  if (compared(seen, kept, value)) return true;
  const keys = Object.keys(kept);
  return (
    sameShape(kept, value) &&
    keys.length === Object.keys(value).length &&
    keys.every(
      key => hasOwnProperty(value, key) && sameItem(kept, value, key, seen),
    )
  );
}

// `length` also tells arrays apart that end in empty slots.
function sameShape(kept: Container, value: Container): boolean {
  return isArray(kept)
    ? isArray(value) && kept.length === value.length
    : !isArray(value);
}

function sameItem(
  kept: Container,
  value: Container,
  key: string,
  seen: Compared,
): boolean {
  const item = readOwn(value, key);
  return item !== UNREADABLE && sameInput(readOwn(kept, key), item, seen);
}

function compared(seen: Compared, kept: object, value: object): boolean {
  const values = seen.get(kept) ?? new Set<object>();
  if (values.has(value)) return true;
  seen.set(kept, values.add(value));
  return false;
}

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (!isObject(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function passingInput(
  results: readonly { pass: boolean }[],
  input: unknown,
): Record<string, unknown> | undefined {
  if (!results.every(result => result.pass)) return;
  return (isObject(input) ? input : {}) as Record<string, unknown>;
}

function sameKept(a: KeptValues, b: KeptValues): boolean {
  const keys = Object.keys(b);
  return (
    keys.length === Object.keys(a).length &&
    keys.every(key => hasOwnProperty(a, key) && Object.is(a[key], b[key]))
  );
}

/**
 * The input to parse as a whole from the kept inputs, or undefined while some
 * schema field has no passing input.
 */
export function assembleKeptValue(
  kept: KeptValues,
  fields: readonly string[],
): Record<string, unknown> | undefined {
  if (!fields.length || !fields.every(field => hasOwnProperty(kept, field)))
    return;
  const value: Record<string, unknown> = {};
  for (const field of fields) {
    // A copy: the parser may hand parts of it out in the value.
    if (kept[field] !== undefined)
      setOwn(value, field, snapshotInput(kept[field]));
  }
  return value;
}

/**
 * Settles a planned run: updates the kept inputs, then establishes the output
 * from this run's complete parse, or else from the kept inputs as a whole.
 * `refresh` applies the planner's own checks to the kept inputs.
 */
export function settleKeptValues(
  run: SettledRun,
  refresh: (kept: KeptValues) => KeptValues,
  mode: RunMode,
): SchemaSettlement {
  const kept = keptAfterRun(run, refresh, mode !== 'changed');
  const output = establishedOutput(run, kept);
  return {
    output,
    remaining: run.complete ? [] : stillWithdrawn(run.previous, kept),
    state: { ...fullRunState(run, mode), [KEPT_VALUES]: kept },
    // This run's own parse is returned as it is.
    value: run.complete ? run.value : output?.value,
  };
}

/**
 * Whether the suite had a full run, and the declared fields its input left
 * out. Two entries, since serialization drops an empty list.
 */
function fullRunState(
  { fields, input, previous }: SettledRun,
  mode: RunMode,
): Record<string, unknown> {
  const { schemaOmitted, schemaRan } = previous;
  return mode === 'full'
    ? {
        schemaOmitted: fields.filter(field => !hasField(input, field)),
        schemaRan: true,
      }
    : { schemaOmitted, schemaRan };
}

/**
 * Whether another field's failure is news to a suite that had a full run,
 * which stops at its first failure. Not for a field that has passed since
 * (it keeps its verdict) or was withdrawn, nor for one the full run was given
 * and this partial input leaves out.
 */
export function isUnreported(
  state: Record<PropertyKey, unknown>,
  input: unknown,
  field: string,
): boolean {
  const settled = [
    ...Object.keys(keptValuesOf(state)),
    ...listOf(state.withdrawnSchemaFields),
  ];
  return (
    !!state.schemaRan &&
    !settled.includes(field) &&
    (hasField(input, field) || listOf(state.schemaOmitted).includes(field))
  );
}

function listOf(value: unknown): string[] {
  return (value as string[] | undefined) ?? [];
}

function hasField(input: unknown, field: string): boolean {
  return isObject(input) && field in input;
}

function keptAfterRun(
  run: SettledRun,
  refresh: (kept: KeptValues) => KeptValues,
  parsesFields: boolean,
): KeptValues {
  const keys = run.complete
    ? run.fields
    : parsesFields
      ? parsedKeysOf(run)
      : [];
  const kept = nextKeptValues(keptValuesOf(run.previous), run.complete, keys, {
    input: run.input,
    results: run.results,
  });
  return run.complete ? kept : refresh(kept);
}

/** The top-level fields a focused parse covers: picked, minus skipped. */
function parsedKeysOf({ fields, modifiers }: SettledRun): string[] {
  const only = asArray(modifiers.only ?? []) as string[];
  const skip = asArray(modifiers.skip ?? []) as string[];
  return fields.filter(
    field => (!only.length || only.includes(field)) && !skip.includes(field),
  );
}

// A withdrawn field is back once a run validates it and keeps its value.
function stillWithdrawn(
  previous: Record<PropertyKey, unknown>,
  kept: KeptValues,
): string[] {
  return listOf(previous.withdrawnSchemaFields).filter(
    field => !hasOwnProperty(kept, field),
  );
}

/**
 * Field passes alone never establish the output: the kept inputs must pass as
 * a whole, so rules over the whole object hold. Not established while a field
 * has none. Unchanged kept inputs keep the output they established.
 */
function establishedOutput(
  run: SettledRun,
  kept: KeptValues,
): { value: unknown } | undefined {
  if (run.complete) return copiedOnRead(run.value);
  return run.passing ? outputOfKept(run, kept) : undefined;
}

function outputOfKept(
  run: SettledRun,
  kept: KeptValues,
): { value: unknown } | undefined {
  const earlier = schemaOutputOfData(run.previous);
  if (earlier && kept === keptValuesOf(run.previous)) return earlier;
  const assembled = assembleKeptValue(kept, run.fields);
  const parsed = assembled === undefined ? undefined : run.parse(assembled);
  return parsed && copiedOnRead(parsed.value);
}

// Results never share the stored output, so mutating one changes no other.
function copiedOnRead(value: unknown): { readonly value: unknown } {
  const stored = snapshotInput(value);
  return {
    get value() {
      return snapshotInput(stored);
    },
  };
}
