import { assign, isEmpty } from 'vest-utils';
import { VestRuntime } from 'vestjs-runtime';

import { useSuiteResultCache } from '../core/Runtime';
import { TIsolateSuite } from '../core/isolate/IsolateSuite/IsolateSuite';
import { Severity } from './Severity';
import {
  SuiteResult,
  SuiteSummary,
  TFieldName,
  TGroupName,
  TSchema,
} from './SuiteResultTypes';
import { suiteSelectors } from './selectors/suiteSelectors';
import { useProduceSuiteSummary } from './selectors/useProduceSuiteSummary';
import { useSchemaIsolate } from './schemaIsolate';
import { suiteResultIssues } from './standardSchemaIssues';

// A dump can move between suites. Keep sensitive or cyclic data local to
// the suite that produced it, even if two suites share the same root.
type RunData = {
  schema: unknown;
  output: unknown;
  sourceInput?: unknown;
  run: SuiteSummary<string, string, unknown, any>['run'];
};
const runs = new WeakMap<object, WeakMap<object, RunData>>();

function useRuns() {
  const state = VestRuntime.useXAppData();
  let roots = runs.get(state);
  if (!roots) {
    roots = new WeakMap<object, RunData>();
    runs.set(state, roots);
  }
  return roots;
}

export function useSetRunData(data: RunData): void {
  useRuns().set(VestRuntime.useAvailableRoot(), data);
}

export function usePreviousRunData(): RunData | undefined {
  return useRuns().get(VestRuntime.useAvailableRoot());
}

export function useCreateSuiteResult<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema = undefined,
  D = unknown,
>(schema?: S): SuiteResult<F, G, S, D> {
  return useSuiteResultCache<F, G, S, D>(() =>
    useBuildSuiteResult<F, G, S, D>(schema),
  );
}

function useBuildSuiteResult<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema,
  D,
>(schema?: S): SuiteResult<F, G, S, D> {
  const data = useRuns().get(VestRuntime.useAvailableRoot());
  const summary = useProduceSuiteSummary<F, G, D, S>();
  const schemaData = useSchemaData();
  applySchemaVerdict(
    summary,
    !!schemaData.schemaWithdrawn,
    !!schemaData.schemaPassed,
  );
  return buildRunView(summary, schema, data);
}

function buildRunView<F extends string, G extends string, S, D>(
  summary: SuiteSummary<F, G, D, S>,
  schema: unknown,
  data?: RunData,
): SuiteResult<F, G, S, D> {
  if (data) {
    summary.run = data.run as typeof summary.run;
    return buildView(summary, data.schema, data.output);
  }
  return buildView(summary, schema, undefined);
}

function buildView<F extends string, G extends string, S, D>(
  summary: SuiteSummary<F, G, D, S>,
  schema: unknown,
  output: unknown,
): SuiteResult<F, G, S, D> {
  const resultBody = constructSuiteResultObject<F, G, S, D>(summary, output);
  const result = assign(resultBody as SuiteResult<F, G, S, D>, {
    dump: VestRuntime.persist(VestRuntime.useAvailableRoot<TIsolateSuite>),
    types: (schema
      ? {
          input: summary.run.data.raw,
          output: summary.valid ? output : undefined,
        }
      : undefined) as SuiteResult<F, G, S, D>['types'],
  }) as SuiteResult<F, G, S, D>;

  Object.defineProperty(result, 'run', {
    enumerable: false,
    value: Object.freeze(summary.run),
  });

  return Object.freeze(result);
}

type SchemaData = {
  schemaPassed?: boolean;
  schemaWithdrawn?: boolean;
};

function useSchemaData(): SchemaData {
  return useSchemaIsolate()?.data ?? {};
}

function applySchemaVerdict(
  summary: { tests: object; valid: boolean | null },
  schemaWithdrawn: boolean,
  schemaPassed: boolean,
) {
  if (schemaWithdrawn) {
    summary.valid = summary.valid && false;
  } else if (schemaPassed && isEmpty(summary.tests)) {
    summary.valid = true;
  }
}

export function constructSuiteResultObject<
  F extends TFieldName,
  G extends TGroupName,
  S extends TSchema = undefined,
  D = unknown,
>(
  summary: SuiteSummary<F, G, D, S>,
  outputData?: any,
): Omit<SuiteResult<F, G, S, D>, 'dump' | 'types'> {
  const { valid, ...summaryWithoutValid } = summary;
  const selectors = suiteSelectors<F, G>(summary);

  const common = assign(summaryWithoutValid, selectors);

  if (valid === true) {
    return {
      ...common,
      valid: true,
      value: outputData,
    };
  } else if (valid === false) {
    const issues = suiteResultIssues(summary[Severity.ERRORS]);

    return {
      ...common,
      valid: false,
      issues,
    };
  }

  // valid is null
  return {
    ...common,
    valid: null as null,
  };
}
