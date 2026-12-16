/**
 * Schema rules type declarations.
 */
import './isArrayOf';
import './loose';
import './optional';
import './partial';
import './pick';
import './omit';
import './shape';
import './record';
import './tuple';

import type {
  LooseRuleMessage,
  OmittedSchema,
  PickedSchema,
  SchemaDependenciesMethod,
  SchemaRuleMessage,
} from '../../ruleMeta';
import type { RuleInstance } from '../../utils/RuleInstance';
import { MultiTypeInput, MultiTypeInputArgs } from './schemaRulesTypes';

import type {
  IsArrayOfRuleInstance,
  LazyRuleInstance,
  LooseRuleInstance,
  OptionalRuleInstance,
  PartialRuleInstance,
  PickRuleInstance,
  OmitRuleInstance,
  ShapeRuleInstance,
  RecordRuleInstance,
  TupleRuleInstance,
} from './schemaRules';
import type { ShapeType } from './shape';

/**
 * Type mappings for schema rule lazy API return types
 */
export type SchemaRuleLazyTypes = {
  isArrayOf: <Rules extends RuleInstance<any, any>[]>(
    ...rules: Rules
  ) => IsArrayOfRuleInstance<MultiTypeInput<Rules>, MultiTypeInputArgs<Rules>>;
  list: <Rules extends RuleInstance<any, any>[]>(
    ...rules: Rules
  ) => IsArrayOfRuleInstance<MultiTypeInput<Rules>, MultiTypeInputArgs<Rules>>;
  lazy: <T>(
    factory: () => RuleInstance<T, any>,
  ) => LazyRuleInstance<T> & LooseRuleMessage<T>;
  loose: <S extends Record<string, RuleInstance<any>>>(
    schema: S,
  ) => LooseRuleInstance<S> &
    SchemaRuleMessage &
    SchemaDependenciesMethod<ShapeType<S>>;
  optional: <R extends RuleInstance<any>>(
    rule: R,
  ) => OptionalRuleInstance<R['infer']> & SchemaRuleMessage;
  partial: <S extends Record<string, RuleInstance<any>>>(
    schema: S,
  ) => PartialRuleInstance<S> &
    SchemaRuleMessage &
    SchemaDependenciesMethod<Partial<ShapeType<S>>>;
  pick: <
    S extends Record<string, RuleInstance<any>>,
    const K extends readonly string[] | string = string[] | string,
  >(
    schema: S,
    keys: K,
  ) => PickRuleInstance<PickedSchema<S, K>> &
    SchemaRuleMessage &
    SchemaDependenciesMethod<ShapeType<PickedSchema<S, K>>>;
  omit: <
    S extends Record<string, RuleInstance<any>>,
    const K extends readonly string[] | string = string[] | string,
  >(
    schema: S,
    keys: K,
  ) => OmitRuleInstance<OmittedSchema<S, K>> &
    SchemaRuleMessage &
    SchemaDependenciesMethod<ShapeType<OmittedSchema<S, K>>>;
  shape: <S extends Record<string, RuleInstance<any>>>(
    schema: S,
  ) => ShapeRuleInstance<S> &
    SchemaRuleMessage &
    SchemaDependenciesMethod<ShapeType<S>>;
  record: {
    <V extends RuleInstance<any, any>>(
      valueRule: V,
    ): RecordRuleInstance<never, V> & SchemaRuleMessage;
    <K extends RuleInstance<string, any>, V extends RuleInstance<any, any>>(
      keyRule: K,
      valueRule: V,
    ): RecordRuleInstance<K, V> & SchemaRuleMessage;
  };
  tuple: <Rules extends RuleInstance<any, any>[]>(
    ...rules: Rules
  ) => TupleRuleInstance<Rules> & SchemaRuleMessage;
};
