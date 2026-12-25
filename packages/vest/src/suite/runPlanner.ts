export type SchemaRunResult = {
  readonly message?: string;
  readonly pass: boolean;
  readonly path?: readonly string[];
  readonly type?: unknown;
};

export type SchemaCoverage = 'complete' | 'focused';
export type SchemaRun = [SchemaRunResult[] | undefined, SchemaCoverage];
export type RetainedFailure = { readonly path?: readonly string[] };
/** What earlier runs left on the suite. */
export type EarlierRuns<R> = {
  /** Every failure, with those the run's own checks replace. */
  failures: R[];
  /** The data of the previous run's schema isolate. */
  state: Record<PropertyKey, unknown>;
};
export type FailureScope = (path: readonly string[] | undefined) => boolean;

export type SettledRun = {
  /** The run passed a complete parse of its own input. */
  complete: boolean;
  passing: boolean;
  fields: string[];
  input: unknown;
  results: SchemaRunResult[] | undefined;
  modifiers: { only?: unknown; skip?: unknown };
  /** The data of the previous run's schema isolate. */
  previous: Record<PropertyKey, unknown>;
  /** This run's parsed value. */
  value: unknown;
  /** The output of a complete parse of `data`, when it passes. */
  parse: (data: unknown) => { value: unknown } | undefined;
};

export type SchemaSettlement = {
  /** The established output, which an in-memory `dump()` restores. */
  output: { value: unknown } | undefined;
  /** The suite's value. */
  value: unknown;
  /** Fields still withdrawn by `resetField()` or `remove()`. */
  remaining: string[];
  /** Data to keep on the schema isolate for later runs. */
  state: Record<PropertyKey, unknown>;
};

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
   * attempt, the earlier failures the run keeps, and what earlier runs left.
   * Returns the failures it still keeps when that differs.
   */
  results: <R extends RetainedFailure>(
    parse: () => SchemaRun,
    tryComplete: () => SchemaRunResult[] | null,
    retained: R[],
    earlier: () => EarlierRuns<R>,
  ) => [...SchemaRun, R[]?];
  /** A changed run's callback input and parsed data without a complete pass. */
  data?: () => { input: unknown; parsed: unknown };
  /** `blocked` in every spelling a test name may use. */
  blocks?: string[];
  /** What run.focus reports when `only` lists several spellings of a name. */
  reported?: { only: string[] };
  /** What the suite keeps for later runs, and the output that establishes. */
  settle: (run: SettledRun) => SchemaSettlement;
};

export type RunPlanner = (
  schema: unknown,
  data: unknown,
  modifiers: {
    changed?: unknown;
    only?: unknown;
    skip?: unknown;
    onlyGroup?: ReadonlySet<unknown>;
    skipGroup?: ReadonlySet<unknown>;
  },
) => RelationshipPlan;
