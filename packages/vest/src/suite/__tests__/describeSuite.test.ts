import { describe, expect, it } from 'vitest';

import { create, describeSuite } from '../../exports/relationships';
import { each, enforce, group, include, test } from '../../vest';

const item = { type: 'item', binding: 'array' } as const;

describe('describeSuite', () => {
  it('joins schema relationships with the tests and includes of the last run', () => {
    const suite = create(
      (data: { password: string; confirm: string }) => {
        include('confirm').when('password');
        include('terms').when(() => !!data.password);
        test('password', () => true);
        group('signup', () => {
          test('confirm', () => true);
        });
      },
      enforce
        .shape({
          password: enforce.isString(),
          confirm: enforce.isString(),
          nickname: enforce.isString(),
        })
        .dependencies($ => {
          $.confirm.dependsOn($.password);
          $.nickname.dependsOn($.password);
        }),
    );
    suite.run({ password: 'a', confirm: 'a', nickname: 1 } as never);

    expect(describeSuite(suite)).toEqual({
      version: 1,
      hasRun: true,
      relationships: [
        { source: ['password'], target: ['confirm'], effect: 'invalidate' },
        { source: ['password'], target: ['nickname'], effect: 'invalidate' },
      ],
      tests: [
        { fieldName: 'password' },
        { fieldName: 'confirm', groupName: 'signup' },
      ],
      includes: [{ source: 'password', target: 'confirm' }],
      dynamicIncludes: ['terms'],
      untested: [['nickname']],
    });
  });

  it('matches collection members and leaves schema failures out of tests', () => {
    const suite = create(
      (data: { rows: { country: string; state: string }[] }) => {
        data.rows.forEach((_, index) => {
          test(`rows.${index}.state`, () => true);
        });
      },
      enforce.shape({
        rows: enforce.isArrayOf(
          enforce
            .shape({ country: enforce.isString(), state: enforce.isString() })
            .dependencies($ => {
              $.state.dependsOn($.country);
            }),
        ),
      }),
    );
    const result = suite.run({ rows: [{ country: 1, state: 'x' }] } as never);
    // country fails its schema, so the state test is blocked, not run.
    expect(result.run.blocked).toEqual(['rows.0.state']);

    const description = describeSuite(suite);
    expect(description.tests).toEqual([{ fieldName: 'rows.0.state' }]);
    expect(description.untested).toEqual([]);
    expect(description.relationships).toEqual([
      {
        source: ['rows', item, 'country'],
        target: ['rows', item, 'state'],
        effect: 'invalidate',
      },
    ]);
  });

  it('matches record members and tests registered inside each()', () => {
    const suite = create(
      (data: { prices: Record<string, number> }) => {
        each(Object.keys(data.prices), key => {
          test(`prices.${key}`, () => true, key);
        });
      },
      enforce
        .shape({
          currency: enforce.isString(),
          prices: enforce.record(enforce.isNumber()),
          total: enforce.isNumber(),
        })
        .dependencies($ => {
          $.prices.$item.dependsOn($.currency);
          $.total.dependsOn($.currency);
        }),
    );
    suite.run({ currency: 'USD', prices: { a: 1, b: 2 }, total: 3 });

    const description = describeSuite(suite);
    expect(description.tests).toEqual([
      { fieldName: 'prices.a' },
      { fieldName: 'prices.b' },
    ]);
    // Every record member has a test; total has none.
    expect(description.untested).toEqual([['total']]);
  });

  it('describes a suite without a schema, and before its first run', () => {
    const suite = create(() => {
      include('b').when('a');
      test('a', () => true);
    });
    expect(describeSuite(suite)).toEqual({
      version: 1,
      hasRun: false,
      relationships: [],
      tests: [],
      includes: [],
      dynamicIncludes: [],
      untested: [],
    });
    suite.run();
    expect(describeSuite(suite).includes).toEqual([
      { source: 'a', target: 'b' },
    ]);
  });
});

it('lists a repeated test name once per group', () => {
  const suite = create(() => {
    test('a', () => true);
    test('a', () => true);
    group('g', () => test('a', () => true));
  });
  suite.run();
  expect(describeSuite(suite).tests).toEqual([
    { fieldName: 'a' },
    { fieldName: 'a', groupName: 'g' },
  ]);
});

it('distinguishes an empty run from an unrun or reset suite', () => {
  const suite = create(() => {});
  expect(describeSuite(suite).hasRun).toBe(false);
  const result = suite.run();
  expect(describeSuite(suite).hasRun).toBe(true);
  // @ts-expect-error a result can dump its tree but is not a suite
  expect(() => describeSuite(result)).toThrow(/expects a suite/);
  suite.reset();
  expect(describeSuite(suite).hasRun).toBe(false);
});

it('lists each inclusion edge and dynamic target once', () => {
  const suite = create(() => {
    for (let i = 0; i < 2; i++) {
      include('b').when('a');
      include('b').when('c');
      include('b').when(() => true);
    }
  });
  suite.run();
  expect(describeSuite(suite)).toMatchObject({
    includes: [
      { source: 'a', target: 'b' },
      { source: 'c', target: 'b' },
    ],
    dynamicIncludes: ['b'],
  });
});

it.each(['rows[0].state', 'rows.01.state'])(
  'checks canonical indexes for %s',
  name => {
    const suite = create(
      () => test(name, () => true),
      enforce.shape({
        rows: enforce.isArrayOf(
          enforce
            .shape({ country: enforce.isString(), state: enforce.isString() })
            .dependencies($ => {
              $.state.dependsOn($.country);
            }),
        ),
      }),
    );
    suite.run({ rows: [] });
    const { relationships, untested } = describeSuite(suite);
    if (name === 'rows[0].state') {
      expect(untested).toEqual([]);
    } else {
      expect(untested).toEqual([['rows', item, 'state']]);
      expect(untested[0]).not.toBe(relationships[0].target);
      expect(untested[0][1]).not.toBe(relationships[0].target[1]);
    }
  },
);
