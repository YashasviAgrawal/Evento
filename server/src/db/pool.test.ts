import { describe, expect, it, vi } from 'vitest';

const { instances } = vi.hoisted(() => ({ instances: [] as Array<{ end: ReturnType<typeof vi.fn> }> }));

vi.mock('pg', () => ({
  Pool: class {
    id = instances.length;
    end = vi.fn(async () => undefined);
    on = vi.fn();
    query = vi.fn(async () => ({ rows: [{ poolId: this.id }], rowCount: 1 }));
    constructor() { instances.push(this); }
  },
  types: { builtins: { INT8: 20, NUMERIC: 1700 }, setTypeParser: vi.fn() },
}));

import { queryOne, runInBackground, withRequestPool } from './pool';

describe('Worker database connections', () => {
  it('isolates concurrent requests and closes their pools after completion', async () => {
    const cleanup: Promise<unknown>[] = [];
    const runRequest = () => withRequestPool(async () => {
      const first = await queryOne<{ poolId: number }>('SELECT 1');
      await new Promise((resolve) => setTimeout(resolve, 1));
      const second = await queryOne<{ poolId: number }>('SELECT 1');
      expect(second).toEqual(first);
      return first!.poolId;
    }, (task) => cleanup.push(task));

    const ids = await Promise.all([runRequest(), runRequest()]);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain(0); // The Node process pool is never shared by requests.
    await Promise.all(cleanup);
    for (const id of ids) expect(instances[id].end).toHaveBeenCalledOnce();
    expect(instances[0].end).not.toHaveBeenCalled();
  });

  it('closes the request pool when a handler fails', async () => {
    const cleanup: Promise<unknown>[] = [];
    const id = instances.length;
    await expect(withRequestPool(async () => {
      throw new Error('handler failed');
    }, (task) => cleanup.push(task))).rejects.toThrow('handler failed');
    await Promise.all(cleanup);
    expect(instances[id].end).toHaveBeenCalledOnce();
  });

  it('keeps a pool open until background work and nested work finish', async () => {
    const cleanup: Promise<unknown>[] = [];
    const id = instances.length;
    let release!: () => void;
    let nestedResult: unknown;
    let endedDuringBackground: boolean | undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await withRequestPool(async () => {
      runInBackground((async () => {
        await gate;
        runInBackground((async () => {
          await Promise.resolve();
          nestedResult = await queryOne('SELECT 1');
          endedDuringBackground = instances[id].end.mock.calls.length > 0;
        })());
      })());
    }, (task) => cleanup.push(task));
    expect(instances[id].end).not.toHaveBeenCalled();
    release();
    await Promise.all(cleanup);
    expect(nestedResult).toEqual({ poolId: id });
    expect(endedDuringBackground).toBe(false);
    expect(instances[id].end).toHaveBeenCalledOnce();
  });
});
