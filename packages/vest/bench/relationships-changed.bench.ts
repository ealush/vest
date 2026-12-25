import { bench, describe } from 'vitest';

import { create } from '../src/exports/relationships';
import { enforce, test } from '../src/vest';

const wideFields: Record<string, ReturnType<typeof enforce.isString>> = {
  source: enforce.isString(),
};
for (let i = 0; i < 2000; i++) {
  wideFields[`dependent${i}`] = enforce.isString();
}
const wideData = Object.fromEntries(
  Object.keys(wideFields).map(key => [key, 'ok']),
);
const wideSchema = enforce.shape(wideFields).dependencies($ => {
  const scope = $ as Record<string, any>;
  for (let i = 0; i < 2000; i++) {
    scope[`dependent${i}`].dependsOn(scope.source);
  }
});
const wideSuite = create(() => test('source', () => true), wideSchema);
const sparseSuite = create(() => test('dependent500', () => true), wideSchema);
const retainedFields = Object.keys(wideData).slice(0, 750);
const retainedSuite = create(() => {
  for (const field of retainedFields) test(field, () => true);
}, wideSchema);
retainedSuite.run(wideData);

const partialFields: Record<string, ReturnType<typeof enforce.isString>> = {};
for (let i = 0; i < 1000; i++) {
  partialFields[`field${i}`] = enforce.isString();
}
const partialData = Object.fromEntries(
  Object.keys(partialFields).map(key => [key, 'ok']),
);
const partialSuite = create(
  () => test('field500', () => true),
  enforce.partial(partialFields),
);

const builderFields: Record<string, ReturnType<typeof enforce.isString>> = {
  source: enforce.isString(),
};
for (let i = 0; i < 500; i++) {
  builderFields[`dependent${i}`] = enforce.isString();
}
const builderSchema = enforce.shape(builderFields).dependencies($ => {
  const scope = $ as Record<string, any>;
  for (let i = 0; i < 500; i++) {
    scope[`dependent${i}`].dependsOn(scope.source);
  }
});
const builderData = Object.fromEntries(
  Object.keys(builderFields).map(key => [key, 'ok']),
);
const builderSuite = create(() => test('source', () => true), builderSchema);

const directSourceFields: Record<string, any> = {
  amount: enforce.isNumeric().toNumber(),
  confirm: enforce.isNumeric().toNumber(),
};
for (let i = 0; i < 1000; i++) {
  directSourceFields[`extra${i}`] = enforce.isString();
}
const directSourceData = Object.fromEntries(
  Object.keys(directSourceFields).map(key => [
    key,
    key === 'amount' || key === 'confirm' ? '42' : 'ok',
  ]),
);
const directSourceSuite = create(
  data => test('confirm', () => data.amount === data.confirm),
  enforce.shape(directSourceFields).dependencies($ => {
    const scope = $ as Record<string, any>;
    scope.confirm.dependsOn(scope.amount);
  }),
);

const rowsData = {
  currency: 'USD',
  rows: Array.from({ length: 1000 }, () => ({ price: 1 })),
};
const rowsSchema = enforce
  .shape({
    currency: enforce.isString(),
    rows: enforce.isArrayOf(enforce.shape({ price: enforce.isNumber() })),
  })
  .dependencies($ => {
    $.rows.$item.price.dependsOn($.currency);
  });
const rowsSuite = create(() => test('currency', () => true), rowsSchema);
const singleRowSuite = create(() => {
  for (let i = 0; i < rowsData.rows.length; i++) {
    test(`rows.${i}.price`, () => true);
  }
}, rowsSchema);
singleRowSuite.run(rowsData);

const aggregateSchema = enforce
  .shape({
    rows: enforce.isArrayOf(enforce.shape({ amount: enforce.isNumber() })),
    total: enforce.isNumber(),
  })
  .dependencies($ => {
    $.total.dependsOn($.rows.$item.amount);
  });
const aggregateAfterRemoval = {
  rows: Array.from({ length: 999 }, () => ({ amount: 1 })),
  total: 999,
};
const aggregateSuite = create(() => test('total', () => true), aggregateSchema);

describe('schema relationships changed run', () => {
  bench('I1 full run: 2,000 dependents', () => {
    wideSuite.run(wideData);
  });
  bench('I1 changed: 2,000 dependents', () => {
    wideSuite.changed('source').run(wideData);
  });
  bench('I2 full run: 1,000 rows', () => {
    rowsSuite.run(rowsData);
  });
  bench('I2 changed: 1,000 rows', () => {
    rowsSuite.changed('currency').run(rowsData);
  });
  bench('sparse changed: 1 of 2,000 fields', () => {
    sparseSuite.changed('dependent500').run(wideData);
  });
  bench('retained changed: 1 of 750 retained tests', () => {
    retainedSuite.changed('dependent500').run(wideData);
  });
  bench('single-row changed: 1 of 1,000 rows', () => {
    singleRowSuite.changed('rows.500.price').run(rowsData);
  });
  bench('partial() root changed: 1 of 1,000 fields', () => {
    partialSuite.changed('field500').run(partialData);
  });
  bench('builder changed: 500 dependents', () => {
    builderSuite.changed('source').run(builderData);
  });
  bench(
    'direct-source changed: 1 target + 1 coerced source of 1,002 fields',
    () => {
      directSourceSuite.changed('confirm').run(directSourceData);
    },
  );
  bench('removed-row aggregate invalidation: 999 remaining rows', () => {
    aggregateSuite.changed('rows.999').run(aggregateAfterRemoval);
  });
});
