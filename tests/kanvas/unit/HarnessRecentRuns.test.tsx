/**
 * KC-S2.1.8: the Coding tab shows the newest runs and every unfinished one, whatever
 * order KIT Harness lists them in, and reads no more from the harness than it needs.
 */

import '@testing-library/jest-dom';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, renderHook, screen } from '@testing-library/react';
import { useHarnessRuns } from '../../../renderer/hooks/useHarness';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { runsToShow, type HarnessRun, type HarnessRunSummary } from '../../../shared/harness-types';
import { installHarnessApi } from '../fixtures/harness/mockHarness';

const POLL = 5000;
const OFFLINE = { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };

/** Run n of a day: a higher n is newer, and its id does not say so. */
function entry(n: number, status = 'done', stories: Record<string, number> = { done: 1 }): HarnessRunSummary {
  const created_at = `2026-12-23T10:${String(n).padStart(2, '0')}:00.000000+00:00`;
  return { run_id: `r${99 - n}`, status, created_at, stories, repos: ['kit'] };
}

/** Runs from..to, newest first, as the harness lists them. */
function newestFirst(from: number, to: number): HarnessRunSummary[] {
  return Array.from({ length: from - to + 1 }, (_, i) => entry(from - i));
}

const ids = (runs: Array<{ run_id: string }>) => runs.map((r) => r.run_id);

function detail(run: HarnessRunSummary, title = 'A story'): HarnessRun {
  const totals = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  return { ...run, stories: [{ story_id: `S-${run.run_id}`, title, state: 'coding' }], role_totals: {}, totals };
}

/** A harness that lists `server.list`; a test changes the list or replaces an answer. */
function serve(list: HarnessRunSummary[]) {
  const server = { list, title: 'A story' };
  const listRuns = jest.fn(async (): Promise<any> => ({ success: true, data: server.list }));
  const getRun = jest.fn(async (id: string): Promise<any> => ({
    success: true,
    data: detail(server.list.find((r) => r.run_id === id)!, server.title),
  }));
  installHarnessApi({ listRuns, getRun });
  /** How often a run was read. */
  const reads = (run: HarnessRunSummary) => getRun.mock.calls.filter(([id]) => id === run.run_id).length;
  return { server, listRuns, getRun, reads };
}

/** An answer the test gives when it wants. */
function later() {
  let answer: (value: unknown) => void = () => undefined;
  const promise = new Promise<any>((resolve) => { answer = resolve; });
  return { promise, answer };
}

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

async function openHook() {
  const hook = renderHook(() => useHarnessRuns());
  await pass(0);
  return hook.result;
}

describe('useHarnessRuns (KC-S2.1.8)', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('shows the newest twenty when the list comes newest first', async () => {
    const { getRun } = serve(newestFirst(25, 1));
    const result = await openHook();
    expect(result.current.status).toBe('ready');
    expect(ids(result.current.runs)).toEqual(ids(newestFirst(25, 6)));
    expect(getRun.mock.calls.map(([id]) => id).sort()).toEqual(ids(newestFirst(25, 6)).sort());
  });

  it('sorts a list in any order by created_at, then run_id', async () => {
    const list = newestFirst(25, 1);
    serve([...list].reverse());
    const result = await openHook();
    expect(ids(result.current.runs)).toEqual(ids(newestFirst(25, 6)));

    const mixed = [...list.slice(7), ...list.slice(0, 7)];
    const before = [...mixed];
    expect(ids(runsToShow(mixed, 3))).toEqual(ids(newestFirst(25, 23)));
    expect(mixed).toEqual(before); // the caller's list stays as it was

    const twin = (run_id: string) => ({ ...entry(5), run_id });
    const undated = { run_id: 'z1', status: 'done', stories: {} } as HarnessRunSummary;
    const empty = { ...undated, run_id: 'z2', created_at: '' };
    const odd = [undated, twin('a'), empty, twin('c'), entry(4), twin('b')];
    expect(ids(runsToShow(odd, 10))).toEqual(['c', 'b', 'a', entry(4).run_id, 'z2', 'z1']);
    expect(ids(runsToShow(odd, 4))).toEqual(['c', 'b', 'a', entry(4).run_id]);
  });

  it('keeps every unfinished run, however old, and no other old run', async () => {
    const statuses = ['running', 'done', 'decomposing', 'failed', 'queued', 'cancelled', 'paused', 'awaiting_approval'];
    const old = statuses.map((status, i) => entry(statuses.length - i, status));
    const list = [...newestFirst(40, 21), ...newestFirst(20, 9), ...old];
    serve(list);
    const result = await openHook();
    const unfinished = old.filter((r) => !['done', 'failed', 'cancelled'].includes(r.status));
    expect(unfinished).toHaveLength(5);
    expect(ids(result.current.runs)).toEqual(ids([...newestFirst(40, 21), ...unfinished]));
    // An unfinished run among the newest is there once and takes a place like any other.
    expect(ids(runsToShow([entry(3, 'running'), entry(2), entry(1)], 2))).toEqual(ids([entry(3), entry(2)]));
  });

  it('puts the story being built and an old proposal on the Coding tab', async () => {
    const building = entry(30, 'running');
    const proposal = entry(1, 'awaiting_approval');
    serve([building, ...newestFirst(29, 2), proposal]);
    useUIStore.setState({ codingView: 'board' });
    render(<CodingView />);
    await pass(0);
    expect(screen.getByTestId(`story-card-S-${building.run_id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`run-proposal-${proposal.run_id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`story-card-S-${entry(2).run_id}`)).not.toBeInTheDocument();
  });

  it('does not start a poll while a load is still going', async () => {
    const { listRuns, getRun } = serve([entry(1, 'running')]);
    const list = later();
    listRuns.mockImplementationOnce(() => list.promise);
    const result = await openHook();
    await pass(3 * POLL);
    expect(listRuns).toHaveBeenCalledTimes(1);

    const run = later();
    getRun.mockImplementationOnce(() => run.promise);
    await act(async () => { list.answer({ success: true, data: [entry(1, 'running')] }); });
    await pass(3 * POLL);
    expect(listRuns).toHaveBeenCalledTimes(1); // the list is there, a run is not
    expect(result.current.status).toBe('loading');
    await act(async () => { run.answer({ success: true, data: detail(entry(1, 'running')) }); });
    expect(ids(result.current.runs)).toEqual([entry(1).run_id]);

    await pass(POLL);
    expect(listRuns).toHaveBeenCalledTimes(2);

    // A load that fails is over too.
    listRuns.mockImplementationOnce(async () => OFFLINE);
    await pass(POLL);
    listRuns.mockImplementationOnce(async () => { throw new Error('no answer'); });
    await act(async () => { await result.current.refresh().catch(() => undefined); });
    expect(listRuns).toHaveBeenCalledTimes(4);
    await pass(POLL);
    expect(listRuns).toHaveBeenCalledTimes(5);
    expect(result.current.status).toBe('ready');
  });

  it('reads a finished run once and an unfinished one at every poll', async () => {
    const live = entry(9, 'running');
    const paused = entry(8, 'paused');
    const ended = [entry(7), entry(6, 'failed'), entry(5, 'cancelled')];
    const { server, listRuns, getRun, reads } = serve([live, paused, ...ended]);
    const failing = ended[2];
    getRun.mockImplementation(async (id: string) =>
      id === failing.run_id && reads(failing) === 1
        ? OFFLINE
        : { success: true, data: detail(server.list.find((r) => r.run_id === id)!) });
    const result = await openHook();
    expect(ids(result.current.runs)).toEqual(ids([live, paused, ended[0], ended[1]]));

    // The one that could not be read is tried again, then it is known as well.
    await pass(3 * POLL);
    expect(ids(result.current.runs)).toEqual(ids([live, paused, ...ended]));
    expect([live, paused].map(reads)).toEqual([4, 4]);
    expect(ended.map(reads)).toEqual([1, 1, 2]);

    listRuns.mockImplementationOnce(async () => OFFLINE);
    await pass(2 * POLL);
    expect(result.current.status).toBe('ready');
    expect([live, paused].map(reads)).toEqual([5, 5]);
    expect(ended.map(reads)).toEqual([1, 1, 2]); // still known after a time offline
  });

  it('reads a finished run again when its list entry changes', async () => {
    const { server, reads } = serve([entry(2, 'running', { coding: 1 }), entry(1, 'done', { pr_open: 1 })]);
    const result = await openHook();
    const titles = () => result.current.runs.map((r) => r.stories[0].title);

    server.title = 'Run 2 is done';
    server.list = [entry(2, 'done', { done: 1 }), server.list[1]];
    await pass(2 * POLL);
    expect([reads(entry(2)), reads(entry(1))]).toEqual([2, 1]); // once more after its end
    expect(result.current.runs[0].status).toBe('done');
    expect(titles()).toEqual(['Run 2 is done', 'A story']);

    server.title = 'Run 1 has other counts';
    server.list = [server.list[0], entry(1, 'done', { done: 1 })];
    await pass(2 * POLL);
    expect([reads(entry(2)), reads(entry(1))]).toEqual([2, 2]);
    expect(titles()).toEqual(['Run 2 is done', 'Run 1 has other counts']);
  });

  it('reads every run again on refresh, and only then', async () => {
    const { server, reads } = serve([entry(2), entry(1)]);
    const result = await openHook();
    await pass(POLL);
    server.title = 'Changed without a new entry';
    await act(async () => { await result.current.refresh(); });
    expect([entry(2), entry(1)].map(reads)).toEqual([2, 2]);
    expect(result.current.runs.map((r) => r.stories[0].title)).toEqual([server.title, server.title]);
    await pass(POLL);
    expect([entry(2), entry(1)].map(reads)).toEqual([2, 2]);
  });

  it('lets a refresh overtake a poll that is still going', async () => {
    const { server, listRuns, getRun } = serve([entry(1, 'awaiting_approval')]);
    const result = await openHook();
    const status = () => result.current.runs[0].status;
    const slowRun = later();
    getRun.mockImplementationOnce(() => slowRun.promise);
    await pass(POLL);
    expect(listRuns).toHaveBeenCalledTimes(2);

    server.list = [entry(1, 'queued')];
    await act(async () => { await result.current.refresh(); });
    expect(listRuns).toHaveBeenCalledTimes(3);
    expect(status()).toBe('queued');
    // The poll now reads what was true before the refresh: it is dropped.
    await act(async () => { slowRun.answer({ success: true, data: detail(entry(1, 'awaiting_approval')) }); });
    expect(status()).toBe('queued');

    // The same when the poll waits for its list, and while the refresh itself is still going.
    const [slowPoll, slowRefresh] = [later(), later()];
    listRuns.mockImplementationOnce(() => slowPoll.promise).mockImplementationOnce(() => slowRefresh.promise);
    await pass(POLL);
    act(() => { void result.current.refresh(); });
    await act(async () => { slowPoll.answer(OFFLINE); });
    expect(result.current.status).toBe('ready');
    await pass(POLL);
    expect(listRuns).toHaveBeenCalledTimes(5); // no poll beside the refresh
    await act(async () => { slowRefresh.answer({ success: true, data: [entry(1, 'queued')] }); });
    await pass(POLL);
    expect(listRuns).toHaveBeenCalledTimes(6); // and polling goes on
  });

  it('keeps the last good runs while offline (a behaviour guard)', async () => {
    const { listRuns } = serve([entry(2, 'running'), entry(1)]);
    const result = await openHook();
    listRuns.mockImplementation(async () => OFFLINE);
    await pass(POLL);
    expect(result.current.status).toBe('offline');
    expect(result.current.error).toBe('KIT Harness unreachable');
    expect(ids(result.current.runs)).toEqual(ids([entry(2), entry(1)]));
  });
});
