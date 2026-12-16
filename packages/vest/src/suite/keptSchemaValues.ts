import { hasOwnProperty, isArray, isObject } from 'vest-utils';

/**
 * Focus keeps the verdicts of the fields it leaves out, and with them the
 * input each top-level field had when it last passed. When a run does not
 * pass a complete parse of its own input, the suite's `value` comes from a
 * complete parse of these kept inputs together: field passes alone never
 * establish it, so whole-object rules (a root rule, a field rule that reads
 * a sibling, a foreign schema's refinement) always hold for the output.
 *
 * Kept inputs live on the schema isolate's data under a symbol key, so they
 * follow the suite from run to run but are never serialized: a resumed suite
 * validates its fields again before it can be valid.
 */
export const KEPT_VALUES = Symbol();

/**
 * The suite's established output as a whole, kept the same way: an in-memory
 * `dump()` restores exactly this value, whatever the schema root is (array,
 * scalar, empty object, date, transformed value). Serialization drops it.
 */
export const KEPT_OUTPUT = Symbol();

export function keptOutputOf(
  data: object | undefined,
): { value: unknown } | undefined {
  return (data as Record<symbol, { value: unknown } | undefined> | undefined)?.[
    KEPT_OUTPUT
  ];
}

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
  if (input) next[key] = keepInput(previous, key, input[key]);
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
    copy[key] = snapshotInput(value[key], seen);
  }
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
    isArray(kept) === isArray(value) &&
    keys.length === Object.keys(value).length &&
    keys.every(
      key =>
        hasOwnProperty(value, key) && sameInput(kept[key], value[key], seen),
    )
  );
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

export function withoutKeptValue(kept: KeptValues, field: string): KeptValues {
  const next = { ...kept };
  delete next[field];
  return next;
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
    if (kept[field] !== undefined) value[field] = kept[field];
  }
  return value;
}
