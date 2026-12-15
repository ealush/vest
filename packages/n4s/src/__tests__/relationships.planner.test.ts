import { describe, expect, it } from 'vitest';

import { EnforceSchemaError, resolveAffected } from '../exports/relationships';
import { enforce } from '../n4s';

it('selects one hop, deduplicates paths and terminates cycles', () => {
  const schema = enforce
    .shape({
      a: enforce.isString(),
      b: enforce.isString(),
      c: enforce.isString(),
    })
    .dependencies($ => {
      $.a.dependsOn($.c);
      $.b.dependsOn($.a);
      $.c.dependsOn($.b);
    });
  expect(resolveAffected(schema, ['a', 'a'], {})).toEqual([['a'], ['b']]);
  expect(resolveAffected(schema, ['a', 'b'], {})).toEqual([
    ['a'],
    ['b'],
    ['c'],
  ]);
});

it('binds dependencies to an array index and fans root references out', () => {
  const item = enforce
    .shape({
      country: enforce.isString(),
      state: enforce.isString(),
      price: enforce.isNumber(),
    })
    .dependencies($ => {
      $.state.dependsOn($.country);
    });
  const schema = enforce
    .shape({
      currency: enforce.isString(),
      rows: enforce.isArrayOf(item),
    })
    .dependencies($ => {
      $.rows.$item.price.dependsOn($.currency);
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
  const item = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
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
  const item = enforce
    .shape({
      details: enforce.shape({ name: enforce.isString() }),
      summary: enforce.isString(),
    })
    .dependencies($ => {
      $.summary.dependsOn($.details);
    });
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(item),
      total: enforce.isNumber(),
      next: enforce.isString(),
    })
    .dependencies($ => {
      $.total.dependsOn($.rows);
      $.next.dependsOn($.total);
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
  const schema = enforce
    .shape({
      source: enforce.isString(),
      rows: enforce.isArrayOf(enforce.isString()),
      dict: enforce.record(enforce.isString()),
    })
    .dependencies($ => {
      $.rows.$item.dependsOn($.source);
      $.dict.$item.dependsOn($.source);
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
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  const first = resolveAffected(schema, ['a'], {});
  first.pop();
  expect(resolveAffected(schema, ['a'], {})).toEqual([['a'], ['b']]);
});

it('binds a record dependency to its own key', () => {
  const item = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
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
  const schema = enforce
    .shape({
      locale: enforce.isString(),
      dict: enforce.record(enforce.shape({ value: enforce.isString() })),
    })
    .dependencies($ => {
      $.dict.$item.value.dependsOn($.locale);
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
  const greet = enforce.isString();
  const plain = enforce
    .shape({ profile: enforce.optional(profile), greet })
    .dependencies($ => {
      $.greet.dependsOn($.profile.name);
    });
  const lazy = enforce
    .shape({
      profile: enforce.optional(enforce.lazy(() => profile)),
      greet,
    })
    .dependencies($ => {
      $.greet.dependsOn($.profile.name);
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

it('stops at the repeated rule when a selected recursive container has no data', () => {
  const node: any = enforce.shape({
    v: enforce.isString(),
    self: enforce.optional(enforce.lazy(() => node)),
  });
  const schema = enforce.shape({ a: node });
  const shallow = [['a'], ['a', 'v'], ['a', 'self']];
  expect(resolveAffected(schema, 'a', {})).toEqual(shallow);
  expect(resolveAffected(schema, 'a', { a: {} })).toEqual(shallow);
  // Data present one level down is followed, then recursion stops again.
  expect(resolveAffected(schema, 'a', { a: { self: {} } })).toEqual([
    ...shallow,
    ['a', 'self', 'v'],
    ['a', 'self', 'self'],
  ]);
});

it('keeps a literal dotted key separate from nested paths', () => {
  const schema = enforce
    .shape({
      'a.b': enforce.isString(),
      a: enforce
        .shape({ b: enforce.isString(), c: enforce.isString() })
        .dependencies($ => {
          $.c.dependsOn($.b);
        }),
      d: enforce.isString(),
    })
    .dependencies($ => {
      $.d.dependsOn($['a.b']);
    });
  expect(resolveAffected(schema, ['a.b'], { 'a.b': '', a: {} })).toEqual([
    ['a.b'],
    ['d'],
    ['a', 'b'],
    ['a', 'c'],
  ]);
});

it('ignores unsafe and unknown names and never reads data getters', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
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
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(
        enforce.shape({
          name: enforce.isString(),
          summary: enforce.isString(),
        }),
      ),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.rows.$item.summary.dependsOn($.rows);
      $.total.dependsOn($.rows);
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

it('accepts a single field name as well as an array', () => {
  const schema = enforce
    .shape({ password: enforce.isString(), confirm: enforce.isString() })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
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
  const schema = enforce
    .shape({
      password: enforce.isString(),
      pair: enforce.tuple(enforce.isString(), enforce.isString()),
    })
    .dependencies($ => {
      $.pair['1'].dependsOn($.password);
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
      enforce
        .shape({ country: enforce.isString(), state: enforce.isString() })
        .dependencies($ => {
          $.state.dependsOn($.country);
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
  const schema = enforce
    .shape({
      promoCode: enforce.isString(),
      orders: enforce.isArrayOf(
        enforce.shape({
          items: enforce.isArrayOf(
            enforce.shape({ discount: enforce.isNumber() }),
          ),
        }),
      ),
    })
    .dependencies($ => {
      $.orders.$item.items.$item.discount.dependsOn($.promoCode);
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
  const schema = enforce
    .shape({
      profile: enforce.lazy(() => Profile),
      greet: enforce.isString(),
    })
    .dependencies($ => {
      $.greet.dependsOn($.profile.name);
    });
  const expected = [['profile'], ['profile', 'name'], ['greet']];
  expect(resolveAffected(schema, ['profile'], {})).toEqual(expected);
  expect(
    resolveAffected(schema, ['profile'], { profile: { name: 'x' } }),
  ).toEqual(expected);

  const viaOptional = enforce
    .shape({
      profile: enforce.lazy(() =>
        enforce.optional(enforce.lazy(() => Profile)),
      ),
      greet: enforce.isString(),
    })
    .dependencies($ => {
      $.greet.dependsOn($.profile.name);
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
  const schema = enforce
    .shape({
      box: enforce.shape({ a: enforce.isString() }),
      rows: enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
      total: enforce.isNumber(),
    })
    .dependencies($ => {
      $.total.dependsOn($.box.a);
    });
  expect(resolveAffected(schema, ['box'], trap('box'))).toContainEqual([
    'total',
  ]);
  const rows = [trap('a'), trap('a')];
  expect(() => resolveAffected(schema, ['rows'], { rows })).not.toThrow();
});

it('invalidates surviving aggregates when the last item disappears', () => {
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(enforce.shape({ amount: enforce.isNumber() })),
      total: enforce.isNumber(),
      next: enforce.isNumber(),
    })
    .dependencies($ => {
      $.total.dependsOn($.rows.$item.amount);
      $.next.dependsOn($.total);
    });
  expect(resolveAffected(schema, 'rows', { rows: [] })).toEqual([
    ['rows'],
    ['total'],
  ]);
});

describe('a selected member that the data no longer has', () => {
  const row = enforce
    .shape({
      amount: enforce.isNumber(),
      note: enforce.isString(),
      summary: enforce.isString(),
    })
    .dependencies($ => {
      $.note.dependsOn($.amount);
    });
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(row),
      total: enforce.isNumber(),
      count: enforce.isNumber(),
    })
    .dependencies($ => {
      $.total.dependsOn($.rows.$item.amount);
      $.count.dependsOn($.rows);
      $.rows.$item.summary.dependsOn($.rows);
    });

  it('invalidates aggregates over the collection after the last row is removed', () => {
    const data = { rows: [{ amount: 1 }] };
    const paths = resolveAffected(schema, 'rows.1', data);
    expect(paths).toContainEqual(['total']);
    expect(paths).toContainEqual(['count']);
    // Surviving members that depend on the whole collection revalidate.
    expect(paths).toContainEqual(['rows', 0, 'summary']);
    // Nothing inside the removed member is selected.
    expect(paths.some(path => path[1] === 1)).toBe(false);
  });

  it('treats a removed member descendant like the member', () => {
    const data = { rows: [{ amount: 1 }] };
    expect(resolveAffected(schema, 'rows.1.amount', data)).toEqual(
      resolveAffected(schema, 'rows.1', data),
    );
    expect(resolveAffected(schema, 'rows[3]', { rows: [] })).toContainEqual([
      'total',
    ]);
    expect(resolveAffected(schema, 'rows.1', {})).toContainEqual(['total']);
  });

  it('matches a removed member descendant through wrappers and nested collections', () => {
    const nested = enforce
      .shape({
        rows: enforce.isArrayOf(
          enforce.shape({
            amount: enforce.isNumber(),
            meta: enforce.optional(enforce.shape({ tag: enforce.isString() })),
            items: enforce.isArrayOf(
              enforce.shape({ qty: enforce.isNumber() }),
            ),
          }),
        ),
        total: enforce.isNumber(),
      })
      .dependencies($ => $.total.dependsOn($.rows.$item.amount));
    const data = { rows: [{ amount: 1, items: [] }] };
    for (const name of [
      'rows.3.meta.tag',
      'rows.3.items.0',
      'rows.3.items.0.qty',
    ]) {
      expect(resolveAffected(nested, name, data)).toEqual([['total']]);
    }
    for (const name of [
      'rows.3.meta.nope',
      'rows.3.items.x',
      'rows.3.items.0.nope',
    ]) {
      expect(resolveAffected(nested, name, data)).toEqual([]);
    }
  });

  it('keeps outer bindings through nested collections', () => {
    const nested = enforce
      .shape({
        groups: enforce.isArrayOf(
          enforce.shape({
            rows: enforce.isArrayOf(
              enforce.shape({ amount: enforce.isNumber() }),
            ),
            subtotal: enforce.isNumber(),
          }),
        ),
        grand: enforce.isNumber(),
      })
      .dependencies($ => [
        $.groups.$item.subtotal.dependsOn($.groups.$item.rows.$item.amount),
        $.grand.dependsOn($.groups.$item.rows.$item.amount),
      ]);
    const data = { groups: [{ rows: [] }, { rows: [{ amount: 1 }] }] };
    const paths = resolveAffected(nested, 'groups.1.rows.4', data);
    expect(paths).toContainEqual(['groups', 1, 'subtotal']);
    expect(paths).toContainEqual(['grand']);
    expect(paths).not.toContainEqual(['groups', 0, 'subtotal']);
    // A removed group takes its subtotal with it.
    const removedGroup = resolveAffected(nested, 'groups.2', data);
    expect(removedGroup).toEqual([['grand']]);
  });

  it('invalidates dependents of a deleted record key', () => {
    const records = enforce
      .shape({
        prices: enforce.record(enforce.isString(), enforce.isNumber()),
        total: enforce.isNumber(),
      })
      .dependencies($ => $.total.dependsOn($.prices.$item));
    expect(resolveAffected(records, 'prices.gone', { prices: {} })).toEqual([
      ['total'],
    ]);
  });

  it('ignores names that could never address a member', () => {
    const data = { rows: [{ amount: 1 }] };
    for (const name of [
      'rows.-1',
      'rows.01',
      'rows.0.5',
      'rows.1.5',
      'rows.1.doesNotExist.foo',
      'rows[0]foo',
    ]) {
      expect(resolveAffected(schema, name, data)).toEqual([]);
    }
  });

  it('supports root bracket paths on root array schemas', () => {
    const rootArray = enforce.isArrayOf(
      enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies($ => {
          $.b.dependsOn($.a);
        }),
    );
    expect(resolveAffected(rootArray, '[0].a', [{ a: 'x', b: 'y' }])).toEqual([
      [0, 'a'],
      [0, 'b'],
    ]);
  });
});

it('throws the graph errors for invalid declarations', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      // @ts-expect-error unknown field
      $.b.dependsOn($.c);
    });
  expect(() => resolveAffected(schema, 'a', {})).toThrow(EnforceSchemaError);
  expect(() => resolveAffected(schema, 'a', {})).toThrow(
    '"b" depends on unknown field "c"',
  );
});

describe('record keys that contain dots', () => {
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
  const data = { r: { 'a@b.com': { x: '1', y: '1' } }, total: 't' };

  it('resolves a member by its whole key', () => {
    expect(resolveAffected(schema, 'r.a@b.com.x', data)).toEqual([
      ['r', 'a@b.com', 'x'],
      ['r', 'a@b.com', 'y'],
      ['total'],
    ]);
  });

  it('selects every key a name may mean', () => {
    const both = { r: { a: { x: '1' }, 'a.x': { x: '1' } }, total: 't' };
    const paths = resolveAffected(schema, 'r.a.x', both);
    expect(paths).toContainEqual(['r', 'a', 'x']);
    expect(paths).toContainEqual(['r', 'a.x']);
  });

  it('still invalidates what depends on a removed key', () => {
    expect(
      resolveAffected(schema, 'r.a@b.com', { r: {}, total: 't' }),
    ).toContainEqual(['total']);
  });

  it('still invalidates what depends on a key removed beside its prefix', () => {
    const data = { r: { a: { x: '1', y: '1' } }, total: 't' };
    for (const name of ['r.a.b', 'r.a.b.x']) {
      expect(resolveAffected(schema, name, data)).toContainEqual(['total']);
    }
    // `r.a.x` names the row that is there, not a removed `a.x`.
    expect(resolveAffected(schema, 'r.a.x', data)).toEqual([
      ['r', 'a', 'x'],
      ['r', 'a', 'y'],
      ['total'],
    ]);
  });
});
