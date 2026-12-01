import { expect, it } from 'vitest';

import { resolveAffected } from '../exports/relationships';
import { enforce } from '../n4s';

it('selects one hop, deduplicates paths and terminates cycles', () => {
  const schema = enforce.shape({
    a: enforce.isString().dependsOn($ => $('c')),
    b: enforce.isString().dependsOn($ => $('a')),
    c: enforce.isString().dependsOn($ => $('b')),
  });
  expect(resolveAffected(schema, ['a', 'a'], {})).toEqual([['a'], ['b']]);
  expect(resolveAffected(schema, ['a', 'b'], {})).toEqual([
    ['a'],
    ['b'],
    ['c'],
  ]);
});

it('binds dependencies to an array index and fans root references out', () => {
  const item = enforce.shape({
    country: enforce.isString(),
    state: enforce.isString().dependsOn($ => $('country')),
    price: enforce.isNumber().dependsOn($ => $.root('currency')),
  });
  const schema = enforce.shape({
    currency: enforce.isString(),
    rows: enforce.isArrayOf(item),
  });
  const data = { currency: 'USD', rows: [{}, {}, {}] };
  expect(resolveAffected(schema, ['rows[1].country'], data)).toEqual([
    ['rows', 1, 'country'],
    ['rows', 1, 'state'],
  ]);
  expect(resolveAffected(schema, ['rows.1.country'], data)).toEqual(
    resolveAffected(schema, ['rows[1].country'], data),
  );
  expect(resolveAffected(schema, ['currency'], data)).toEqual([
    ['currency'],
    ['rows', 0, 'price'],
    ['rows', 1, 'price'],
    ['rows', 2, 'price'],
  ]);
});

it('expands a named whole object through declared fields and current items', () => {
  const item = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString().dependsOn($ => $('a')),
  });
  const schema = enforce.shape({ rows: enforce.isArrayOf(item) });
  expect(resolveAffected(schema, ['rows'], { rows: [{}, {}] })).toEqual([
    ['rows'],
    ['rows', 0],
    ['rows', 0, 'a'],
    ['rows', 0, 'b'],
    ['rows', 1],
    ['rows', 1, 'a'],
    ['rows', 1, 'b'],
  ]);
});

it('invalidates direct dependencies on an ancestor of a changed field', () => {
  const item = enforce.shape({
    details: enforce.shape({ name: enforce.isString() }),
    summary: enforce.isString().dependsOn($ => $('details')),
  });
  const schema = enforce.shape({
    rows: enforce.isArrayOf(item),
    total: enforce.isNumber().dependsOn($ => $('rows')),
    next: enforce.isString().dependsOn($ => $('total')),
  });
  expect(
    resolveAffected(schema, ['rows.1.details.name'], { rows: [{}, {}] }),
  ).toEqual([
    ['rows', 1, 'details', 'name'],
    ['total'],
    ['rows', 1, 'summary'],
  ]);
});

it('does not cache fan-out against an earlier array or record value', () => {
  const schema = enforce.shape({
    source: enforce.isString(),
    rows: enforce.isArrayOf(
      enforce.isString().dependsOn($ => $.root('source')),
    ),
    dict: enforce.record(enforce.isString().dependsOn($ => $.root('source'))),
  });
  expect(
    resolveAffected(schema, ['source'], { rows: ['a'], dict: { a: 'x' } }),
  ).toHaveLength(3);
  expect(
    resolveAffected(schema, ['source'], {
      rows: ['a', 'b'],
      dict: { b: 'x', c: 'x' },
    }),
  ).toEqual([
    ['source'],
    ['rows', 0],
    ['rows', 1],
    ['dict', 'b'],
    ['dict', 'c'],
  ]);
});

it('returns cache results that cannot mutate later selections', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString().dependsOn($ => $('a')),
  });
  const first = resolveAffected(schema, ['a'], {});
  first.pop();
  expect(resolveAffected(schema, ['a'], {})).toEqual([['a'], ['b']]);
});

it('binds a record dependency to its own key', () => {
  const item = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString().dependsOn($ => $('a')),
  });
  const schema = enforce.shape({ dict: enforce.record(item) });
  expect(
    resolveAffected(schema, ['dict.left.a'], { dict: { left: {}, right: {} } }),
  ).toEqual([
    ['dict', 'left', 'a'],
    ['dict', 'left', 'b'],
  ]);
});

it('fans a root field out to every record key', () => {
  const schema = enforce.shape({
    locale: enforce.isString(),
    dict: enforce.record(
      enforce.shape({
        value: enforce.isString().dependsOn($ => $.root('locale')),
      }),
    ),
  });
  const data = { locale: 'en', dict: { left: {}, right: {} } };
  expect(resolveAffected(schema, ['locale'], data)).toEqual([
    ['locale'],
    ['dict', 'left', 'value'],
    ['dict', 'right', 'value'],
  ]);
});

it('follows recursive lazy schemas as deep as the data goes', () => {
  const tree: any = enforce.shape({
    name: enforce.isString(),
    children: enforce.isArrayOf(enforce.lazy(() => tree)),
  });
  const leaf = { name: 'c', children: [] };
  const data = { name: 'a', children: [{ name: 'b', children: [leaf] }] };
  expect(resolveAffected(tree, ['children.0.children.0.name'], data)).toEqual([
    ['children', 0, 'children', 0, 'name'],
  ]);
  expect(resolveAffected(tree, ['children.0'], data)).toEqual([
    ['children', 0],
    ['children', 0, 'name'],
    ['children', 0, 'children'],
    ['children', 0, 'children', 0],
    ['children', 0, 'children', 0, 'name'],
    ['children', 0, 'children', 0, 'children'],
  ]);

  const cyclic: any = { name: 'x', children: [] };
  cyclic.children.push(cyclic);
  expect(resolveAffected(tree, ['children'], cyclic).length).toBeLessThan(10);

  const fresh = (): any =>
    enforce.shape({ next: enforce.optional(enforce.lazy(() => fresh())) });
  expect(() => resolveAffected(fresh(), ['next'], {})).toThrow(
    /32 nested lazy\(\) expansions/,
  );
});

it('selects descendants of a missing lazy container like any other container', () => {
  const profile = enforce.shape({ name: enforce.isString() });
  const greet = enforce.isString().dependsOn($ => $.root('profile', 'name'));
  const plain = enforce.shape({ profile: enforce.optional(profile), greet });
  const lazy = enforce.shape({
    profile: enforce.optional(enforce.lazy(() => profile)),
    greet,
  });
  const expected = [['profile'], ['profile', 'name'], ['greet']];

  for (const value of [undefined, null, {}]) {
    expect(resolveAffected(plain, ['profile'], { profile: value })).toEqual(
      expected,
    );
    expect(resolveAffected(lazy, ['profile'], { profile: value })).toEqual(
      expected,
    );
  }

  const node: any = enforce.shape({
    next: enforce.optional(enforce.lazy(() => node)),
  });
  // Without data, schema recursion stops at the first repeated rule.
  expect(resolveAffected(node, ['next'], { next: null })).toEqual([['next']]);
});

it('keeps a literal dotted key separate from nested paths', () => {
  const schema = enforce.shape({
    'a.b': enforce.isString(),
    a: enforce.shape({
      b: enforce.isString(),
      c: enforce.isString().dependsOn($ => $('b')),
    }),
    d: enforce.isString().dependsOn($ => $.root('a.b')),
  });
  expect(resolveAffected(schema, ['a.b'], { 'a.b': '', a: {} })).toEqual([
    ['a.b'],
    ['d'],
    ['a', 'b'],
    ['a', 'c'],
  ]);
});

it('ignores unsafe and unknown names and never reads data getters', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    b: enforce.isString().dependsOn($ => $('a')),
  });
  const data = Object.defineProperty({}, 'a', {
    enumerable: true,
    get() {
      throw new Error('data getter ran');
    },
  });
  expect(resolveAffected(schema, ['a'], data)).toEqual([['a'], ['b']]);
  expect(
    resolveAffected(
      schema,
      ['', 'unknown', '__proto__', 'constructor', 'a[foo]'],
      data,
    ),
  ).toEqual([]);
});

it('expands shared ancestor edges once when a large container is selected', () => {
  const schema = enforce.shape({
    rows: enforce.isArrayOf(
      enforce.shape({
        name: enforce.isString(),
        summary: enforce.isString().dependsOn($ => $.root('rows')),
      }),
    ),
    total: enforce.isNumber().dependsOn($ => $('rows')),
  });
  const rows = Array.from({ length: 2000 }, () => ({ name: 'x' }));
  let lengthReads = 0;
  const counted = new Proxy(rows, {
    get(target, prop, receiver) {
      if (prop === 'length') lengthReads++;
      return Reflect.get(target, prop, receiver);
    },
  });
  const data = { total: 0, rows: counted };
  const paths = resolveAffected(schema, ['rows'], data);
  // Each dependent fans out over the container once, not once per edge.
  const fanOutReads = lengthReads;
  expect(fanOutReads).toBeLessThanOrEqual(4);
  const names = new Set(paths.map(path => path.join('.')));
  expect(names.size).toBe(paths.length);
  expect(names.has('total')).toBe(true);
  expect(names.has('rows.1999.summary')).toBe(true);
  expect(names.has('rows.1999.name')).toBe(true);
  expect(paths).toHaveLength(2 + 2000 * 3);

  // A change inside rows reaches every summary that depends on the container.
  const member = resolveAffected(schema, ['rows.3.name'], { rows });
  expect(member).toHaveLength(2 + 2000);
  expect(member[0]).toEqual(['rows', 3, 'name']);
  expect(member).toContainEqual(['total']);
  expect(member).toContainEqual(['rows', 1999, 'summary']);
});

it('accepts a single name like suite.changed()', () => {
  const schema = enforce.shape({
    password: enforce.isString(),
    confirm: enforce.isString().dependsOn($ => $('password')),
  });
  expect(resolveAffected(schema, 'password', {})).toEqual(
    resolveAffected(schema, ['password'], {}),
  );
  expect(resolveAffected(schema, 'password', {})).toEqual([
    ['password'],
    ['confirm'],
  ]);
});

it('keeps tuple positions as static string segments, selected or dependent', () => {
  const schema = enforce.shape({
    password: enforce.isString(),
    pair: enforce.tuple(
      enforce.isString(),
      enforce.isString().dependsOn($ => $.root('password')),
    ),
  });
  const data = { pair: ['a', 'b'] };
  expect(resolveAffected(schema, ['pair[1]'], data)).toEqual([['pair', '1']]);
  // The dependent and the selected position are the same path, listed once.
  expect(resolveAffected(schema, ['password', 'pair.1'], data)).toEqual([
    ['password'],
    ['pair', '1'],
  ]);
});

it('selects only canonical, in-range array indexes', () => {
  const schema = enforce.shape({
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString(),
        state: enforce.isString().dependsOn($ => $('country')),
      }),
    ),
  });
  const data = { rows: [{}, {}] };
  expect(resolveAffected(schema, 'rows.1.country', data)).toEqual([
    ['rows', 1, 'country'],
    ['rows', 1, 'state'],
  ]);
  for (const name of [
    'rows.-1.country',
    'rows.1.5.country',
    'rows.01.country',
    'rows.2.country',
  ]) {
    expect(resolveAffected(schema, name, data)).toEqual([]);
  }
});

it('fans a root reference out through nested collections', () => {
  const schema = enforce.shape({
    promoCode: enforce.isString(),
    orders: enforce.isArrayOf(
      enforce.shape({
        items: enforce.isArrayOf(
          enforce.shape({
            discount: enforce.isNumber().dependsOn($ => $.root('promoCode')),
          }),
        ),
      }),
    ),
  });
  const data = { orders: [{ items: [{}, {}] }, { items: [{}] }, {}] };
  expect(resolveAffected(schema, 'promoCode', data)).toEqual([
    ['promoCode'],
    ['orders', 0, 'items', 0, 'discount'],
    ['orders', 0, 'items', 1, 'discount'],
    ['orders', 1, 'items', 0, 'discount'],
  ]);
});

it('keeps descendants when a lazy() resolves to another lazy() with data present', () => {
  const Profile = enforce.lazy(() =>
    enforce.shape({ name: enforce.isString() }),
  );
  const schema = enforce.shape({
    profile: enforce.lazy(() => Profile),
    greet: enforce.isString().dependsOn($ => $.root('profile', 'name')),
  });
  const expected = [['profile'], ['profile', 'name'], ['greet']];
  expect(resolveAffected(schema, ['profile'], {})).toEqual(expected);
  expect(
    resolveAffected(schema, ['profile'], { profile: { name: 'x' } }),
  ).toEqual(expected);

  const viaOptional = enforce.shape({
    profile: enforce.lazy(() => enforce.optional(enforce.lazy(() => Profile))),
    greet: enforce.isString().dependsOn($ => $.root('profile', 'name')),
  });
  expect(
    resolveAffected(viaOptional, ['profile'], { profile: { name: 'x' } }),
  ).toEqual(expected);
});

it('never reads data getters while fanning out or naming a container', () => {
  const trap = (key: string) =>
    Object.defineProperty({}, key, {
      enumerable: true,
      get() {
        throw new Error('data getter ran');
      },
    });
  const schema = enforce.shape({
    box: enforce.shape({ a: enforce.isString() }),
    rows: enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
    total: enforce.isNumber().dependsOn($ => $('box', 'a')),
  });
  expect(resolveAffected(schema, ['box'], trap('box'))).toContainEqual([
    'total',
  ]);
  const rows = [trap('a'), trap('a')];
  expect(() => resolveAffected(schema, ['rows'], { rows })).not.toThrow();
});
