import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { create, test } from 'vest';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

// A WeakRef target stays alive until the current job ends.
async function collect(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
  gc();
  await new Promise(resolve => setTimeout(resolve, 0));
  gc();
}

describe('run history retention', () => {
  it('lets an earlier run be collected once later runs replace it', async () => {
    const suite = create(() => {
      test('a', () => true);
    });
    let first: object | undefined = suite.run().dump();
    const ref = new WeakRef(first);
    first = undefined;
    // The suite keeps the latest result; each run reconciles against the
    // previous tree only.
    const latest = [suite.run(), suite.run(), suite.run()];

    await collect();

    expect(ref.deref()).toBeUndefined();
    expect(latest.at(-1)?.isValid()).toBe(true);
  });
});
