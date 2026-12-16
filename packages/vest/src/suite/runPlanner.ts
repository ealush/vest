import type { KeptValues } from './keptSchemaValues';

export type SchemaRunResult = {
  readonly message?: string;
  readonly pass: boolean;
  readonly path?: readonly string[];
  readonly type?: unknown;
};

export type SchemaCoverage = 'complete' | 'focused';
export type SchemaRun = [SchemaRunResult[] | undefined, SchemaCoverage];
export type FailureScope = (path: readonly string[] | undefined) => boolean;

/**
 * How a `vest/relationships` suite runs its schema. The planner lives in
 * that entry; the core runner only calls these hooks, so suites from `vest`
 * carry none of its code.
 */
export type RelationshipPlan = {
  /** Fields whose tests are skipped, clearing their verdicts. */
  blocked: string[];
  /** The schema's declared top-level fields, when it declares them. */
  fields?: string[];
  /** Names passed to changed(); set only for changed runs. */
  changed?: string[];
  /** The user tests a changed run selects, as an `only` list. */
  only?: string[];
  /** Which schema verdicts the run replaces, given focus's own (null: all). */
  evaluated: (focus: FailureScope | null) => FailureScope | null;
  /**
   * The run's schema results, given the focused parse, a complete-parse
   * attempt, and whether earlier failures remain outside the run.
   */
  results: (
    parse: () => SchemaRun,
    tryComplete: () => SchemaRunResult[] | null,
    retainsFailures: boolean,
  ) => SchemaRun;
  /** A changed run's callback input and parsed data without a complete pass. */
  data?: () => { input: unknown; parsed: unknown };
  /** Updates the kept values of the fields the plan checked. */
  kept: (previous: KeptValues) => KeptValues;
};

export type RunPlanner = (
  schema: unknown,
  data: unknown,
  modifiers: { changed?: unknown; only?: unknown; skip?: unknown },
) => RelationshipPlan;
