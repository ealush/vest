import {
  CB,
  CacheApi,
  TinyState,
  cache,
  seq,
  createTinyState,
} from 'vest-utils';
import { IReconciler, VestRuntime } from 'vestjs-runtime';

import {
  SuiteResult,
  TFieldName,
  TGroupName,
  TSchema,
} from '../suiteResult/SuiteResultTypes';

import type { RunPlanner } from '../suite/runPlanner';

import { TIsolateSuite } from './isolate/IsolateSuite/IsolateSuite';
import { useReprocessTree } from './isolate/registerTests';

export type DoneCallback = (res: SuiteResult<TFieldName, TGroupName>) => void;
type FieldCallbacks = Record<string, DoneCallbacks>;

type DoneCallbacks = Array<DoneCallback>;

type StateExtra = {
  doneCallbacks: TinyState<DoneCallbacks>;
  fieldCallbacks: TinyState<FieldCallbacks>;
  suiteId: string;
  suiteResultCache: CacheApi<SuiteResult<TFieldName, TGroupName, TSchema>>;
  planner?: RunPlanner;
  strict?: boolean;
};
const createSuiteResultCache = () =>
  cache<SuiteResult<TFieldName, TGroupName, TSchema>>();

export function useCreateVestState({
  VestReconciler,
  planner,
  strict,
}: {
  VestReconciler: IReconciler;
  planner?: RunPlanner;
  strict?: boolean;
}) {
  const stateRef: StateExtra = {
    doneCallbacks: createTinyState<DoneCallbacks>(() => []),
    fieldCallbacks: createTinyState<FieldCallbacks>(() => ({})),
    planner,
    strict,
    suiteId: seq(),
    suiteResultCache: createSuiteResultCache(),
  };

  return VestRuntime.createRef(VestReconciler, stateRef);
}

function useVestState() {
  return VestRuntime.useXAppData<StateExtra>();
}

export function useDoneCallbacks() {
  return useVestState().doneCallbacks();
}

export function useFieldCallbacks() {
  return useVestState().fieldCallbacks();
}

/** The relationship planner of a suite from `vest/relationships`. */
export function useRunPlanner(): RunPlanner | undefined {
  return useVestState().planner;
}

/**
 * Strict schema validity, for suites from `vest/relationships`: a schema suite
 * is valid only with an established output, so every schema field must have
 * passed, and a suite resumed from serialized state is valid only after a run
 * establishes its output again. Suites from `vest` keep the released rules.
 */
export function useIsStrictSchemaSuite(): boolean {
  return !!useVestState().strict;
}

function useSuiteId() {
  return useVestState().suiteId;
}

export function useSuiteResultCache<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema = undefined,
  D = unknown,
>(action: CB<SuiteResult<F, G, S, D>>): SuiteResult<F, G, S, D> {
  const suiteResultCache = useVestState().suiteResultCache;

  return suiteResultCache([useSuiteId()], action) as SuiteResult<F, G, S, D>;
}

export function usePreviousSuiteResult<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema = undefined,
  D = unknown,
>(): SuiteResult<F, G, S, D> | undefined {
  const suiteResultCache = useVestState().suiteResultCache;
  return suiteResultCache.get([useSuiteId()])?.[1] as unknown as
    | SuiteResult<F, G, S, D>
    | undefined;
}

export function useExpireSuiteResultCache() {
  const suiteResultCache = useVestState().suiteResultCache;
  suiteResultCache.invalidate([useSuiteId()]);
}

export function useResetCallbacks() {
  const [, , resetDoneCallbacks] = useDoneCallbacks();
  const [, , resetFieldCallbacks] = useFieldCallbacks();

  resetDoneCallbacks();
  resetFieldCallbacks();
}

export function useResetSuite() {
  useExpireSuiteResultCache();
  useResetCallbacks();
  VestRuntime.reset();
}

export function useLoadSuite(rootNode: TIsolateSuite): void {
  VestRuntime.useSetHistoryRoot(rootNode);

  useReprocessTree(rootNode);

  useExpireSuiteResultCache();
}
