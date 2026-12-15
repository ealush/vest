import { describe, expect, it } from 'vitest';

import { create } from '../../exports/relationships';
import { enforce, test } from '../../vest';

// One field has several spellings: `rows[0].s` and `rows.0.s`, and a record
// key that itself contains dots. changed() selects and blocks all of them.
describe('a test named with brackets', () => {
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(
        enforce.shape({ c: enforce.isString(), s: enforce.isString() }),
      ),
    })
    .dependencies($ => {
      $.rows.$item.s.dependsOn($.rows.$item.c);
    });
  const make = (ran: string[] = []) =>
    create(data => {
      test('rows[0].s', 'mismatch', () => {
        ran.push('rows[0].s');
        enforce(data.rows?.[0]?.s).equals(data.rows?.[0]?.c);
      });
    }, schema);

  it.each(['rows.0.c', 'rows[0].c', 'rows.0.s', 'rows[0].s'])(
    'runs on changed(%s)',
    name => {
      const suite = make();
      suite.run({ rows: [{ c: 'a', s: 'a' }] });
      const result = suite
        .changed(name as never)
        .run({ rows: [{ c: 'b', s: 'a' }] });
      expect(result.getErrors('rows[0].s' as never)).toEqual(['mismatch']);
      expect(result.valid).toBe(false);
    },
  );

  it.each(['run', 'changed'])('is blocked in %s()', mode => {
    const ran: string[] = [];
    const suite = make(ran);
    const data = { rows: [{ c: 1, s: 'a' }] } as never;
    const result =
      mode === 'run'
        ? suite.run(data)
        : suite.changed('rows.0.c' as never).run(data);
    expect(ran).toEqual([]);
    expect(result.run.blocked).toEqual(['rows.0.s']);
  });

  it('reports each name once, as it was planned', () => {
    const suite = make();
    const result = suite
      .changed('rows.0.c' as never)
      .run({ rows: [{ c: 'a', s: 'a' }] });
    expect(result.run.focus?.only).toEqual(['rows.0.c', 'rows.0.s']);
  });

  it('honors a skip in either spelling', () => {
    const ran: string[] = [];
    const suite = make(ran);
    const data = { rows: [{ c: 'a', s: 'a' }] };
    suite
      .changed('rows.0.c' as never)
      .focus({ skip: 'rows.0.s' as never })
      .run(data);
    expect(ran).toEqual([]);
  });

  it('leaves only() matching by exact name, as in vest', () => {
    const ran: string[] = [];
    make(ran)
      .only('rows.0.s' as never)
      .run({ rows: [{ c: 'a', s: 'a' }] });
    expect(ran).toEqual([]);
  });
});

describe.each(['a@b.com', 'a.b', 'x.y.z'])('a record key %s', key => {
  const schema = enforce
    .shape({
      r: enforce.record(
        enforce.shape({ x: enforce.isString(), y: enforce.isString() }),
      ),
      total: enforce.isString(),
    })
    .dependencies($ => {
      $.r.$item.y.dependsOn($.r.$item.x);
      $.total.dependsOn($.r.$item.x);
    });
  const make = (ran: string[] = []) =>
    create(data => {
      // Before the keyed tests, so a removed key does not move it.
      test('total', () => void ran.push('total'));
      for (const k of Object.keys(data.r ?? {})) {
        test(
          `r.${k}.y`,
          'y must equal x',
          () => {
            enforce(data.r?.[k]?.y).equals(data.r?.[k]?.x);
          },
          k,
        );
      }
    }, schema);

  it.each([`r.${key}.x`, `r.${key}`, 'r'])('runs on changed(%s)', name => {
    const suite = make();
    suite.run({ r: { [key]: { x: '1', y: '1' } }, total: 't' });
    const result = suite
      .changed(name as never)
      .run({ r: { [key]: { x: '2', y: '1' } }, total: 't' });
    expect(result.valid).toBe(false);
    expect(result.errors.map(error => error.fieldName)).toContain(`r.${key}.y`);
  });

  it('runs what depends on a removed key', () => {
    const ran: string[] = [];
    const suite = make(ran);
    suite.run({ r: { [key]: { x: '1', y: '1' } }, total: 't' });
    ran.length = 0;
    suite.changed(`r.${key}` as never).run({ r: {}, total: 't' });
    expect(ran).toEqual(['total']);
  });

  it('clears the schema failure of a removed key', () => {
    const suite = make();
    suite.run({ r: { [key]: { x: 1, y: '1' } }, total: 't' } as never);
    const result = suite
      .changed(`r.${key}` as never)
      .run({ r: {}, total: 't' });
    expect(result.getErrors()).toEqual({});
  });
});

it.each(['rows.0.s', 'rows[0].s'])(
  'matches bracket names without a schema: changed(%s)',
  name => {
    const ran: string[] = [];
    create(() => {
      test('rows[0].s', () => void ran.push('rows'));
      test('other', () => void ran.push('other'));
    })
      .changed(name as never)
      .run();
    expect(ran).toEqual(['rows']);
  },
);
