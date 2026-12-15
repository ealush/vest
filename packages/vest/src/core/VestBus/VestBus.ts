import { CB, BusType, Failure, deferThrow } from 'vest-utils';
import { Bus, RuntimeEvents, TIsolate, VestRuntime } from 'vestjs-runtime';

import { useOmitOptionalFields } from '../../hooks/optional/omitOptionalFields';
import { TIsolateSuite } from '../isolate/IsolateSuite/IsolateSuite';
import {
  useRunDoneCallbacks,
  useRunFieldCallbacks,
  useRunSyncFieldCallbacks,
} from '../../suite/runCallbacks';
import { TFieldName } from '../../suiteResult/SuiteResultTypes';
import {
  useExpireSuiteResultCache,
  useResetCallbacks,
  useResetSuite,
} from '../Runtime';
import { TestWalker } from '../isolate/IsolateTest/TestWalker';
import { VestTest } from '../isolate/IsolateTest/VestTest';

import { useOnTestStart, useRegisterSubtree } from '../isolate/registerTests';
import {
  KEPT_VALUES,
  SCHEMA_OUTPUT,
  useSchemaIsolate,
} from '../../suiteResult/schemaIsolate';
import { useRegistryBusEvents } from '../test/TestRegistry';

import { Events } from './BusEvents';

// eslint-disable-next-line max-statements, max-lines-per-function
export function useInitVestBus() {
  const VestBus = Bus.useBus<VestEvents>();

  useRegistryBusEvents(VestBus);

  // Invalidate suite result cache on test start to prevent stale cache from
  // affecting test exclusion logic (see https://github.com/ealush/vest/issues/1157).
  VestBus.on('TEST_RUN_STARTED', () => {
    useExpireSuiteResultCache();
  });

  VestBus.on('ISOLATE_ENTER', (isolate: TIsolate) => {
    if (VestTest.is(isolate)) {
      useOnTestStart(isolate);
    }
  });

  VestBus.on('ISOLATE_RECONCILED', (isolate: TIsolate) => {
    useRegisterSubtree(isolate);
  });

  VestBus.on('ISOLATE_DONE', (isolate: TIsolate) => {
    if (VestTest.is(isolate)) {
      VestBus.emit('TEST_COMPLETED', isolate);
    }
  });

  VestBus.on('TEST_COMPLETED', () => {
    useExpireSuiteResultCache();
  });

  VestBus.on('ASYNC_ISOLATE_DONE', (isolate: TIsolate) => {
    if (VestRuntime.useIsStable()) useOmitOptionalFields();
    if (VestTest.is(isolate)) {
      if (!VestTest.isCanceled(isolate).unwrap()) {
        const { fieldName } = VestTest.getData(isolate);

        useRunFieldCallbacks(fieldName);
        useRunDoneCallbacks();
      }
    }

    if (VestRuntime.useIsStable()) {
      VestBus.emit('ALL_RUNNING_TESTS_FINISHED');
    }
  });

  VestBus.on('DONE_TEST_OMISSION_PASS', () => {
    /* We NEED to refresh the cache here. Don't ask */
    useExpireSuiteResultCache();
  });

  // Called when all the tests, including async, are done running
  VestBus.on('ALL_RUNNING_TESTS_FINISHED', () => {
    // resolve the suite's promise
    const root = VestRuntime.useAvailableRoot<TIsolateSuite>();
    if (root) {
      root.data.resolver();
    }
  });

  VestBus.on('DEFER_THROW', (failure: Failure<any, any>) => {
    failure.mapError(deferThrow);
  });

  VestBus.on('RESET_FIELD', (fieldName: TFieldName) => {
    useExpireSuiteResultCache();

    TestWalker.resetField(fieldName);
    useClearSchemaPass(fieldName);
  });

  VestBus.on('SUITE_RUN_STARTED', () => {});

  VestBus.on('INITIALIZING_CALLBACKS', () => {
    useExpireSuiteResultCache();
    useResetCallbacks();
  });

  VestBus.on('SUITE_CALLBACK_RUN_FINISHED', () => {
    useExpireSuiteResultCache();
    useOmitOptionalFields();

    if (VestRuntime.useIsStable()) {
      // When no more async tests are running, emit the done event
      VestBus.emit('ALL_RUNNING_TESTS_FINISHED');
    }

    useRunSyncFieldCallbacks();
    useRunDoneCallbacks();
  });

  VestBus.on('REMOVE_FIELD', (fieldName: TFieldName) => {
    useExpireSuiteResultCache();

    TestWalker.removeTestByFieldName(fieldName);
    useClearSchemaPass(fieldName);
  });

  VestBus.on('RESET_SUITE', () => {
    useResetSuite();
  });

  return {
    subscribe,
  };

  function subscribe<T extends keyof VestEvents>(
    event: T,
    cb: (payload: VestEvents[T]) => void,
  ): CB<void>;
  function subscribe(cb: CB): CB<void>;
  function subscribe(
    ...args: [event: keyof VestEvents, cb: CB] | [cb: CB]
  ): CB<void> {
    const [cb, event] = args.reverse() as [CB, keyof VestEvents];

    // @ts-ignore - Argument type mismatch due to wildcard handling complexity
    return VestBus.on(event ?? '*', () => {
      cb();
    }).off;
  }
}

export function useEmit(): BusType<VestEvents>['emit'];
export function useEmit<T extends keyof VestEvents>(
  event: T,
  ...args: VestEvents[T] extends void
    ? [payload?: VestEvents[T]]
    : [payload: VestEvents[T]]
): void;
export function useEmit(event?: keyof VestEvents, data?: any): any {
  return Bus.useEmit<VestEvents>(event!, data);
}

export function usePrepareEmitter<T extends keyof VestEvents>(
  event: T,
): (arg: VestEvents[T]) => void {
  return Bus.usePrepareEmitter<VestEvents>(event);
}

export type VestEvents = Events & RuntimeEvents;

export type Subscribe = {
  <T extends keyof VestEvents>(
    event: T,
    cb: (payload: VestEvents[T]) => void,
  ): CB<void>;
  (cb: CB): CB<void>;
};

/**
 * Schema fields have no tests to reset, so resetting or removing a top-level
 * schema field withdraws its schema verdict. Like a required test that has not
 * run, a withdrawn field keeps the suite invalid until it passes again.
 */
function resolveSchemaField(
  fields: string[] | undefined,
  fieldName: TFieldName,
): string | undefined {
  if (!fields) return undefined;
  const name = String(fieldName);
  if (fields.includes(name)) return name;
  const [topLevel] = name.split(/[.[]/);
  return fields.includes(topLevel) ? topLevel : undefined;
}

function useClearSchemaPass(fieldName: TFieldName) {
  const data = useSchemaIsolate()?.data;
  const topLevel = resolveSchemaField(data?.schemaFields, fieldName);
  if (!topLevel || !data) return;
  data.withdrawnSchemaFields = Array.from(
    new Set<string>(data.withdrawnSchemaFields).add(topLevel),
  );
  data.schemaPassed = false;
  data.schemaWithdrawn = true;
  (data as Record<PropertyKey, unknown>)[SCHEMA_OUTPUT] = undefined;
  dropKeptValue(data as Record<PropertyKey, unknown>, topLevel);
}

function dropKeptValue(data: Record<PropertyKey, unknown>, field: string) {
  if (!data[KEPT_VALUES]) return;
  const kept = { ...(data[KEPT_VALUES] as Record<string, unknown>) };
  delete kept[field];
  data[KEPT_VALUES] = kept;
}
