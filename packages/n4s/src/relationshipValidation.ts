import {
  dynamicValue,
  hasOwnProperty,
  isArray,
  isNullish,
  isObject,
  isUnsafeKey,
} from 'vest-utils';
import { ctx as n4sContext } from 'n4s';

import { isNode, resolveGraph } from './relationshipGraph';
import { meta, type SchemaPath } from './ruleMeta';
import { findDangerousOwnKey } from './rules/schemaRules/schemaObjectUtils';
import type { RuleInstance } from './utils/RuleInstance';
import { RuleRunReturn } from './utils/RuleRunReturn';

// Use the package's existing context instance without moving the normal
// validator's context into a shared opt-in chunk (costly in CommonJS).
const ctx = n4sContext;

type Path = readonly (string | number)[];

/**
 * The result of checking one part of the input on its own.
 * - `scope`: the subtree whose verdicts this check replaces. It is the
 *   requested path, or the closest ancestor that can be checked alone.
 * - `failures`: failures inside `scope`, with paths from the schema root and
 *   the messages a full parse would give them.
 * - `value`: the parsed value at `scope` when it passed and the input has it.
 */
export type PathCheck = {
  scope: string[];
  pass: boolean;
  present: boolean;
  failures: RuleRunReturn<unknown>[];
  value?: unknown;
};

/**
 * n4s integration contract for changed runs: checks each path on its own,
 * running the rule at that path on the value at that path, with the context
 * and messages a full parse gives it. A check never reads or validates
 * anything outside the path, so unrelated failures neither appear nor hide a
 * selected one. Containers with their own rules (compound rules, records with
 * key rules, multi-rule arrays) are checked as a whole. Paths inside a checked
 * path are dropped. Returns undefined for a value that is not an n4s rule.
 */
export function checkRelationshipPaths(
  schema: unknown,
  data: unknown,
  paths: readonly Path[],
): PathCheck[] | undefined {
  if (!isRule(schema)) return;
  const checks = new Map<string, PathCheck>();
  dangerous = new WeakMap();
  ctx.run({ value: data }, () => {
    for (const path of paths) {
      const walked = walkTo(schema, data, path.map(String));
      const key = JSON.stringify(walked.scope);
      // Paths inside a container checked as a whole share its one check.
      if (!checks.has(key)) {
        checks.set(key, isCheck(walked) ? walked : runAt(walked));
      }
    }
  });
  return withoutNested([...checks.values()]);
}

type Frame = { message: unknown; value: unknown };
type Context = { value: unknown; set: true; meta: Record<string, unknown> };

type Walk = {
  rule: object;
  value: unknown;
  scope: string[];
  frames: Frame[];
  contexts: Context[];
};

function isCheck(walked: PathCheck | Walk): walked is PathCheck {
  return 'pass' in walked;
}

// The deepest node on the path that can be checked alone, or a finished check.
function walkTo(
  schema: object,
  data: unknown,
  path: string[],
): PathCheck | Walk {
  const walk: Walk = {
    contexts: [],
    frames: [],
    rule: schema,
    scope: [],
    value: data,
  };
  for (const segment of path) {
    const step = stepInto(walk, segment);
    if (step === STOP) break;
    if (step !== ENTERED) return step;
  }
  return walk;
}

const STOP = 0;
const ENTERED = 1;

// Moves the walk one segment down. Returns ENTERED, STOP (check the current
// node as a whole), or a finished check for a key the input or schema lacks.
function stepInto(walk: Walk, segment: string): PathCheck | 0 | 1 {
  const rule = unwrapTransparent(walk);
  if (!rule) return STOP;
  const child = childAt(rule, walk.value, segment);
  if (child === STOP) return STOP;
  const scope = [...walk.scope, segment];
  if (child === ABSENT) return passing(scope);
  if (child === EXTRA) return extraKey(walk, scope);
  walk.frames.push({ message: meta(walk.rule).message, value: walk.value });
  walk.contexts.push({ meta: child.meta, set: true, value: child.value });
  walk.rule = child.rule;
  walk.value = child.value;
  walk.scope = scope;
  return ENTERED;
}

// lazy() resolves to its schema. optional() steps into its rule unless the
// value is missing, in which case it passes as a whole. Each wrapper's
// message stays as a frame.
function unwrapTransparent(walk: Walk): object | undefined {
  for (let depth = 0; depth < 32; depth++) {
    const inner = transparentInner(walk.rule, walk.value);
    if (inner === OPAQUE) return walk.rule;
    if (!isNode(inner)) return;
    walk.frames.push({ message: meta(walk.rule).message, value: walk.value });
    walk.rule = inner;
  }
}

const OPAQUE = Symbol();

function transparentInner(rule: object, value: unknown): unknown {
  const { kind, children } = meta(rule);
  const args = (children as unknown[]) ?? [];
  if (kind === 'lazy') return (args[0] as () => unknown)();
  return kind === 'optional' ? optionalInner(args, value) : OPAQUE;
}

function optionalInner(args: unknown[], value: unknown): unknown {
  return isNullish(value) || args.length !== 1 ? undefined : args[0];
}

const ABSENT = 2;
const EXTRA = 3;
type Child = { rule: object; value: unknown; meta: Record<string, unknown> };
type ChildResult = Child | 0 | 2 | 3;
type ChildFinder = (
  args: unknown[],
  value: unknown,
  segment: string,
  kind: string,
) => ChildResult;

function childAt(rule: object, value: unknown, segment: string): ChildResult {
  const { kind = '', children } = meta(rule);
  const find = childFinders[kind];
  return find
    ? find((children as unknown[]) ?? [], value, segment, kind)
    : STOP;
}

// Strict objects reject keys their schema does not declare.
const strictKinds = new Set(['shape', 'partial']);

const fieldAt: ChildFinder = (args, value, segment, kind) => {
  const fields = args[0] as Record<string, RuleInstance<unknown>>;
  if (!canEnter(value, segment) || !isNode(fields)) return STOP;
  return declares(kind, args, fields, segment)
    ? declaredField(kind, fields[segment], value, segment)
    : undeclaredField(kind, value, segment);
};

function undeclaredField(
  kind: string,
  value: object,
  segment: string,
): ChildResult {
  return strictKinds.has(kind) && ownEnumerable(value, segment)
    ? EXTRA
    : ABSENT;
}

function canEnter(
  value: unknown,
  segment: string,
): value is Record<string, unknown> {
  return (
    isPlainRecord(value) && !hasDangerousKey(value) && !isUnsafeKey(segment)
  );
}

function declaredField(
  kind: string,
  rule: object,
  value: Record<string, unknown>,
  segment: string,
): ChildResult {
  const has = hasOwnProperty(value, segment);
  // partial() validates only the keys the input provides.
  if (kind === 'partial' && !has) return ABSENT;
  return {
    meta: { key: segment },
    rule,
    value: has ? value[segment] : undefined,
  };
}

function declares(
  kind: string,
  args: unknown[],
  fields: object,
  key: string,
): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(fields, key);
  if (!descriptor?.enumerable || !('value' in descriptor)) return false;
  return !selectsKeys(kind) || selectedKey(kind, args[1], key);
}

function selectsKeys(kind: string): boolean {
  return kind === 'pick' || kind === 'omit';
}

function selectedKey(kind: string, keys: unknown, key: string): boolean {
  const listed = new Set(isArray(keys) ? keys : [keys]).has(key);
  return kind === 'pick' ? listed : !listed;
}

// A multi-rule array validates each item against all its rules, so it is
// checked as a whole.
const itemAt: ChildFinder = (args, value, segment) => {
  const index = arrayIndex(segment);
  if (args.length !== 1 || !isArray(value) || index === undefined) return STOP;
  if (index >= value.length) return ABSENT;
  return { meta: { index }, rule: args[0] as object, value: value[index] };
};

const positionAt: ChildFinder = (args, value, segment) => {
  const index = arrayIndex(segment) ?? args.length;
  if (index >= args.length || !isArray(value)) return STOP;
  return { meta: { index }, rule: args[index] as object, value: value[index] };
};

// A record with a key rule validates keys too, so it is checked as a whole.
const recordValueAt: ChildFinder = (args, value, segment) => {
  if (args.length !== 1 || !canEnter(value, segment)) return STOP;
  if (!hasOwnProperty(value, segment)) return ABSENT;
  return {
    meta: { key: segment },
    rule: args[0] as object,
    value: value[segment],
  };
};

const childFinders: Record<string, ChildFinder> = {
  isArrayOf: itemAt,
  loose: fieldAt,
  omit: fieldAt,
  partial: fieldAt,
  pick: fieldAt,
  record: recordValueAt,
  shape: fieldAt,
  tuple: positionAt,
};

function runAt(walk: Walk): PathCheck {
  const { rule, scope, value } = walk;
  const result = inContexts(walk.contexts, () =>
    (rule as RuleInstance<unknown>).run(value),
  );
  if (result.pass) {
    return {
      failures: [],
      pass: true,
      present: true,
      scope,
      value: result.type,
    };
  }
  const path = [...scope, ...(result.path ?? []).map(String)];
  return failing(walk, scope, { ...result, path });
}

function extraKey(walk: Walk, scope: string[]): PathCheck {
  return failing(walk, scope, {
    ...RuleRunReturn.Failing(walk.value),
    path: scope,
  });
}

// Outer messages override inner ones, as each container's run() does.
function failing(
  walk: Walk,
  scope: string[],
  failure: RuleRunReturn<unknown>,
): PathCheck {
  let message = failure.message;
  for (let i = walk.frames.length - 1; i >= 0; i--) {
    const frame = walk.frames[i];
    if (frame.message) {
      message =
        dynamicValue(frame.message as string, frame.value, message) ?? message;
    }
  }
  return {
    failures: [{ ...failure, message }],
    pass: false,
    present: true,
    scope,
  };
}

function passing(scope: string[]): PathCheck {
  return { failures: [], pass: true, present: false, scope };
}

function inContexts<T>(contexts: Context[], fn: () => T, index = 0): T {
  if (index === contexts.length) return fn();
  return ctx.run(contexts[index], () => inContexts(contexts, fn, index + 1));
}

// Containers are scanned once per call, not once per path through them.
let dangerous = new WeakMap<object, boolean>();

function hasDangerousKey(value: object): boolean {
  let found = dangerous.get(value);
  if (found === undefined) {
    found = !!findDangerousOwnKey(value);
    dangerous.set(value, found);
  }
  return found;
}

function isRule(value: unknown): value is object {
  return isNode(value) && meta(value).kind !== undefined;
}

/**
 * The top-level keys an object schema declares, or undefined when the schema
 * is not one (a compound, record or opaque rule).
 */
const declared = new WeakMap<object, string[] | undefined>();

export function declaredFields(schema: unknown): string[] | undefined {
  if (!isRule(schema)) return;
  if (!declared.has(schema)) declared.set(schema, findDeclared(schema));
  return declared.get(schema);
}

function findDeclared(schema: object): string[] | undefined {
  const { kind, children } = meta(schema);
  const args = children as unknown[];
  const fields = args?.[0];
  if (!isObjectKind(kind) || !isNode(fields)) return;
  return Object.keys(fields).filter(key => declares(kind, args, fields, key));
}

function isObjectKind(kind: string | undefined): kind is string {
  return childFinders[kind as string] === fieldAt;
}

// Drops checks inside another check's scope: linear in checks × depth.
function withoutNested(checks: PathCheck[]): PathCheck[] {
  const scopes = new Set(checks.map(check => JSON.stringify(check.scope)));
  return checks.filter(
    ({ scope }) =>
      !scope.some((_, end) => scopes.has(JSON.stringify(scope.slice(0, end)))),
  );
}

/** One declared dependency, instantiated over the input. */
export type ConcreteRelationship = { source: string[]; target: string[] };

/**
 * The declared dependencies whose dependent lies inside `scope`, or contains
 * it, with concrete paths. An item segment the source shares with its
 * dependent binds the same member; every other item segment expands to each
 * member the input has, or to the collection itself when it has none.
 * `scope` [] covers the whole schema.
 */
export function relationshipsWithin(
  schema: object,
  scope: Path,
  data: unknown,
): ConcreteRelationship[] {
  const path = scope.map(String);
  const found: ConcreteRelationship[] = [];
  for (const edge of edgesFor(schema, path[0])) {
    for (const bindings of bindTarget(edge.target, path, data)) {
      const target = fill(edge.target, bindings);
      for (const source of instantiate(edge.source, bindings, data)) {
        found.push({ source, target });
      }
    }
  }
  return found;
}

type Edge = ReturnType<typeof resolveGraph>['relationships'][number];
// Each graph's edges by the first key of their dependent; ANY holds edges
// whose dependent starts with an item segment (a collection root).
const edgeIndexes = new WeakMap<object, Map<string, Edge[]>>();
const ANY = '';

function edgesFor(schema: object, key: string | undefined): readonly Edge[] {
  const graph = resolveGraph(schema);
  if (key === undefined) return graph.relationships;
  const index = edgeIndexes.get(graph) ?? indexEdges(graph);
  return [...(index.get(key) ?? []), ...(index.get(ANY) ?? [])];
}

function indexEdges(graph: ReturnType<typeof resolveGraph>) {
  const index = new Map<string, Edge[]>();
  for (const edge of graph.relationships) {
    const [first] = edge.target;
    const group = typeof first === 'string' ? first : ANY;
    index.set(group, [...(index.get(group) ?? []), edge]);
  }
  edgeIndexes.set(graph, index);
  return index;
}

type Bindings = Map<string, string>;

// Every way the dependent's pattern can lie on `path` in this input.
function bindTarget(pattern: SchemaPath, path: string[], data: unknown) {
  let options: { bindings: Bindings; value: unknown }[] = [
    { bindings: new Map(), value: data },
  ];
  pattern.forEach((part, i) => {
    options = options.flatMap(({ bindings, value }) => {
      const keys =
        i < path.length
          ? [path[i]]
          : typeof part === 'string'
            ? [part]
            : memberKeys(value);
      return keys
        .filter(key => typeof part !== 'string' || key === part)
        .map(key => {
          const next = new Map(bindings);
          if (typeof part !== 'string') next.set(prefixKey(pattern, i), key);
          return { bindings: next, value: ownValue(value, key) };
        });
    });
  });
  return options.map(option => option.bindings);
}

function fill(pattern: SchemaPath, bindings: Bindings): string[] {
  return pattern.map((part, i) =>
    typeof part === 'string'
      ? part
      : (bindings.get(prefixKey(pattern, i)) ?? ''),
  );
}

function prefixKey(pattern: SchemaPath, end: number): string {
  return JSON.stringify(pattern.slice(0, end + 1));
}

type Instance = { path: string[]; value: unknown; whole?: true };

// A collection with no members is a source as a whole: checking it tells a
// valid empty collection, which blocks nothing, from a missing or malformed
// one, which blocks its dependents. The collection's own schema decides, so
// an optional collection that is absent passes.
function instantiate(
  pattern: SchemaPath,
  bindings: Bindings,
  data: unknown,
): string[][] {
  let paths: Instance[] = [{ path: [], value: data }];
  pattern.forEach((part, i) => {
    paths = paths.flatMap(instance =>
      instance.whole
        ? [instance]
        : stepPattern(instance, part, bindings.get(prefixKey(pattern, i))),
    );
  });
  return paths.map(({ path }) => path);
}

function stepPattern(
  { path, value }: Instance,
  part: SchemaPath[number],
  bound: string | undefined,
): Instance[] {
  if (typeof part === 'string') {
    return [{ path: [...path, part], value: ownValue(value, part) }];
  }
  const keys = bound === undefined ? memberKeys(value) : [bound];
  if (!keys.length) return [{ path, value, whole: true }];
  return keys.map(key => ({
    path: [...path, key],
    value: ownValue(value, key),
  }));
}

function memberKeys(value: unknown): string[] {
  // Not map(), which leaves out empty slots: the schema validates those too.
  if (isArray(value)) {
    return Array.from({ length: value.length }, (_, index) => String(index));
  }
  return isPlainRecord(value)
    ? Object.keys(value).filter(key => !isUnsafeKey(key))
    : [];
}

function ownValue(value: unknown, key: string): unknown {
  return isObject(value) && hasOwnProperty(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function ownEnumerable(value: object, key: string): boolean {
  return Object.prototype.propertyIsEnumerable.call(value, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return isObject(value) && !isArray(value);
}

function arrayIndex(segment: string): number | undefined {
  return /^(0|[1-9]\d*)$/.test(segment) ? Number(segment) : undefined;
}
