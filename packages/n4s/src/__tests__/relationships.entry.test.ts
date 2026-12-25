import { expect, it } from 'vitest';

import { describeSchema, EnforceSchemaError } from '../exports/relationships';
import { compose, enforce } from '../n4s';

const itemArray = { type: 'item', binding: 'array' } as const;
const itemRecord = { type: 'item', binding: 'record' } as const;

it('resolves single, multiple, repeated and chained builder declarations', () => {
  const schema = enforce
    .shape({
      a: enforce.isString(),
      b: enforce.isString(),
      c: enforce.isString(),
    })
    .dependencies($ => {
      $.c.dependsOn($.a);
      $.c.dependsOn([$.a, $.b]);
    })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  expect(describeSchema(schema)).toEqual({
    version: 1,
    relationships: [
      { source: ['a'], target: ['c'], effect: 'invalidate' },
      { source: ['b'], target: ['c'], effect: 'invalidate' },
      { source: ['a'], target: ['b'], effect: 'invalidate' },
    ],
  });
});

it('catches typos on first describe with the full path and useful suggestion', () => {
  const schema = enforce
    .shape({
      password: enforce.isString(),
      confirm: enforce.isString(),
    })
    .dependencies($ => {
      // @ts-expect-error unknown field on $
      $.confirm.dependsOn($.pasword);
    });
  expect(() => describeSchema(schema)).toThrow(/confirm.*pasword.*password/);
  expect(schema.test({ password: 'a', confirm: 'a' })).toBe(true);
});

it('does not suggest the dependent field itself', () => {
  const schema = enforce.shape({ b: enforce.isString() }).dependencies($ => {
    // @ts-expect-error unknown field on $
    $.b.dependsOn($.a);
  });
  expect(() => describeSchema(schema)).toThrow(/unknown field "a"/);
  expect(() => describeSchema(schema)).not.toThrow(/Did you mean "b"/);
});

it('suggests the closest of several similar fields', () => {
  const schema = enforce
    .shape({
      emails: enforce.isString(),
      email: enforce.isString(),
      confirm: enforce.isString(),
    })
    .dependencies($ => {
      // @ts-expect-error unknown field on $
      $.confirm.dependsOn($.emal);
    });
  expect(() => describeSchema(schema)).toThrow(
    '"confirm" depends on unknown field "emal". Did you mean "email"?',
  );
});

it('references a field named then and rejects sources that are not field references', () => {
  const schema = enforce
    .shape({ then: enforce.isString(), target: enforce.isString() })
    .dependencies($ => {
      $.target.dependsOn($.then);
    });
  expect(describeSchema(schema).relationships[0].source).toEqual(['then']);
  for (const source of [
    () => undefined,
    () => 'then',
    () => ({}),
    () => Promise.resolve('then'),
    ($: unknown) => $,
  ]) {
    const invalid = enforce
      .shape({ then: enforce.isString(), target: enforce.isString() })
      .dependencies($ => {
        $.target.dependsOn(source($) as never);
      });
    expect(() => describeSchema(invalid)).toThrow(
      'dependencies() expects field references from the scope proxy',
    );
  }
});

it('declares cross-level relations on the outer schema and names the full missing path', () => {
  const item = enforce.shape({ state: enforce.isString() });
  const schema = enforce
    .shape({
      account: enforce.shape({ country: enforce.isString() }),
      item,
    })
    .dependencies($ => {
      // @ts-expect-error unknown nested field
      $.item.state.dependsOn($.account.countree);
    });
  expect(() => describeSchema(schema)).toThrow(
    '"item.state" depends on unknown field "account.countree". Did you mean "country"?',
  );
  const fixed = enforce
    .shape({
      account: enforce.shape({ country: enforce.isString() }),
      item,
    })
    .dependencies($ => {
      $.item.state.dependsOn($.account.country);
    });
  expect(describeSchema(fixed).relationships).toEqual([
    {
      source: ['account', 'country'],
      target: ['item', 'state'],
      effect: 'invalidate',
    },
  ]);
});

it('does not execute an accessor while inspecting structure', () => {
  const shape = { a: enforce.isString(), b: enforce.isString() };
  const schema = enforce.shape(shape).dependencies($ => {
    $.b.dependsOn($.a);
    // @ts-expect-error the accessor is not a declared field
    $.b.dependsOn($.unused);
  });
  Object.defineProperty(shape, 'unused', {
    enumerable: true,
    get() {
      throw new Error('getter');
    },
  });
  expect(() => describeSchema(schema)).toThrow(
    '"b" depends on unknown field "unused"',
  );
});

it('rebases a shared nested schema separately for every mount', () => {
  const address = enforce
    .shape({ country: enforce.isString(), state: enforce.isString() })
    .dependencies($ => {
      $.state.dependsOn($.country);
    });
  const schema = enforce.shape({ bill: address, ship: address });
  expect(describeSchema(schema).relationships).toEqual([
    {
      source: ['bill', 'country'],
      target: ['bill', 'state'],
      effect: 'invalidate',
    },
    {
      source: ['ship', 'country'],
      target: ['ship', 'state'],
      effect: 'invalidate',
    },
  ]);
});

it('scopes a nested schema declaration to the same array item or record member', () => {
  const item = enforce
    .shape({ country: enforce.isString(), state: enforce.isString() })
    .dependencies($ => {
      $.state.dependsOn($.country);
    });
  const schema = enforce.shape({
    rows: enforce.isArrayOf(item),
    dict: enforce.record(item),
  });
  expect(describeSchema(schema).relationships).toEqual([
    {
      source: ['rows', itemArray, 'country'],
      target: ['rows', itemArray, 'state'],
      effect: 'invalidate',
    },
    {
      source: ['dict', itemRecord, 'country'],
      target: ['dict', itemRecord, 'state'],
      effect: 'invalidate',
    },
  ]);
});

it('records tuple positions and resolves a lazy factory once', () => {
  let calls = 0;
  const schema = enforce
    .shape({
      tuple: enforce.tuple(
        enforce.isString(),
        enforce
          .shape({ a: enforce.isString(), b: enforce.isString() })
          .dependencies($ => {
            $.b.dependsOn($.a);
          }),
      ),
      deferred: enforce.lazy(() => {
        calls++;
        return enforce
          .shape({ value: enforce.isString(), copy: enforce.isString() })
          .dependencies($ => {
            $.copy.dependsOn($.value);
          });
      }),
      mirror: enforce.isString(),
    })
    .dependencies($ => {
      $.mirror.dependsOn($.deferred.value);
      $.tuple['0'].dependsOn($.tuple['1'].a);
    });
  expect(describeSchema(schema).relationships).toEqual([
    {
      source: ['deferred', 'value'],
      target: ['mirror'],
      effect: 'invalidate',
    },
    {
      source: ['tuple', '1', 'a'],
      target: ['tuple', '0'],
      effect: 'invalidate',
    },
    {
      source: ['tuple', '1', 'a'],
      target: ['tuple', '1', 'b'],
      effect: 'invalidate',
    },
    {
      source: ['deferred', 'value'],
      target: ['deferred', 'copy'],
      effect: 'invalidate',
    },
  ]);
  expect(
    schema.test({
      tuple: ['x', { a: 'a', b: 'b' }],
      deferred: { value: 'v', copy: 'c' },
      mirror: 'm',
    }),
  ).toBe(true);
  expect(calls).toBe(1);
});

it('rejects dependencies() inside a recursive lazy schema', () => {
  const category: any = enforce
    .shape({
      name: enforce.isString(),
      title: enforce.isString(),
      children: enforce.isArrayOf(enforce.lazy(() => category)),
    })
    .dependencies($ => {
      $.title.dependsOn($.name);
    });
  expect(() => describeSchema(category)).toThrow(
    /children\.\*.*recursive lazy\(\).*dependencies\(\) is not supported/,
  );
});

it('allows recursive lazy schemas without declarations', () => {
  const tree: any = enforce.shape({
    name: enforce.isString(),
    children: enforce.isArrayOf(enforce.lazy(() => tree)),
  });
  expect(describeSchema(tree).relationships).toEqual([]);

  const fresh = (): any =>
    enforce.shape({ next: enforce.optional(enforce.lazy(() => fresh())) });
  expect(() => describeSchema(fresh())).toThrow(
    /32 nested lazy\(\) expansions/,
  );
});

it('rejects excessive lazy depth instead of silently omitting deeper dependencies', () => {
  let rule: any = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  for (let i = 0; i < 34; i++) {
    const child = rule;
    rule = enforce.lazy(() => child);
  }
  expect(() => describeSchema(rule)).toThrow(/32 nested lazy\(\) expansions/);
});

it('forwards declarations through optional, compose, compound rules and lazy', () => {
  const pair = () =>
    enforce
      .shape({ x: enforce.isString(), y: enforce.isString() })
      .dependencies($ => {
        $.y.dependsOn($.x);
      });
  const schema = enforce.shape({
    optional: enforce.optional(pair()),
    composed: compose(pair()),
    either: enforce.anyOf(pair(), enforce.isNumber()),
    every: enforce.allOf(pair()),
    one: enforce.oneOf(pair(), enforce.isNumber()),
    none: enforce.noneOf(pair()),
    deferred: enforce.lazy(() => pair()),
  });
  expect(describeSchema(schema).relationships).toEqual(
    ['optional', 'composed', 'either', 'every', 'one', 'none', 'deferred'].map(
      field => ({
        source: [field, 'x'],
        target: [field, 'y'],
        effect: 'invalidate',
      }),
    ),
  );
});

it('references fields inside compound rules from the outer schema', () => {
  const schema = enforce
    .shape({
      a: enforce.isString(),
      b: enforce.anyOf(enforce.isString(), enforce.isNumber()),
      contact: enforce.oneOf(
        enforce.shape({ email: enforce.isString() }),
        enforce.shape({ phone: enforce.isString() }),
      ),
      c: enforce.isString(),
    })
    .dependencies($ => {
      $.b.dependsOn($.a);
      $.c.dependsOn($.contact.phone);
    });
  expect(describeSchema(schema).relationships).toEqual([
    { source: ['a'], target: ['b'], effect: 'invalidate' },
    { source: ['contact', 'phone'], target: ['c'], effect: 'invalidate' },
  ]);
});

it('describes declarations of shapes composed at the root', () => {
  const schema = compose(
    enforce.shape({ currency: enforce.isString() }),
    enforce
      .shape({ price: enforce.isNumber(), total: enforce.isNumber() })
      .dependencies($ => {
        $.total.dependsOn($.price);
      }),
  );
  expect(describeSchema(schema).relationships).toEqual([
    { source: ['price'], target: ['total'], effect: 'invalidate' },
  ]);
});

it('returns a new rule and leaves a shared schema unchanged', () => {
  const fields = { password: enforce.isString(), confirm: enforce.isString() };
  const base = enforce.shape(fields);
  const declared = base.dependencies($ => {
    $.confirm.dependsOn($.password);
  });
  expect(declared).not.toBe(base);
  expect(describeSchema(base).relationships).toEqual([]);
  expect(describeSchema(declared).relationships).toEqual([
    { source: ['password'], target: ['confirm'], effect: 'invalidate' },
  ]);
  const other = enforce.shape({ plain: base, declared });
  expect(describeSchema(other).relationships).toEqual([
    {
      source: ['declared', 'password'],
      target: ['declared', 'confirm'],
      effect: 'invalidate',
    },
  ]);
});

it('keeps a derived schema validating like its base and isolates messages', () => {
  const base = enforce.shape({ a: enforce.isString(), b: enforce.isString() });
  const builder = ($: any) => $.b.dependsOn($.a);
  const first = base.dependencies(builder).message('first');
  const second = base.dependencies(builder).message('second');
  expect(first.test({ a: 'a', b: 'b' })).toBe(true);
  expect(first.test({ a: 'a', b: 1 } as never)).toBe(false);
  expect(first.run({ a: 1 } as never).message).toBe('first');
  expect(second.run({ a: 1 } as never).message).toBe('second');
  expect(base.run({ a: 1 } as never).message).not.toBe('first');
  expect(describeSchema(first).relationships).toHaveLength(1);
  expect(describeSchema(second).relationships).toHaveLength(1);
});

it('keeps a derived composed rule callable', () => {
  const base = compose(enforce.isString());
  const derived = (base as any).dependencies(($: any) => $.b.dependsOn($.a));
  expect(() => derived('x')).not.toThrow();
  expect(() => derived(1)).toThrow();
  // compose() is not a container: the declaration is rejected, not dropped.
  expect(() => describeSchema(derived)).toThrow(
    /dependencies\(\) is only supported on shape\(\).*not on compose\(\)/,
  );
  expect(describeSchema(base).relationships).toEqual([]);
});

it('references fields named root and parent like any other field', () => {
  const schema = enforce
    .shape({
      root: enforce.isString(),
      parent: enforce.isString(),
      x: enforce.isString(),
    })
    .dependencies($ => {
      $.x.dependsOn([$.root, $.parent]);
    });
  expect(describeSchema(schema).relationships.map(r => r.source)).toEqual([
    ['root'],
    ['parent'],
  ]);
});

it('runs no validators or getters and returns independent JSON data', () => {
  let calls = 0;
  const a = enforce.condition(() => {
    calls++;
    return true;
  });
  const schema = enforce.shape({ a, b: enforce.isString() }).dependencies($ => {
    $.b.dependsOn($.a);
  });
  const first = describeSchema(schema);
  expect(calls).toBe(0);
  expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  (first.relationships[0].source as string[])[0] = 'corrupt';
  expect(describeSchema(schema).relationships[0].source[0]).toBe('a');
});

it('does not expose relationships from omitted or unpicked fields', () => {
  const pair = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  const fields = { a: enforce.isString(), b: pair, c: pair };
  expect(
    describeSchema(enforce.pick(fields, ['a', 'b'])).relationships,
  ).toEqual([{ source: ['b', 'a'], target: ['b', 'b'], effect: 'invalidate' }]);
  expect(describeSchema(enforce.omit(fields, 'c')).relationships).toHaveLength(
    1,
  );
});

it('rejects a dependency declared on the root of a builder', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      ($ as any).dependsOn($.a);
    });
  expect(() => describeSchema(schema)).toThrow(
    'The root schema cannot depend on another field; call dependsOn() on a field reference',
  );
  // A container inside the schema is a field and may be a target.
  const nested = enforce
    .shape({
      a: enforce.isString(),
      box: enforce.shape({ c: enforce.isString() }),
    })
    .dependencies($ => {
      $.box.dependsOn($.a);
    });
  expect(describeSchema(nested).relationships).toEqual([
    { source: ['a'], target: ['box'], effect: 'invalidate' },
  ]);
});

it('reports a throwing builder with its cause', () => {
  const cause = new Error('boom');
  const throwing = enforce.shape({ a: enforce.isString() }).dependencies(() => {
    throw cause;
  });
  let error: unknown;
  try {
    describeSchema(throwing);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(EnforceSchemaError);
  expect((error as Error).message).toBe(
    'The schema dependencies() builder failed: boom',
  );
  expect((error as Error).cause).toBe(cause);
});

it('reports a failing lazy() factory with its path and cause', () => {
  const cause = new Error('not ready');
  const schema = enforce.shape({
    a: enforce.isString(),
    tree: enforce.lazy(() => {
      throw cause;
    }),
  });
  let error: unknown;
  try {
    describeSchema(schema);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(EnforceSchemaError);
  expect((error as Error).message).toBe(
    '"tree" lazy() factory failed: not ready',
  );
  expect((error as Error).cause).toBe(cause);
});

it('reports a reference to a key that pick() or omit() leaves out', () => {
  const fields = { email: enforce.isString(), phone: enforce.isString() };
  for (const contact of [
    enforce.pick(fields, 'email'),
    enforce.omit(fields, 'phone'),
  ]) {
    const schema = enforce
      .shape({ contact, note: enforce.isString() })
      .dependencies($ => {
        // Type-checks: a parent's builder reads contact's output type, which
        // keeps every key. create() and describeSchema() report it.
        $.note.dependsOn($.contact.phone);
      });
    expect(() => describeSchema(schema)).toThrow(
      /"note" depends on unknown field "contact.phone"/,
    );
  }
});

it('describes a shape from its fields as first described; mutating them is unsupported', () => {
  const fields: Record<string, unknown> = {
    a: enforce.isString(),
    b: enforce.isString(),
  };
  const schema = enforce.shape(fields as never).dependencies(($: any) => {
    $.b.dependsOn($.a);
  });
  const before = describeSchema(schema).relationships;
  fields.c = enforce
    .shape({ x: enforce.isString(), y: enforce.isString() })
    .dependencies($ => {
      $.y.dependsOn($.x);
    });
  expect(describeSchema(schema).relationships).toEqual(before);
  expect(before).toEqual([
    { source: ['a'], target: ['b'], effect: 'invalidate' },
  ]);
});

it('rejects a tuple index with a leading zero', () => {
  const schema = enforce
    .shape({
      pair: enforce.tuple(enforce.isString(), enforce.isString()),
      x: enforce.isString(),
    })
    .dependencies($ => {
      // @ts-expect-error '01' is not a tuple position; the runtime rejects it too
      $.x.dependsOn($.pair['01']);
    });
  expect(() => describeSchema(schema)).toThrow(/unknown field "pair.01"/);
});

it('declares relationships across shapes, collections, tuples and reusable mounts', () => {
  const address = enforce
    .shape({
      country: enforce.isString(),
      state: enforce.isString(),
    })
    .dependencies($ => {
      $.state.dependsOn($.country);
    });

  const base = enforce.shape({
    accountType: enforce.isString(),
    billing: address,
    shipping: address,
    company: enforce.optional(
      enforce.shape({
        country: enforce.isString(),
        taxId: enforce.isString(),
      }),
    ),
    rows: enforce.isArrayOf(
      enforce.shape({
        country: enforce.isString(),
        state: enforce.isString(),
        price: enforce.isNumber(),
      }),
    ),
    prices: enforce.record(enforce.isNumber()),
    pair: enforce.tuple(enforce.isString(), enforce.isString()),
  });

  const withDeps = base.dependencies($ => {
    $.company.taxId.dependsOn([$.company.country, $.accountType]);
    $.rows.$item.state.dependsOn($.rows.$item.country);
    $.rows.$item.price.dependsOn($.accountType);
    $.prices.$item.dependsOn($.accountType);
    $.pair['1'].dependsOn($.pair['0']);
    // Self-edges and duplicates are ignored.
    $.accountType.dependsOn($.accountType);
    $.company.taxId.dependsOn($.accountType);
  });

  // Does not mutate the base schema.
  expect(describeSchema(base).relationships).toEqual([
    {
      source: ['billing', 'country'],
      target: ['billing', 'state'],
      effect: 'invalidate',
    },
    {
      source: ['shipping', 'country'],
      target: ['shipping', 'state'],
      effect: 'invalidate',
    },
  ]);

  expect(describeSchema(withDeps).relationships).toEqual([
    {
      source: ['company', 'country'],
      target: ['company', 'taxId'],
      effect: 'invalidate',
    },
    {
      source: ['accountType'],
      target: ['company', 'taxId'],
      effect: 'invalidate',
    },
    {
      source: ['rows', itemArray, 'country'],
      target: ['rows', itemArray, 'state'],
      effect: 'invalidate',
    },
    {
      source: ['accountType'],
      target: ['rows', itemArray, 'price'],
      effect: 'invalidate',
    },
    {
      source: ['accountType'],
      target: ['prices', itemRecord],
      effect: 'invalidate',
    },
    {
      source: ['pair', '0'],
      target: ['pair', '1'],
      effect: 'invalidate',
    },
    {
      source: ['billing', 'country'],
      target: ['billing', 'state'],
      effect: 'invalidate',
    },
    {
      source: ['shipping', 'country'],
      target: ['shipping', 'state'],
      effect: 'invalidate',
    },
  ]);
});

it('rejects invalid targets, sources and non-function builders at runtime', () => {
  const badSource = enforce
    .shape({
      password: enforce.isString(),
      confirm: enforce.isString(),
    })
    .dependencies($ => {
      ($.confirm as any).dependsOn(($ as any).pasword);
    });
  expect(() => describeSchema(badSource)).toThrow(
    /"confirm" depends on unknown field "pasword"\. Did you mean "password"\?/,
  );

  const badTarget = enforce
    .shape({ password: enforce.isString() })
    .dependencies($ => {
      ($ as any).pasword.dependsOn($.password);
    });
  expect(() => describeSchema(badTarget)).toThrow(
    /dependencies\(\) target "pasword" does not exist in schema\. Did you mean "password"\?/,
  );

  const nonFunction = enforce
    .shape({ a: enforce.isString() })
    .dependencies('bad' as never);
  expect(() => describeSchema(nonFunction)).toThrow(/expects a function/);
});

it('supports literal dependsOn keys as builder sources and targets', () => {
  const schema = enforce
    .shape({
      dependsOn: enforce.isString(),
      nested: enforce.shape({ dependsOn: enforce.isString() }),
    })
    .dependencies($ => {
      $.dependsOn.dependsOn($.nested.dependsOn);
      $.nested.dependsOn.dependsOn($.dependsOn);
    });
  expect(describeSchema(schema).relationships).toEqual([
    {
      source: ['nested', 'dependsOn'],
      target: ['dependsOn'],
      effect: 'invalidate',
    },
    {
      source: ['dependsOn'],
      target: ['nested', 'dependsOn'],
      effect: 'invalidate',
    },
  ]);
});

it('rejects async builders before caching an incomplete graph', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    // @ts-expect-error async builders are rejected at compile time too
    .dependencies(async $ => {
      await Promise.resolve();
      $.b.dependsOn($.a);
    });
  expect(() => describeSchema(schema)).toThrow(/synchronous builder/);
  expect(() => describeSchema(schema)).toThrow(/synchronous builder/);
});
