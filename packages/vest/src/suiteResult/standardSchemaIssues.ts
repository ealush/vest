import { isStringValue } from 'vest-utils';
import type { StandardSchemaV1 } from 'vest-utils/standardSchemaSpec';

import { ROOT_SCHEMA_FIELD } from '../suite/retainedSchemaFailures';

const DEFAULT_MESSAGE = 'Validation failed';

type Failure = { fieldName: string; message?: string };

/**
 * `result.issues`: one issue per failure, with the field name as its single
 * path segment, as released (`['rows.0.name']`).
 */
export function suiteResultIssues(
  errors: readonly Failure[],
): StandardSchemaV1.Issue[] {
  return issuesOf(errors, fieldName => [fieldName]);
}

/**
 * The Standard Schema adapter: dotted names split into segments, and an
 * unnamed test (`test('', ...)`) reported as a form-level issue, as released.
 */
export function standardSchemaIssues(
  errors: readonly Failure[],
): StandardSchemaV1.Issue[] {
  return issuesOf(errors, fieldName =>
    fieldName ? fieldName.split('.') : undefined,
  );
}

function issuesOf(
  errors: readonly Failure[],
  pathOf: (fieldName: string) => string[] | undefined,
): StandardSchemaV1.Issue[] {
  return errors.map(({ fieldName, message }) => {
    const path = isRoot(fieldName) ? undefined : pathOf(fieldName);
    const issue = { message: messageOf(message) };
    return path ? { ...issue, path } : issue;
  });
}

// An empty message is as unhelpful to a consumer as a missing one.
function messageOf(message: unknown): string {
  return isStringValue(message) && message ? message : DEFAULT_MESSAGE;
}

// A failure of the input as a whole has no path; the root test name is
// Vest's own and must not reach consumers as a property.
function isRoot(fieldName: string | undefined): boolean {
  return fieldName === ROOT_SCHEMA_FIELD || fieldName === undefined;
}
