/** Relationship graph internals behind the opt-in `n4s/relationships` entry. */
import {
  asArray,
  isFunction,
  isObject,
  isPromise,
  isStringValue,
  isUnsafeKey,
  noop,
} from 'vest-utils';

import {
  EnforceSchemaError,
  rejectExtraArguments,
  type EnforceSchemaErrorCode,
} from './relationshipError';
import {
  DeclarationArguments,
  meta,
  type Description,
  type Relationship,
  type RelationshipEffect,
  type SchemaDependenciesBuilder,
  type SchemaPath,
} from './ruleMeta';

export { EnforceSchemaError };
export type { EnforceSchemaErrorCode };

type ItemBinding = 'array' | 'record';
type ItemSegment = { readonly type: 'item'; readonly binding: ItemBinding };

const SCHEMA_REF = Symbol('n4s.relationships.schemaRef');
const ITEM_TOKEN = Symbol('n4s.relationships.item');
type RawSegment = string | typeof ITEM_TOKEN;
type RecordedDependency = { target: RawSegment[]; sources: RawSegment[][] };
const SOURCES_HINT =
  'Pass an array to depend on several fields: $.b.dependsOn([$.a, $.c])';
const BUILDER_HINT = 'Declare every relationship inside one builder function';
// Only container schemas expose named fields to a dependencies() builder.
const DEPENDENCY_CONTAINERS = new Set([
  'shape',
  'loose',
  'partial',
  'pick',
  'omit',
]);
// Recursive lazy() factories may build a fresh schema per level.
const MAX_LAZY_DEPTH = 32;
// dependencies() never mutates a rule, so a schema's graph never changes.
const graphCache = new WeakMap<object, Description>();

/**
 * Returns a schema's relationship graph as versioned JSON data, throwing an
 * `EnforceSchemaError` for invalid declarations. The graph is resolved once
 * per schema and cached; every call returns a fresh, mutable copy.
 */
export function describeSchema(schema: object): Description {
  return {
    version: 1,
    relationships: resolveGraph(schema).relationships.map(relationship => ({
      source: clonePath(relationship.source),
      target: clonePath(relationship.target),
      effect: relationship.effect,
    })),
  };
}

/**
 * Resolves and caches a schema's graph, throwing for invalid declarations.
 * Unlike describeSchema(), it returns the cached graph without copying it,
 * so the graph is deeply frozen: no caller can corrupt the cache.
 */
export function resolveGraph(schema: object): Description {
  let graph = graphCache.get(schema);
  if (!graph) {
    graph = freezeGraph(buildGraph(schema));
    graphCache.set(schema, graph);
  }
  return graph;
}

function freezeGraph(graph: Description): Description {
  for (const relationship of graph.relationships) {
    freezePath(relationship.source);
    freezePath(relationship.target);
    Object.freeze(relationship);
  }
  Object.freeze(graph.relationships);
  return Object.freeze(graph);
}

function freezePath(path: SchemaPath): void {
  path.forEach(segment => Object.freeze(segment));
  Object.freeze(path);
}

function buildGraph(root: object): Description {
  const context: GraphContext = {
    relationships: [],
    seen: new Set<string>(),
  };
  // Keyed by recursionKey(), so a recursive lazy() factory is recognized
  // even when it builds a fresh schema on every call.
  const ancestors = new Set<object>();

  function visit(rule: unknown, path: SchemaPath, lazyDepth: number): void {
    if (!isNode(rule)) return;
    checkLazyDepth(lazyDepth);
    const key = recursionKey(rule);
    if (ancestors.has(key)) return rejectRecursiveDeclarations(rule, path);
    ancestors.add(key);
    const { kind, children } = appendNode(rule, path, context);
    for (const [child, childPath] of childrenOf(kind, children, path)) {
      visit(child, childPath, nextLazyDepth(kind, lazyDepth));
    }
    ancestors.delete(key);
  }

  visit(root, [], 0);
  return { version: 1, relationships: context.relationships };
}

/** Records a rule's own declarations, at the path it validates. */
function appendNode(
  rule: object,
  path: SchemaPath,
  context: GraphContext,
): ReturnType<typeof meta> {
  const info = meta(rule);
  rejectKeyRuleDeclarations(info, path);
  appendDeclarations(rule, info.declarations, path, context);
  return info;
}

/**
 * What makes a rule recur. A lazy() rule recurs through its factory: a
 * factory that returns a fresh schema creates a new lazy() rule at every
 * level, but each one calls the same function.
 */
export function recursionKey(rule: object): object {
  const { kind, children } = meta(rule);
  const factory = kind === 'lazy' ? (children as unknown[])[1] : undefined;
  return isFunction(factory) ? factory : rule;
}

function checkLazyDepth(depth: number): void {
  if (depth <= MAX_LAZY_DEPTH) return;
  throw new EnforceSchemaError(
    'Relationship graphs support at most 32 nested lazy() expansions; recursive factories must reuse a schema instance or a factory function',
    { code: 'LAZY_DEPTH' },
  );
}

function nextLazyDepth(kind: string | undefined, lazyDepth: number): number {
  return kind === 'lazy' ? lazyDepth + 1 : lazyDepth;
}

/** Schema paths cannot express unbounded depth, so recursion must be declaration-free. */
function rejectRecursiveDeclarations(rule: object, path: SchemaPath): void {
  if (!hasDeclarations(rule)) return;
  throw new EnforceSchemaError(
    `"${renderPath(path)}" is inside a recursive lazy() schema; dependencies() is not supported there`,
    { code: 'RECURSIVE_DECLARATION' },
  );
}

/**
 * A record() key rule validates key names, which are not fields: nothing
 * can reference them, and an edge on one would be silently dropped.
 */
function rejectKeyRuleDeclarations(
  info: ReturnType<typeof meta>,
  path: SchemaPath,
): void {
  const args = (info.children as unknown[]) ?? [];
  if (info.kind !== 'record' || args.length < 2) return;
  if (!hasDeclarations(args[0])) return;
  throw new EnforceSchemaError(
    `${pathLabel(path)} record() key rule cannot declare dependencies(); declare relationships on the value rule`,
    { code: 'INVALID_ARGUMENTS' },
  );
}

function hasDeclarations(root: unknown): boolean {
  const seen = new Set<object>();
  function search(rule: unknown, lazyDepth: number): boolean {
    if (!isNode(rule) || seen.has(recursionKey(rule))) return false;
    checkLazyDepth(lazyDepth);
    seen.add(recursionKey(rule));
    const info = meta(rule);
    if (info.declarations.length) return true;
    const depth = nextLazyDepth(info.kind, lazyDepth);
    return childrenOf(info.kind, info.children, []).some(([child]) =>
      search(child, depth),
    );
  }
  return search(root, 0);
}

type GraphContext = {
  relationships: Relationship[];
  seen: Set<string>;
};

function appendDeclarations(
  rule: object,
  declarations: readonly unknown[],
  basePath: SchemaPath,
  context: GraphContext,
): void {
  if (!declarations.length) return;
  rejectNonContainer(meta(rule).kind, basePath);
  for (const builder of declarations) {
    for (const { target, sources } of collectSchemaDeps(builder, basePath)) {
      recordSchemaDep(rule, basePath, target, sources, context);
    }
  }
}

/**
 * `.dependencies()` declares edges between a schema's fields, so it is only
 * meaningful on `shape`, `loose`, `partial`, `pick` and `omit`.
 */
function rejectNonContainer(kind: string | undefined, path: SchemaPath): void {
  if (kind && DEPENDENCY_CONTAINERS.has(kind)) return;
  throw new EnforceSchemaError(
    `dependencies() is only supported on shape(), loose(), partial(), pick() and omit() schemas, not on ${kind ? `${kind}()` : 'this rule'}${path.length ? ` at "${renderPath(path)}"` : ''}. Declare it on the schema that contains the fields`,
    { code: 'INVALID_ARGUMENTS' },
  );
}

function collectSchemaDeps(
  builder: unknown,
  basePath: SchemaPath,
): RecordedDependency[] {
  // A dependencies() call that received extra arguments.
  if (builder instanceof DeclarationArguments) {
    rejectExtraArguments('dependencies', builder.args.slice(1), BUILDER_HINT);
  }
  if (!isFunction(builder)) {
    throw new EnforceSchemaError('dependencies() expects a function', {
      code: 'INVALID_ARGUMENTS',
    });
  }
  const recorded: RecordedDependency[] = [];
  runSchemaBuilder(builder, recorded, basePath);
  return recorded;
}

function runSchemaBuilder(
  builder: SchemaDependenciesBuilder<any>,
  recorded: RecordedDependency[],
  basePath: SchemaPath,
): void {
  try {
    const result = builder(createSchemaRefProxy([], recorded) as never);
    rejectAsyncBuilder(result);
  } catch (cause) {
    if (cause instanceof EnforceSchemaError) throw cause;
    const label = basePath.length ? `"${renderPath(basePath)}"` : 'The schema';
    const detail = cause instanceof Error ? `: ${cause.message}` : '';
    throw new EnforceSchemaError(
      `${label} dependencies() builder failed${detail}`,
      { cause, code: 'BUILDER_FAILED' },
    );
  }
}

function rejectAsyncBuilder(result: unknown) {
  if (isPromise(result)) {
    void Promise.resolve(result).catch(noop);
    throw new EnforceSchemaError(
      'dependencies() requires a synchronous builder',
      { code: 'ASYNC_BUILDER' },
    );
  }
}

function createSchemaRefProxy(
  segments: RawSegment[],
  recorded: RecordedDependency[],
  target: object = {},
): object {
  return new Proxy(target, {
    get(_target, prop) {
      if (prop === SCHEMA_REF) return segments;
      if (prop === 'dependsOn') {
        // Calling the member declares an edge. Reading it is a reference
        // to a literal field named "dependsOn", even at nested levels.
        return createSchemaRefProxy(
          [...segments, prop],
          recorded,
          (input: unknown, ...extra: unknown[]) => {
            rejectExtraArguments('dependsOn', extra, SOURCES_HINT);
            pushSchemaDep(segments, input, recorded);
          },
        );
      }
      if (prop === '$item') {
        return createSchemaRefProxy([...segments, ITEM_TOKEN], recorded);
      }
      return readSchemaRefProp(prop, segments, recorded);
    },
  });
}

function readSchemaRefProp(
  prop: string | symbol,
  segments: RawSegment[],
  recorded: RecordedDependency[],
): object | undefined {
  if (!isStringValue(prop)) return undefined;
  if (isUnsafeKey(prop)) {
    throw new EnforceSchemaError(
      `dependencies() cannot reference unsafe key "${prop}"`,
      { code: 'INVALID_REFERENCE' },
    );
  }
  return createSchemaRefProxy([...segments, prop], recorded);
}

function pushSchemaDep(
  target: RawSegment[],
  input: unknown,
  recorded: RecordedDependency[],
): void {
  if (!target.length) {
    throw new EnforceSchemaError(
      'The root schema cannot depend on another field; call dependsOn() on a field reference',
      { code: 'ROOT_DECLARATION' },
    );
  }
  const sources = asArray(input).map(extractSchemaRef);
  recorded.push({ target, sources });
}

function extractSchemaRef(value: unknown): RawSegment[] {
  const segments = isNode(value) ? Reflect.get(value, SCHEMA_REF) : undefined;
  if (!Array.isArray(segments) || !segments.length) {
    throw new EnforceSchemaError(
      'dependencies() expects field references from the scope proxy',
      { code: 'INVALID_REFERENCE' },
    );
  }
  return segments as RawSegment[];
}

function recordSchemaDep(
  rule: object,
  basePath: SchemaPath,
  rawTarget: RawSegment[],
  rawSources: RawSegment[][],
  context: GraphContext,
): void {
  const targets = resolveSchemaRefPaths(rule, basePath, rawTarget);
  for (const rawSource of rawSources) {
    const sources = resolveSchemaRefPaths(
      rule,
      basePath,
      rawSource,
      targets[0],
    );
    for (const target of targets) addMatchingEdges(sources, target, context);
  }
}

function addMatchingEdges(
  sources: SchemaPath[],
  target: SchemaPath,
  context: GraphContext,
): void {
  for (const source of sources) {
    if (sameItemBindings(source, target)) addEdge(source, target, context);
  }
}

/**
 * Item identity is positional, so a source and a target that share an item
 * position must agree on its collection kind: when a field may be either an
 * array or a record, an array row never relates to a record member.
 */
function sameItemBindings(source: SchemaPath, target: SchemaPath): boolean {
  const length = Math.min(source.length, target.length);
  for (let i = 0; i < length; i++) {
    const relation = compareSegments(source[i], target[i]);
    if (relation !== 'same') return relation === 'diverge';
  }
  return true;
}

function compareSegments(
  left: SchemaPath[number],
  right: SchemaPath[number],
): 'same' | 'diverge' | 'conflict' {
  if (isStringValue(left) || isStringValue(right)) {
    return left === right ? 'same' : 'diverge';
  }
  return left.binding === right.binding ? 'same' : 'conflict';
}

type Branch = { candidates: unknown[]; path: SchemaPath[number][] };

/**
 * Resolves a builder reference to schema paths. `$item` on a field that may
 * be an array or a record resolves once per collection kind, so the
 * reference yields one path for each.
 */
function resolveSchemaRefPaths(
  rule: object,
  basePath: SchemaPath,
  segments: RawSegment[],
  targetForError?: SchemaPath,
): SchemaPath[] {
  let branches: Branch[] = [{ candidates: [rule], path: [...basePath] }];
  for (const segment of segments) {
    const stepped = stepBranches(branches, segment);
    if (!stepped.next.length) {
      throwSchemaRefError(basePath, segments, stepped, targetForError);
    }
    branches = stepped.next;
  }
  return branches.map(branch => branch.path);
}

function stepBranches(
  branches: Branch[],
  segment: RawSegment,
): { next: Branch[]; missing: string; keys: string[] } {
  const next: Branch[] = [];
  const keys: string[] = [];
  for (const branch of branches) {
    const stepped = stepRawSegment(branch.candidates, segment);
    keys.push(...stepped.keys);
    for (const alternative of stepped.alternatives) {
      next.push({
        candidates: alternative.next,
        path: [...branch.path, alternative.segment],
      });
    }
  }
  return { next, missing: segment === ITEM_TOKEN ? '$item' : segment, keys };
}

type RawStep = {
  alternatives: Array<{ next: unknown[]; segment: SchemaPath[number] }>;
  keys: string[];
};

function stepRawSegment(candidates: unknown[], segment: RawSegment): RawStep {
  if (segment === ITEM_TOKEN) return stepItemToken(candidates);
  const { next, keys } = stepCandidates(candidates, segment);
  return { alternatives: next.length ? [{ next, segment }] : [], keys };
}

function stepItemToken(candidates: unknown[]): RawStep {
  const literal = stepCandidates(candidates, '$item');
  const bindings = itemBindings(candidates);
  if (literal.next.length) {
    rejectAmbiguousItem(bindings);
    return {
      alternatives: [{ next: literal.next, segment: '$item' }],
      keys: [],
    };
  }
  return {
    alternatives: bindings.map(binding => itemAlternative(candidates, binding)),
    keys: literal.keys,
  };
}

function rejectAmbiguousItem(bindings: ItemBinding[]): void {
  if (!bindings.length) return;
  throw new EnforceSchemaError(
    'dependencies() "$item" names both a field called "$item" and the members of a collection; rename the field',
    { code: 'AMBIGUOUS_COLLECTION' },
  );
}

function itemAlternative(
  candidates: unknown[],
  binding: ItemBinding,
): RawStep['alternatives'][number] {
  const segment: ItemSegment = { type: 'item', binding };
  return { next: stepCandidates(candidates, segment).next, segment };
}

/** Every collection kind among the candidates, in declaration order. */
function itemBindings(candidates: unknown[]): ItemBinding[] {
  const bindings = new Set<ItemBinding>();
  for (const candidate of candidates) {
    for (const rule of unwrap(candidate)) {
      const binding = bindingOf(meta(rule).kind);
      if (binding) bindings.add(binding);
    }
  }
  return [...bindings];
}

/** The collection kind a rule's members have, as written in a SchemaPath. */
function bindingOf(kind: string | undefined): ItemBinding | undefined {
  if (kind === 'isArrayOf') return 'array';
  return kind === 'record' ? 'record' : undefined;
}

function throwSchemaRefError(
  basePath: SchemaPath,
  segments: RawSegment[],
  stepped: { missing: string; keys: string[] },
  targetForError?: SchemaPath,
): never {
  const rendered = [...basePath, ...segments]
    .map(part => (part === ITEM_TOKEN ? '*' : renderSegment(part)))
    .join('.');
  const dependent = targetForError
    ? String(targetForError[targetForError.length - 1])
    : '';
  const suggestion = suggest(stepped.missing, stepped.keys, dependent);
  const hint = suggestion ? `. Did you mean "${suggestion}"?` : '';
  if (targetForError) {
    throw new EnforceSchemaError(
      `"${renderPath(targetForError)}" depends on unknown field "${rendered}"${hint}`,
      { code: 'UNKNOWN_REFERENCE' },
    );
  }
  throw new EnforceSchemaError(
    `dependencies() target "${rendered}" does not exist in schema${hint}`,
    { code: 'UNKNOWN_REFERENCE' },
  );
}

function renderSegment(segment: SchemaPath[number]): string {
  return isStringValue(segment) ? segment : '*';
}

function addEdge(
  source: SchemaPath,
  target: SchemaPath,
  context: GraphContext,
  effect: RelationshipEffect = 'invalidate',
): void {
  if (isSamePath(source, target)) return;
  const key = JSON.stringify([source, target, effect]);
  if (context.seen.has(key)) return;
  context.seen.add(key);
  context.relationships.push({ source, target, effect });
}

export function childrenOf(
  kind: string | undefined,
  children: unknown,
  path: SchemaPath,
): Array<[unknown, SchemaPath]> {
  const args = (children as unknown[]) ?? [];
  if (isShapeKind(kind)) {
    return shapeChildren(kind, args, path);
  }
  const handler = memberChildren[kind ?? ''];
  if (handler) return handler(args, path);
  return [];
}

type ChildrenHandler = (
  args: unknown[],
  path: SchemaPath,
) => Array<[unknown, SchemaPath]>;

function shapeChildren(
  kind: string | undefined,
  args: unknown[],
  path: SchemaPath,
): Array<[unknown, SchemaPath]> {
  return selectedEntries(kind, args, args[0]).map(([name, child]) => [
    child,
    [...path, name],
  ]);
}

function itemChildren(
  binding: ItemBinding,
  args: unknown[],
  path: SchemaPath,
): Array<[unknown, SchemaPath]> {
  return args.map(child => [child, [...path, { type: 'item', binding }]]);
}

const samePath: ChildrenHandler = (args, path) =>
  args.map(child => [child, path]);

// Compound and wrapper rules validate their inner rules at the same path.
const memberChildren: Record<string, ChildrenHandler> = {
  allOf: samePath,
  anyOf: samePath,
  compose: samePath,
  isArrayOf: (args, path) => itemChildren('array', args, path),
  // lazy() registers [resolve, factory]; resolve() caches the factory result.
  lazy: ([resolve], path) => [[resolveLazy(resolve, path), path]],
  noneOf: samePath,
  oneOf: samePath,
  optional: samePath,
  record: (args, path) => itemChildren('record', args.slice(-1), path),
  tuple: (args, path) =>
    args.map((child, index) => [child, [...path, String(index)]]),
};

// Resolving the graph runs lazy() factories, possibly at create(), so a
// failing factory is reported with the path it describes. A factory that
// returns no schema yet (an uninitialized binding) fails the same way rather
// than caching an empty graph: create() defers both until the first run.
function resolveLazy(resolve: unknown, path: SchemaPath): unknown {
  if (!isFunction(resolve)) return undefined;
  const schema = runLazyFactory(resolve, path);
  if (isNode(schema)) return schema;
  throw new EnforceSchemaError(
    `${pathLabel(path)} lazy() factory returned ${String(schema)} instead of a schema`,
    { code: 'LAZY_FACTORY' },
  );
}

function runLazyFactory(resolve: () => unknown, path: SchemaPath): unknown {
  try {
    return resolve();
  } catch (cause) {
    const detail = cause instanceof Error ? `: ${cause.message}` : '';
    throw new EnforceSchemaError(
      `${pathLabel(path)} lazy() factory failed${detail}`,
      { cause, code: 'LAZY_FACTORY' },
    );
  }
}

function pathLabel(path: SchemaPath): string {
  return path.length ? `"${renderPath(path)}"` : 'The schema root';
}

function isShapeKind(kind: string | undefined): boolean {
  return (
    kind === 'shape' ||
    kind === 'loose' ||
    kind === 'partial' ||
    kind === 'pick' ||
    kind === 'omit'
  );
}

function stepCandidates(
  candidates: unknown[],
  segment: SchemaPath[number],
): {
  next: unknown[];
  keys: string[];
} {
  const next: unknown[] = [];
  const keys: string[] = [];
  for (const candidate of candidates) {
    for (const rule of unwrap(candidate)) {
      const entries = stepRule(rule, segment);
      next.push(...entries.next);
      keys.push(...entries.keys);
    }
  }
  return { next, keys };
}

function stepRule(
  rule: object,
  segment: SchemaPath[number],
): {
  next: unknown[];
  keys: string[];
} {
  const info = meta(rule);
  const args = (info.children as unknown[]) ?? [];
  if (!isStringValue(segment)) return itemStep(info.kind, args, segment);
  if (info.kind === 'tuple') return tupleStep(args, segment);
  if (!isShapeKind(info.kind)) return { next: [], keys: [] };
  return shapeStep(info.kind, args, segment);
}

function tupleStep(
  args: unknown[],
  segment: string,
): {
  next: unknown[];
  keys: string[];
} {
  return {
    next: /^(0|[1-9]\d*)$/.test(segment)
      ? [args[Number(segment)]].filter(Boolean)
      : [],
    keys: [],
  };
}

// An item segment steps only into collections of its own kind.
function itemStep(
  kind: string | undefined,
  args: unknown[],
  segment: ItemSegment,
): {
  next: unknown[];
  keys: string[];
} {
  if (!kind || bindingOf(kind) !== segment.binding) {
    return { next: [], keys: [] };
  }
  return {
    next: memberChildren[kind](args, []).map(([child]) => child),
    keys: [],
  };
}

function shapeStep(
  kind: string | undefined,
  args: unknown[],
  segment: string,
): {
  next: unknown[];
  keys: string[];
} {
  const descriptor = ownDataDescriptor(args[0], segment);
  if (descriptor && isSelectedKey(kind, args, segment)) {
    return { next: [descriptor.value], keys: [] };
  }
  const available = selectedEntries(kind, args, args[0]);
  return {
    next: [],
    keys: available.map(([name]) => name),
  };
}

function ownDataDescriptor(
  value: unknown,
  key: string,
): PropertyDescriptor | undefined {
  if (!isNode(value) || isUnsafeKey(key)) return;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return isEnumerableData(descriptor) ? descriptor : undefined;
}

function isEnumerableData(
  descriptor: PropertyDescriptor | undefined,
): descriptor is PropertyDescriptor {
  return Boolean(descriptor?.enumerable && 'value' in descriptor);
}

function isSelectedKey(
  kind: string | undefined,
  args: unknown[],
  key: string,
): boolean {
  return kind !== 'pick' && kind !== 'omit'
    ? true
    : isPicked(kind, new Set(asArray(args[1])), key);
}

/** pick() keeps the listed keys; omit() keeps every other key. */
function isPicked(kind: 'pick' | 'omit', keys: Set<unknown>, key: string) {
  return kind === 'pick' ? keys.has(key) : !keys.has(key);
}

function isTransparent(kind: string | undefined): boolean {
  return kind === 'lazy' || memberChildren[kind ?? ''] === samePath;
}

/** Looks through wrappers, compounds and lazy() to the rules that own keys. */
function unwrap(rule: unknown): object[] {
  return unwrapRule(rule, new Set(), 0);
}

function unwrapRule(
  rule: unknown,
  seen: Set<object>,
  lazyDepth: number,
): object[] {
  if (!isNode(rule) || seen.has(recursionKey(rule))) return [];
  checkLazyDepth(lazyDepth);
  seen.add(recursionKey(rule));
  const { kind, children } = meta(rule);
  if (!isTransparent(kind)) return [rule];
  return childrenOf(kind, children, []).flatMap(([child]) =>
    unwrapRule(child, seen, nextLazyDepth(kind, lazyDepth)),
  );
}

export function isNode(value: unknown): value is object {
  return isObject(value) || isFunction(value);
}

function entries(value: unknown): Array<[string, unknown]> {
  if (!isNode(value)) return [];
  const result: Array<[string, unknown]> = [];
  for (const key of Object.keys(value)) {
    const descriptor = ownDataDescriptor(value, key);
    if (descriptor) result.push([key, descriptor.value]);
  }
  return result;
}

function selectedEntries(
  kind: string | undefined,
  args: unknown[],
  shape: unknown,
): Array<[string, unknown]> {
  const all = entries(shape);
  if (kind !== 'pick' && kind !== 'omit') return all;
  const keys = new Set(asArray(args[1]));
  return all.filter(([name]) => isPicked(kind, keys, name));
}

function clonePath(path: SchemaPath): SchemaPath {
  return path.map(part => (isStringValue(part) ? part : { ...part }));
}

function renderPath(path: SchemaPath): string {
  return path.map(part => (isStringValue(part) ? part : '*')).join('.');
}

function isSamePath(left: SchemaPath, right: SchemaPath): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function suggest(
  unknown: string,
  keys: string[],
  dependent: string,
): string | undefined {
  return keys
    .filter(key => key !== dependent)
    .map(key => ({ key, score: distance(key, unknown) }))
    .filter(item => item.score <= 2)
    .sort((a, b) => a.score - b.score)[0]?.key;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}
