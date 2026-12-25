import { describe, expect, it, vi } from 'vitest';
import { compose } from 'n4s';

import { create } from '../../exports/relationships';
import { enforce, test } from '../../vest';

it('validates both changed schema fields even when both fail', () => {
  const schema = enforce.shape({
    first: enforce.isString(),
    last: enforce.isString(),
    untouched: enforce.isString(),
  });
  const suite = create(() => test('first', () => true), schema);
  const result = suite.changed(['first', 'last']).run({
    first: 1,
    last: 2,
    untouched: 'ok',
  } as never);
  expect(result.hasErrors('first')).toBe(true);
  expect(result.hasErrors('last')).toBe(true);
});

it('reports a changed nested field and a second invalid top-level field', () => {
  const schema = enforce.shape({
    rows: enforce.isArrayOf(
      enforce.shape({
        c: enforce.isString(),
      }),
    ),
    last: enforce.isString(),
  });
  const suite = create(() => test('rows', () => true), schema);
  const result = suite.changed(['rows.0.c', 'last']).run({
    rows: [{ c: 1 }],
    last: 2,
  } as never);
  expect(result.errors.map(error => error.fieldName)).toContain('rows.0.c');
  expect(result.hasErrors('last')).toBe(true);
});

it('focuses a nested user test and honors a skipped ancestor', () => {
  const nested = vi.fn();
  const schema = enforce.shape({
    rows: enforce.isArrayOf(enforce.shape({ c: enforce.isString() })),
  });
  const suite = create(() => test('rows.0.c', nested), schema);
  suite.changed('rows.0.c').run({ rows: [{ c: 'ok' }] });
  expect(nested).toHaveBeenCalledOnce();
  suite
    .changed('rows.0.c')
    .focus({ skip: 'rows' })
    .run({
      rows: [{ c: 'ok' }],
    });
  expect(nested).toHaveBeenCalledOnce();
});

it('clears changed focus with changed(undefined)', () => {
  const a = vi.fn();
  const b = vi.fn();
  const suite = create(() => {
    test('a', a);
    test('b', b);
  });
  suite.changed('a').changed(undefined).run();
  expect(a).toHaveBeenCalledOnce();
  expect(b).toHaveBeenCalledOnce();
});

it('matches only() for a suite without a schema', () => {
  const a = vi.fn();
  const b = vi.fn();
  const suite = create(() => {
    test('a', a);
    test('b', b);
  });
  suite.changed('a').run();
  expect(a).toHaveBeenCalledOnce();
  expect(b).not.toHaveBeenCalled();
});

it('checks a composed root as a whole: a compound rule cannot be split', () => {
  const schema = compose(
    enforce.loose({ source: enforce.isString() }),
    enforce.loose({ dependent: enforce.isString() }),
  );
  const suite = create(() => test('source', () => true), schema);
  const result = suite.changed('source').run({
    source: 'ok',
    dependent: 1,
  } as never);
  expect(result.hasErrors('dependent' as never)).toBe(true);
});

it.each(['pick', 'omit'] as const)(
  'checks a %s() root field by field, like shape()',
  kind => {
    const fields = {
      source: enforce.isString(),
      dependent: enforce.isString(),
      other: enforce.isNumber(),
      dropped: enforce.isString(),
    };
    const projected =
      kind === 'pick'
        ? enforce.pick(fields, ['source', 'dependent', 'other'])
        : enforce.omit(fields, 'dropped');
    const schema = projected.dependencies(($: any) => {
      $.dependent.dependsOn($.source);
    });
    const suite = create(() => {
      test('source', () => true);
      test('dependent', () => true);
    }, schema);
    const changed = suite.changed('source').run({
      source: 'ok',
      dependent: 'ok',
      other: 'bad',
      dropped: 2,
    } as never);
    // Only the selected keys are checked: "other" is neither reported nor
    // valid, since it never passed.
    expect(changed.hasErrors()).toBe(false);
    expect(changed.valid).toBe(false);
    expect(changed.run.focus).toEqual({ only: ['source', 'dependent'] });
    const failing = suite.changed('source').run({
      source: 'ok',
      dependent: 1,
      other: 1,
      dropped: 2,
    } as never);
    expect(failing.hasErrors('dependent' as never)).toBe(true);
    expect(failing.hasErrors('other' as never)).toBe(false);
    const complete = suite.run({
      source: 'ok',
      dependent: 'ok',
      other: 'bad',
      dropped: 2,
    } as never);
    expect(complete.hasErrors('other' as never)).toBe(true);
    expect(complete.hasErrors('dropped' as never)).toBe(false);
  },
);

it('runs a changed field and its direct dependents, retaining other errors', () => {
  const first = vi.fn();
  const second = vi.fn();
  const third = vi.fn();
  const schema = enforce
    .shape({
      first: enforce.isString(),
      second: enforce.isString(),
      third: enforce.isString(),
    })
    .dependencies($ => {
      $.second.dependsOn($.first);
    });
  const suite = create(() => {
    test('first', first);
    test('second', second);
    test('third', third);
  }, schema);
  suite.run({ first: 'a', second: 'ok', third: 3 } as never);
  first.mockClear();
  second.mockClear();
  third.mockClear();

  const result = suite.changed('first').run({
    first: 'b',
    second: 'ok',
    third: 3,
  } as never);
  expect(first).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledOnce();
  expect(third).not.toHaveBeenCalled();
  expect(result.hasErrors('second')).toBe(false);
  expect(result.hasErrors('third')).toBe(true);
  expect(
    suite
      .changed('first')
      .run({ first: 'c', second: 'ok', third: 3 } as never)
      .hasErrors('third'),
  ).toBe(true);
});

it('treats an empty changed list as running no fields', () => {
  const called = vi.fn();
  const suite = create(() => test('a', called));
  suite.run();
  called.mockClear();
  suite.changed([]).run();
  expect(called).not.toHaveBeenCalled();
});

it('reports the selected fields as the run focus', () => {
  const schema = enforce
    .shape({ a: enforce.isString(), b: enforce.isString() })
    .dependencies($ => {
      $.b.dependsOn($.a);
    });
  const suite = create(() => {}, schema);
  const data = { a: 'a', b: 'b' };

  const result = suite.changed('a').run(data);
  expect(result.run.focus).toEqual({ only: ['a', 'b'] });
  expect(result.run.changed).toEqual(['a']);
  expect(result.run.mode).toBe('changed');
  expect(suite.changed([]).run(data).run.focus).toEqual({});
  expect(
    create(() => {})
      .changed([])
      .run().run.focus,
  ).toEqual({});
});

it('keeps previous schema errors when changed([]) runs', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => test('a', () => true), schema);
  expect(suite.run({ a: 1 } as never).hasErrors('a')).toBe(true);
  expect(suite.changed([]).run({ a: 'ok' }).hasErrors('a')).toBe(true);
});

it('unions explicit only fields and lets skip exclude a dependent', () => {
  const calls = { first: vi.fn(), second: vi.fn(), third: vi.fn() };
  const schema = enforce
    .shape({
      first: enforce.isString(),
      second: enforce.isString(),
      third: enforce.isString(),
    })
    .dependencies($ => {
      $.second.dependsOn($.first);
    });
  const suite = create(() => {
    test('first', calls.first);
    test('second', calls.second);
    test('third', calls.third);
  }, schema);

  const result = suite
    .changed('first')
    .only('third')
    .focus({ skip: 'second' })
    .run({
      first: 'a',
      second: 'b',
      third: 'c',
    });
  // run.changed lists only the names passed to changed().
  expect(result.run.changed).toEqual(['first']);
  expect(calls.first).toHaveBeenCalledOnce();
  expect(calls.second).not.toHaveBeenCalled();
  expect(calls.third).toHaveBeenCalledOnce();
});

it('passes the same parsed callback input as only() when the input passes', () => {
  const seen: unknown[] = [];
  const schema = enforce.shape({
    first: enforce.isString().trim(),
    second: enforce.isString(),
  });
  const suite = create(data => {
    seen.push(data);
    test('first', () => true);
  }, schema);
  suite.only('first').run({ first: ' a ', second: 'b' });
  suite.changed('first').run({ first: ' a ', second: 'b' });
  expect(seen[0]).toEqual({ first: 'a', second: 'b' });
  expect(seen[1]).toEqual(seen[0]);
});

it('passes the input with the checked paths parsed when the input fails', () => {
  const seen: unknown[] = [];
  const schema = enforce.shape({
    first: enforce.isString().trim(),
    second: enforce.isString().trim(),
  });
  const suite = create(data => void seen.push(data), schema);
  suite.changed('first').run({ first: ' a ', second: 1 } as never);
  expect(seen[0]).toEqual({ first: 'a', second: 1 });
});

it('does not throw for missing or malformed data', () => {
  const schema = enforce
    .shape({ first: enforce.isString(), second: enforce.isString() })
    .dependencies($ => {
      $.second.dependsOn($.first);
    });
  const suite = create(() => test('first', () => true), schema);
  expect(() => suite.changed('first').run(null as never)).not.toThrow();
  expect(() => suite.changed('first').run([] as never)).not.toThrow();
});

it('selects many direct dependents without losing fields', () => {
  const fields: Record<string, ReturnType<typeof enforce.isString>> = {
    source: enforce.isString(),
  };
  for (let i = 0; i < 2000; i++) {
    fields[`dependent${i}`] = enforce.isString();
  }
  const schema = enforce.shape(fields).dependencies(($: any) => {
    for (let i = 0; i < 2000; i++) $[`dependent${i}`].dependsOn($.source);
  });
  const data = Object.fromEntries(Object.keys(fields).map(key => [key, 'ok']));
  const suite = create(() => test('source', () => true), schema);
  const start = performance.now();
  const result = suite.changed('source').run(data);
  expect(performance.now() - start).toBeLessThan(1000);
  expect(result.run.focus?.only).toHaveLength(2001);
});

it('runs a changed field that has user tests but no schema path', () => {
  const calls: string[] = [];
  const suite = create(
    () => {
      test('nickname', () => void calls.push('nickname'));
      test('password', () => void calls.push('password'));
    },
    enforce.loose({ password: enforce.isString() }),
  );
  suite.changed('nickname').run({ password: 'x', nickname: 'n' } as never);
  expect(calls).toEqual(['nickname']);
});

it('does not widen a run for a root message()', () => {
  const calls: string[] = [];
  const suite = create(
    () => {
      test('a', () => void calls.push('a'));
      test('b', () => void calls.push('b'));
    },
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .message('m'),
  );
  const result = suite.changed('a').run({ a: 'x', b: 5 } as never);
  expect(calls).toEqual(['a']);
  expect(result.hasErrors('b')).toBe(false);
  expect(result.valid).toBe(false);
  // The message still decorates a checked field, as in a full parse.
  expect(
    suite
      .changed('b')
      .run({ a: 'x', b: 5 } as never)
      .getErrors('b'),
  ).toEqual(['m']);
});

it('treats a frozen root with a message() like an unfrozen one', () => {
  const calls: string[] = [];
  const root = Object.freeze(
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  ).message('m');
  const suite = create(() => {
    test('a', () => void calls.push('a'));
    test('b', () => void calls.push('b'));
  }, root);
  const result = suite.changed('a').run({ a: 'x', b: 5 } as never);
  expect(calls).toEqual(['a']);
  expect(result.hasErrors('b')).toBe(false);
  expect(
    suite
      .changed('b')
      .run({ a: 'x', b: 5 } as never)
      .getErrors('b'),
  ).toEqual(['m']);
});

it('checks only the changed field of a root whose message() is empty', () => {
  const calls: string[] = [];
  const suite = create(
    () => {
      test('a', () => void calls.push('a'));
      test('b', () => void calls.push('b'));
    },
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }).message(''),
  );
  const result = suite.changed('a').run({ a: 'x', b: 5 } as never);
  expect(calls).toEqual(['a']);
  expect(result.hasErrors('b')).toBe(false);
});

it('keeps a skipped field failure under a root message()', () => {
  const suite = create(
    () => {},
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .message('m'),
  );
  expect(suite.run({ a: 'x', b: 1 } as never).hasErrors('b')).toBe(true);
  const result = suite
    .changed('a')
    .focus({ skip: 'b' })
    .run({ a: 'x', b: 1 } as never);
  expect(result.hasErrors('a')).toBe(false);
  expect(result.hasErrors('b')).toBe(true);
  expect(result.valid).toBe(false);
});

it('clears a root schema failure once a change leaves the input valid', () => {
  const fields = { a: enforce.isString(), b: enforce.isString() };
  const suite = create(() => {}, enforce.shape(fields));
  expect(suite.run(null as never).hasErrors()).toBe(true);
  // Checking a field re-checks the root's earlier failure.
  expect(suite.changed('a').run({ a: 'x', b: 'y' }).hasErrors()).toBe(false);
  // A changed run that reaches a non-object root checks the root.
  expect(
    suite
      .changed('a')
      .run(null as never)
      .hasErrors(),
  ).toBe(true);
  expect(suite.run({ a: 'x', b: 'y' }).hasErrors()).toBe(false);
});

it('does not report a failing array sibling that the run did not check', () => {
  const calls: string[] = [];
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(
        enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
      ),
    })
    .dependencies($ => {
      $.rows.$item.b.dependsOn($.rows.$item.a);
    });
  const suite = create((data: any) => {
    data.rows.forEach((_: unknown, i: number) => {
      test(`rows.${i}.a`, () => void calls.push(`rows.${i}.a`));
      test(`rows.${i}.b`, () => void calls.push(`rows.${i}.b`));
    });
  }, schema);
  const result = suite.changed('rows.0.a').run({
    rows: [
      { a: 'x', b: 'y' },
      { a: 'x', b: 1 },
    ],
  } as never);
  expect(calls).toEqual(['rows.0.a', 'rows.0.b']);
  expect(result.hasErrors('rows.1.b' as never)).toBe(false);
  expect(result.valid).toBe(false);
});

it('does not report a skipped schema failure', () => {
  const suite = create(
    () => {},
    enforce.partial({ a: enforce.isString(), b: enforce.isString() }),
  );
  const result = suite
    .focus({ skip: 'b' })
    .changed('a')
    .run({ a: 'x', b: 5 } as never);
  expect(result.hasErrors('b')).toBe(false);
});

it('returns the complete parsed value once the whole input passes', () => {
  const suite = create(
    () => {
      test('name', () => true);
      test('other', () => true);
    },
    enforce.shape({
      name: enforce.isString().trim(),
      other: enforce.isString().trim(),
    }),
  );
  suite.run({ name: ' a ', other: ' b ' });
  const result = suite.changed('name').run({ name: ' c ', other: ' b ' });
  expect(result.valid).toBe(true);
  expect(result.value).toEqual({ name: 'c', other: 'b' });
  expect(result.run.parseCoverage).toBe('complete');
});

it('builds the value from each field the suite last validated', () => {
  const suite = create(
    () => {},
    enforce.shape({
      a: enforce.isNumeric().toNumber(),
      b: enforce.isString(),
    }),
  );

  const first = suite.changed('a').run({ a: '42', b: 1 } as never);
  // b has never passed, so neither the result nor the suite is valid.
  expect(first.hasErrors()).toBe(false);
  expect(first.valid).toBe(false);
  expect(first).not.toHaveProperty('value');
  expect(first.run.data.parsed).toEqual({ a: 42 });
  expect(suite.isValid()).toBe(false);

  expect(suite.only('a').run({ a: '42', b: 1 } as never).valid).toBe(false);
  expect(suite.changed([]).run({ a: 1, b: 1 } as never).valid).toBe(false);

  const second = suite.changed('b').run({ a: '7', b: 'x' } as never);
  // Each value comes from the input of the run that validated it, unless
  // the whole input passes.
  expect(second.valid).toBe(true);
  expect(second.value).toEqual({ a: 7, b: 'x' });
});

it('runs dependents of a cleared lazy container', () => {
  const profile = enforce.shape({ name: enforce.isString() });
  const schema = enforce
    .shape({
      profile: enforce.optional(enforce.lazy(() => profile)),
      greeting: enforce.isString(),
    })
    .dependencies(($: any) => {
      $.greeting.dependsOn($.profile.name);
    });
  const greeting = vi.fn();
  const suite = create(() => test('greeting', greeting), schema);

  const result = suite
    .changed('profile')
    .run({ profile: null, greeting: 'hi' } as never);
  expect(greeting).toHaveBeenCalledOnce();
  expect(result.run.blocked).toEqual([]);
});

it('replaces an earlier changed() selection with a later one', () => {
  const ran: string[] = [];
  const suite = create(() => {
    test('a', () => void ran.push('a'));
    test('b', () => void ran.push('b'));
  });
  suite.changed('a').changed('b').run();
  expect(ran).toEqual(['b']);
});

it('drives suite.changed() from schema.dependencies($ => ...)', () => {
  const untouched = vi.fn(() => true);
  const schema = enforce
    .shape({
      password: enforce.isString().longerThan(3),
      confirm: enforce.isString(),
      bio: enforce.condition(untouched),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
    });
  const ran: string[] = [];
  const suite = create(data => {
    test('confirm', 'Passwords must match', () => {
      ran.push('confirm');
      enforce(data.confirm).equals(data.password);
    });
  }, schema);

  // While a checked path fails, nothing outside the selection is validated.
  const failing = suite
    .changed('password')
    .run({ password: 'x', confirm: 'x', bio: 'ignored' });
  expect(untouched).not.toHaveBeenCalled();
  expect(failing.run.blocked).toEqual(['confirm']);
  expect(ran).toEqual([]);

  const result = suite
    .changed('password')
    .run({ password: 'secret', confirm: 'secret', bio: 'ignored' });
  expect(ran).toEqual(['confirm']);
  expect(result.valid).toBe(true);
  expect(result.value).toEqual({
    bio: 'ignored',
    confirm: 'secret',
    password: 'secret',
  });
  expect(suite.get().valid).toBe(true);
  expect(suite.get().value).toEqual(result.value);
});

it('parses direct sources for dependent callbacks without selecting their tests', () => {
  const amount = vi.fn(() => true);
  const other = vi.fn(() => true);
  const schema = enforce
    .shape({
      amount: enforce.isNumeric().toNumber(),
      confirm: enforce.isNumeric().toNumber(),
      other: enforce.isString(),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.amount);
      $.other.dependsOn($.amount);
    });
  const seen: unknown[] = [];
  const suite = create(data => {
    seen.push(data);
    test('amount', amount);
    test('other', other);
    test('confirm', 'Amount mismatch', () => data.confirm === data.amount);
  }, schema);
  const data = { amount: '42', confirm: '42', other: 1 } as never;
  // "other" fails, so the run passes the input with the checked paths parsed.
  suite.run(data);
  seen.length = 0;
  amount.mockClear();
  other.mockClear();
  const result = suite.changed('confirm').run(data);
  expect(seen).toEqual([{ amount: 42, confirm: 42, other: 1 }]);
  expect(result.hasErrors('confirm')).toBe(false);
  expect(amount).not.toHaveBeenCalled();
  expect(other).not.toHaveBeenCalled();
});

it('parses root sources of selected nested targets only', () => {
  const schema = enforce
    .shape({
      amount: enforce.isNumeric().toNumber(),
      rows: enforce.isArrayOf(
        enforce.shape({ confirm: enforce.isNumeric().toNumber() }),
      ),
    })
    .dependencies($ => {
      $.rows.$item.confirm.dependsOn($.amount);
    });
  const suite = create(data => {
    test('rows.0.confirm', () => data.rows?.[0]?.confirm === data.amount);
  }, schema);
  expect(
    suite
      .changed('rows[0].confirm')
      .run({ amount: '42', rows: [{ confirm: '42' }] }).valid,
  ).toBe(true);
});

it('rechecks a total after clearing its last source row', () => {
  const schema = enforce
    .shape({
      rows: enforce.isArrayOf(enforce.shape({ amount: enforce.isNumber() })),
      total: enforce.isNumber(),
    })
    .dependencies($ => $.total.dependsOn($.rows.$item.amount));
  const suite = create(
    data =>
      test('total', () =>
        data.total === data.rows!.reduce((sum, row) => sum + row.amount!, 0)),
    schema,
  );
  expect(suite.run({ rows: [{ amount: 1 }], total: 1 }).valid).toBe(true);
  expect(
    suite.changed('rows').run({ rows: [], total: 1 }).hasErrors('total'),
  ).toBe(true);
});

it.each(['rows.1', 'rows[1]', 'rows.1.amount'])(
  'rechecks a total after the removed row is named as %s',
  name => {
    const schema = enforce
      .shape({
        rows: enforce.isArrayOf(enforce.shape({ amount: enforce.isNumber() })),
        total: enforce.isNumber(),
      })
      .dependencies($ => $.total.dependsOn($.rows.$item.amount));
    const suite = create(
      data =>
        test('total', () =>
          data.total === data.rows!.reduce((sum, row) => sum + row.amount!, 0)),
      schema,
    );
    const rows = [{ amount: 1 }, { amount: 2 }];
    expect(suite.run({ rows, total: 3 }).valid).toBe(true);
    // A per-row remove button names the row it just removed.
    const result = suite.changed(name).run({ rows: [rows[0]], total: 3 });
    expect(result.run.focus?.only).toContain('total');
    expect(result.hasErrors('total')).toBe(true);
  },
);

it('does not publish raw input when a skipped field fails the whole input', () => {
  const schema = enforce
    .shape({
      a: enforce.isNumeric().toNumber(),
      b: enforce.isString().longerThan(3),
      c: enforce.isNumeric().toNumber(),
    })
    .message('invalid');
  const seen: unknown[] = [];
  const suite = create(data => {
    seen.push(data);
    test('a', () => true);
  }, schema);
  const result = suite
    .changed('a')
    .focus({ skip: 'b' })
    .run({ a: '42', b: 'x', c: '23' });
  expect(result.hasErrors()).toBe(false);
  expect(result.run.data.parsed).toEqual({ a: 42 });
  expect(seen[0]).toEqual({ a: 42, b: 'x', c: '23' });
  expect(result.valid).toBe(false);
  expect(result).not.toHaveProperty('value');
  expect(suite.get().valid).toBe(false);
});

describe('a partial() root', () => {
  const schema = enforce.partial({
    a: enforce.isNumeric().toNumber(),
    b: enforce.isString().longerThan(3),
    c: enforce.isNumeric().toNumber(),
  });

  it('reports what it parsed when another field fails', () => {
    const suite = create(() => test('a', () => true), schema);
    const result = suite.changed('a').run({ a: '42', b: 'x', c: '23' });
    expect(result.hasErrors('b')).toBe(false);
    expect(result.run.data.parsed).toEqual({ a: 42 });
    // b and c have not passed yet.
    expect(result.valid).toBe(false);
    expect(suite.get().valid).toBe(false);
  });

  it('passes a selected key the input leaves out', () => {
    const suite = create(() => {}, schema);
    const result = suite.changed('c').run({ a: '42' });
    expect(result.hasErrors()).toBe(false);
    // The whole input passes, so it is parsed as a whole.
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ a: 42 });
  });

  it('reports a selected field that fails', () => {
    const suite = create(() => {}, schema);
    const result = suite.changed('b').run({ b: 'x' });
    expect(result.hasErrors('b')).toBe(true);
  });

  it('parses present direct sources and skips omitted optional keys', () => {
    const dependentSchema = enforce
      .partial({
        amount: enforce.isNumeric().toNumber(),
        confirm: enforce.isNumeric().toNumber(),
        note: enforce.isString(),
      })
      .dependencies($ => {
        $.confirm.dependsOn($.amount);
      });
    const seen: Array<{ amount: unknown; confirm: unknown }> = [];
    const suite = create(data => {
      test('confirm', () => {
        seen.push({ amount: data.amount, confirm: data.confirm });
        return data.confirm === data.amount;
      });
    }, dependentSchema);

    const present = suite
      .changed('confirm')
      .run({ amount: '42', confirm: '42' });
    expect(present.valid).toBe(true);
    expect(present.value).toEqual({ amount: 42, confirm: 42 });
    expect(seen).toEqual([{ amount: 42, confirm: 42 }]);

    // An omitted optional source passes, so the dependent is not blocked.
    const omitted = suite.changed('confirm').run({ confirm: '42' });
    expect(omitted.run.blocked).toEqual([]);
    expect(omitted.valid).toBe(false);
    expect(seen[1]).toEqual({ amount: undefined, confirm: 42 });
  });
});

it('does not treat a suppressed skipped array failure as a pass', () => {
  const schema = enforce.shape({
    rows: enforce.isArrayOf(
      enforce.shape({
        a: enforce.isString(),
        b: enforce.isString(),
      }),
    ),
  });
  const suite = create(() => {}, schema);
  const result = suite
    .focus({ skip: 'rows.1.b' as never })
    .changed('rows.0.a' as never)
    .run({
      rows: [
        { a: 'ok', b: 'ok' },
        { a: 'ok', b: 1 as never },
      ],
    });
  expect(result.hasErrors()).toBe(false);
  expect(result.valid).toBe(false);
  expect(result.value).toBeUndefined();
  expect(suite.isValid()).toBe(false);
});

it('keeps a skipped nested failure out of a checked container', () => {
  const schema = enforce.shape({
    a: enforce.isNumeric().toNumber(),
    rows: enforce.isArrayOf(
      enforce.shape({ b: enforce.isString().longerThan(3) }),
    ),
  });
  const suite = create(() => test('a', () => true), schema);
  const result = suite
    .changed(['a', 'rows'])
    .focus({ skip: 'rows.0.b' as never })
    .run({ a: '42', rows: [{ b: 'x' }] });
  expect(result.hasErrors()).toBe(false);
  expect(result.run.data.parsed).toEqual({ a: 42 });
  expect(result.valid).toBe(false);
});

it.each([null, undefined])(
  'preserves a successful %s parse without substituting raw data',
  output => {
    const seen: unknown[] = [];
    const suite = create(
      data => {
        seen.push(data);
        test('a', () => true);
      },
      { parse: () => output } as any,
    );
    const result = suite.run({ a: 'raw' });
    expect(seen).toEqual([output]);
    expect(result.valid).toBe(true);
    expect(result.run.data.parsed).toBe(output);
    expect(result.value).toBe(output);
  },
);
