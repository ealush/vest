import { assign, isEmpty } from 'vest-utils';
import { VestRuntime } from 'vestjs-runtime';

import { useIsStrictSchemaSuite, useSuiteResultCache } from '../core/Runtime';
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
import { keptOutputOf } from '../suite/keptSchemaValues';

import { useSchemaIsolate } from './schemaIsolate';
import { suiteResultIssues } from './standardSchemaIssues';

// A dump can move between suites. Keep sensitive or cyclic data local to
// the suite that produced it, even if two suites share the same root.
type RunData = {
  schema: unknown;
  output: unknown;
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
  const strict = useIsStrictSchemaSuite();
  applySchemaVerdict(summary, schemaData, strict);
  return buildRunView(summary, schema, { data, schemaData, strict });
}

function buildRunView<F extends string, G extends string, S, D>(
  summary: SuiteSummary<F, G, D, S>,
  schema: unknown,
  {
    data,
    schemaData,
    strict,
  }: { data?: RunData; schemaData: SchemaData; strict: boolean },
): SuiteResult<F, G, S, D> {
  if (data) {
    summary.run = data.run as typeof summary.run;
    return buildView(summary, data.schema, data.output);
  }
  // A resumed suite has no run metadata of its own: only the schema verdict
  // tells whether its parsed data was complete.
  summary.run = {
    ...summary.run,
    parseCoverage:
      schema && !schemaData.schemaCompletePassed ? 'partial' : 'complete',
  };
  return buildView(
    summary,
    schema,
    restoredOutput(summary, schema, schemaData, strict),
  );
}

/**
 * A resumed suite's output: the whole output its last run established. It
 * isn't serialized, so a suite resumed from serialized state has none. Its
 * fields keep their verdicts, and so does a suite with tests, as released. A
 * schema-only suite, or a strict one, isn't valid until a run establishes its
 * output again, so its valid result always has its output.
 */
function restoredOutput(
  summary: { tests: object; valid: boolean | null },
  schema: unknown,
  schemaData: SchemaData,
  strict: boolean,
): unknown {
  if (!schema || !schemaData.schemaValidation) return undefined;
  const kept = keptOutputOf(schemaData);
  withholdWithoutOutput(summary, !!kept, strict);
  return kept?.value;
}

function withholdWithoutOutput(
  summary: { tests: object; valid: boolean | null },
  hasOutput: boolean,
  strict: boolean,
): void {
  if (!hasOutput && needsOutput(summary, strict)) summary.valid = false;
}

function needsOutput(summary: { tests: object }, strict: boolean): boolean {
  return strict || isEmpty(summary.tests);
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
  schemaCompletePassed?: boolean;
  schemaPassed?: boolean;
  schemaValidation?: boolean;
  schemaWithdrawn?: boolean;
};

function useSchemaData(): SchemaData {
  return useSchemaIsolate()?.data ?? {};
}

// A withdrawn schema field keeps a suite invalid until it is validated again.
// A strict suite is valid only with an established output: tests alone cannot
// make it valid. Without tests, an established output is enough.
function applySchemaVerdict(
  summary: { tests: object; valid: boolean | null },
  { schemaPassed, schemaValidation, schemaWithdrawn }: SchemaData,
  strict: boolean,
) {
  if (!schemaValidation) return;
  if (failsVerdict({ schemaPassed, schemaWithdrawn }, strict)) {
    summary.valid = summary.valid && false;
  } else if (isSchemaOnlyPass(summary, schemaPassed)) {
    summary.valid = true;
  }
}

function failsVerdict(
  { schemaPassed, schemaWithdrawn }: SchemaData,
  strict: boolean,
): boolean {
  return strict ? !schemaPassed : !!schemaWithdrawn;
}

function isSchemaOnlyPass(summary: { tests: object }, passed?: boolean) {
  return !!passed && isEmpty(summary.tests);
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
