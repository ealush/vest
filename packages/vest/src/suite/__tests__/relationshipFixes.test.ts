import { describe, expect, it } from 'vitest';

import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { create } from '../../exports/relationships';
import { enforce, test } from '../../vest';
import { fieldSpellings } from '../fieldName';
import { sameInput, snapshotInput } from '../keptSchemaValues';

const row = enforce.shape({ amount: enforce.isNumber() });
const rowsSchema = enforce.shape({ rows: enforce.isArrayOf(row) });

function errorKeys(result: { getErrors: () => object }) {
  return Object.keys(result.getErrors()).sort();
}

describe('a failing rule on the root or a container', () => {
  enforce.extend({ sameAsB: (v: any) => v.a === v.b });
  const same = (
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }) as any
  ).sameAsB();

  it('is cleared by changed() on its fields once the data is valid', () => {
    const suite = create(() => {}, same);
    expect(suite.run({ a: 'x', b: 'y' }).valid).toBe(false);
    const result = suite.changed(['a', 'b']).run({ a: 'x', b: 'x' });
    expect(errorKeys(result)).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('is reported by changed() when an edit breaks it', () => {
    const suite = create(() => {}, same);
    suite.run({ a: 'x', b: 'x' });
    const result = suite.changed('a').run({ a: 'y', b: 'x' });
    expect(result.valid).toBe(false);
    expect(errorKeys(result)).toEqual(['__root__']);
  });

  it('is reported and cleared for a rule on a list', () => {
    const schema = enforce.shape({
      tags: enforce.isArrayOf(enforce.isString()).longerThan(1),
    });
    const suite = create(() => {}, schema);
    suite.run({ tags: ['a', 'b'] });
    const broken = suite.changed('tags.0').run({ tags: ['a'] });
    expect(errorKeys(broken)).toEqual(['tags']);
    const fixed = suite.changed('tags.1').run({ tags: ['a', 'b'] });
    expect(errorKeys(fixed)).toEqual([]);
    expect(fixed.valid).toBe(true);
  });

  it('is cleared although another field still fails', () => {
    const schema = enforce.shape({
      rows: enforce.isArrayOf(row),
      n: enforce.isString(),
    });
    const suite = create(() => {}, schema);
    suite.run({ rows: null, n: 'x' } as never);
    const result = suite
      .changed('rows.0.amount')
      .run({ rows: [{ amount: 1 }], n: 1 } as never);
    expect(errorKeys(result)).not.toContain('rows');
  });
});

describe('removing and inserting rows', () => {
  const good = { amount: 1 };
  const bad = { amount: 'x' } as never;

  it.each([
    [
      'removing an earlier row',
      [good, good, bad],
      [good, bad],
      'rows.0',
      'rows.1.amount',
    ],
    [
      'inserting at the front',
      [good, bad],
      [good, good, bad],
      'rows.0',
      'rows.2.amount',
    ],
    [
      'inserting right at the failing row',
      [bad],
      [good, bad],
      'rows.0',
      'rows.1.amount',
    ],
  ])('moves the error after %s', (_, before, after, name, expected) => {
    const suite = create(() => {}, rowsSchema);
    suite.run({ rows: before });
    const moved = suite.changed(name).run({ rows: after });
    expect(errorKeys(moved)).toEqual([expected]);

    const fixed = suite.changed(expected).run({ rows: after.map(() => good) });
    expect(errorKeys(fixed)).toEqual([]);
    expect(fixed.valid).toBe(true);
  });
});

describe('only() and focus() do not block', () => {
  const schema = enforce
    .shape({ password: enforce.isNumber(), confirm: enforce.isString() })
    .dependencies(($: any) => {
      $.confirm.dependsOn($.password);
    });
  const data = { password: 'raw', confirm: 'raw' } as never;

  function makeSuite(seen: unknown[]) {
    return create((input: any) => {
      test('confirm', () => {
        seen.push(input.password);
      });
    }, schema);
  }

  it.each(['only', 'focus'])('runs the dependent with %s()', method => {
    const seen: unknown[] = [];
    const suite = makeSuite(seen);
    const result =
      method === 'only'
        ? suite.only('confirm').run(data)
        : suite.focus({ only: 'confirm' }).run(data);
    expect(result.run.blocked).toEqual([]);
    expect(errorKeys(result)).toEqual([]);
    expect(seen).toEqual(['raw']);
  });

  it('still blocks in run() and changed()', () => {
    const seen: unknown[] = [];
    const suite = makeSuite(seen);
    expect(suite.run(data).run.blocked).toEqual(['confirm']);
    expect(suite.changed('password').run(data).run.blocked).toEqual([
      'confirm',
    ]);
    expect(
      suite
        .changed('password')
        .focus({ skip: 'other' as never })
        .run(data).run.blocked,
    ).toEqual(['confirm']);
    expect(seen).toEqual([]);
  });

  it('blocks only what changed() selects alongside only()', () => {
    const suite = create(() => {
      test('confirm', () => {});
    }, schema);
    const bad = { password: 'raw', confirm: 'x' } as never;
    expect(
      suite.only('confirm').changed('password').run(bad).run.blocked,
    ).toEqual(['confirm']);
    const other = create(
      () => {},
      enforce
        .shape({
          a: enforce.isNumber(),
          b: enforce.isString(),
          c: enforce.isString(),
        })
        .dependencies(($: any) => {
          $.b.dependsOn($.a);
        }),
    );
    expect(
      other
        .only('b')
        .changed('c')
        .run({ a: 'x', b: 'y', c: 'z' } as never).run.blocked,
    ).toEqual([]);
  });
});

describe('inputs the suite keeps', () => {
  const schema = enforce.shape({
    meta: enforce.condition((value: any) => value === null || value?.a === 1),
    n: enforce.isString(),
  });
  const meta = () =>
    JSON.parse('{"__proto__":{"admin":true},"a":1,"list":[1]}');

  function established() {
    const suite = create(() => {}, schema);
    suite.only('meta').run({ meta: meta(), n: 1 } as never);
    return () => suite.only('n').run({ meta: 2, n: 'ok' } as never);
  }

  it('never turns a __proto__ key into a prototype', () => {
    const value = established()().value as any;
    expect(value.meta.a).toBe(1);
    expect(value.meta.admin).toBeUndefined();
  });

  it('are not changed by mutating an earlier value', () => {
    const run = established();
    (run().value as any).meta.list.push('mutated');
    expect((run().value as any).meta.list).toEqual([1]);
  });
});

describe('a field that failed behind the one run() reported', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString(),
    c: enforce.isString(),
  });
  const input = (data: object) => data as { a: string; b: string; c: string };
  const invalid = input({ a: 1, b: 1, c: 'c' });
  const aFixed = input({ a: 'a', b: 1, c: 'c' });
  const suiteAfter = (data = invalid) => {
    const suite = create(() => {}, schema);
    suite.run(data);
    return suite;
  };

  it('is reported by changed() once the first is fixed', () => {
    const suite = suiteAfter();
    expect(errorKeys(suite.get())).toEqual(['a']);
    expect(errorKeys(suite.changed('a').run(aFixed))).toEqual(['b']);
    const fixed = suite.changed('b').run(input({ a: 'a', b: 'b', c: 'c' }));
    expect(errorKeys(fixed)).toEqual([]);
    expect(fixed.valid).toBe(true);
  });

  it('is still reported after another changed() in between', () => {
    const suite = suiteAfter();
    suite.changed('c').run(input({ a: 1, b: 1, c: 'd' }));
    expect(errorKeys(suite.changed('a').run(aFixed))).toEqual(['b']);
  });

  it('is reported for a required field missing from both inputs', () => {
    const suite = suiteAfter(input({ a: 1, c: 'c' }));
    const result = suite.changed('a').run(input({ a: 'a', c: 'c' }));
    expect(errorKeys(result)).toEqual(['b']);
  });

  it('is reported after a serialized resume', () => {
    const suite = create(() => {}, schema);
    suite.resume(
      SuiteSerializer.deserialize(SuiteSerializer.serialize(suiteAfter())),
    );
    expect(errorKeys(suite.changed('a').run(aFixed))).toEqual(['b']);
  });

  it.each([
    ['no run()', () => create(() => {}, schema)],
    [
      'only a focused run',
      () => {
        const suite = create(() => {}, schema);
        suite.only('a').run(invalid);
        return suite;
      },
    ],
    [
      'reset()',
      () => {
        const suite = suiteAfter();
        suite.reset();
        return suite;
      },
    ],
    [
      'resetField() on it',
      () => {
        const suite = suiteAfter();
        suite.resetField('b');
        return suite;
      },
    ],
  ])('is not reported after %s', (_, make) => {
    const result = make().changed('a').run(aFixed);
    expect(errorKeys(result)).toEqual([]);
    expect(result.valid).toBe(false);
  });

  it('is not reported when skipped or left out of a partial input', () => {
    const skipped = suiteAfter().changed('a').focus({ skip: 'b' }).run(aFixed);
    expect(errorKeys(skipped)).toEqual([]);
    const partial = suiteAfter(input({ a: 1, b: 'b', c: 'c' }))
      .changed('a')
      .run({ a: 'a' });
    expect(errorKeys(partial)).toEqual([]);
  });
});

describe('unusual inputs', () => {
  it('blocks on a list that has an empty slot', () => {
    const schema = enforce
      .shape({ rows: enforce.isArrayOf(row), total: enforce.isNumber() })
      .dependencies($ => {
        $.total.dependsOn($.rows.$item.amount);
      });
    let ran = 0;
    const suite = create(() => {
      test('total', () => void ran++);
    }, schema);
    const input = { rows: new Array(1), total: 1 };
    for (const result of [
      suite.run(input),
      suite.changed('total').run(input),
    ]) {
      expect(result.run.blocked).toEqual(['total']);
      expect(errorKeys(result)).toEqual(['rows.0']);
    }
    expect(ran).toBe(0);
  });

  const pair = enforce.shape({
    list: enforce.condition(
      (value: unknown) => Array.isArray(value) && value.length === 2,
    ),
    n: enforce.isString(),
  });

  it('keeps the length of an array that ends in empty slots', () => {
    const suite = create(() => {}, pair);
    suite.changed('list').run({ list: new Array(2) });
    const result = suite.changed('n').run({ n: 'ok' });
    expect(result.valid).toBe(true);
    expect((result.value as { list: unknown[] }).list).toHaveLength(2);
  });

  it('notices an array that only changed its length', () => {
    const list = enforce.condition((value: unknown) => Array.isArray(value));
    const suite = create(() => {}, enforce.shape({ list }));
    suite.run({ list: new Array(1) });
    const result = suite.changed('list').run({ list: new Array(3) });
    expect((result.value as { list: unknown[] }).list).toHaveLength(3);
    expect(sameInput(snapshotInput(new Array(1)), new Array(3))).toBe(false);
  });

  it('gives the callback a list of the same length', () => {
    const lengths: unknown[] = [];
    const items = enforce.shape({
      list: enforce.isArrayOf(enforce.optional(enforce.isNumber())),
      n: enforce.isString(),
    });
    const suite = create(data => {
      lengths.push(data.list?.length);
    }, items);
    const list = Object.assign(new Array(3), { 0: 1 });
    suite.changed('list.0').run({ list, n: 5 } as never);
    expect(lengths).toEqual([3]);
  });

  it('accepts an input with a getter that throws', () => {
    const meta = () => ({
      get unused() {
        throw new Error('unused');
      },
      x: 1,
    });
    const suite = create(
      () => {},
      enforce.shape({
        meta: enforce.condition((value: { x: number }) => value.x === 1),
        n: enforce.isString(),
      }),
    );
    expect(suite.run({ meta: meta(), n: 'ok' }).valid).toBe(true);
    suite.changed('meta').run({ meta: meta() });
    expect(suite.changed('n').run({ n: 'next' }).valid).toBe(true);
  });

  it('snapshots what a working getter returns', () => {
    let live = 1;
    const meta = Object.defineProperty({}, 'x', {
      enumerable: true,
      get: () => live,
    });
    const snapshot = snapshotInput(meta) as { x: number };
    live = 2;
    expect(snapshot.x).toBe(1);
    expect(sameInput(snapshot, meta)).toBe(false);
  });

  it('lists a bounded number of spellings', () => {
    expect(fieldSpellings(['rows.0.s'])).toEqual(['rows.0.s', 'rows[0].s']);
    expect(fieldSpellings(['a.0.1'])).toHaveLength(4);
    const deep = `a${'.0'.repeat(19)}`;
    expect(fieldSpellings([deep])).toEqual([deep, `a${'[0]'.repeat(19)}`]);
  });

  it('checks a record with a key rule once, not once per entry', () => {
    let calls = 0;
    const value = enforce.condition(() => {
      calls++;
      return true;
    });
    const schema = enforce
      .shape({
        rec: enforce.record(enforce.isString(), value),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn($.rec.$item);
      });
    const entries = (size: number) =>
      Object.fromEntries(Array.from({ length: size }, (_, i) => [`k${i}`, i]));
    const callsFor = (size: number) => {
      calls = 0;
      create(() => {}, schema)
        .changed('total')
        .run({ rec: entries(size), total: 1 } as never);
      return calls;
    };
    expect(callsFor(50)).toBe(callsFor(5) * 10);
  });
});
