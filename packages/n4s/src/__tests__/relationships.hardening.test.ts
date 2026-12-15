import { afterEach, describe, expect, it, vi } from 'vitest';

import { isLazyFactoryError, resolveRelationships } from '../exports/internal';
import {
  describeSchema,
  EnforceSchemaError,
  resolveAffected,
  type EnforceSchemaErrorCode,
} from '../exports/relationships';
import { compose, enforce } from '../n4s';

function caught(run: () => unknown): EnforceSchemaError {
  try {
    run();
  } catch (error) {
    if (error instanceof EnforceSchemaError) return error;
    throw error;
  }
  throw new Error('expected an EnforceSchemaError');
}

function codeOf(run: () => unknown): EnforceSchemaErrorCode | undefined {
  return caught(run).code;
}

const META = Symbol.for('n4s.ruleMeta');

function pair() {
  return enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
}

describe('rule metadata', () => {
  it('lives on the rule under a non-enumerable registry symbol', () => {
    const rule = enforce.shape({ a: enforce.isString() });
    const descriptor = Object.getOwnPropertyDescriptor(rule, META);
    expect(descriptor?.enumerable).toBe(false);
    expect(descriptor?.value).toMatchObject({ kind: 'shape' });
    expect(Object.prototype.propertyIsEnumerable.call(rule, META)).toBe(false);
    expect(Object.getOwnPropertySymbols({ ...rule })).not.toContain(META);
  });

  it('gives a derived rule its own metadata and leaves the base untouched', () => {
    const base = enforce.shape({
      a: enforce.isString(),
      b: enforce.isString(),
    });
    const before = Object.getOwnPropertyDescriptor(base, META)?.value;
    const derived = base.dependencies($ => {
      $.b.dependsOn($.a);
    });
    const after = Object.getOwnPropertyDescriptor(base, META)?.value;
    expect(after).toBe(before);
    expect(after?.declarations ?? []).toHaveLength(0);
    const own = Object.getOwnPropertyDescriptor(derived, META)?.value;
    expect(own.declarations).toHaveLength(1);
    expect(own).toMatchObject({ kind: 'shape' });
    expect(own).not.toBe(after);

    const schema = enforce.shape({
      x: base,
      y: derived,
      z: base.dependencies($ => {
        $.a.dependsOn($.b);
      }),
    });
    expect(describeSchema(schema).relationships).toEqual([
      { source: ['y', 'a'], target: ['y', 'b'], effect: 'invalidate' },
      { source: ['z', 'b'], target: ['z', 'a'], effect: 'invalidate' },
    ]);
  });

  it('reads the declarations of a rule frozen before they were made', () => {
    const base = Object.freeze(
      enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
    );
    const derived = Object.freeze(
      base.dependencies($ => {
        $.b.dependsOn($.a);
      }),
    );
    expect(describeSchema(base).relationships).toEqual([]);
    expect(describeSchema(derived).relationships).toEqual([
      { source: ['a'], target: ['b'], effect: 'invalidate' },
    ]);
  });

  it('keeps growing the chain of a rule frozen before it had metadata', () => {
    const rule = Object.freeze(enforce.isString());
    expect(() => rule.longerThan(2)).not.toThrow();
    expect(rule.test('abc')).toBe(true);
    expect(rule.test('a')).toBe(false);
    expect(Object.getOwnPropertySymbols(rule)).not.toContain(META);
  });

  it('does not attach metadata to objects it only reads', () => {
    const plain = { run: () => ({ pass: true }) };
    const schema = enforce.shape({ a: plain as never });
    describeSchema(schema);
    expect(Object.getOwnPropertySymbols(plain)).toEqual([]);
  });

  it('is read by another copy of n4s in the same process', async () => {
    const schema = pair();
    vi.resetModules();
    const copy = await import('../exports/internal');
    expect(copy.resolveRelationships).not.toBe(resolveRelationships);
    expect(copy.resolveRelationships(schema).relationships).toEqual([
      { source: ['a'], target: ['b'], effect: 'invalidate' },
    ]);
    const entry = await import('../exports/relationships');
    expect(entry.describeSchema).not.toBe(describeSchema);
    expect(entry.describeSchema(schema)).toEqual(describeSchema(schema));
    expect(entry.resolveAffected).not.toBe(resolveAffected);
    expect(entry.resolveAffected(schema, 'a', {})).toEqual([['a'], ['b']]);
  });
});

describe('the cached graph', () => {
  it('is deeply frozen, while describeSchema() returns a mutable copy', () => {
    const schema = enforce.shape({ rows: enforce.isArrayOf(pair()) });
    const graph = resolveRelationships(schema);
    const [edge] = graph.relationships;
    expect(Object.isFrozen(graph)).toBe(true);
    expect(Object.isFrozen(graph.relationships)).toBe(true);
    expect(Object.isFrozen(edge)).toBe(true);
    expect(Object.isFrozen(edge.source)).toBe(true);
    expect(Object.isFrozen(edge.target)).toBe(true);
    expect(Object.isFrozen(edge.target[1])).toBe(true);
    expect(() => {
      (graph.relationships as unknown[]).push(edge);
    }).toThrow(TypeError);
    expect(() => {
      (edge.target as string[])[0] = 'other';
    }).toThrow(TypeError);
    expect(resolveRelationships(schema)).toBe(graph);

    const copy = describeSchema(schema);
    expect(Object.isFrozen(copy.relationships)).toBe(false);
    expect(Object.isFrozen(copy.relationships[0].target[1])).toBe(false);
    (copy.relationships as unknown[]).length = 0;
    expect(describeSchema(schema).relationships).toHaveLength(1);
  });

  it('runs each builder once per schema', () => {
    let calls = 0;
    const schema = enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        calls++;
        $.b.dependsOn($.a);
      });
    describeSchema(schema);
    describeSchema(schema);
    resolveRelationships(schema);
    expect(calls).toBe(1);
  });

  it('reports the edge effect it recorded', () => {
    expect(describeSchema(pair()).relationships[0].effect).toBe('invalidate');
  });
});

describe('EnforceSchemaError codes', () => {
  it('has a code and no lazyFactory flag', () => {
    const error = caught(() =>
      describeSchema(
        enforce
          .shape({ a: enforce.isString(), b: enforce.isString() })
          .dependencies($ => {
            $.b.dependsOn(($ as any).zzz);
          }),
      ),
    );
    expect(error.code).toBe('UNKNOWN_REFERENCE');
    expect(error.name).toBe('EnforceSchemaError');
    expect('lazyFactory' in error).toBe(false);
  });

  it('classifies every rejected declaration', () => {
    const lazyFailure = () =>
      describeSchema(
        enforce.shape({
          a: enforce.lazy(() => {
            throw new Error('not ready');
          }),
        }),
      );
    let deep: any = pair();
    for (let i = 0; i < 34; i++) {
      const child = deep;
      deep = enforce.lazy(() => child);
    }
    const recursive: any = enforce
      .shape({
        a: enforce.isString(),
        b: enforce.isString(),
        children: enforce.isArrayOf(enforce.lazy(() => recursive)),
      })
      .dependencies($ => {
        $.b.dependsOn($.a);
      });
    const shape = enforce.shape({
      a: enforce.isString(),
      b: enforce.isString(),
    });
    const ambiguous = enforce
      .shape({
        rows: enforce.anyOf(
          enforce.shape({ $item: enforce.isString() }),
          enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
        ),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn(($.rows as any).$item);
      });
    const cases: Array<[EnforceSchemaErrorCode, () => unknown]> = [
      [
        'UNKNOWN_REFERENCE',
        () =>
          describeSchema(
            shape.dependencies($ => $.b.dependsOn(($ as any).zzz)),
          ),
      ],
      [
        'UNKNOWN_REFERENCE',
        () =>
          describeSchema(
            shape.dependencies($ => ($ as any).zzz.dependsOn($.a)),
          ),
      ],
      [
        'ROOT_DECLARATION',
        () =>
          describeSchema(shape.dependencies($ => ($ as any).dependsOn($.a))),
      ],
      ['RECURSIVE_DECLARATION', () => describeSchema(recursive)],
      ['LAZY_DEPTH', () => describeSchema(deep)],
      ['LAZY_FACTORY', lazyFailure],
      [
        'ASYNC_BUILDER',
        () =>
          describeSchema(shape.dependencies((async () => undefined) as never)),
      ],
      [
        'BUILDER_FAILED',
        () =>
          describeSchema(
            shape.dependencies(() => {
              throw new Error('boom');
            }),
          ),
      ],
      [
        'INVALID_REFERENCE',
        () =>
          describeSchema(shape.dependencies($ => $.b.dependsOn('a' as never))),
      ],
      [
        'INVALID_REFERENCE',
        () =>
          describeSchema(
            shape.dependencies($ => $.b.dependsOn(($ as any).__proto__)),
          ),
      ],
      [
        'INVALID_ARGUMENTS',
        () => describeSchema(shape.dependencies('nope' as never)),
      ],
      [
        'INVALID_ARGUMENTS',
        () =>
          describeSchema(
            (enforce.isString() as any).dependencies(($: any) =>
              $.b.dependsOn($.a),
            ),
          ),
      ],
      ['AMBIGUOUS_COLLECTION', () => describeSchema(ambiguous)],
    ];
    for (const [code, run] of cases) {
      expect([code, codeOf(run)]).toEqual([code, code]);
    }
    // Every code is reachable from a builder declaration.
    const every: Record<EnforceSchemaErrorCode, true> = {
      AMBIGUOUS_COLLECTION: true,
      ASYNC_BUILDER: true,
      BUILDER_FAILED: true,
      INVALID_ARGUMENTS: true,
      INVALID_REFERENCE: true,
      LAZY_DEPTH: true,
      LAZY_FACTORY: true,
      RECURSIVE_DECLARATION: true,
      ROOT_DECLARATION: true,
      UNKNOWN_REFERENCE: true,
    };
    expect(new Set(cases.map(([code]) => code))).toEqual(
      new Set(Object.keys(every)),
    );
  });

  it('names the nested schema whose dependencies() builder failed', () => {
    const error = caught(() =>
      describeSchema(
        enforce.shape({
          inner: enforce.shape({ a: enforce.isString() }).dependencies(() => {
            throw new Error('boom');
          }),
        }),
      ),
    );
    expect(error.code).toBe('BUILDER_FAILED');
    expect(error.message).toBe('"inner" dependencies() builder failed: boom');
  });

  it('keeps a non-Error cause without adding its text to the message', () => {
    const cases: Array<[string, () => unknown]> = [
      [
        'The schema dependencies() builder failed',
        () =>
          describeSchema(
            enforce.shape({ a: enforce.isString() }).dependencies(() => {
              throw 'nope';
            }),
          ),
      ],
      [
        '"t" lazy() factory failed',
        () =>
          describeSchema(
            enforce.shape({
              t: enforce.lazy(() => {
                throw 'nope';
              }),
            }),
          ),
      ],
    ];
    for (const [message, run] of cases) {
      const error = caught(run);
      expect(error.message).toBe(message);
      expect(error.cause).toBe('nope');
    }
  });

  it('keeps the code of an error thrown inside a builder', () => {
    const error = caught(() =>
      describeSchema(
        enforce
          .shape({ a: enforce.isString(), b: enforce.isString() })
          .dependencies($ => {
            void ($ as any).constructor;
          }),
      ),
    );
    expect(error.code).toBe('INVALID_REFERENCE');
    expect(error.message).toBe(
      'dependencies() cannot reference unsafe key "constructor"',
    );
  });

  it('recognizes lazy() factory errors, also from another copy of n4s', () => {
    const error = caught(() =>
      describeSchema(
        enforce.shape({
          a: enforce.lazy(() => {
            throw new Error('not ready');
          }),
        }),
      ),
    );
    expect(isLazyFactoryError(error)).toBe(true);
    const foreign = Object.assign(new Error('x'), {
      name: 'EnforceSchemaError',
      code: 'LAZY_FACTORY',
    });
    expect(isLazyFactoryError(foreign)).toBe(true);
    expect(isLazyFactoryError(new EnforceSchemaError('x'))).toBe(false);
    expect(isLazyFactoryError(new Error('x'))).toBe(false);
    expect(isLazyFactoryError(undefined)).toBe(false);
  });
});

describe('.message() with dependencies()', () => {
  it('keeps declarations and messages in either order', () => {
    const fields = {
      password: enforce.isString(),
      confirm: enforce.isString(),
    };
    const before = enforce
      .shape(fields)
      .message('Required')
      .dependencies($ => {
        $.confirm.dependsOn($.password);
      });
    const after = enforce
      .shape(fields)
      .dependencies($ => {
        $.confirm.dependsOn($.password);
      })
      .message('Required');
    for (const schema of [before, after]) {
      expect(describeSchema(schema).relationships).toEqual([
        { source: ['password'], target: ['confirm'], effect: 'invalidate' },
      ]);
      expect(schema.run({ password: 'p', confirm: 1 } as never).message).toBe(
        'Required',
      );
    }
  });

  it('references messaged lazy() and compound fields from the outer schema', () => {
    const schema = enforce
      .shape({
        password: enforce.isString(),
        lazy: enforce.lazy(() => enforce.isString()).message('Required'),
        either: enforce
          .anyOf(enforce.isString(), enforce.isNumber())
          .message('Required'),
      })
      .dependencies($ => {
        $.lazy.dependsOn($.password);
        $.either.dependsOn($.password);
      });
    expect(
      describeSchema(schema).relationships.map(({ target }) => target),
    ).toEqual([['lazy'], ['either']]);
  });
});

describe('nested loose() fields', () => {
  it('are referenced from the loose() schema and from the outer schema', () => {
    const nested = enforce
      .shape({
        meta: enforce.loose({
          country: enforce.isString(),
          state: enforce.isString(),
        }),
      })
      .dependencies($ => {
        $.meta.state.dependsOn($.meta.country);
      });
    const outer = enforce
      .shape({
        meta: enforce.loose({ country: enforce.isString() }),
        state: enforce.isString(),
      })
      .dependencies($ => {
        $.state.dependsOn($.meta.country);
      });
    const own = enforce.shape({
      meta: enforce
        .loose({ country: enforce.isString(), state: enforce.isString() })
        .dependencies($ => {
          $.state.dependsOn($.country);
        }),
    });
    expect(describeSchema(nested).relationships).toEqual([
      {
        source: ['meta', 'country'],
        target: ['meta', 'state'],
        effect: 'invalidate',
      },
    ]);
    expect(describeSchema(own)).toEqual(describeSchema(nested));
    expect(describeSchema(outer).relationships).toEqual([
      { source: ['meta', 'country'], target: ['state'], effect: 'invalidate' },
    ]);
  });
});

describe('a field that is an array or a record', () => {
  const array = { type: 'item', binding: 'array' } as const;
  const record = { type: 'item', binding: 'record' } as const;
  const row = enforce.shape({ a: enforce.isString(), b: enforce.isString() });

  it('records an edge for each collection kind', () => {
    const schema = enforce
      .shape({
        rows: enforce.anyOf(enforce.isArrayOf(row), enforce.record(row)),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn($.rows.$item.a);
      });
    expect(describeSchema(schema).relationships).toEqual([
      { source: ['rows', array, 'a'], target: ['total'], effect: 'invalidate' },
      {
        source: ['rows', record, 'a'],
        target: ['total'],
        effect: 'invalidate',
      },
    ]);
    expect(
      resolveAffected(schema, 'rows.q.a', { rows: { q: { a: 'x', b: 'y' } } }),
    ).toEqual(expect.arrayContaining([['total']]));
    expect(
      resolveAffected(schema, 'rows.0.a', { rows: [{ a: 'x', b: 'y' }] }),
    ).toEqual(expect.arrayContaining([['total']]));
  });

  it('relates a root field to the members of either kind', () => {
    const schema = enforce
      .shape({
        rows: enforce.anyOf(enforce.isArrayOf(row), enforce.record(row)),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.rows.$item.a.dependsOn($.total);
      });
    expect(describeSchema(schema).relationships).toEqual([
      { source: ['total'], target: ['rows', array, 'a'], effect: 'invalidate' },
      {
        source: ['total'],
        target: ['rows', record, 'a'],
        effect: 'invalidate',
      },
    ]);
    expect(
      resolveAffected(schema, 'total', { rows: { q: { a: 'x', b: 'y' } } }),
    ).toEqual([['total'], ['rows', 'q', 'a']]);
    expect(
      resolveAffected(schema, 'total', { rows: [{ a: 'x', b: 'y' }] }),
    ).toEqual([['total'], ['rows', 0, 'a']]);
  });

  it('relates members of the same kind only', () => {
    const schema = enforce
      .shape({
        rows: enforce.anyOf(enforce.isArrayOf(row), enforce.record(row)),
      })
      .dependencies($ => {
        $.rows.$item.b.dependsOn($.rows.$item.a);
      });
    expect(describeSchema(schema).relationships).toEqual([
      {
        source: ['rows', array, 'a'],
        target: ['rows', array, 'b'],
        effect: 'invalidate',
      },
      {
        source: ['rows', record, 'a'],
        target: ['rows', record, 'b'],
        effect: 'invalidate',
      },
    ]);
    expect(
      resolveAffected(schema, 'rows.q.a', { rows: { q: { a: 'x', b: 'y' } } }),
    ).toEqual([
      ['rows', 'q', 'a'],
      ['rows', 'q', 'b'],
    ]);
  });

  it('exposes $item when one member is not a collection', () => {
    const schema = enforce
      .shape({
        rows: enforce.anyOf(enforce.isArrayOf(row), enforce.isString()),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn($.rows.$item.a);
      });
    expect(describeSchema(schema).relationships).toEqual([
      { source: ['rows', array, 'a'], target: ['total'], effect: 'invalidate' },
    ]);
  });

  it('rejects $item that names both a field and collection members', () => {
    const schema = enforce
      .shape({
        rows: enforce.anyOf(
          enforce.shape({ $item: enforce.isString() }),
          enforce.isArrayOf(row),
        ),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn(($.rows as any).$item);
      });
    expect(codeOf(() => describeSchema(schema))).toBe('AMBIGUOUS_COLLECTION');
  });

  it('references a field named $item when no collection is involved', () => {
    const schema = enforce
      .shape({
        box: enforce.shape({ $item: enforce.isString() }),
        total: enforce.isNumber(),
      })
      .dependencies($ => {
        $.total.dependsOn(($.box as any).$item);
      });
    expect(describeSchema(schema).relationships).toEqual([
      { source: ['box', '$item'], target: ['total'], effect: 'invalidate' },
    ]);
  });

  it('renders collection members as * in unknown reference errors', () => {
    const fromRoot = enforce
      .shape({ rows: enforce.isArrayOf(row), total: enforce.isNumber() })
      .dependencies($ => {
        $.total.dependsOn(($.rows.$item as any).c);
      });
    expect(() => describeSchema(fromRoot)).toThrow(
      '"total" depends on unknown field "rows.*.c"',
    );
    const unknownTarget = enforce.shape({
      rows: enforce.isArrayOf(
        row.dependencies($ => {
          ($ as any).c.dependsOn($.a);
        }),
      ),
    });
    expect(() => describeSchema(unknownTarget)).toThrow(
      'dependencies() target "rows.*.c" does not exist in schema',
    );
    const unknownSource = enforce.shape({
      rows: enforce.isArrayOf(
        row.dependencies($ => {
          $.b.dependsOn(($ as any).c);
        }),
      ),
    });
    expect(() => describeSchema(unknownSource)).toThrow(
      '"rows.*.b" depends on unknown field "rows.*.c"',
    );
  });
});

describe('enforce.extend()', () => {
  it.each(['dependsOn', 'describe'])(
    'accepts %s as a custom rule name',
    name => {
      enforce.extend({ [name]: (value: unknown) => value === name });
      expect((enforce as any)[name]().test(name)).toBe(true);
      expect((enforce as any)[name]().test('other')).toBe(false);
    },
  );

  it('still rejects a rule that is not a function', () => {
    expect(() => enforce.extend({ notAFunction: 1 } as never)).toThrow(
      'enforce.extend: rule "notAFunction" must be a function, received number',
    );
  });
});

describe('recursive lazy() factories', () => {
  function freshTree(): any {
    return enforce.shape({
      name: enforce.isString(),
      children: enforce.isArrayOf(enforce.lazy(freshTree)),
    });
  }

  function freshList(): any {
    return enforce.shape({
      value: enforce.isString(),
      next: enforce.optional(enforce.lazy(freshList)),
    });
  }

  it('stop cleanly when a reused factory builds a fresh schema per call', () => {
    expect(describeSchema(freshTree()).relationships).toEqual([]);
    expect(() => resolveRelationships(freshList())).not.toThrow();
  });

  it('plan without recursing through the fresh schemas', () => {
    const list = freshList();
    // A selected container selects its declared descendants once; the
    // recursion stops at the repeated factory.
    expect(resolveAffected(list, 'next', {})).toEqual([
      ['next'],
      ['next', 'value'],
      ['next', 'next'],
    ]);
    const cyclic: any = { value: 'a' };
    cyclic.next = cyclic;
    expect(resolveAffected(list, 'next', cyclic)).toEqual(
      expect.arrayContaining([['next']]),
    );
    expect(
      resolveAffected(freshTree(), 'children', { children: [{}] }),
    ).toEqual(expect.arrayContaining([['children']]));
  });

  it('still reject declarations inside the recursion', () => {
    function declared(): any {
      return enforce
        .shape({
          a: enforce.isString(),
          b: enforce.isString(),
          next: enforce.optional(enforce.lazy(declared)),
        })
        .dependencies($ => {
          $.b.dependsOn($.a);
        });
    }
    expect(codeOf(() => describeSchema(declared()))).toBe(
      'RECURSIVE_DECLARATION',
    );
  });

  it('still bound distinct inline factories by depth', () => {
    const fresh = (): any =>
      enforce.shape({ next: enforce.optional(enforce.lazy(() => fresh())) });
    expect(codeOf(() => describeSchema(fresh()))).toBe('LAZY_DEPTH');
  });
});

describe('a lazy() factory that returns no schema', () => {
  it('fails as a lazy factory error and resolves once the schema exists', () => {
    // A binding that is not initialized yet when the schema is resolved.
    const binding: { tree?: any } = {};
    const schema = enforce.shape({
      a: enforce.isString(),
      tree: enforce.lazy(() => binding.tree),
    });
    const error = caught(() => resolveRelationships(schema));
    expect(error.code).toBe('LAZY_FACTORY');
    expect(error.message).toBe(
      '"tree" lazy() factory returned undefined instead of a schema',
    );
    expect(isLazyFactoryError(error)).toBe(true);
    binding.tree = enforce
      .shape({ x: enforce.isString(), y: enforce.isString() })
      .dependencies($ => {
        $.y.dependsOn($.x);
      });
    expect(describeSchema(schema).relationships).toEqual([
      {
        source: ['tree', 'x'],
        target: ['tree', 'y'],
        effect: 'invalidate',
      },
    ]);
  });
});

describe('unsupported arguments and placements', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects extra dependencies() arguments', () => {
    const builder = ($: any) => $.b.dependsOn($.a);
    const fields = { a: enforce.isString(), b: enforce.isString() };
    for (const schema of [
      enforce.shape(fields),
      enforce.loose(fields),
      enforce.pick(fields, ['a', 'b']),
    ]) {
      // The extra argument is kept, not dropped: the graph reports it.
      const declared = (schema as any).dependencies(builder, builder);
      const error = caught(() => describeSchema(declared));
      expect(error.code).toBe('INVALID_ARGUMENTS');
      expect(error.message).toMatch(
        /dependencies\(\) takes a single argument, received 2/,
      );
      expect(caught(() => resolveAffected(declared, 'a', {})).code).toBe(
        'INVALID_ARGUMENTS',
      );
    }
  });

  it('rejects extra field-reference dependsOn() arguments in dependencies()', () => {
    const schema = enforce
      .shape({
        a: enforce.isString(),
        b: enforce.isString(),
        c: enforce.isString(),
      })
      .dependencies($ => {
        ($.b.dependsOn as (...args: unknown[]) => void)($.a, $.c);
      });
    const error = caught(() => describeSchema(schema));
    expect(error.code).toBe('INVALID_ARGUMENTS');
    expect(error.message).toMatch(/\$\.b\.dependsOn\(\[\$\.a, \$\.c\]\)/);
  });

  it('rejects an async builder without an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const schema = enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies((() => Promise.reject(new Error('late'))) as never);
      const error = caught(() => describeSchema(schema));
      expect(error.code).toBe('ASYNC_BUILDER');
      expect(error.message).toBe(
        'dependencies() requires a synchronous builder',
      );
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('rejects dependencies() on a record() key rule', () => {
    const schema = enforce.shape({
      a: enforce.isString(),
      dict: enforce.record(pair() as never, enforce.isString()),
    });
    const error = caught(() => describeSchema(schema));
    expect(error.code).toBe('INVALID_ARGUMENTS');
    expect(error.message).toMatch(
      /"dict" record\(\) key rule cannot declare dependencies\(\)/,
    );
    // The value rule may declare dependencies, and the outer schema may
    // relate its members.
    const valid = enforce
      .shape({
        a: enforce.isString(),
        dict: enforce.record(enforce.isString(), pair()),
      })
      .dependencies($ => {
        $.dict.$item.a.dependsOn($.a);
      });
    expect(describeSchema(valid).relationships).toHaveLength(2);
  });

  it('rejects dependencies() outside shape, loose, partial, pick and omit', () => {
    const fields = { a: enforce.isString(), b: enforce.isString() };
    const builder = ($: any) => $.b.dependsOn($.a);
    for (const rule of [
      enforce.isString(),
      enforce.optional(enforce.shape(fields)),
      compose(enforce.shape(fields)),
      enforce.isArrayOf(enforce.shape(fields)),
      enforce.lazy(() => enforce.shape(fields)),
      enforce.anyOf(enforce.shape(fields)),
    ]) {
      const declared = (rule as any).dependencies(builder);
      expect(codeOf(() => describeSchema(declared))).toBe('INVALID_ARGUMENTS');
      expect(
        codeOf(() => describeSchema(enforce.shape({ ...fields, c: declared }))),
      ).toBe('INVALID_ARGUMENTS');
    }
    for (const rule of [
      enforce.shape(fields),
      enforce.loose(fields),
      enforce.partial(fields),
      enforce.pick(fields, ['a', 'b']),
      enforce.omit(fields, []),
    ]) {
      expect(
        describeSchema((rule as any).dependencies(builder)).relationships,
      ).toHaveLength(1);
    }
  });

  it('bounds lazy() expansion depth when unwrapping a reference', () => {
    const fresh = (): any => enforce.lazy(() => fresh());
    const schema = enforce
      .shape({ b: enforce.isString(), a: fresh() })
      .dependencies($ => {
        $.b.dependsOn(($.a as any).x);
      });
    expect(codeOf(() => describeSchema(schema))).toBe('LAZY_DEPTH');
  });

  it('rejects unsafe keys (__proto__, constructor, prototype) consistently in graph declarations', () => {
    const shape = Object.defineProperty(
      { a: enforce.isString() },
      '__proto__',
      { enumerable: true, value: pair() },
    );
    // Unsafe own keys on a shape are never traversed into the graph.
    expect(describeSchema(enforce.shape(shape))).toEqual({
      version: 1,
      relationships: [],
    });

    for (const unsafe of ['__proto__', 'constructor', 'prototype'] as const) {
      const builder = enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies($ => {
          $.b.dependsOn(($ as any)[unsafe]);
        });
      expect(codeOf(() => describeSchema(builder))).toBe('INVALID_REFERENCE');
    }
  });
});
