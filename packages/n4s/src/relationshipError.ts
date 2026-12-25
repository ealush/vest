/**
 * Why a relationship declaration was rejected. Codes are stable: match on
 * `error.code` rather than on the message, which may be reworded.
 */
export type EnforceSchemaErrorCode =
  | 'UNKNOWN_REFERENCE'
  | 'ROOT_DECLARATION'
  | 'RECURSIVE_DECLARATION'
  | 'LAZY_DEPTH'
  | 'LAZY_FACTORY'
  | 'ASYNC_BUILDER'
  | 'INVALID_ARGUMENTS'
  | 'INVALID_REFERENCE'
  | 'BUILDER_FAILED'
  | 'AMBIGUOUS_COLLECTION';

export type EnforceSchemaErrorOptions = {
  cause?: unknown;
  code?: EnforceSchemaErrorCode;
};

export class EnforceSchemaError extends Error {
  name = 'EnforceSchemaError';
  /** Why the declaration was rejected. */
  readonly code?: EnforceSchemaErrorCode;

  constructor(message: string, options?: EnforceSchemaErrorOptions) {
    super(message, options?.cause === undefined ? undefined : options);
    this.code = options?.code;
  }
}

/**
 * A `lazy()` factory that failed or returned no schema may only refer to a
 * binding that is not initialized yet, so it can succeed on a later attempt.
 * Duck-typed so that errors from another copy of n4s classify the same way.
 */
export function isLazyFactoryError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.name === 'EnforceSchemaError' &&
    (error as { code?: unknown }).code === 'LAZY_FACTORY'
  );
}

/** Rejects arguments past the one a relationship method accepts. */
export function rejectExtraArguments(
  method: string,
  extra: readonly unknown[],
  hint: string,
): void {
  if (!extra.length) return;
  throw new EnforceSchemaError(
    `${method}() takes a single argument, received ${extra.length + 1}. ${hint}`,
    { code: 'INVALID_ARGUMENTS' },
  );
}
