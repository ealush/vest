/** Opt-in relationship resolution for n4s schemas. Importing it has no side effects. */
export { describeSchema, EnforceSchemaError } from '../relationshipGraph';
export type { EnforceSchemaErrorCode } from '../relationshipGraph';
export { resolveAffected } from '../relationshipPlanner';
export type { ConcretePath } from '../relationshipPlanner';
export type {
  DependencyRefNode,
  DependencyRefTarget,
  DependencyScope,
  Description,
  Relationship,
  RelationshipEffect,
  SchemaDependenciesBuilder,
  SchemaPath,
} from '../ruleMeta';
