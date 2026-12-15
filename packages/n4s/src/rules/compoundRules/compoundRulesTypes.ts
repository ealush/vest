/**
 * Compound rules type declarations.
 */
import './allOf';
import './anyOf';
import './noneOf';
import './oneOf';

import type { LooseRuleMessage } from '../../ruleMeta';
import type { RuleInstance } from '../../utils/RuleInstance';

import type {
  AllOfRuleInstance,
  AnyOfRuleInstance,
  NoneOfRuleInstance,
  OneOfRuleInstance,
} from './compoundRules';

/**
 * Type mappings for compound rule lazy API return types. `.message()` keeps
 * the compound rule's output type.
 */
export type CompoundRuleLazyTypes = {
  allOf: <T>(...rules: any[]) => AllOfRuleInstance<T> & LooseRuleMessage<T>;
  anyOf: <Rules extends RuleInstance<any>[]>(
    ...rules: Rules
  ) => AnyOfRuleInstance<Rules[number]['infer']> &
    LooseRuleMessage<Rules[number]['infer']>;
  noneOf: <T>(...rules: any[]) => NoneOfRuleInstance<T> & LooseRuleMessage<T>;
  oneOf: <Rules extends RuleInstance<any>[]>(
    ...rules: Rules
  ) => OneOfRuleInstance<Rules[number]['infer']> &
    LooseRuleMessage<Rules[number]['infer']>;
};
