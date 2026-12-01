/** Opt-in relationship resolution for n4s schemas. */
import { describeSchema } from '../relationshipGraph';
import { installDescribe } from '../ruleMeta';

installDescribe(describeSchema);

export { EnforceSchemaError } from '../relationshipGraph';
/**
 * @internal Package integration contract used by `vest/relationships`. The
 * `__` prefix marks exports that are not public API: they may change in any
 * release, and only the vest version published with this n4s may call them.
 */
export { validateRelationshipFields as __validateRelationshipFields } from '../relationshipValidation';
/**
 * @internal Package integration contract used by `vest/relationships`
 * (not public API, see `__validateRelationshipFields`):
 * resolves and caches a schema's graph, throwing for invalid declarations,
 * without the defensive copy `schema.describe()` returns.
 */
export { resolveGraph as __resolveRelationships } from '../relationshipGraph';
export { resolveAffected } from '../relationshipPlanner';
export type { ConcretePath } from '../relationshipPlanner';
export type {
  CheckDependencies,
  DeclaredDependencies,
  DependencyResolver,
  Description,
  FieldReference,
  Relationship,
  SchemaPath,
  Scope,
} from '../ruleMeta';
