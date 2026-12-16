import { describe, expect, it } from 'vitest';

import * as vest from '../../../vest';

// A keyed test declared past the end of its group's previous children has no
// history node at its position, so it is found by key alone. It must follow
// the same rules as a keyed test found at its position.
describe('A keyed test declared past the end of its history', () => {
  function createGroupSuite() {
    const state = {
      focus: undefined as string | undefined,
      order: ['a'],
      passes: new Set<string>(),
    };
    const suite = vest.create(() => {
      if (state.focus) vest.only(state.focus);
      vest.group('g', () => {
        for (const name of state.order) {
          vest.test(name, `${name} fails`, () => state.passes.has(name), name);
        }
      });
    });
    return { state, suite };
  }

  it('runs again instead of keeping its earlier verdict', () => {
    const { state, suite } = createGroupSuite();
    expect(suite.run().getErrors()).toEqual({ a: ['a fails'] });

    state.order = ['b', 'a'];
    state.passes.add('a');
    const result = suite.run();

    expect(result.getErrors()).toEqual({ b: ['b fails'] });
    expect(result.isTested('a')).toBe(true);
    expect(result.hasErrors('a')).toBe(false);
  });

  it('runs again after resetField() instead of staying untested', () => {
    const { state, suite } = createGroupSuite();
    suite.run();
    suite.resetField('a');

    state.order = ['b', 'a'];
    const result = suite.run();

    expect(result.isTested('a')).toBe(true);
    expect(result.getErrors()).toEqual({ a: ['a fails'], b: ['b fails'] });
  });

  it('keeps its verdict when focus leaves it out', () => {
    const { state, suite } = createGroupSuite();
    suite.run();

    state.order = ['b', 'a'];
    state.passes.add('a');
    state.focus = 'b';
    const result = suite.run();

    expect(result.getErrors()).toEqual({ a: ['a fails'], b: ['b fails'] });
  });

  it('matches a fresh suite once every test runs', () => {
    const { state, suite } = createGroupSuite();
    suite.run();
    suite.resetField('a');
    state.order = ['c', 'b', 'a'];
    state.passes = new Set(['b']);
    const result = suite.run();

    const fresh = createGroupSuite();
    fresh.state.order = state.order;
    fresh.state.passes = state.passes;
    const expected = fresh.suite.run();

    expect(result.getErrors()).toEqual(expected.getErrors());
    expect(result.testCount).toBe(expected.testCount);
    expect(result.isValid()).toBe(expected.isValid());
  });
});
