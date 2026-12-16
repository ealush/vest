import { enforce } from 'n4s';
import { describe, expect, it } from 'vitest';

import { test, type SuiteResult } from 'vest';
import { create } from 'vest/relationships';

import { SuiteSerializer } from '../../exports/SuiteSerializer';

/**
 * Property-based differential tests for relationship suites. Each seed
 * generates a sequence of data mutations and runs (full, focused, changed,
 * skipped, reset, removed, serialized, static), and checks contracts that
 * must hold after every step, comparing with independent executions where
 * the contract implies they agree:
 *
 * 1. An established output (`valid` true) satisfies the complete schema.
 * 2. Mutating caller-owned data in place never changes a result: a lane that
 *    mutates one object agrees, step by step, with lanes given fresh copies.
 * 3. Repeated identical sequences produce equal results.
 * 4. Blocking never suppresses a schema failure: a full run reports every
 *    failure the same schema without relationships reports, and a changed
 *    or focused run reports a checked blocked field's own failure. A
 *    dependent's test never runs while a value it depends on fails.
 * 5. A static run never alters interactive state, and agrees with a fresh
 *    suite's full run; so does every full run, whatever came before.
 * 6. Validity is one boolean: result, suite.get() and suite.isValid() agree.
 *
 * A failure reports its seed and the steps that led to it.
 */

// VEST_INVARIANT_SEEDS=5000 searches deeper on demand.
const SEEDS = Number(process.env.VEST_INVARIANT_SEEDS ?? 300);
const STEPS = 30;

type Row = { amount: unknown };
type Form = {
  password?: unknown;
  confirm?: unknown;
  country?: unknown;
  region?: unknown;
  budget?: unknown;
  rows?: unknown;
};

const FIELDS = [
  'password',
  'confirm',
  'country',
  'region',
  'budget',
  'rows',
] as const;
type Field = (typeof FIELDS)[number];

// region reads its sibling, so a region can pass alone and fail together.
const regionRule = enforce.allOf(
  enforce.isString(),
  enforce.condition((region: string) => {
    const country = enforce.context()?.parent()?.value?.country;
    return typeof country !== 'string' || region.startsWith(country[0] ?? '');
  }),
);

// confirm must equal password: an only(password) run that changes password
// leaves a kept confirm that passed alone but fails with it.
const confirmRule = enforce.allOf(
  enforce.isString(),
  enforce.condition((confirm: string) => {
    const password = enforce.context()?.parent()?.value?.password;
    return password === undefined || confirm === password;
  }),
);

const fieldRules = {
  budget: enforce.isNumeric().toNumber(),
  confirm: confirmRule,
  country: enforce.isString().longerThan(0),
  password: enforce.isString().longerThanOrEquals(4),
  region: regionRule,
  rows: enforce.isArrayOf(
    enforce.shape({ amount: enforce.isNumeric().toNumber() }),
  ),
};

// The same fields without relationships: what a suite reports with no
// blocking at all.
const unrelated = enforce.shape(fieldRules);

const schema = enforce.shape(fieldRules).dependencies($ => {
  $.confirm.dependsOn($.password);
  $.region.dependsOn($.country);
  $.budget.dependsOn($.rows.$item.amount);
});

// Records every dependent test that ran while a value it depends on fails.
const violations: string[] = [];

function requireValid(dependent: string, rule: { run(v: unknown): unknown }) {
  return (value: unknown) => {
    if (!(rule.run(value) as { pass: boolean }).pass) {
      violations.push(`${dependent} ran on ${JSON.stringify(value)}`);
    }
  };
}

const checkPassword = requireValid('confirm', fieldRules.password);
const checkCountry = requireValid('region', fieldRules.country);
const checkRows = requireValid('budget', fieldRules.rows);

// `removed` holds the fields the form no longer shows: their tests are not
// declared, as in an app that calls suite.remove() when a field goes away.
// Conditional tests are keyed, so they reconcile by key, not position.
function createSuite(removed: ReadonlySet<string> = new Set()): Suite {
  const declare = (name: Field, message: string, body: () => void) => {
    if (!removed.has(name)) test(name, message, body, name);
  };
  return create((data: Form) => {
    declare('password', 'Use a digit', () => {
      enforce(String(data.password)).matches(/\d/);
    });
    declare('confirm', 'Passwords do not match', () => {
      checkPassword(data.password);
      enforce(data.confirm).equals(data.password);
    });
    declare('region', 'Unknown region', () => {
      checkCountry(data.country);
      enforce(String(data.region).length).equals(2);
    });
    declare('budget', 'Over budget', () => {
      checkRows(data.rows);
      const rows = data.rows as Row[];
      const total = rows.reduce((sum, row) => sum + Number(row.amount), 0);
      enforce(total).lessThanOrEquals(Number(data.budget));
    });
  }, schema as never) as unknown as Suite;
}

type Result = SuiteResult<string, string>;
type Run = { run(data: Form): Result };

/** The suite API these sequences use. */
type Suite = Run & {
  changed(name: string): Run & { focus(modifiers: { skip: string[] }): Run };
  get(): Result;
  isValid(): boolean;
  only(name: string): Run;
  remove(field: string): void;
  resetField(field: string): void;
  runStatic(data: Form): Result;
};

// mulberry32: a small seeded generator, so every sequence can be replayed.
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(next() * list.length)];
  return { next, pick };
}

// Mostly valid values, so sequences reach valid states, where an established
// output and its reuse can be checked, as well as invalid ones.
const VALUES: Record<Exclude<Field, 'rows'>, unknown[]> = {
  budget: ['10', '10', '6', 5, 'x'],
  confirm: ['abcd1', 'abcd1', 'abcde2', 'abc', undefined],
  country: ['US', 'US', 'CA', '', 7],
  password: ['abcd1', 'abcd1', 'abcde2', 'abc', 5],
  region: ['UT', 'UT', 'CO', 'Ux', null],
};
const AMOUNTS = ['1', '2', 3, '1', 'x'];
const ROWS = [[], [], null, {}, undefined];

type Rng = ReturnType<typeof random>;

/** A data change, applied in place to one lane and to fresh copies in others. */
type Change = {
  describe: string;
  apply: (form: Form) => void;
  fields: Field[];
};

const VALID_FORM: Form = {
  budget: '10',
  confirm: 'abcd1',
  country: 'US',
  password: 'abcd1',
  region: 'UT',
  rows: [{ amount: '1' }],
};

// The user fixes the whole form, so sequences keep reaching valid states.
const fillValid: Change = {
  apply: form => {
    Object.assign(form, structuredClone(VALID_FORM));
  },
  describe: 'fill valid',
  fields: [...FIELDS],
};

function scalarChange(rng: Rng): Change {
  const field = rng.pick(FIELDS.filter(f => f !== 'rows')) as Exclude<
    Field,
    'rows'
  >;
  const value = rng.pick(VALUES[field]);
  return {
    apply: form => {
      form[field] = value;
    },
    describe: `${field} = ${JSON.stringify(value)}`,
    fields: [field],
  };
}

function rowChange(rng: Rng): Change {
  const amount = rng.pick(AMOUNTS);
  const index = Math.floor(rng.next() * 3);
  const kind = rng.pick(['set', 'add', 'remove'] as const);
  return {
    apply: form => editRows(form, { amount, index, kind }),
    describe: `rows ${kind} ${index} ${JSON.stringify(amount)}`,
    fields: ['rows'],
  };
}

function editRows(
  form: Form,
  edit: { amount: unknown; index: number; kind: string },
) {
  if (!Array.isArray(form.rows)) form.rows = [];
  const rows = form.rows as Row[];
  if (edit.kind === 'add') rows.push({ amount: edit.amount });
  if (edit.kind === 'remove') rows.splice(edit.index, 1);
  if (edit.kind === 'set' && rows[edit.index]) {
    rows[edit.index].amount = edit.amount;
  }
}

function replaceRows(rng: Rng): Change {
  const rows = rng.pick(ROWS);
  return {
    apply: form => {
      form.rows = Array.isArray(rows) ? [] : rows;
    },
    describe: `rows = ${JSON.stringify(rows)}`,
    fields: ['rows'],
  };
}

type Step =
  | { kind: 'change'; change: Change }
  | { kind: 'run'; describe: string; run: (suite: Suite, d: Form) => Result }
  | { kind: 'reset' | 'remove'; field: Field }
  | { kind: 'resume' }
  | { kind: 'static' };

const SELECTABLE = [...FIELDS, 'rows.0.amount', 'rows.1', 'rows.2.amount'];

// Half the runs validate the field the user just edited, as a form does.
function runStep(rng: Rng, edited: Field | undefined): Step {
  const name = edited && rng.next() < 0.5 ? edited : rng.pick(SELECTABLE);
  const skip = FIELDS.filter(() => rng.next() < 0.2);
  const modes = {
    changed: (s: Suite, d: Form) => s.changed(name as never).run(d),
    changedSkip: (s: Suite, d: Form) =>
      s
        .changed(name as never)
        .focus({ skip: skip as never })
        .run(d),
    full: (s: Suite, d: Form) => s.run(d),
    only: (s: Suite, d: Form) => s.only(name as never).run(d),
  };
  const mode = rng.pick(Object.keys(modes) as (keyof typeof modes)[]);
  return {
    describe: `${mode}(${name}${mode === 'changedSkip' ? `, skip ${skip}` : ''})`,
    kind: 'run',
    run: modes[mode],
  };
}

function nextStep(rng: Rng, edited: Field | undefined): Step {
  const roll = rng.next();
  if (roll < 0.32) return { change: scalarChange(rng), kind: 'change' };
  if (roll < 0.4) return { change: rowChange(rng), kind: 'change' };
  if (roll < 0.44) return { change: replaceRows(rng), kind: 'change' };
  if (roll < 0.5) return { change: fillValid, kind: 'change' };
  if (roll < 0.85) return runStep(rng, edited);
  if (roll < 0.9) return { field: rng.pick(FIELDS), kind: 'reset' };
  if (roll < 0.93) return { field: rng.pick(FIELDS), kind: 'remove' };
  if (roll < 0.96) return { kind: 'resume' };
  return { kind: 'static' };
}

function describeStep(step: Step): string {
  if (step.kind === 'change') return step.change.describe;
  if (step.kind === 'run') return step.describe;
  if (step.kind === 'reset' || step.kind === 'remove') {
    return `${step.kind}(${step.field})`;
  }
  return step.kind;
}

function observe(result: Result) {
  return {
    blocked: [...(result.run?.blocked ?? [])].sort(),
    errors: result.getErrors(),
    tested: FIELDS.map(field => result.isTested(field)),
    valid: result.valid,
    value: result.valid ? result.value : undefined,
  };
}

function fullRunOf(lane: Lane) {
  return observe(createSuite(lane.removed).run(structuredClone(lane.form)));
}

/** One execution of a sequence: in place mutation, or fresh copies. */
class Lane {
  removed = new Set<string>();
  suite = createSuite(this.removed);
  form: Form = structuredClone(VALID_FORM);
  constructor(private readonly inPlace: boolean) {}

  input(): Form {
    return this.inPlace ? this.form : structuredClone(this.form);
  }

  change(change: Change) {
    const form = this.inPlace ? this.form : structuredClone(this.form);
    change.apply(form);
    this.form = form;
    // Editing a field shows it again: the next run declares its test.
    for (const field of change.fields) this.removed.delete(field);
  }

  remove(field: Field) {
    this.removed.add(field);
    this.suite.remove(field as never);
  }

  // A suite that has never run serializes to nothing to resume.
  resume() {
    if (!this.suite.get().testCount) return;
    const resumed = createSuite(this.removed);
    SuiteSerializer.resume(
      resumed as never,
      SuiteSerializer.serialize(this.suite as never),
    );
    this.suite = resumed;
  }
}

type Failure = (message: string) => never;

function checkResult(lane: Lane, result: Result, fail: Failure) {
  const current = lane.suite.get();
  if (result.valid !== current.valid || result.valid !== lane.suite.isValid()) {
    fail('validity disagrees between result, get() and isValid()');
  }
  if (result.valid && !schema.run(result.value).pass) {
    fail(
      `established output fails the schema: ${JSON.stringify(result.value)}`,
    );
  }
  checkBlocked(lane.form, result, fail);
  if (violations.length) fail(`dependent test ran: ${violations.join('; ')}`);
}

// A full run parses the whole input, which stops at the first failing field
// (as in any suite), so it is compared with the schema without
// relationships. Changed and focused runs check each path on its own.
function checkBlocked(form: Form, result: Result, fail: Failure) {
  if (result.run.mode === 'full') return checkFullFailures(form, result, fail);
  const checked = new Set(result.run.focus?.only ?? FIELDS);
  for (const field of result.run.blocked) {
    const rule = fieldRules[field as Field] as
      | { run(value: unknown): { pass: boolean } }
      | undefined;
    if (!rule || !checked.has(field) || rule.run(form[field as Field]).pass) {
      continue;
    }
    if (!result.hasErrors(field as never)) {
      fail(`blocked ${field} hides its schema failure`);
    }
  }
}

function checkFullFailures(form: Form, result: Result, fail: Failure) {
  const plain = create(() => {}, unrelated as never) as unknown as Suite;
  const expected = plain.run(structuredClone(form));
  for (const field of Object.keys(expected.getErrors())) {
    if (!result.hasErrors(field as never)) {
      fail(`a full run hides the schema failure of ${field}`);
    }
  }
}

function apply(step: Step, lane: Lane): unknown {
  if (step.kind === 'change') return lane.change(step.change);
  if (step.kind === 'run') return step.run(lane.suite, lane.input());
  if (step.kind === 'reset') return lane.suite.resetField(step.field as never);
  if (step.kind === 'remove') return lane.remove(step.field);
  if (step.kind === 'resume') return lane.resume();
  return lane.suite.runStatic(lane.input());
}

function checkStatic(lane: Lane, step: Step, fail: Failure) {
  const before = observe(lane.suite.get());
  const result = apply(step, lane) as Result;
  if (!isEqual(observe(lane.suite.get()), before)) {
    fail('runStatic() changed the interactive state');
  }
  if (!isEqual(observe(result), fullRunOf(lane))) {
    fail('runStatic() differs from a fresh full run');
  }
  return result;
}

function isEqual(a: unknown, b: unknown): boolean {
  try {
    expect(a).toEqual(b);
    return true;
  } catch {
    return false;
  }
}

function stepLanes(step: Step, lanes: Lane[], fail: Failure) {
  const [mutating, ...fresh] = lanes;
  violations.length = 0;
  const results = lanes.map(lane =>
    step.kind === 'static'
      ? checkStatic(lane, step, fail)
      : (apply(step, lane) as Result | undefined),
  );
  const states = lanes.map(lane => observe(lane.suite.get()));
  if (!states.every(state => isEqual(state, states[0]))) {
    fail(
      `lanes disagree:\n in place ${JSON.stringify(states[0])}\n` +
        fresh
          .map((_, i) => ` fresh ${JSON.stringify(states[i + 1])}`)
          .join('\n'),
    );
  }
  if (step.kind !== 'run') return;
  coverage.runs++;
  if ((results[0] as Result).valid) coverage.valid++;
  checkResult(mutating, results[0] as Result, fail);
  if (step.describe.startsWith('full(')) {
    const actual = observe(results[0] as Result);
    const expected = fullRunOf(mutating);
    if (!isEqual(actual, expected)) {
      fail(
        'a full run differs from a fresh suite’s full run:\n' +
          ` got      ${JSON.stringify(actual)}\n` +
          ` expected ${JSON.stringify(expected)}\n` +
          ` data     ${JSON.stringify(mutating.form)}`,
      );
    }
  }
}

// How many runs a batch made, and how many established an output: the
// invariants about established outputs need sequences that reach them.
const coverage = { runs: 0, valid: 0 };

function runSequence(seed: number) {
  const rng = random(seed);
  // Lane 0 mutates one object in place; lanes 1 and 2 repeat the sequence
  // with fresh copies, so they also check that it replays identically.
  const lanes = [new Lane(true), new Lane(false), new Lane(false)];
  const log: string[] = [];
  const fail: Failure = message => {
    throw new Error(`seed ${seed}: ${message}\nsteps:\n  ${log.join('\n  ')}`);
  };
  let edited: Field | undefined;
  for (let i = 0; i < STEPS; i++) {
    const step = nextStep(rng, edited);
    if (step.kind === 'change') edited = step.change.fields[0];
    log.push(describeStep(step));
    stepLanes(step, lanes, fail);
  }
}

const BATCH = 30;
const batches = Array.from(
  { length: Math.ceil(SEEDS / BATCH) },
  (_, i) => i * BATCH + 1,
);

describe('relationship suites: property-based invariants', () => {
  it.each(batches)(
    `hold for ${BATCH} sequences of ${STEPS} steps from seed %i`,
    first => {
      coverage.runs = coverage.valid = 0;
      const last = Math.min(first + BATCH, SEEDS + 1);
      for (let seed = first; seed < last; seed++) runSequence(seed);
      expect(coverage.valid).toBeGreaterThan(0);
      expect(coverage.valid).toBeLessThan(coverage.runs);
    },
    20_000,
  );
});
