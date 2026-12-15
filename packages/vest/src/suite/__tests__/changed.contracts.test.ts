import { compose } from 'n4s';
import { withResolvers } from 'vest-utils';
import { expect, it, vi } from 'vitest';

import { create } from '../../exports/relationships';
import { SuiteSerializer } from '../../exports/SuiteSerializer';
import { memo } from '../../exports/memo';
import {
  enforce,
  test,
  group,
  include,
  omitWhen,
  skip,
  skipWhen,
  optional,
  warn,
  mode,
  Modes,
} from '../../vest';

it('gives a checked path the same context as a full parse', () => {
  const contexts: unknown[] = [];
  const schema = enforce
    .shape({
      password: enforce.isString(),
      confirm: enforce.condition((value: unknown) => {
        const context = enforce.context();
        contexts.push([
          context?.meta.key,
          context?.value,
          context?.parent()?.value,
        ]);
        return value === context?.parent()?.value.password;
      }),
      nested: enforce.shape({
        confirm: enforce.condition(
          (value: unknown) =>
            value === enforce.context()?.parent()?.parent()?.value.password,
        ),
      }),
    })
    .dependencies($ => {
      $.confirm.dependsOn($.password);
      $.nested.dependsOn($.password);
    });
  const suite = create(() => test('password', () => true), schema);
  const data = { password: 'x', confirm: 'x', nested: { confirm: 'x' } };
  expect(suite.run(data).hasErrors()).toBe(false);
  expect(suite.changed('password').run(data).hasErrors()).toBe(false);
  expect(contexts[1]).toEqual(contexts[0]);
  expect(enforce.context()).toBeUndefined();
});

it.each([Modes.EAGER, Modes.ALL, Modes.ONE])(
  'preserves %s failure policy within the expanded selection',
  selectedMode => {
    const calls: string[] = [];
    const suite = create(
      () => {
        mode(selectedMode);
        for (const name of ['a', 'b', 'c']) {
          test(name, () => {
            calls.push(name + '1');
            return false;
          });
          test(name, () => {
            calls.push(name + '2');
            return false;
          });
        }
      },
      enforce
        .shape({
          a: enforce.isString(),
          b: enforce.isString(),
          c: enforce.isString(),
        })
        .dependencies($ => {
          $.b.dependsOn($.a);
        }),
    );
    suite.changed('a').run({ a: 'x', b: 'x', c: 'x' });
    expect(calls).toEqual(
      selectedMode === Modes.ALL
        ? ['a1', 'a2', 'b1', 'b2']
        : selectedMode === Modes.ONE
          ? ['a1']
          : ['a1', 'b1'],
    );
  },
);

it('retains memo verdicts until their declared inputs change', () => {
  const checked = vi.fn();
  const suite = create(
    (data: { a: string; b: string }) => {
      test('a', () => true);
      memo(
        () =>
          test('b', () => {
            checked(data.a);
            return data.a === data.b;
          }),
        [data.a, data.b],
      );
    },
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  suite.run({ a: 'x', b: 'x' });
  suite.changed('a').run({ a: 'x', b: 'x' });
  expect(checked).toHaveBeenCalledTimes(1);
  expect(suite.changed('a').run({ a: 'y', b: 'x' }).hasErrors('b')).toBe(true);
  expect(checked).toHaveBeenCalledTimes(2);
});

it('cancels superseded dependent tests while unrelated pending tests and completion hooks settle', async () => {
  const jobs: Array<
    ReturnType<typeof withResolvers<void>> & {
      name: string;
      signal: AbortSignal;
    }
  > = [];
  const suite = create(
    () => {
      for (const name of ['a', 'b', 'c'])
        test(name, name + ' failed', ({ signal }) => {
          const deferred = withResolvers<void>();
          jobs.push({ ...deferred, name, signal });
          return deferred.promise;
        });
    },
    enforce
      .shape({
        a: enforce.isString(),
        b: enforce.isString(),
        c: enforce.isString(),
      })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  const data = { a: 'x', b: 'x', c: 'x' };
  suite.run(data);
  const field = vi.fn();
  const each = vi.fn();
  const pending = suite
    .changed('a')
    .afterField('b', field)
    .afterEach(each)
    .run(data);
  expect(jobs.map(job => job.name)).toEqual(['a', 'b', 'c', 'a', 'b']);
  expect(jobs.map(job => job.signal.aborted)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
  jobs[0].reject(new Error('stale'));
  jobs[1].reject(new Error('stale'));
  jobs[3].resolve();
  jobs[4].resolve();
  await vi.waitFor(() => expect(field).toHaveBeenCalledOnce());
  expect(each).toHaveBeenCalledTimes(3); // initial sync completion and both new async tests
  jobs[2].reject(new Error('retained'));
  const result = await pending;
  expect(each).toHaveBeenCalledTimes(4);
  expect(result.hasErrors('a')).toBe(false);
  expect(result.hasErrors('b')).toBe(false);
  expect(result.getErrors('c')).toEqual(['c failed']);
});

it('runs dependent user tests of a composed root', () => {
  const calls: string[] = [];
  const schema = compose(
    enforce
      .loose({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  const suite = create(() => {
    test('a', () => void calls.push('a'));
    test('b', () => void calls.push('b'));
  }, schema);
  suite.changed('a').run({ a: 'x', b: 'x' });
  expect(calls).toEqual(['a', 'b']);
});

it('applies a custom root message to a checked field, as a full parse does', () => {
  const suite = create(
    () => {},
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .message('Invalid input'),
  );
  const result = suite.changed('a').run({ a: 1, b: 1 } as never);
  expect(result.getErrors('a')).toEqual(['Invalid input']);
  expect(result.hasErrors('b')).toBe(false);
});

it.each(['dot', 'bracket'])('applies ancestor skip to %s paths', syntax => {
  const call = vi.fn();
  const name = syntax === 'dot' ? 'rows.0.a' : 'rows[0].a';
  const suite = create(
    () => test(name, call),
    enforce.shape({
      rows: enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
    }),
  );
  suite
    .changed(name)
    .focus({ skip: 'rows' })
    .run({ rows: [{ a: 'x' }] });
  expect(call).not.toHaveBeenCalled();
});

it('applies bracket skip to a canonical dotted dependent name', () => {
  const call = vi.fn();
  const suite = create(
    () => test('rows.0.b', call),
    enforce
      .shape({
        rows: enforce.isArrayOf(
          enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
        ),
      })
      .dependencies($ => {
        $.rows.$item.b.dependsOn($.rows.$item.a);
      }),
  );
  suite
    .changed('rows[0].a')
    .focus({ skip: 'rows[0].b' as never })
    .run({ rows: [{ a: 'x', b: 'x' }] });
  expect(call).not.toHaveBeenCalled();
});

it.each(['partial', 'compose', 'chained'])(
  'runs no schema validators for empty or fully skipped %s selections while a failure remains',
  kind => {
    const called = vi.fn(() => false);
    enforce.extend({ relationshipContainer: (_value: unknown) => true });
    const fields = { a: enforce.condition(called) };
    const schema =
      kind === 'partial'
        ? enforce.partial(fields)
        : kind === 'compose'
          ? compose(enforce.shape(fields))
          : enforce.shape(fields).relationshipContainer();
    const suite = create(() => {}, schema);
    expect(suite.run({ a: 'x' }).valid).toBe(false);
    called.mockClear();
    // The kept failure means the whole input cannot pass, so it is not parsed.
    suite.changed([]).run({ a: 'x' });
    suite.changed('a').focus({ skip: 'a' }).run({ a: 'x' });
    expect(called).not.toHaveBeenCalled();
  },
);

it('retains skipped fallback schema errors when another field fails first', () => {
  const suite = create(
    () => {},
    enforce.partial({ a: enforce.isString(), b: enforce.isString() }),
  );
  expect(suite.run({ a: 'x', b: 1 } as never).hasErrors('b')).toBe(true);
  const result = suite
    .changed('a')
    .focus({ skip: 'b' })
    .run({ a: 1, b: 1 } as never);
  expect(result.hasErrors('a')).toBe(true);
  expect(result.hasErrors('b')).toBe(true);
});

it('preserves data accessor semantics during validation', () => {
  const schema = enforce.shape({ a: enforce.isString().trim() });
  const data = Object.defineProperty({}, 'a', {
    enumerable: true,
    get: () => ' x ',
  });
  const suite = create(() => test('a', () => true), schema);
  expect(
    suite
      .only('a')
      .run(data as never)
      .hasErrors(),
  ).toBe(false);
  expect(suite.changed('a').run(data as never).value).toEqual({ a: 'x' });
});

it('snapshots the parsed data before the callback can mutate its input', () => {
  const suite = create(
    data => {
      data.a = 'modified';
      Object.assign(data, { unchecked: true });
      test('a', () => true);
    },
    enforce.shape({ a: enforce.isString().trim() }),
  );
  const result = suite.changed('a').run({ a: ' original ' });
  // As in a full run: the parsed data is a snapshot.
  expect(result.run.data.parsed).toEqual({ a: 'original' });
  expect(result.run.parseCoverage).toBe('complete');
});

it('reports a Standard Schema-only schema failure as a full run does', () => {
  const schema = {
    '~standard': {
      version: 1,
      vendor: 'foreign',
      validate: () => ({ issues: [{ message: 'invalid' }] }),
    },
  };
  const suite = create(() => test('a', () => true), schema as any);
  expect(suite.run({ a: 1 }).valid).toBe(false);
  const result = suite.changed('a').run({ a: 1 });
  expect(result.valid).toBe(false);
  expect(result.getErrors('__root__' as never)).toEqual(['Validation failed']);
});

it('rejects asynchronous schema parsing as an unsupported setup', () => {
  const suite = create(() => {}, {
    parse: async (data: unknown) => data,
  } as any);
  expect(() => suite.changed('a').run({ a: 'x' })).toThrow(
    /asynchronous schema parsing/,
  );
});

it('handles rejected asynchronous parsing before reporting the unsupported setup', async () => {
  const suite = create(() => {}, {
    parse: async () => {
      throw new TypeError('invalid data');
    },
  } as any);
  expect(() => suite.changed('a').run({ a: 'x' })).toThrow(
    /asynchronous schema parsing/,
  );
  await Promise.resolve();
});

it('rejects asynchronous run methods and preserves foreign method receivers', async () => {
  const run = vi.fn(async () => {
    throw new Error('invalid data');
  });
  const suite = create(() => {}, { run } as any);
  expect(() => suite.changed('a').run({ a: 1 })).toThrow(
    /asynchronous schema parsing/,
  );
  expect(run).toHaveBeenCalledOnce();
  await Promise.resolve();
  const schema = {
    multiplier: 2,
    parse(data: { a: number }) {
      return { a: data.a * this.multiplier };
    },
    run(data: { a: number }) {
      return { pass: data.a === this.multiplier, type: data };
    },
  };
  const sync = create(() => test('a', () => true), schema as any);
  expect(sync.changed('a').run({ a: 1 }).valid).toBe(true);
});

it('rejects asynchronous parse before invoking a synchronous run fallback', () => {
  const run = vi.fn(() => ({ pass: true }));
  const suite = create(() => {}, { parse: async () => ({}), run } as any);
  expect(() => suite.changed('a').run({ a: 1 })).toThrow(
    /asynchronous schema parsing/,
  );
  expect(run).not.toHaveBeenCalled();
});

it('uses ancestor relationships without making expansion transitive', () => {
  const calls: string[] = [];
  const suite = create(
    () => {
      for (const name of ['box.a', 'summary', 'next'])
        test(name, () => void calls.push(name));
    },
    enforce
      .shape({
        box: enforce.shape({ a: enforce.isString() }),
        summary: enforce.isString(),
        next: enforce.isString(),
      })
      .dependencies($ => {
        $.summary.dependsOn($.box);
        $.next.dependsOn($.summary);
      }),
  );
  const result = suite
    .changed('box.a')
    .run({ box: { a: 'x' }, summary: 'x', next: 'x' });
  expect(calls).toEqual(['box.a', 'summary']);
  expect(result.run.focus?.only).toEqual(['box.a', 'summary']);
});

it('preserves inclusion, groups, conditions, optional tests and warnings', () => {
  const calls: string[] = [];
  const suite = create(() => {
    include('included').when('a');
    optional({ optional: true });
    group('selected', () => {
      test('a', () => void calls.push('a'));
      test('included', () => void calls.push('included'));
      skipWhen(true, () => test('skipped', () => void calls.push('skipped')));
      omitWhen(true, () => test('omitted', () => void calls.push('omitted')));
      test('optional', () => false);
      test('warning', () => {
        warn();
        return false;
      });
    });
    group('other', () => test('a', () => void calls.push('other')));
  });
  const result = suite
    .changed(['a', 'skipped', 'omitted', 'optional', 'warning'])
    .focus({ onlyGroup: 'selected' })
    .run();
  expect(calls).toEqual(['a', 'included']);
  expect(result.hasErrors('omitted')).toBe(false);
  expect(result.hasErrors('optional')).toBe(false);
  expect(result.hasWarnings('warning')).toBe(true);
});

it('preserves group-filtered schema reporting without accepting a failed schema', () => {
  const rule = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  const suite = create(
    () => group('auth', () => test('a', () => true)),
    enforce.shape({ a: enforce.condition(rule) }),
  );
  const focused = suite.changed('a').focus({ onlyGroup: 'auth' });
  const failed = focused.run({ a: 1 });
  expect(rule).toHaveBeenCalledOnce();
  expect(failed.valid).toBe(false);
  expect(failed.errors).toEqual([]);
  expect(failed.issues).toEqual([]);
  expect(failed).not.toHaveProperty('value');
  const passed = focused.run({ a: 1 });
  // The field check, then the parse of the whole input.
  expect(rule).toHaveBeenCalledTimes(3);
  expect(passed.valid).toBe(true);
  expect(passed.value).toEqual({ a: 1 });
});

it('returns the complete output from changed runs, as from focused runs', () => {
  const suite = create(
    () => test('active', () => true),
    enforce.shape({
      age: enforce.isNumeric().toNumber(),
      active: enforce.isNumeric().toBoolean(),
    }),
  );
  const input = { age: '42', active: '1' };
  expect(suite.only('active').run(input).value).toEqual({
    age: 42,
    active: true,
  });
  const changed = suite.changed('active').run(input);
  expect(changed.valid).toBe(true);
  expect(changed.value).toEqual({ age: 42, active: true });
  const current = suite.get();
  expect(current.valid).toBe(true);
  expect(current.value).toEqual({ age: 42, active: true });
  expect(current.run.focus?.only).toEqual(['active']);
  expect(
    suite.changed('active').only('active').changed().run(input).value,
  ).toEqual({ age: 42, active: true });
});

it('keeps independent changed builders and lifecycle removals isolated', () => {
  const calls: string[] = [];
  const suite = create(
    () => {
      test('a', () => void calls.push('a'));
      test('b', () => void calls.push('b'));
    },
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  const a = suite.changed('a');
  const b = suite.changed('b');
  a.run({ a: 'x', b: 'x' });
  b.run({ a: 'x', b: 'x' });
  expect(calls).toEqual(['a', 'b']);
  suite.run({ a: 'x', b: 1 } as never);
  suite.remove('b');
  expect(a.run({ a: 'x', b: 'x' }).hasErrors('b')).toBe(false);
  suite.reset();
  expect(a.run({ a: 'x', b: 'x' }).hasErrors()).toBe(false);
});

it('does not let a changed run contaminate stateless submission validation', () => {
  const suite = create(
    () => test('a', () => true),
    enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
  );
  suite.changed('a').run({ a: 'x', b: 1 } as never);
  expect(suite['~standard'].validate({ a: 'x', b: 1 })).toMatchObject({
    issues: [{ path: ['b'] }],
  });
  expect(suite.runStatic({ a: 'x', b: 'x' }).value).toEqual({ a: 'x', b: 'x' });
});

it('parses array and scalar roots whole after an empty selection', () => {
  const array = create(
    () => test('a', () => true),
    enforce.isArrayOf(enforce.isString()),
  );
  const scalar = create(() => test('a', () => true), enforce.isNumber());
  array.run(['x']);
  scalar.run(1);
  expect(array.changed([]).run(['x']).value).toEqual(['x']);
  expect(scalar.changed([]).run(1).value).toBe(1);
});

it('validates a selected field that is missing from the data', () => {
  const suite = create(
    () => test('b', () => true),
    enforce
      .shape({
        a: enforce.isString(),
        b: enforce.optional(enforce.isString()),
      })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  const result = suite.changed('a').run({ a: 'x' } as never);
  expect(result.hasErrors()).toBe(false);
  expect(result.value).toEqual({ a: 'x', b: undefined });
});

it('checks a field on its own when the schema field map has a dangerous key', () => {
  const fields = JSON.parse('{"__proto__": null}');
  delete fields.__proto__;
  Object.defineProperty(fields, '__proto__', {
    value: enforce.isString(),
    enumerable: true,
  });
  fields.a = enforce.isString();
  const suite = create(() => test('a', () => true), enforce.shape(fields));
  const result = suite.changed('a').run({ a: 'x' } as never);
  expect(result.errors.map(error => error.fieldName)).not.toContain(
    '__proto__',
  );
  // The input as a whole still fails, so the suite is not valid.
  expect(result.valid).toBe(false);
});

it.each(['invalid input', ''])(
  'fails a parse-only schema throwing TypeError("%s")',
  message => {
    const suite = create(() => test('a', () => true), {
      parse() {
        throw new TypeError(message);
      },
    } as any);
    for (const result of [
      suite.run({ a: 1 }),
      suite.changed('a').run({ a: 1 }),
    ]) {
      expect(result.valid).toBe(false);
      expect(result.getErrors('__root__' as never)).toEqual([
        message || 'Validation failed',
      ]);
    }
  },
);

it('rejects async foreign methods and async result values with the same Error', () => {
  const value = Promise.resolve(1);
  for (const schema of [
    { parse: () => value },
    { run: () => value },
    { run: () => ({ pass: true, type: value }) },
  ]) {
    const suite = create(() => {}, schema as any);
    expect(() => suite.changed('a').run({})).toThrow(
      expect.objectContaining({
        name: 'Error',
        message: 'suite.changed() does not support asynchronous schema parsing',
      }),
    );
  }
});

it('ignores private focus keys and keeps explicit changed selections', () => {
  const a = vi.fn();
  const b = vi.fn();
  const suite = create(
    () => {
      test('a', a);
      test('b', b);
    },
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  const data = { a: 'x', b: 'y' };
  const config = { only: 'a', changed: 'a', schemaFocus: ['b'] } as const;
  const focused = suite.focus(config).run(data);
  expect(focused.run.focus).toEqual({ only: ['a'] });
  expect(focused.run.mode).toBe('focused');
  expect(focused.run.changed).toEqual([]);
  expect(focused.run.parseCoverage).toBe('complete');
  expect(a).toHaveBeenCalledOnce();
  expect(b).not.toHaveBeenCalled();
  const cleared = { ...config, changed: undefined };
  suite.changed('a').focus(cleared).run(data);
  expect(b).toHaveBeenCalledOnce();
});

it('lets callback skip override a changed selection while retaining ordinary only precedence', () => {
  const check = vi.fn();
  const suite = create(
    () => {
      skip('b');
      test('b', check);
    },
    enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .dependencies($ => {
        $.b.dependsOn($.a);
      }),
  );
  suite.changed('a').run({ a: 'x', b: 'y' });
  expect(check).not.toHaveBeenCalled();
  const failure = suite.changed('a').run({ a: 'x', b: 1 } as never);
  expect(check).not.toHaveBeenCalled();
  expect(failure.hasErrors('b')).toBe(true);
  suite.only('b').run({ a: 'x', b: 'y' });
  expect(check).toHaveBeenCalledOnce();
});

it('preserves a Date produced by a scalar root', () => {
  const suite = create(() => {}, enforce.isNumber().toDate());
  const result = suite.changed('a').run(1234);
  expect(result.value).toBeInstanceOf(Date);
  expect(result.value).toEqual(new Date(1234));
  expect(result.run.data.parsed).toBe(result.value);
  expect(result.run.parseCoverage).toBe('complete');
});

it('preserves non-plain parse outputs by identity', () => {
  class Model {}
  for (const value of [/pattern/, new Map(), new Set(), new Model(), 1]) {
    const suite = create(() => {}, { parse: () => value } as any);
    expect(suite.changed('a').run({}).value).toBe(value);
  }
});

it('keeps earlier verdicts for changed([]) but not for a re-checked nested path', () => {
  const schema = enforce.shape({
    a: enforce.isString(),
    rows: enforce.isArrayOf(
      enforce.shape({ a: enforce.isString(), b: enforce.isString() }),
    ),
  });
  const suite = create(() => {}, schema);
  const passing = { a: 'ok', rows: [{ a: '1', b: '2' }] };
  expect(suite.run(passing).valid).toBe(true);

  // changed([]) names nothing, so every field keeps its verdict and value.
  const emptyChanged = suite.changed([]).run({ a: 1, rows: 'bad' } as never);
  expect(emptyChanged.hasErrors()).toBe(false);
  expect(emptyChanged.valid).toBe(true);
  expect(emptyChanged.value).toEqual(passing);

  // A nested check drops the field's kept value; the whole input fails.
  const skippedFailure = suite
    .focus({ skip: 'rows.0.b' as never })
    .changed('rows.0.a')
    .run({ a: 'ok', rows: [{ a: '1', b: 99 }] } as never);
  expect(skippedFailure.valid).toBe(false);
  expect(suite.get().valid).toBe(false);

  const resumed = create(() => {}, schema);
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().valid).toBe(false);
});

it('parses cross-field sources when an ancestor container is changed', () => {
  const seen: unknown[] = [];
  const schema = enforce
    .shape({
      discount: enforce.isNumeric().toNumber(),
      billing: enforce.shape({ total: enforce.isNumber() }),
    })
    .dependencies($ => {
      $.billing.total.dependsOn($.discount);
    });
  const suite = create(data => {
    test('billing', () => {
      seen.push(data.discount);
    });
  }, schema);
  // billing.total fails, so the input is passed with the checked paths parsed.
  suite
    .changed('billing')
    .run({ discount: '15', billing: { total: 'x' } } as never);
  suite.changed('billing').run({ discount: '15', billing: { total: 100 } });
  expect(seen).toEqual([15, 15]);
});

it('does not run all tests when changed([]) is combined with an empty only("")', () => {
  const ran = vi.fn();
  const suite = create(
    () => {
      test('a', ran);
    },
    enforce.shape({ a: enforce.isString() }),
  );
  suite
    .changed([])
    .only('' as never)
    .run({ a: 'x' });
  expect(ran).not.toHaveBeenCalled();
});

it('reports complete parse coverage on schema-less suites both live and after resume', () => {
  const suite = create(() => {
    test('a', () => true);
  });
  const res = suite.changed('a').run();
  expect(res.run.parseCoverage).toBe('complete');
  expect(suite.get().run.parseCoverage).toBe('complete');

  const resumed = create(() => {
    test('a', () => true);
  });
  SuiteSerializer.resume(resumed, SuiteSerializer.serialize(suite));
  expect(resumed.get().run.parseCoverage).toBe('complete');
});

it('does not read unselected fields while a schema failure remains', () => {
  const boom = vi.fn(() => {
    throw new Error('unselected getter should not be called');
  });
  const schema = enforce.shape({
    a: enforce.isNumeric().toNumber(),
    b: enforce.isString(),
    c: enforce.isString(),
  });
  const suite = create(data => {
    test('a', () => {
      enforce(data.a).greaterThan(0);
    });
  }, schema);
  suite.run({ a: '42', b: 'ok', c: 1 } as never);
  const data = { a: '42', c: 1 } as unknown as {
    a: string;
    b: string;
    c: string;
  };
  Object.defineProperty(data, 'b', { enumerable: true, get: boom });

  const result = suite.changed('a').run(data);
  expect(boom).not.toHaveBeenCalled();
  expect(result.hasErrors('a')).toBe(false);
  expect(result.hasErrors('c')).toBe(true);
  expect(result.run.data.parsed).toEqual({ a: 42 });
});

it('clears a strict-shape extra-key error when changed(extra) runs after removing it, and keeps failing while present', () => {
  const schema = enforce.shape({ a: enforce.isString() });
  const suite = create(() => {}, schema);

  const initial = suite.run({ a: 'x', extra: 1 } as never);
  expect(initial.valid).toBe(false);
  expect(initial.hasErrors('extra' as never)).toBe(true);

  const stillExtra = suite.changed('extra').run({ a: 'x', extra: 2 } as never);
  expect(stillExtra.valid).toBe(false);
  expect(stillExtra.hasErrors('extra' as never)).toBe(true);

  const cleared = suite.changed('extra').run({ a: 'x' });
  expect(cleared.valid).toBe(true);
  expect(cleared.hasErrors('extra' as never)).toBe(false);
  expect(suite.get().hasErrors('extra' as never)).toBe(false);
});

it('checks a pick() field on its own, with or without a dangerous key in its map', () => {
  const fields = { a: enforce.isString(), b: enforce.isString() };
  const unsafe = { ...fields };
  Object.defineProperty(unsafe, '__proto__', {
    enumerable: true,
    value: enforce.isString(),
  });
  for (const map of [fields, unsafe]) {
    const result = create(() => {}, enforce.pick(map, ['a', 'b']))
      .changed('a')
      .run({ a: 'x', b: 5 } as never);
    expect(result.hasErrors('b')).toBe(false);
    // b never passed, so the suite is not valid.
    expect(result.valid).toBe(false);
  }
});
