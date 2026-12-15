import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { create as createPlain, enforce, test } from 'vest';
import { create, resolveAffected } from 'vest/relationships';

function wideSchema() {
  return builderWideSchema(2000);
}

function builderWideSchema(count = 500) {
  const fields = { source: enforce.isString() };
  for (let i = 0; i < count; i++) fields['dependent' + i] = enforce.isString();
  return enforce.shape(fields).dependencies($ => {
    for (let i = 0; i < count; i++) $['dependent' + i].dependsOn($.source);
  });
}

function partialWideSchema(count = 1000) {
  const fields = {};
  for (let i = 0; i < count; i++) fields['field' + i] = enforce.isString();
  return enforce.partial(fields);
}

function directSourceSchema(count = 1000) {
  const fields = {
    amount: enforce.isNumeric().toNumber(),
    confirm: enforce.isNumeric().toNumber(),
  };
  for (let i = 0; i < count; i++) fields['extra' + i] = enforce.isString();
  return enforce.shape(fields).dependencies($ => {
    $.confirm.dependsOn($.amount);
  });
}

function fixture(schema, data, field, fields = [field]) {
  let calls = 0;
  const pass = () => {
    calls++;
    return true;
  };
  const callback = () => {
    for (const name of fields) test(name, pass);
  };
  const full = create(callback, schema);
  const changed = create(callback, schema);
  // Seed real previous verdicts before measuring incremental reconciliation.
  changed.run(data);
  calls = 0;
  if (changed.changed(field).run(data).testCount < fields.length || calls !== 1)
    throw new Error('Missing retained tests');

  return {
    full: () => full.run(data),
    changed: () => changed.changed(field).run(data),
  };
}

function elapsed(run, count = 200) {
  const start = performance.now();
  for (let i = 0; i < count; i++) run();
  return (performance.now() - start) / count;
}

function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

function compare({ full, changed }, iterations = 200) {
  for (let i = 0; i < Math.ceil(iterations * 1.5); i++) {
    full();
    changed();
  }
  const pairs = Array.from({ length: 9 }, (_, i) => {
    if (i % 2) {
      const b = elapsed(changed, iterations);
      return [elapsed(full, iterations), b];
    }
    return [elapsed(full, iterations), elapsed(changed, iterations)];
  });
  const fullMs = median(pairs.map(pair => pair[0]));
  const changedMs = median(pairs.map(pair => pair[1]));
  return { fullMs, changedMs, ratio: changedMs / fullMs };
}

const schema = wideSchema();
const data = Object.fromEntries(
  ['source', ...Array.from({ length: 2000 }, (_, i) => 'dependent' + i)].map(
    key => [key, 'ok'],
  ),
);
const rowSchema = enforce
  .shape({
    currency: enforce.isString(),
    rows: enforce.isArrayOf(enforce.shape({ price: enforce.isNumber() })),
  })
  .dependencies($ => {
    $.rows.$item.price.dependsOn($.currency);
  });
const rows = {
  currency: 'USD',
  rows: Array.from({ length: 1000 }, () => ({ price: 1 })),
};
const cold = Array.from({ length: 7 }, () => {
  const fresh = wideSchema();
  return elapsed(() => resolveAffected(fresh, ['source'], data), 1);
});
const builderSchema = builderWideSchema();
const builderCold = Array.from({ length: 7 }, () => {
  const fresh = builderWideSchema();
  return elapsed(() => resolveAffected(fresh, ['source'], data), 1);
});
const partialSchema = partialWideSchema();
const partialData = Object.fromEntries(
  Array.from({ length: 1000 }, (_, i) => ['field' + i, 'ok']),
);
const directSchema = directSourceSchema();
const directData = {
  amount: '42',
  confirm: '42',
  ...Object.fromEntries(
    Array.from({ length: 1000 }, (_, i) => ['extra' + i, 'ok']),
  ),
};
const aggregateFields = {
  rows: enforce.isArrayOf(enforce.shape({ amount: enforce.isNumber() })),
  total: enforce.isNumber(),
};
for (let i = 0; i < 800; i++) aggregateFields['extra' + i] = enforce.isString();
const aggregateSchema = enforce.shape(aggregateFields).dependencies($ => {
  $.total.dependsOn($.rows.$item.amount);
});
const aggregateAfterRemoval = {
  rows: Array.from({ length: 199 }, () => ({ amount: 1 })),
  total: 199,
  ...Object.fromEntries(
    Array.from({ length: 800 }, (_, i) => ['extra' + i, 'ok']),
  ),
};
const focusedSuiteFull = create(() => test('dependent500', () => true), schema);
const focusedSuiteOnly = create(() => test('dependent500', () => true), schema);
const results = {
  I1: compare(fixture(schema, data, 'source'), 300),
  I2: compare(fixture(rowSchema, rows, 'currency'), 300),
  // One target and its input among two thousand unrelated schema fields.
  sparse: compare(fixture(schema, data, 'dependent500'), 60),
  retained: compare(
    fixture(schema, data, 'dependent500', Object.keys(data).slice(0, 750)),
    25,
  ),
  singleRow: compare(
    fixture(
      rowSchema,
      rows,
      'rows.500.price',
      rows.rows.map((_, i) => 'rows.' + i + '.price'),
    ),
    25,
  ),
  partialRoot: compare(fixture(partialSchema, partialData, 'field500'), 60),
  directSource: compare(fixture(directSchema, directData, 'confirm'), 60),
  removedRow: compare(
    fixture(aggregateSchema, aggregateAfterRemoval, 'rows.199', ['total']),
    60,
  ),
  focusedOnly: compare(
    {
      full: () => focusedSuiteFull.run(data),
      changed: () => focusedSuiteOnly.only('dependent500').run(data),
    },
    60,
  ),
  coldGraphMs: median(cold),
  warmPlanningMs: elapsed(() => resolveAffected(schema, ['source'], data)),
  builderColdGraphMs: median(builderCold),
  builderWarmPlanningMs: elapsed(() =>
    resolveAffected(builderSchema, ['source'], data),
  ),
  // Full n4s validation fails fast; changed validates every selected top-level
  // field. This exposes the different work without gating an invalid-data ratio.
  invalidWide: compare(
    fixture(wideSchema(), { ...data, dependent0: 1 }, 'source'),
  ),
};
Object.assign(results, realisticScenarios());
const baselineIndex = process.argv.indexOf('--baseline');
if (baselineIndex >= 0) {
  const baselinePath = process.argv[baselineIndex + 1];
  if (!baselinePath) {
    throw new Error('--baseline requires a path argument');
  }
  results.I3 = compareOnlyRows(baselinePath);
}
process.stdout.write(JSON.stringify(results, null, 2) + '\n');
// Ratios are changed-run time over a full run of the same suite.
//
// A passing changed run checks its selected paths and their sources, then
// parses the whole input once so the callback and `value` get the complete
// parsed output. Its schema work is therefore about one full parse; what it
// saves is the user tests it doesn't run. Limits are about 1.5x the measured
// steady state, as headroom for GC and host jitter.
const GATES = {
  // Many user tests and one selected field: well under a full run
  // (measured 0.66-0.67).
  retained: 1,
  singleRow: 1,
  // One target among 2,000 fields, one user test (measured ~0.5).
  sparse: 0.75,
  // Small suites where the complete parse dominates both runs
  // (measured 1.0-1.2).
  partialRoot: 1.5,
  directSource: 1.5,
  removedRow: 1.75,
  // I1 and I2 select every field: per-path checks for all of them, then the
  // complete parse (measured 2.2 and 2.9).
  I1: 3.25,
  I2: 4.25,
  I3: 1.15,
};
const failures = Object.entries(GATES).filter(
  ([name, limit]) => results[name] && results[name].ratio > limit,
);
// Realistic scenarios: changed run over a plain `vest` full run of the same
// suite (`ratio`), and absolute milliseconds, so paths that slow down
// together can't hide behind a steady ratio. Measured locally: ratio
// 0.72-0.78, changed run 2.5-2.9 ms, full-run overhead 1.04x. Most of a changed
// run is Vest's per-test registration and reconciliation of every test,
// including the ones it skips (in eager mode each test also scans the
// suite's failures), not schema work. Ratio limits keep a changed run cheaper
// than a plain full run; absolute limits are about 4x the local times, for
// slower CI hosts.
const REALISTIC_GATES = {
  formIdentical: { ratio: 1, changedMs: 11 },
  formFreshSame: { ratio: 1, changedMs: 11 },
  formFreshChanged: { ratio: 1, changedMs: 11 },
  formNestedRow: { ratio: 1, changedMs: 11 },
  formAlternating: { ratio: 1, changedMs: 11 },
};
for (const [name, limit] of Object.entries(REALISTIC_GATES)) {
  const result = results[name];
  if (result.ratio > limit.ratio) failures.push([`${name}.ratio`, limit.ratio]);
  if (result.changedMs > limit.changedMs)
    failures.push([`${name}.changedMs`, limit.changedMs]);
}
// Relationship planning must not make full runs much slower than plain vest.
if (results.formFullOverhead.ratio > 1.5)
  failures.push(['formFullOverhead', 1.5]);
// Absolute changed-run budgets (ms), about 4x the local steady state, so a
// changed run that slows down along with its full run still fails.
const CHANGED_MS = {
  retained: 100,
  singleRow: 140,
  sparse: 10,
  partialRoot: 7,
  directSource: 4,
  removedRow: 8,
  I1: 35,
  I2: 27,
};
for (const [name, limit] of Object.entries(CHANGED_MS)) {
  if (results[name] && results[name].changedMs > limit)
    failures.push([`${name}.changedMs`, limit]);
}
if (results.warmPlanningMs > 10) failures.push(['warmPlanningMs', 10]);
if (results.builderWarmPlanningMs > 10)
  failures.push(['builderWarmPlanningMs', 10]);
if (failures.length) {
  process.stderr.write(
    `Over budget: ${failures
      .map(([name, limit]) => `${name} (limit ${limit})`)
      .join(', ')}\n`,
  );
  process.exitCode = 1;
}

/**
 * A 200-field form with relationships and business tests that cost real
 * time. Each scenario measures one changed field against a full run of a
 * plain `vest` suite (no relationships) on the same input, with inputs as
 * forms produce them: the same object, fresh objects, changed values, a
 * changed nested row, and alternating valid and invalid values.
 */
function realisticScenarios() {
  const fields = {
    confirm: enforce.isString(),
    email: enforce.isString().matches(/^[^@]+@[^@]+$/),
    password: enforce.isString().longerThanOrEquals(8),
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString(),
        price: enforce.isNumeric().toNumber(),
      }),
    ),
  };
  for (let i = 0; i < 196; i++) fields['field' + i] = enforce.isString();
  const schema = () =>
    enforce.shape(fields).dependencies($ => {
      $.confirm.dependsOn($.password);
      $.rows.$item.price.dependsOn($.rows.$item.country);
    });
  // Deterministic CPU work standing in for a business rule.
  const work = value => {
    let hash = 0;
    const text = String(value).repeat(20);
    for (let i = 0; i < text.length; i++)
      hash = (hash * 31 + text.charCodeAt(i)) | 0;
    return hash !== 1;
  };
  const callback = data => {
    test('email', () => work(data.email));
    test('password', () => work(data.password));
    test('confirm', () => data.confirm === data.password);
    data.rows.forEach((row, i) =>
      test(`rows.${i}.price`, () => work(row.price)),
    );
    for (let i = 0; i < 196; i++)
      test('field' + i, () => work(data['field' + i]));
  };
  const base = () => ({
    confirm: 'hunter22',
    email: 'a@b.c',
    password: 'hunter22',
    rows: Array.from({ length: 20 }, () => ({ country: 'US', price: '10' })),
    ...Object.fromEntries(
      Array.from({ length: 196 }, (_, i) => ['field' + i, 'value' + i]),
    ),
  });
  const identical = base();
  let n = 0;
  const inputs = {
    formIdentical: ['email', () => identical],
    formFreshSame: ['email', () => base()],
    formFreshChanged: [
      'email',
      () => ({ ...base(), email: `u${n++ % 50}@b.c` }),
    ],
    formNestedRow: [
      'rows.7.price',
      () => {
        const data = base();
        data.rows[7] = { country: 'US', price: String(n++ % 50) };
        return data;
      },
    ],
    formAlternating: [
      'email',
      () => ({ ...base(), email: n++ % 2 ? 'a@b.c' : 'invalid' }),
    ],
  };
  const plain = createPlain(callback, schema());
  const related = create(callback, schema());
  const out = {};
  for (const [name, [field, input]] of Object.entries(inputs)) {
    const suite = create(callback, schema());
    suite.run(input());
    const [fullMs, changedMs] = interleave(
      () => plain.run(input()),
      () => suite.changed(field).run(input()),
      100,
    );
    out[name] = { fullMs, changedMs, ratio: changedMs / fullMs };
  }
  const [plainMs, relatedMs] = interleave(
    () => plain.run(base()),
    () => related.run(base()),
    100,
  );
  out.formFullOverhead = {
    fullMs: plainMs,
    changedMs: relatedMs,
    ratio: relatedMs / plainMs,
  };
  return out;
}

// Median of alternating samples of two runs, after a warm-up.
function interleave(first, second, iterations) {
  for (let i = 0; i < 30; i++) {
    first();
    second();
  }
  const a = [];
  const b = [];
  for (let round = 0; round < 7; round++) {
    a.push(elapsed(first, Math.ceil(iterations / 7)));
    b.push(elapsed(second, Math.ceil(iterations / 7)));
  }
  return [median(a), median(b)];
}

function compareOnlyRows(baseline) {
  const directory = path.dirname(fileURLToPath(import.meta.url));
  const worker = path.join(
    directory,
    'fixtures/relationships-only-benchmark.cjs',
  );
  const current = path.resolve(directory, '..');
  const sample = root => {
    const ms = Number(
      execFileSync(process.execPath, [worker, path.resolve(root)], {
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    );
    if (!(ms > 0)) throw new Error('Missing only() benchmark sample');
    return ms;
  };
  // Isolate package versions and module formats so V8's shared call-site
  // feedback and the opt-in graph allocations cannot contaminate ordinary runs.
  const pairs = Array.from({ length: 9 }, (_, i) => {
    if (i % 2) {
      const b = sample(current);
      return [sample(baseline), b];
    }
    return [sample(baseline), sample(current)];
  });
  const fullMs = median(pairs.map(pair => pair[0]));
  const changedMs = median(pairs.map(pair => pair[1]));
  return { fullMs, changedMs, ratio: changedMs / fullMs };
}
