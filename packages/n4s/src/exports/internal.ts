/**
 * @internal Package integration contracts between n4s and vest. Not public
 * API: they may change in any release, and only the vest version published
 * with this n4s may use them.
 */
import { resolveGraph } from '../relationshipGraph';

export { isLazyFactoryError } from '../relationshipError';
export { resolveNamed } from '../relationshipPlanner';
export {
  checkRelationshipPaths,
  declaredFields,
  relationshipsWithin,
} from '../relationshipValidation';
export type {
  ConcreteRelationship,
  PathCheck,
} from '../relationshipValidation';

/**
 * Resolves and caches a schema's graph, throwing for invalid declarations.
 * Returns the cached, deeply frozen graph without the copy that
 * `describeSchema()` makes.
 */
export const resolveRelationships = resolveGraph;
