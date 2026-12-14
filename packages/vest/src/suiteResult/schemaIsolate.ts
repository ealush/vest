import { VestRuntime } from 'vestjs-runtime';

export const ROOT_SCHEMA_FIELD = '__root__';

/** The isolate holding the last run's schema results. */
export function useSchemaIsolate() {
  return VestRuntime.useAvailableRoot()?.children?.find(
    child => child?.data?.schemaValidation,
  );
}
