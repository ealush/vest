import { Nullable, isEmptySet, isNotEmptySet, isNullish } from 'vest-utils';

import { closestExists } from '../IsolateWalker';
import { useAvailableRoot } from '../VestRuntime';
import { TIsolate } from './Isolate';

/**
 * A registry index, mapping group keys (like field names) to sets of isolates.
 */
export type RegistryIndex = Map<string, Set<TIsolate>>;

/**
 * Configuration for a registry category.
 */
export type RegistryCategoryConfig = {
  predicate: (isolate: TIsolate) => boolean;
  getKey: (isolate: TIsolate) => string;
};

/**
 * Updates the registration of an isolate in all relevant indices based on provided predicates.
 *
 * @param isolate - The isolate node to update.
 * @param predicates - A record of category keys and their corresponding predicate configurations.
 */
export function useUpdateRegistry(
  isolate: TIsolate,
  predicates: Record<string, RegistryCategoryConfig>,
) {
  const root = useGetAvailableRoot();

  if (!root) return;

  // A root's registry only indexes isolates in that root's own tree. An
  // isolate from an earlier tree (such as a pending test that a newer run
  // cancels) can still change status while this root is active; it is removed
  // rather than indexed, so it never counts toward this root's state.
  const isInTree = closestExists(isolate, node => node === root);

  for (const key in predicates) {
    const config = predicates[key];

    setIndexMembership(
      useEnsureRegistryIndex(root, key),
      config.getKey(isolate),
      isolate,
      isInTree && config.predicate(isolate),
    );
  }
}

/**
 * Retrieves isolates from the registry based on a category and an optional key.
 */
export function useGetFromRegistry(
  category: string,
  key?: string,
): Set<TIsolate> {
  const root = useGetAvailableRoot();
  if (!root) return new Set();

  const index = useEnsureRegistryIndex(root, category);

  // An empty string is a valid key (a form-level test), so only a missing key
  // falls through to "all keys".
  if (!isNullish(key)) {
    return index.get(key) ?? new Set();
  }

  const allNodes = new Set<TIsolate>();
  index.forEach(set => set.forEach(node => allNodes.add(node)));
  return allNodes;
}

/**
 * Checks if the registry contains any isolates for a given category and optional key.
 */
export function useHasFromRegistry(category: string, key?: string): boolean {
  return isNotEmptySet(useGetFromRegistry(category, key));
}

/**
 * Removes all entries for a specific key from the registry.
 */
export function useRemoveFieldFromRegistry(key: string): void {
  const root = useGetAvailableRoot();

  if (!root) return;

  useForEachRegistryIndex(root, index => index.delete(key));
}

/**
 * Clears all registry entries from the root isolate.
 */
export function useClearRegistry(root: TIsolate) {
  useForEachRegistryIndex(root, index => index.clear());
}

// Internal Helpers

const GENERIC_REGISTRY_KEY = '_generic';

function useGetAvailableRoot(): TIsolate | undefined {
  try {
    return useAvailableRoot();
  } catch {
    return undefined;
  }
}

function setIndexMembership(
  index: RegistryIndex,
  key: Nullable<string>,
  isolate: TIsolate,
  isMatching: boolean,
) {
  if (isMatching) {
    useAddNodeToRegistryIndex(index, key, isolate);
  } else {
    useRemoveNodeFromRegistryIndex(index, key, isolate);
  }
}

function useEnsureRegistryIndex(
  root: TIsolate,
  category: string,
): RegistryIndex {
  const registryKey = `registry_${category}`;

  if (!root.data[registryKey]) {
    useDefineEnumerable(root.data, registryKey, new Map());
  }

  return root.data[registryKey];
}

function useForEachRegistryIndex(
  root: TIsolate,
  callback: (index: RegistryIndex) => void,
) {
  for (const key in root.data) {
    if (key.startsWith('registry_')) {
      callback(root.data[key]);
    }
  }
}

function useAddNodeToRegistryIndex(
  index: RegistryIndex,
  key: Nullable<string>,
  isolate: TIsolate,
) {
  const indexKey = key ?? GENERIC_REGISTRY_KEY;
  let entry = index.get(indexKey);

  if (!entry) {
    entry = new Set();
    index.set(indexKey, entry);
  }

  entry.add(isolate);
}

function useRemoveNodeFromRegistryIndex(
  index: RegistryIndex,
  key: Nullable<string>,
  isolate: TIsolate,
) {
  const indexKey = key ?? GENERIC_REGISTRY_KEY;
  const entry = index.get(indexKey);

  if (entry) {
    entry.delete(isolate);
    if (isEmptySet(entry)) {
      index.delete(indexKey);
    }
  }
}

function useDefineEnumerable(obj: any, key: string, value: any) {
  Object.defineProperty(obj, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}
