import { describe, expect, it } from 'vitest';

import {
  checkRelationshipPaths,
  relationshipsWithin,
} from '../exports/internal';
import { enforce } from '../n4s';

function check(schema: unknown, data: unknown, ...paths: string[]) {
  return checkRelationshipPaths(
    schema,
    data,
    paths.map(path => (path ? path.split('.') : [])),
  );
}

describe('checkRelationshipPaths', () => {
  it('returns undefined for a value that is not an n4s rule', () => {
    expect(check({ run: () => ({ pass: true }) }, {}, 'a')).toBeUndefined();
  });

  it('checks a shape field on its own, leaving its siblings out', () => {
    const schema = enforce.shape({
      a: enforce.isString().trim(),
      b: enforce.isString(),
    });
    expect(check(schema, { a: ' x ', b: 2 }, 'a')).toEqual([
      { failures: [], pass: true, present: true, scope: ['a'], value: 'x' },
    ]);
    const [failing] = check(schema, { a: 1, b: 2 }, 'a')!;
    expect(failing.pass).toBe(false);
    expect(failing.failures.map(failure => failure.path)).toEqual([['a']]);
  });

  it('drops a path inside another checked path', () => {
    const schema = enforce.shape({
      a: enforce.shape({ b: enforce.isString() }),
    });
    const checks = check(schema, { a: { b: 'x' } }, 'a.b', 'a');
    expect(checks!.map(result => result.scope)).toEqual([['a']]);
  });

  it('passes an undeclared key of loose() and a missing key of partial()', () => {
    const loose = enforce.loose({ a: enforce.isString() });
    expect(check(loose, { a: 'x', extra: 1 }, 'extra')).toEqual([
      { failures: [], pass: true, present: false, scope: ['extra'] },
    ]);
    const partial = enforce.partial({ a: enforce.isString() });
    expect(check(partial, {}, 'a')).toEqual([
      { failures: [], pass: true, present: false, scope: ['a'] },
    ]);
  });

  it('reports an unknown key of a strict shape at any depth', () => {
    const schema = enforce.shape({
      user: enforce.shape({ name: enforce.isString() }),
    });
    const [present] = check(
      schema,
      { user: { extra: 1, name: 'x' } },
      'user.extra',
    )!;
    expect(present.pass).toBe(false);
    expect(present.failures[0].path).toEqual(['user', 'extra']);
    // Once removed, the key passes, which clears an earlier failure.
    const [absent] = check(schema, { user: { name: 'x' } }, 'user.extra')!;
    expect(absent).toMatchObject({ pass: true, present: false });
  });

  it('treats keys that pick() or omit() leave out as undeclared', () => {
    const fields = { a: enforce.isString(), b: enforce.isString() };
    for (const schema of [
      enforce.pick(fields, ['a']),
      enforce.omit(fields, 'b'),
    ]) {
      expect(check(schema, { a: 'x' }, 'b')).toEqual([
        { failures: [], pass: true, present: false, scope: ['b'] },
      ]);
      expect(check(schema, { a: 1 }, 'a')![0].pass).toBe(false);
    }
  });

  it('checks one array member and passes a removed index', () => {
    const schema = enforce.shape({
      rows: enforce.isArrayOf(
        enforce.shape({
          country: enforce.isString(),
          state: enforce.isString(),
        }),
      ),
    });
    const data = {
      rows: [
        { country: 1, state: 'x' },
        { country: 'US', state: 'NY' },
      ],
    };
    expect(check(schema, data, 'rows.1.country')).toEqual([
      {
        failures: [],
        pass: true,
        present: true,
        scope: ['rows', '1', 'country'],
        value: 'US',
      },
    ]);
    expect(check(schema, data, 'rows.5')).toEqual([
      { failures: [], pass: true, present: false, scope: ['rows', '5'] },
    ]);
    // A value that is not an array is checked whole.
    const [whole] = check(schema, { rows: 'x' }, 'rows.0.country')!;
    expect(whole.scope).toEqual(['rows']);
    expect(whole.pass).toBe(false);
  });

  it('checks a tuple position on its own', () => {
    const schema = enforce.shape({
      pair: enforce.tuple(enforce.isString(), enforce.isNumber()),
    });
    const [result] = check(schema, { pair: [1, 2] }, 'pair.1')!;
    expect(result).toMatchObject({
      pass: true,
      scope: ['pair', '1'],
      value: 2,
    });
  });

  it('checks a record value on its own, and a record with a key rule whole', () => {
    const values = enforce.shape({
      prices: enforce.record(enforce.isNumber()),
    });
    expect(
      check(values, { prices: { a: 1, b: 'x' } }, 'prices.a')![0],
    ).toMatchObject({ pass: true, scope: ['prices', 'a'] });

    const keyed = enforce.shape({
      prices: enforce.record(
        enforce.isString().longerThan(1),
        enforce.isNumber(),
      ),
    });
    expect(check(keyed, { prices: { ab: 1 } }, 'prices.ab')![0].scope).toEqual([
      'prices',
    ]);
  });

  it('steps through optional() and lazy()', () => {
    const profile = enforce.shape({ name: enforce.isString() });
    const schema = enforce.shape({
      profile: enforce.optional(enforce.lazy(() => profile)),
    });
    expect(
      check(schema, { profile: { name: 'x' } }, 'profile.name')![0].scope,
    ).toEqual(['profile', 'name']);
    // A missing optional value passes as a whole.
    expect(check(schema, { profile: null }, 'profile.name')![0]).toMatchObject({
      pass: true,
      scope: ['profile'],
    });
  });

  it('checks a compound rule as a whole', () => {
    const schema = enforce.shape({
      box: enforce.anyOf(
        enforce.shape({ a: enforce.isString() }),
        enforce.shape({ b: enforce.isString() }),
      ),
    });
    expect(check(schema, { box: { a: 'x' } }, 'box.a')![0].scope).toEqual([
      'box',
    ]);
  });

  it('applies ancestor messages from the innermost to the outermost', () => {
    const schema = enforce
      .shape({
        box: enforce
          .shape({ a: enforce.isString().message('inner') })
          .message('middle'),
      })
      .message((_value: unknown, inner: unknown) => `outer(${inner})`);
    const data = { box: { a: 1 } };
    const [result] = check(schema, data, 'box.a')!;
    expect(result.failures[0].message).toBe('outer(middle)');
    // The same message a full parse gives.
    expect(result.failures[0].message).toBe(schema.run(data).message);
  });

  it('gives a checked rule the context a full parse gives it', () => {
    const seen: unknown[] = [];
    const schema = enforce.shape({
      password: enforce.isString(),
      rows: enforce.isArrayOf(
        enforce.shape({
          confirm: enforce.condition((value: unknown) => {
            const context = enforce.context();
            seen.push([
              context?.meta.key,
              context?.parent()?.meta.index,
              context?.parent()?.parent()?.parent()?.value.password,
            ]);
            return value === 'ok';
          }),
        }),
      ),
    });
    const data = { password: 'p', rows: [{ confirm: 'ok' }] };
    schema.run(data);
    check(schema, data, 'rows.0.confirm');
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[0]).toEqual(['confirm', 0, 'p']);
    expect(enforce.context()).toBeUndefined();
  });
});

describe('relationshipsWithin', () => {
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(
        enforce.shape({
          amount: enforce.isNumber(),
          country: enforce.isString(),
          state: enforce.isString(),
        }),
      ),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.rows.$item.state.dependsOn($.rows.$item.country);
      $.total.dependsOn($.rows.$item.amount);
    });
  const data = {
    rows: [
      { amount: 1, country: 'US', state: 'NY' },
      { amount: 2, country: 'CA', state: 'ON' },
    ],
    total: 3,
  };

  it('binds an item segment the source shares with its dependent', () => {
    expect(relationshipsWithin(schema, ['rows', '1', 'state'], data)).toEqual([
      { source: ['rows', '1', 'country'], target: ['rows', '1', 'state'] },
    ]);
  });

  it('expands an item segment the dependent does not share', () => {
    expect(relationshipsWithin(schema, ['total'], data)).toEqual([
      { source: ['rows', '0', 'amount'], target: ['total'] },
      { source: ['rows', '1', 'amount'], target: ['total'] },
    ]);
  });

  it('lists every member inside a container scope, and all with scope []', () => {
    expect(relationshipsWithin(schema, ['rows'], data)).toEqual([
      { source: ['rows', '0', 'country'], target: ['rows', '0', 'state'] },
      { source: ['rows', '1', 'country'], target: ['rows', '1', 'state'] },
    ]);
    expect(relationshipsWithin(schema, [], data)).toHaveLength(4);
  });

  it('includes a dependent that contains the scope', () => {
    expect(
      relationshipsWithin(schema, ['rows', '0', 'state', 'x'], data),
    ).toEqual([
      { source: ['rows', '0', 'country'], target: ['rows', '0', 'state'] },
    ]);
  });

  it('finds nothing outside the dependents', () => {
    expect(relationshipsWithin(schema, ['rows', '0', 'country'], data)).toEqual(
      [],
    );
  });

  it('makes a collection with no members a source as a whole', () => {
    for (const rows of [[], {}, null, undefined]) {
      expect(relationshipsWithin(schema, ['total'], { rows })).toEqual([
        { source: ['rows'], target: ['total'] },
      ]);
    }
  });
});
