import { VestRuntime } from 'vestjs-runtime';

export const ROOT_SCHEMA_FIELD = '__root__';

/** The isolate holding the last run's schema results. */
export function useSchemaIsolate() {
  return VestRuntime.useAvailableRoot()?.children?.find(
    child => child?.data?.schemaValidation,
  );
}

/**
 * The established output of the last run's complete parse, kept on the schema
 * isolate's data: an in-memory `dump()` restores exactly this value, whatever
 * the schema root is. A symbol key, so serialization drops it.
 */
export const SCHEMA_OUTPUT = Symbol();

export function schemaOutputOfData(
  data: object | undefined,
): { value: unknown } | undefined {
  return (data as Record<symbol, { value: unknown } | undefined> | undefined)?.[
    SCHEMA_OUTPUT
  ];
}

/**
 * The inputs a `vest/relationships` suite keeps between runs, by top-level
 * field, on the schema isolate's data. Declared here so withdrawing a field
 * can drop its input without loading the code that keeps them.
 */
export const KEPT_VALUES = Symbol();
