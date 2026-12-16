import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import debounce from '../../exports/debounce';
import { memo } from '../../exports/memo';
import { SuiteSerializer } from '../../exports/SuiteSerializer';
import * as vest from '../../vest';
import * as relationships from '../../exports/relationships';
import * as n4s from 'n4s';
import * as n4sRelationships from 'n4s/relationships';

type Runtime = Record<string, unknown>;

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../..',
);

const moduleMap: Runtime = {
  vest,
  'vest/debounce': { __esModule: true, default: debounce },
  'vest/exports/SuiteSerializer': { SuiteSerializer },
  'vest/memo': { memo },
  'vest/relationships': relationships,
  n4s,
  'n4s/relationships': n4sRelationships,
};

function throwOnTranspileDiagnostics(output: ts.TranspileOutput): void {
  const diagnostics = output.diagnostics ?? [];

  if (diagnostics.length > 0) {
    throw new Error(
      diagnostics
        .map(diagnostic =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        )
        .join('\n'),
    );
  }
}

function readCodeBlock(relativePath: string, blockIndex: number): string {
  const markdown = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
  const blocks = [
    ...markdown.matchAll(
      /```(?:js|jsx|ts|tsx|javascript|typescript)[^\n]*\n([\s\S]*?)```/g,
    ),
  ];
  const block = blocks[blockIndex]?.[1];

  if (!block) {
    throw new Error(`Missing code block ${blockIndex} in ${relativePath}`);
  }

  return block;
}

function executeCodeBlock(
  relativePath: string,
  blockIndex: number,
  runtime: Runtime = {},
): Record<string, unknown> {
  const source = readCodeBlock(relativePath, blockIndex);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: `${path.basename(relativePath)}.ts`,
    reportDiagnostics: true,
  });

  throwOnTranspileDiagnostics(output);

  const module = { exports: {} as Record<string, unknown> };
  const names = Object.keys(runtime);
  const values = Object.values(runtime);
  const requireFromExample = (id: string): unknown => {
    if (!(id in moduleMap)) throw new Error(`Unmapped docs import: ${id}`);
    return moduleMap[id];
  };

  const run = new Function(
    'require',
    'module',
    'exports',
    ...names,
    output.outputText,
  );
  run(requireFromExample, module, module.exports, ...values);

  return module.exports;
}

function executeTestBody(
  relativePath: string,
  blockIndex: number,
  runtime: Runtime = {},
) {
  const source = readCodeBlock(relativePath, blockIndex);
  const imports = source.match(/^import .*;$/gm) ?? [];
  const body = source.replace(/^import .*;\n?/gm, '');
  const wrapped = `${imports.join('\n')}\nimport { create } from 'vest';\nexport const docsSuite = create((data) => {\n${body}\n});`;
  const virtualPath = path.join(REPO_ROOT, '.docs-example-body.ts');
  const output = ts.transpileModule(wrapped, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: virtualPath,
    reportDiagnostics: true,
  });
  throwOnTranspileDiagnostics(output);

  const module = { exports: {} as Record<string, unknown> };
  const names = Object.keys(runtime);
  const values = Object.values(runtime);
  const requireFromExample = (id: string): unknown => {
    if (!(id in moduleMap)) throw new Error(`Unmapped docs import: ${id}`);
    return moduleMap[id];
  };
  const run = new Function(
    'require',
    'module',
    'exports',
    ...names,
    output.outputText,
  );
  run(requireFromExample, module, module.exports, ...values);
  return module.exports.docsSuite as ReturnType<typeof vest.create>;
}

describe('executable documentation examples', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('schema relationships guide', () => {
    const guide = 'website/docs/guides/schema-relationships.md';
    type Suite = ReturnType<typeof relationships.create>;
    const item = (binding: string) => ({ type: 'item', binding });
    const invalidate = (source: unknown[], target: unknown[]) => ({
      source,
      target,
      effect: 'invalidate',
    });

    it('runs the quick start and the untouched-field example', () => {
      const { suite, result } = executeCodeBlock(guide, 0, {
        formData: { password: 'new', confirm: 'old' },
      }) as { suite: Suite; result: vest.SuiteResult };
      expect(result.run.mode).toBe('changed');
      expect(result.run.changed).toEqual(['password']);
      expect(result.run.focus?.only).toEqual(['password', 'confirm']);
      expect(result.hasErrors('confirm')).toBe(true);
      expect(result.valid).toBe(false);
      expect('changed' in vest.create(() => {})).toBe(false);

      const fixed = suite
        .changed('confirm')
        .run({ password: 'new', confirm: 'new' });
      expect(fixed.hasErrors()).toBe(false);
      expect([fixed.valid, suite.get().valid, suite.isValid()]).toEqual([
        true,
        true,
        true,
      ]);

      const untouched = executeCodeBlock(guide, 3, {
        suite,
        touched: { confirm: false },
        formData: { password: 'newer', confirm: '' },
      }) as { untouchedResult: vest.SuiteResult };
      expect(untouched.untouchedResult.run.focus).toEqual({
        only: ['password'],
        skip: ['confirm'],
      });
      expect(untouched.untouchedResult.hasErrors('confirm')).toBe(false);

      const touchedAfter = executeCodeBlock(guide, 3, {
        suite,
        touched: { confirm: true },
        formData: { password: 'new', confirm: 'old' },
      }) as { untouchedResult: vest.SuiteResult };
      expect(touchedAfter.untouchedResult.hasErrors('confirm')).toBe(true);
    });

    it('distinguishes the validated output from what this run parsed', () => {
      const { suite } = executeCodeBlock(guide, 0, {
        formData: { password: 'a', confirm: 'a' },
      }) as { suite: Suite };
      const { edit } = executeCodeBlock(guide, 2, {
        suite,
        formData: { password: 'a', confirm: 'a' },
      }) as { edit: vest.SuiteResult };
      expect(edit.valid).toBe(true);
      expect(edit.value).toEqual({ password: 'a', confirm: 'a' });

      // A partial changed run: password fails, so the whole input isn't parsed.
      const partial = executeCodeBlock(guide, 2, {
        suite,
        formData: { password: 1, confirm: 'a' },
      }) as { edit: vest.SuiteResult };
      expect(partial.edit.run.parseCoverage).toBe('partial');
      expect(partial.edit.value).toBeUndefined();
    });

    it('submits through runStatic() without touching interactive state', async () => {
      const { suite } = executeCodeBlock(guide, 0, {
        formData: { password: 'a', confirm: 'b' },
      }) as { suite: Suite };
      const saved: unknown[] = [];
      const { submit } = executeCodeBlock(guide, 1, {
        save: async (value: unknown) => {
          saved.push(value);
        },
        suite,
      }) as {
        submit: (formData: object) => Promise<vest.SuiteResult>;
      };
      const complete = await submit({ password: 'a', confirm: 'a' });
      expect(complete.valid).toBe(true);
      expect(complete.run.parseCoverage).toBe('complete');
      expect(saved).toEqual([{ password: 'a', confirm: 'a' }]);
      // The interactive suite still holds the quick start's mismatch.
      expect(suite.get().hasErrors('confirm')).toBe(true);
      await submit({ password: 'a', confirm: 'x' });
      expect(saved).toHaveLength(1);
    });

    it('blocks a dependent whose dependency fails, as documented', () => {
      const { signup, short } = executeCodeBlock(guide, 4) as {
        signup: Suite;
        short: vest.SuiteResult;
      };
      expect(short.getErrors()).toEqual({
        password: ['Use at least 8 characters'],
      });
      expect(short.run.blocked).toEqual(['confirm']);
      expect(short.isTested('confirm')).toBe(false);

      const full = signup.run({ password: 'abc', confirm: 'abd' });
      expect(full.run.blocked).toEqual(['confirm']);
      const focused = signup.only('confirm').run({
        password: 'abc',
        confirm: 'abd',
      });
      expect(focused.run.blocked).toEqual(['confirm']);

      const fixed = signup.changed('password').run({
        password: 'abcdefgh',
        confirm: 'abcdefgx',
      });
      expect(fixed.run.blocked).toEqual([]);
      expect(fixed.getErrors()).toEqual({
        confirm: ['Passwords do not match'],
      });
    });

    it('selects the documented row dependents', () => {
      const rows = Array.from({ length: 6 }, () => ({
        country: 'US',
        state: 'CA',
        price: 1,
      }));
      const { rowSuite, schema } = executeCodeBlock(guide, 5, {
        create: relationships.create,
        enforce: vest.enforce,
        data: { currency: 'USD', rows },
      }) as { rowSuite: Suite; schema: object };
      expect(rowSuite.get().run.focus?.only).toEqual([
        'currency',
        ...rows.map((_, i) => `rows.${i}.price`),
      ]);
      expect(
        rowSuite.changed('rows.5.country').run({ currency: 'USD', rows }).run
          .focus?.only,
      ).toEqual(['rows.5.country', 'rows.5.state']);
      expect(
        n4sRelationships.resolveAffected(schema, 'rows.5.country', {
          currency: 'USD',
          rows,
        }),
      ).toEqual([
        ['rows', 5, 'country'],
        ['rows', 5, 'state'],
      ]);
    });

    it('describes the documented relationship patterns', () => {
      const describe = (index: number, name: string) =>
        relationships.describeSchema(
          executeCodeBlock(guide, index)[name] as object,
        );
      expect(describe(6, 'checkout')).toEqual({
        version: 1,
        relationships: [
          invalidate(['billing', 'country'], ['billing', 'state']),
          invalidate(['shipping', 'country'], ['shipping', 'state']),
        ],
      });
      const items = ['orders', item('array'), 'items', item('array')];
      expect(describe(7, 'cart')).toEqual({
        version: 1,
        relationships: [
          invalidate([...items, 'price'], [...items, 'discount']),
          invalidate(['promoCode'], [...items, 'discount']),
        ],
      });
      expect(describe(8, 'stay')).toEqual({
        version: 1,
        relationships: [
          invalidate(['checkOut'], ['checkIn']),
          invalidate(['checkIn'], ['checkOut']),
        ],
      });
      expect(describe(9, 'account')).toEqual({
        version: 1,
        relationships: [
          invalidate(['company', 'country'], ['company', 'taxId']),
          invalidate(['accountType'], ['company', 'taxId']),
        ],
      });
    });

    it('runs the async dependency and the suite description', async () => {
      const checkUsername = vi.fn(async () => ({ available: true }));
      const { signupSuite } = executeCodeBlock(guide, 10, {
        checkUsername,
      }) as { signupSuite: Suite };
      const formData = { organizationId: 'acme', username: 'ada' };
      await signupSuite.changed('organizationId').run(formData);
      expect(checkUsername).toHaveBeenCalledWith('acme', 'ada');

      const { description } = executeCodeBlock(guide, 12, {
        signupSuite,
        formData,
      });
      expect(description).toEqual({
        version: 1,
        hasRun: true,
        relationships: [invalidate(['organizationId'], ['username'])],
        tests: [{ fieldName: 'username' }],
        includes: [],
        dynamicIncludes: [],
        untested: [],
      });
      expect(() =>
        relationships.describeSuite(vest.create(() => {}) as never),
      ).toThrow();
    });

    it('runs the standalone graph example', () => {
      const graph = executeCodeBlock(guide, 11);
      expect(graph.description).toEqual({
        version: 1,
        relationships: [invalidate(['password'], ['confirm'])],
      });
      expect(graph.affected).toEqual([['password'], ['confirm']]);
    });

    it('adds up repeated dependencies() calls', () => {
      const { enforce } = vest;
      const schema = enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies($ => {
          $.b.dependsOn($.a);
        })
        .dependencies($ => {
          $.a.dependsOn($.b);
        });
      expect(relationships.describeSchema(schema).relationships).toEqual([
        invalidate(['a'], ['b']),
        invalidate(['b'], ['a']),
      ]);
    });

    it('reports the documented declaration error codes', () => {
      const { enforce } = vest;
      const codeOf = (fn: () => unknown) => {
        try {
          fn();
        } catch (error) {
          return (error as { code?: string }).code;
        }
        return undefined;
      };
      const fields = () => ({ a: enforce.isString(), b: enforce.isString() });
      expect(
        codeOf(() =>
          relationships.create(
            () => {},
            enforce.shape(fields()).dependencies(($: any) => {
              $.b.dependsOn($.missing);
            }),
          ),
        ),
      ).toBe('UNKNOWN_REFERENCE');
      expect(
        codeOf(() =>
          relationships.describeSchema(
            enforce.shape(fields()).dependencies(($: any) => {
              $.dependsOn($.a);
            }),
          ),
        ),
      ).toBe('ROOT_DECLARATION');
      expect(
        codeOf(() =>
          relationships.describeSchema(
            enforce.shape(fields()).dependencies((() => {
              throw new Error('x');
            }) as never),
          ),
        ),
      ).toBe('BUILDER_FAILED');
      expect(
        codeOf(() =>
          relationships.describeSchema(
            enforce.shape(fields()).dependencies((async () => {}) as never),
          ),
        ),
      ).toBe('ASYNC_BUILDER');
    });

    it('validates only the selected paths, as the contract says', () => {
      const { enforce } = vest;
      const rows = enforce
        .shape({
          rows: enforce.isArrayOf(
            enforce.shape({
              country: enforce.isString().longerThan(1),
              state: enforce.isString(),
            }),
          ),
        })
        .dependencies($ => {
          $.rows.$item.state.dependsOn($.rows.$item.country);
        });
      const suite = relationships.create(() => {}, rows);
      const data = {
        rows: [
          { country: 'US', state: 'NY' },
          { country: 'X', state: 'Y' },
        ],
      };
      // Another row's failure is neither reported nor cleared.
      expect(suite.changed('rows.0.country').run(data).getErrors()).toEqual({});
      suite.run(data);
      expect(
        suite
          .changed('rows.0.country')
          .run(data)
          .hasErrors('rows.1.country' as 'rows'),
      ).toBe(true);
      // A removed member's results clear.
      const removed = suite
        .changed('rows.1')
        .run({ rows: [{ country: 'US', state: 'NY' }] });
      expect(removed.hasErrors()).toBe(false);
      expect(removed.valid).toBe(true);
    });

    it('decorates with a parent message without widening the run', () => {
      const { enforce } = vest;
      const suite = relationships.create(
        () => {},
        enforce
          .shape({
            a: enforce.isString().longerThan(2),
            b: enforce.isString().longerThan(2),
          })
          .message('Invalid form'),
      );
      const result = suite.changed('a').run({ a: 'x', b: 'y' });
      expect(result.getErrors()).toEqual({ a: ['Invalid form'] });
      expect(result.run.parseCoverage).toBe('partial');
      // `a` was not validated again, so its result is kept.
      expect(suite.changed('b').run({ a: 'xyz', b: 'y' }).getErrors()).toEqual({
        a: ['Invalid form'],
        b: ['Invalid form'],
      });
    });

    it('reports a strict unknown key at any depth, and clears it', () => {
      const { enforce } = vest;
      const suite = relationships.create(
        () => {},
        enforce.shape({ user: enforce.shape({ name: enforce.isString() }) }),
      );
      expect(
        suite
          .changed('user.extra')
          .run({ user: { extra: 1, name: 'x' } } as never)
          .hasErrors('user.extra' as never),
      ).toBe(true);
      expect(
        suite
          .changed('user.name')
          .run({ user: { name: 'x' } })
          .hasErrors('user.extra' as never),
      ).toBe(true);
      expect(
        suite
          .changed('user.extra' as never)
          .run({ user: { name: 'x' } })
          .hasErrors('user.extra' as never),
      ).toBe(false);
    });

    it('selects nothing for changed([]) and runs normally for changed(undefined)', () => {
      const { enforce, test } = vest;
      const ran = vi.fn();
      const suite = relationships.create(
        () => {
          test('a', () => void ran());
        },
        enforce.shape({ a: enforce.isString() }),
      );
      suite.run({ a: 5 } as never);
      const none = suite.changed([]).run({ a: 'x' });
      expect(ran).toHaveBeenCalledTimes(1);
      expect(none.hasErrors('a')).toBe(true);
      const plain = suite.changed(undefined).run({ a: 'x' });
      expect(plain.run.mode).toBe('full');
      expect(plain.valid).toBe(true);
    });

    it('lets skip() in the callback win over the selection', () => {
      const { enforce, skip, test } = vest;
      const ran: string[] = [];
      const schema = enforce
        .shape({ a: enforce.isString(), b: enforce.isString() })
        .dependencies($ => {
          $.b.dependsOn($.a);
        });
      const suite = relationships.create(() => {
        skip('b');
        test('a', () => void ran.push('a'));
        test('b', () => void ran.push('b'));
      }, schema);
      suite.changed('a').run({ a: 'x', b: 'y' });
      expect(ran).toEqual(['a']);
    });

    // The guide: a blocked field's tests are skipped and its earlier verdict
    // is dropped (unlike skipWhen(true), which keeps it).
    it('clears the earlier verdict of a blocked field', () => {
      const { enforce, test } = vest;
      const schema = enforce
        .shape({
          password: enforce.isString().longerThanOrEquals(8),
          confirm: enforce.isString(),
        })
        .dependencies($ => {
          $.confirm.dependsOn($.password);
        });
      const suite = relationships.create(
        (data: { password: string; confirm: string }) => {
          test('confirm', 'Passwords do not match', () => {
            enforce(data.confirm).equals(data.password);
          });
        },
        schema,
      );
      suite.run({ password: 'abcdefgh', confirm: 'abcdefgx' });
      expect(suite.hasErrors('confirm')).toBe(true);
      const blocked = suite
        .changed('password')
        .run({ password: 'abc', confirm: 'abcdefgx' });
      expect(blocked.run.blocked).toEqual(['confirm']);
      expect(blocked.hasErrors('confirm')).toBe(false);
      expect(blocked.isTested('confirm')).toBe(false);
    });

    it('gives the callback the parsed values of validated paths', () => {
      const { enforce, test } = vest;
      const seen: unknown[] = [];
      const suite = relationships.create(
        (data: { min: number; max: number; name: string }) => {
          seen.push(data);
          test('max', 'too low', () => {
            enforce(data.max).greaterThan(data.min);
          });
        },
        enforce
          .shape({
            max: enforce.isNumeric().toNumber(),
            min: enforce.isNumeric().toNumber(),
            name: enforce.isString().longerThan(3),
          })
          .dependencies($ => {
            $.max.dependsOn($.min);
          }),
      );
      const partial = suite
        .changed('max')
        .run({ max: '9', min: '3', name: 'x' } as never);
      expect(seen.at(-1)).toEqual({ max: 9, min: 3, name: 'x' });
      expect(partial.run.data.parsed).toEqual({ max: 9, min: 3 });
      expect(partial.run.parseCoverage).toBe('partial');

      const invalidMin = suite
        .changed('max')
        .run({ max: '9', min: 'abc', name: 'long' } as never);
      expect(invalidMin.hasErrors('min')).toBe(true);
      expect(invalidMin.run.blocked).toEqual(['max']);

      const complete = suite
        .changed('min')
        .run({ max: '9', min: '3', name: 'long' } as never);
      expect(complete.run.parseCoverage).toBe('complete');
      expect(seen.at(-1)).toEqual({ max: 9, min: 3, name: 'long' });
      expect(complete.valid).toBe(true);
      expect(complete.value).toEqual({ max: 9, min: 3, name: 'long' });
    });

    it('needs a complete parse after a nested check, as documented', () => {
      const { enforce } = vest;
      const schema = enforce.shape({
        rows: enforce.isArrayOf(enforce.shape({ a: enforce.isString() })),
        title: enforce.isString(),
      });
      const suite = relationships.create(() => {}, schema);
      suite.changed('title').run({ rows: [{ a: 'x' }], title: 't' });
      // rows was never validated and has no kept value, so the complete
      // parse that follows a passing nested check establishes it.
      const nested = suite
        .changed('rows.0.a')
        .run({ rows: [{ a: 'x' }], title: 't' });
      expect(nested.run.parseCoverage).toBe('complete');
      expect(nested.valid).toBe(true);
      const resumed = relationships.create(() => {}, schema);
      expect(
        resumed.changed('title').run({ rows: [{ a: 5 }], title: 't' } as never)
          .valid,
      ).toBe(false);
    });

    it('filters a foreign schema to the changed paths', () => {
      const { test } = vest;
      const foreign = {
        parse(data: { a: unknown; b: unknown }) {
          const issues = ['a', 'b'].filter(
            key => typeof data[key as 'a'] !== 'string',
          );
          if (issues.length) {
            const error = new TypeError('bad') as TypeError & {
              isValidation: true;
            };
            throw error;
          }
          return data;
        },
        run(data: { a: unknown; b: unknown }) {
          return ['a', 'b']
            .filter(key => typeof data[key as 'a'] !== 'string')
            .map(key => ({ pass: false, path: [key], message: `${key}!` }));
        },
      };
      const suite = relationships.create(() => {
        test('a', () => {});
      }, foreign as any);
      const result = suite.changed('a').run({ a: 5, b: 5 } as never);
      expect(result.getErrors()).toEqual({ a: ['a!'] });
      const pathless = relationships.create(() => {}, {
        run: () => [{ pass: false, message: 'form!' }],
        parse: () => {
          throw new TypeError('bad');
        },
      } as any);
      expect(
        pathless
          .changed('a')
          .run({ a: 1 } as never)
          .hasErrors(),
      ).toBe(true);
      const asyncSchema = relationships.create(() => {}, {
        run: async () => [],
        parse: async (data: unknown) => data,
      } as any);
      expect(() => asyncSchema.changed('a').run({ a: 1 } as never)).toThrow(
        'suite.changed() does not support asynchronous schema parsing',
      );
    });
  });

  it('runs the Getting Started suite exactly as documented', async () => {
    const checkUsername = vi.fn(async (username: string) => ({
      available: username !== 'taken',
    }));
    const { signupSuite } = executeCodeBlock('website/docs/get_started.md', 0, {
      checkUsername,
    }) as { signupSuite: ReturnType<typeof vest.create> };

    const valid = await signupSuite.runStatic({
      email: 'ada@example.com',
      username: 'ada',
    });
    expect(valid.isValid()).toBe(true);

    const invalid = await signupSuite.runStatic({ email: '', username: 'x' });
    expect(invalid.hasErrors('email')).toBe(true);
    expect(invalid.hasErrors('username')).toBe(true);
  });

  it('skips remote async work until documented local rules pass', async () => {
    const fetch = vi.fn(async (_url: string, options: { body: string }) => ({
      json: async () => ({
        available: !JSON.parse(options.body).username.includes('taken'),
      }),
    }));
    const { accountSuite } = executeCodeBlock(
      'website/docs/guides/async-validation-race-conditions.md',
      0,
      { fetch },
    ) as { accountSuite: ReturnType<typeof vest.create> };

    const localFailure = await accountSuite.runStatic({ username: 'x' });
    expect(localFailure.hasErrors('username')).toBe(true);
    expect(fetch).not.toHaveBeenCalled();

    const remoteFailure = await accountSuite.runStatic({ username: 'taken' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(remoteFailure.getErrors('username')).toContain(
      'Username is already taken',
    );
  });

  it('distinguishes skipped prerequisites from omitted sections', async () => {
    const isNewCustomer = vi.fn(async () => true);
    const { checkoutSuite } = executeCodeBlock(
      'website/docs/guides/conditional-sections.md',
      0,
      { isNewCustomer },
    ) as { checkoutSuite: ReturnType<typeof vest.create> };

    const pickup = await checkoutSuite.runStatic({
      email: 'ada@example.com',
      needsShipping: false,
      street: '',
    });
    expect(pickup.isValid()).toBe(true);

    const shipping = await checkoutSuite.runStatic({
      email: 'ada@example.com',
      needsShipping: true,
      street: '',
    });
    expect(shipping.hasErrors('street')).toBe(true);
  });

  it('revalidates documented dependent password fields together', () => {
    const { passwordSuite } = executeCodeBlock(
      'website/docs/guides/dependent-fields.md',
      0,
    ) as { passwordSuite: ReturnType<typeof vest.create> };

    passwordSuite.run({
      password: 'long-secret',
      confirmPassword: 'long-secret',
    });
    const changed = passwordSuite.only('password').run({
      password: 'new-secret-value',
      confirmPassword: 'long-secret',
    });

    expect(changed.hasErrors('confirmPassword')).toBe(true);
  });

  it('reconciles documented dynamic-list tests by stable key', () => {
    const { tripSuite } = executeCodeBlock(
      'website/docs/guides/dynamic-lists.md',
      0,
    ) as { tripSuite: ReturnType<typeof vest.create> };
    const travelers = [
      { id: 'a', name: '', passportNumber: '' },
      { id: 'b', name: 'Ada', passportNumber: 'P123' },
    ];

    expect(
      tripSuite.run(travelers.length ? { travelers } : {}).hasErrors(),
    ).toBe(true);
    const afterRemoval = tripSuite.run({ travelers: [travelers[1]] });
    expect(afterRemoval.hasErrors()).toBe(false);
  });

  it('runs and memoizes the documented debounced coupon suite', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => ({
      json: async () => ({ valid: true }),
      ok: true,
    }));
    const { couponSuite } = executeCodeBlock(
      'website/docs/guides/memo-and-debounce.md',
      0,
      { fetch },
    ) as { couponSuite: ReturnType<typeof vest.create> };

    const first = couponSuite.run({ cartTotal: 120, coupon: 'SAVE0025' });
    expect(first.isPending('coupon')).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    await first;

    const cached = await couponSuite.run({
      cartTotal: 120,
      coupon: 'SAVE0025',
    });
    expect(cached.isValid()).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reports validity for each documented workflow group', () => {
    const { onboardingSuite } = executeCodeBlock(
      'website/docs/guides/multi-step-workflows.md',
      0,
    ) as { onboardingSuite: ReturnType<typeof vest.create> };

    const result = onboardingSuite.run({
      displayName: 'Ada',
      email: '',
      plan: 'pro',
    });
    expect(result.isValidByGroup('account')).toBe(false);
    expect(result.isValidByGroup('profile')).toBe(true);
    expect(result.isValidByGroup('billing')).toBe(true);
  });

  it('returns the parsed value from the documented typed schema', async () => {
    const { registrationSuite } = executeCodeBlock(
      'website/docs/guides/typed-schemas.md',
      0,
    ) as { registrationSuite: ReturnType<typeof vest.create> };

    const result = registrationSuite.runStatic({
      age: '36',
      newsletter: true,
      username: '  Ada  ',
    });
    expect(result.value).toEqual({
      age: 36,
      newsletter: true,
      username: 'Ada',
    });

    const standard = await registrationSuite['~standard'].validate({
      age: '36',
      newsletter: true,
      username: '  Ada  ',
    });
    expect(standard).toEqual({ value: result.value });
  });

  it('keeps the documented synchronous warning non-blocking', () => {
    const suite = executeTestBody(
      'website/docs/guides/validation-status.md',
      1,
    );

    const result = suite.runStatic({ password: 'letters' });
    expect(result.hasWarnings('password')).toBe(true);
    expect(result.hasErrors('password')).toBe(false);
    expect(result.isValid()).toBe(true);
  });

  it('keeps the documented asynchronous warning non-blocking', async () => {
    const suite = executeTestBody(
      'website/docs/guides/validation-status.md',
      2,
      { isCommonUsername: async () => true },
    );

    const result = await suite.runStatic({ username: 'user' });
    expect(result.hasWarnings('username')).toBe(true);
    expect(result.hasErrors('username')).toBe(false);
  });

  it('exposes resumed server messages through existing client selectors', () => {
    const createRegistrationSuite = () =>
      vest.create((data: { email: string; password: string }) => {
        vest.test('email', 'Email is required', () => {
          vest.enforce(data.email).isNotBlank();
        });
        vest.test('password', 'Consider adding a number', () => {
          vest.warn();
          vest.enforce(data.password).matches(/\d/);
        });
      });
    const serverSuite = createRegistrationSuite();
    const clientSuite = createRegistrationSuite();
    const serverResult = serverSuite.runStatic({
      email: '',
      password: 'letters',
    });

    expect(clientSuite.getMessage('email')).toBeUndefined();
    SuiteSerializer.resume(
      clientSuite,
      SuiteSerializer.serialize(serverResult),
    );

    expect(clientSuite.getMessage('email')).toBe('Email is required');
    expect(clientSuite.getErrors('email')).toEqual(['Email is required']);
    expect(clientSuite.getWarnings('password')).toEqual([
      'Consider adding a number',
    ]);
    expect(clientSuite.isTested('email')).toBe(true);
  });

  it('runs the documented context-aware schema rule', () => {
    const { schema } = executeCodeBlock(
      'website/docs/enforce/creating_custom_rules.md',
      4,
    ) as { schema: ReturnType<typeof vest.enforce.shape> };
    const suite = vest.create(() => {}, schema);

    expect(
      suite.runStatic({ password: 'secret', confirm: 'secret' }).hasErrors(),
    ).toBe(false);
    expect(
      suite.runStatic({ password: 'secret', confirm: 'different' }).hasErrors(),
    ).toBe(true);
  });

  describe('schema relationship recipes', () => {
    const recipes = 'website/docs/recipes/schema_relationships_recipes.md';
    type Suite = ReturnType<typeof relationships.create>;

    it('waits for the user to reach confirm before checking it', async () => {
      const { onFieldChange, onSubmit } = executeCodeBlock(recipes, 0) as {
        onFieldChange: (name: string, data: object) => vest.SuiteResult;
        onSubmit: (data: object) => Promise<vest.SuiteResult>;
      };

      const first = onFieldChange('password', {
        password: 'abcdefgh',
        confirm: '',
      });
      expect(first.run.focus).toEqual({
        only: ['password'],
        skip: ['confirm'],
      });
      expect(first.hasErrors()).toBe(false);

      const mismatch = onFieldChange('confirm', {
        password: 'abcdefgh',
        confirm: 'abc',
      });
      expect(mismatch.getErrors('confirm')).toEqual(['Passwords do not match']);

      const both = onFieldChange('password', {
        password: 'abc',
        confirm: 'abc',
      });
      expect(both.run.focus?.only).toEqual(['password', 'confirm']);
      expect(both.getErrors('password')).toEqual([
        'Password must be at least 8 characters',
      ]);
      expect(both.hasErrors('confirm')).toBe(false);

      const submitted = await onSubmit({
        password: 'abcdefgh',
        confirm: 'abcdefgh',
      });
      expect(submitted.valid).toBe(true);
      expect(submitted.run.parseCoverage).toBe('complete');
    });

    it('compares against the parsed value of a direct source', () => {
      const { priceFilter, tooLow } = executeCodeBlock(recipes, 1) as {
        priceFilter: Suite;
        tooLow: vest.SuiteResult;
      };
      expect(tooLow.getErrors('max')).toEqual([
        'Maximum must be greater than the minimum',
      ]);

      const fixed = priceFilter.changed('max').run({ min: '10', max: '50' });
      expect(fixed.run.focus?.only).toEqual(['max']);
      expect(fixed.hasErrors()).toBe(false);
      expect(fixed.valid).toBe(true);
      expect(fixed.value).toEqual({ min: 10, max: 50 });

      const invalidMin = priceFilter
        .changed('min')
        .run({ min: 'abc', max: '50' });
      expect(invalidMin.getErrors('min')).toEqual(['Enter a number']);
      expect(invalidMin.hasErrors('max')).toBe(false);
      expect(invalidMin.run.blocked).toEqual(['max']);
    });

    it('rechecks the budget when a row changes or is removed', () => {
      const { expenses, onAmountChange, onRowRemoved } = executeCodeBlock(
        recipes,
        2,
      ) as {
        expenses: Suite;
        onAmountChange: (index: number, report: object) => vest.SuiteResult;
        onRowRemoved: (index: number, report: object) => vest.SuiteResult;
      };
      const a = { id: 'a', amount: 40 };
      const b = { id: 'b', amount: 40 };
      const c = { id: 'c', amount: -1 };
      expenses.run({ budget: 100, rows: [a, b, c] });
      expect(expenses.get().getErrors()).toEqual({
        'rows.2.amount': ['Amount must be positive'],
      });

      const edited = onAmountChange(1, {
        budget: 100,
        rows: [a, { ...b, amount: 70 }, c],
      });
      expect(edited.run.focus?.only).toEqual(['rows.1.amount', 'budget']);
      expect(edited.getErrors()).toEqual({
        'rows.2.amount': ['Amount must be positive'],
        budget: ['The report exceeds the budget'],
      });

      const removedLast = onRowRemoved(2, {
        budget: 100,
        rows: [a, { ...b, amount: 70 }],
      });
      expect(removedLast.getErrors()).toEqual({
        budget: ['The report exceeds the budget'],
      });

      expenses.run({ budget: 100, rows: [{ ...a, amount: -1 }, c, b] });
      const removedMiddle = onRowRemoved(0, { budget: 100, rows: [c, b] });
      expect(removedMiddle.getErrors()).toEqual({
        'rows.0.amount': ['Amount must be positive'],
      });

      for (const rows of [null, {}]) {
        const malformed = expenses.changed('budget').run({ budget: 100, rows });
        expect(malformed.run.blocked).toEqual(['budget']);
        expect(malformed.hasErrors('rows')).toBe(true);
      }
      const empty = expenses.run({ budget: 100, rows: [] });
      expect(empty.run.blocked).toEqual([]);
      expect(empty.valid).toBe(true);
    });

    it('keeps a reusable sub-schema relationship inside its mount', () => {
      const { checkout, changedCountry } = executeCodeBlock(recipes, 3) as {
        checkout: Suite;
        changedCountry: vest.SuiteResult;
      };
      expect(changedCountry.getErrors()).toEqual({
        'shipping.region': ['Choose a region in the selected country'],
      });
      expect(changedCountry.isTested('billing.region')).toBe(false);
      expect(describeRelationships(checkout)).toEqual([
        {
          source: ['billing', 'country'],
          target: ['billing', 'region'],
          effect: 'invalidate',
        },
        {
          source: ['shipping', 'country'],
          target: ['shipping', 'region'],
          effect: 'invalidate',
        },
      ]);
    });

    it('lists the paths a change affects', () => {
      expect(executeCodeBlock(recipes, 4).affected).toEqual([
        'currency',
        'rows.0.price',
        'rows.1.price',
      ]);
    });

    it('fails the documented CI guard for an untested target', () => {
      const run = () =>
        executeCodeBlock(recipes, 5, {
          it: (_name: string, fn: () => void) => fn(),
          expect,
        });
      expect(run).toThrow("expected [ [ 'confirm' ] ] to deeply equal []");
    });

    it('checks the same fields before and after the migration', () => {
      const { before } = executeCodeBlock(recipes, 6) as { before: Suite };
      const { after } = executeCodeBlock(recipes, 7) as { after: Suite };

      expect(before.get().getErrors('confirm')).toEqual([
        'Passwords do not match',
      ]);
      expect(after.get().getErrors('confirm')).toEqual([
        'Passwords do not match',
      ]);
      expect(describeRelationships(after)).toEqual([
        { source: ['password'], target: ['confirm'], effect: 'invalidate' },
      ]);
      // Both kinds of declaration can be mixed in one suite.
      const mixed = relationships.create(
        data => {
          vest.include('confirm').when('password');
          vest.test('confirm', () => {
            vest.enforce(data.confirm).equals(data.password);
          });
        },
        vest.enforce.shape({
          password: vest.enforce.isString(),
          confirm: vest.enforce.isString(),
        }),
      );
      mixed.run({ password: 'a', confirm: 'a' });
      expect(relationships.describeSuite(mixed).includes).toEqual([
        { source: 'password', target: 'confirm' },
      ]);
    });
  });

  it('runs the enforce relationships example for standalone n4s', () => {
    const { graph, affected } = executeCodeBlock(
      'website/docs/enforce/builtin-enforce-plugins/schema_rules.md',
      23,
    );
    const item = { type: 'item', binding: 'array' };
    expect(graph).toEqual({
      version: 1,
      relationships: [
        { source: ['password'], target: ['confirm'], effect: 'invalidate' },
        {
          source: ['rows', item, 'country'],
          target: ['rows', item, 'state'],
          effect: 'invalidate',
        },
      ],
    });
    expect(affected).toEqual([
      ['rows', 1, 'country'],
      ['rows', 1, 'state'],
    ]);
  });
});

function describeRelationships(suite: ReturnType<typeof relationships.create>) {
  return relationships.describeSuite(suite).relationships;
}
