#!/usr/bin/env node
/**
 * TypeScript type-checker performance profiler for Vest/n4s schemas.
 *
 * Measures `tsc --noEmit --extendedDiagnostics` across three 80-field fixtures:
 * - plain: ordinary schema with zero relationship declarations (tracks baseline tax)
 * - wrapped: dependencies() over optional(), anyOf(), .message() and a constrained array
 * - builder: schema.dependencies($ => ...) across flat, nested, and $item paths
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC_BIN = path.join(ROOT, 'node_modules/typescript/bin/tsc');
const rootTsconfig = JSON.parse(
  readFileSync(path.join(ROOT, 'tsconfig.json'), 'utf8'),
);

function buildPaths() {
  const paths = {};
  for (const [key, values] of Object.entries(
    rootTsconfig.compilerOptions.paths ?? {},
  )) {
    paths[key] = values.map(value => path.resolve(ROOT, value));
  }
  const entries = {
    anyone: 'packages/anyone/src/anyone.ts',
    context: 'packages/context/src/context.ts',
    n4s: 'packages/n4s/src/n4s.ts',
    'n4s/relationships': 'packages/n4s/src/exports/relationships.ts',
    vast: 'packages/vast/src/vast.ts',
    vest: 'packages/vest/src/vest.ts',
    'vest/relationships': 'packages/vest/src/exports/relationships.ts',
    'vest-utils': 'packages/vest-utils/src/vest-utils.ts',
    'vestjs-runtime': 'packages/vestjs-runtime/src/vestjs-runtime.ts',
  };
  for (const [key, target] of Object.entries(entries)) {
    paths[key] = [path.resolve(ROOT, target)];
  }
  return paths;
}

function generatePlainFixture(count = 80) {
  const fields = [];
  const data = [];
  for (let i = 0; i < count; i++) {
    const isEven = i % 2 === 0;
    fields.push(
      isEven
        ? `  field${i}: enforce.isString().longerThan(1),`
        : `  field${i}: enforce.isNumeric().toNumber(),`,
    );
    data.push(isEven ? `  field${i}: 'ok',` : `  field${i}: '42',`);
  }
  return [
    "import { create, enforce, test } from 'vest';",
    'export const schema = enforce.shape({',
    ...fields,
    '});',
    'export const suite = create(data => {',
    "  test('field0', () => { enforce(data.field0).isString(); });",
    "  test('field1', () => { enforce(data.field1).isNumber(); });",
    '}, schema);',
    'export const result = suite.run({',
    ...data,
    '});',
  ].join('\n');
}

function wrappedRule(index) {
  const templates = [
    "enforce.optional(enforce.isString()).message('bad')",
    "enforce.anyOf(enforce.isString(), enforce.isNumber()).message('bad')",
    'enforce.isNumeric().toNumber()',
    "enforce.isString().longerThan(1).message('bad')",
  ];
  return templates[index % templates.length];
}

// Declarations through wrapped rules, nested paths, $item and .message().
function generateWrappedFixture(count = 80) {
  const fields = [
    '  accountType: enforce.isString(),',
    '  currency: enforce.isString(),',
    '  rows: enforce.isArrayOf(',
    '    enforce.shape({',
    '      country: enforce.isString(),',
    '      state: enforce.isString(),',
    '      price: enforce.isNumber(),',
    '    }),',
    "  ).minLength(1).message('at least one row'),",
  ];
  const wiring = [
    '  $.rows.$item.state.dependsOn([$.rows.$item.country, $.accountType]);',
    '  $.rows.$item.price.dependsOn($.currency);',
  ];
  const data = [
    "  accountType: 'business',",
    "  currency: 'USD',",
    "  rows: [{ country: 'US', state: 'NY', price: 10 }],",
  ];
  for (let i = 0; i < count - 3; i++) {
    const dep = i === 0 ? 'accountType' : `field${i - 1}`;
    fields.push(`  field${i}: ${wrappedRule(i)},`);
    wiring.push(`  $.field${i}.dependsOn($.${dep});`);
    data.push(i % 4 === 2 ? `  field${i}: '42',` : `  field${i}: 'ok',`);
  }
  return [
    "import { enforce, test } from 'vest';",
    "import { create, describeSchema, resolveAffected } from 'vest/relationships';",
    'export const schema = enforce',
    '  .shape({',
    ...fields,
    '  })',
    '  .dependencies($ => {',
    ...wiring,
    '  });',
    'export const description = describeSchema(schema);',
    "export const affected = resolveAffected(schema, 'accountType', {});",
    'export const suite = create(data => {',
    "  test('field0', () => { enforce(data.field0).isString(); });",
    '}, schema);',
    "export const result = suite.changed('accountType').run({",
    ...data,
    '});',
  ].join('\n');
}

function builderField(index) {
  const isEven = index % 2 === 0;
  return {
    data: isEven ? `  field${index}: 'ok',` : `  field${index}: '42',`,
    rule: isEven
      ? `  field${index}: enforce.isString(),`
      : `  field${index}: enforce.isNumeric().toNumber(),`,
  };
}

function generateBuilderFixture(count = 80) {
  const fields = [
    '  accountType: enforce.isString(),',
    '  currency: enforce.isString(),',
    '  rows: enforce.isArrayOf(',
    '    enforce.shape({',
    '      country: enforce.isString(),',
    '      state: enforce.isString(),',
    '      price: enforce.isNumber(),',
    '    }),',
    '  ),',
  ];
  const wiring = [
    '  $.rows.$item.state.dependsOn([$.rows.$item.country, $.accountType]);',
    '  $.rows.$item.price.dependsOn($.currency);',
  ];
  const data = [
    "  accountType: 'business',",
    "  currency: 'USD',",
    "  rows: [{ country: 'US', state: 'NY', price: 10 }],",
  ];
  for (let i = 0; i < count - 3; i++) {
    const entry = builderField(i);
    const dep = i === 0 ? 'accountType' : `field${i - 1}`;
    fields.push(entry.rule);
    wiring.push(`  $.field${i}.dependsOn($.${dep});`);
    data.push(entry.data);
  }
  return [
    "import { enforce, test } from 'vest';",
    "import { create, describeSchema, resolveAffected } from 'vest/relationships';",
    'export const schema = enforce',
    '  .shape({',
    ...fields,
    '  })',
    '  .dependencies($ => {',
    ...wiring,
    '  });',
    'export const description = describeSchema(schema);',
    "export const affected = resolveAffected(schema, 'accountType', {});",
    'export const suite = create(data => {',
    "  test('field0', () => { enforce(data.field0).isString(); });",
    '}, schema);',
    "export const result = suite.changed('accountType').run({",
    ...data,
    '});',
  ].join('\n');
}

function parseDiagnostics(output) {
  const number = label => {
    const match = output.match(new RegExp(`${label}:\\s+([\\d.]+)`));
    return match ? Number(match[1]) : null;
  };
  return {
    checkTimeSec: number('Check time'),
    instantiations: number('Instantiations'),
    memoryUsedK: number('Memory used'),
    totalTimeSec: number('Total time'),
    types: number('Types'),
  };
}

function measureFixture(dir, name, content, paths) {
  const file = path.join(dir, `${name}.ts`);
  const config = path.join(dir, `tsconfig.${name}.json`);
  writeFileSync(file, content);
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        ...rootTsconfig.compilerOptions,
        baseUrl: ROOT,
        declaration: false,
        lib: ['esnext', 'dom'],
        noEmit: true,
        paths,
        skipLibCheck: true,
        types: [],
      },
      files: [file],
    }),
  );
  const output = execFileSync(
    process.execPath,
    [TSC_BIN, '-p', config, '--noEmit', '--extendedDiagnostics'],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  return parseDiagnostics(output);
}

function metricFailure(name, metric, value, limit) {
  return value === null || value > limit
    ? `${name}.${metric}=${value} (limit ${limit})`
    : null;
}

function checkBudgets(results, budgets) {
  const failures = [];
  for (const [name, limit] of Object.entries(budgets)) {
    const sample = results[name];
    const items = [
      metricFailure(
        name,
        'instantiations',
        sample.instantiations,
        limit.instantiations,
      ),
      metricFailure(
        name,
        'checkTimeSec',
        sample.checkTimeSec,
        limit.checkTimeSec,
      ),
    ];
    failures.push(...items.filter(Boolean));
  }
  return failures;
}

const tempDir = mkdtempSync(path.join(tmpdir(), 'vest-type-perf-'));
try {
  const paths = buildPaths();
  const results = {
    builder: measureFixture(
      tempDir,
      'builder',
      generateBuilderFixture(80),
      paths,
    ),
    wrapped: measureFixture(
      tempDir,
      'wrapped',
      generateWrappedFixture(80),
      paths,
    ),
    plain: measureFixture(tempDir, 'plain', generatePlainFixture(80), paths),
  };
  process.stdout.write(JSON.stringify(results, null, 2) + '\n');

  const failures = checkBudgets(results, {
    builder: { checkTimeSec: 10, instantiations: 250000 },
    wrapped: { checkTimeSec: 10, instantiations: 250000 },
    plain: { checkTimeSec: 10, instantiations: 150000 },
  });
  if (failures.length) {
    process.stderr.write(`Type-perf over budget: ${failures.join(', ')}\n`);
    process.exitCode = 1;
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
