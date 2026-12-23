/**
 * KC-S2.1.12: the Overview follows every live run of KIT Harness, and asks for no more than it needs.
 * The harness below answers as the real one does: events after a cursor, all of them for a cursor it
 * does not know, and a `terminal` frame at the end of every answer once the run has ended before.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
import { useHarnessLive, type HarnessLive } from '../../../renderer/hooks/useHarnessLive';
import { overviewAt } from '../../../shared/harness-overview';
import type { HarnessFrame } from '../../../shared/harness-types';
import { installHarnessApi } from '../fixtures/harness/mockHarness';

type Row = [time: string, story: string | null, type: string, payload?: Record<string, unknown>];
type Reply = [time: string, story: string | null, state: string, reason?: string];
interface Recorded { run_id: string; created_at: string; stories: string[]; events: Row[]; replies: Reply[] }

const START = Date.parse('2026-12-23T10:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const OFFLINE = { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };
const REFUSED = { success: false, error: { code: 'HARNESS_UNAUTHORIZED', message: 'KIT Harness refused the token' } };

/** One run of the harness. A test changes it, and `say` writes an event. */
class Run {
  rows: Row[] = [];
  reason = '';
  constructor(readonly id: string, public status: string, public state: string, readonly created = START) {}

  say(type: string, payload: Record<string, unknown> = {}, at = Date.now()): void {
    this.rows.push([new Date(at).toISOString(), type.startsWith('run.') ? null : 'S1', type, payload]);
  }

  /** The state its story has in the list: during a change the list and the reply differ. */
  listed(): string { return this.state; }
  answer(): { status: string; state: string; reason: string } {
    return { status: this.status, state: this.state, reason: this.reason };
  }
  storyId(): string { return 'S1'; }

  frames(cursor: string | null): HarnessFrame[] {
    const rows = this.rows.filter(([time]) => Date.parse(time) <= Date.now());
    const all = rows.map(([timestamp, story, type, payload], i): HarnessFrame => ({
      schema_version: '1.0', event: 'feature_bus', event_id: `${this.id}#${i}`, timestamp,
      data: { event_type: `kit.${type}`, timestamp, correlation_id: story, run_id: this.id, payload },
    }));
    const after = all.slice(all.findIndex((f) => f.event_id === cursor) + 1);
    const end = rows.filter(([, , type]) => type === 'run.terminal').pop();
    if (!end) return after;
    return [...after, { schema_version: '1.0', event: 'terminal', event_id: `${this.id}#end`, timestamp: end[0], data: { status: 'done' } }];
  }
}

/** A real run of the fixture of KC-S2.1.10, as the harness answered at each moment. */
class RealRun extends Run {
  constructor(private readonly recorded: Recorded) {
    super(recorded.run_id, 'done', 'done', Date.parse(recorded.created_at));
    this.rows = recorded.events;
  }

  listed(): string {
    const states: Record<string, string> = { CODE: 'coding', QA_FUNC: 'qa_functional', REVIEW: 'reviewing' };
    const past = this.rows.filter(([time, , type]) => Date.parse(time) <= Date.now() && type.startsWith('phase.'));
    const last = past[past.length - 1][3]!;
    return states[String(last.phase)] ?? 'done';
  }

  answer() {
    const past = this.recorded.replies.filter(([time]) => Date.parse(time) <= Date.now());
    const story = past.filter(([, id]) => id !== null).pop()!;
    return { status: past.filter(([, id]) => id === null).pop()![2], state: story[2], reason: story[3] ?? '' };
  }

  storyId(): string { return this.recorded.stories[0]; }
}

const recorded: Recorded[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
const REAL = recorded.find((run) => run.run_id === '20261222T101240-88b2f4')!;

/** The harness: its runs, every call with its time, and what a test makes fail or slow. */
function serve(...runs: Run[]) {
  const calls: Array<{ kind: string; id: string | null; cursor?: string | null; at: number }> = [];
  const open = new Map<string, number>();
  const server = {
    runs,
    /** The list leaves out every run. */
    hidden: false,
    calls,
    /** The most calls of one kind for one run that were open at once. */
    most: 0,
    /** How long an answer takes. */
    slow: (_kind: string, _id: string | null): number => 0,
    engines: { coder: { model: 'kit-builder' } } as unknown,
    fail: (_kind: string, _id: string | null): unknown => null,
    count: (kind: string, id?: string) => calls.filter((c) => c.kind === kind && (id === undefined || c.id === id)).length,
    times: (kind: string, id?: string) =>
      calls.filter((c) => c.kind === kind && (id === undefined || c.id === id)).map((c) => (c.at - START) / SECOND),
  };
  const call = async (kind: string, id: string | null, answer: () => unknown, cursor?: string | null): Promise<any> => {
    calls.push({ kind, id, cursor, at: Date.now() });
    const key = `${kind} ${id}`;
    open.set(key, (open.get(key) ?? 0) + 1);
    server.most = Math.max(server.most, open.get(key)!);
    const failed = server.fail(kind, id);
    const data = failed ? null : JSON.parse(JSON.stringify(answer()));
    const wait = server.slow(kind, id);
    if (wait) await new Promise((resolve) => { setTimeout(resolve, wait); });
    open.set(key, open.get(key)! - 1);
    if (failed instanceof Error) throw failed;
    return failed ?? { success: true, data };
  };
  const find = (id: string) => server.runs.find((run) => run.id === id)!;
  const head = (run: Run) => ({ run_id: run.id, created_at: new Date(run.created).toISOString(), repos: ['kit'] });
  installHarnessApi({
    listRuns: () => call('list', null, () =>
      (server.hidden ? [] : server.runs).map((run) => ({ ...head(run), status: run.answer().status, stories: { [run.listed()]: 1 } }))),
    getRun: (id: string) => call('reply', id, () => {
      const { status, state, reason } = find(id).answer();
      const story = { story_id: find(id).storyId(), title: 'A story', state, reason };
      return { ...head(find(id)), status, stories: [story], role_totals: {}, totals: { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 } };
    }),
    events: (id: string, cursor: string | null) => call('events', id, () => {
      const frames = find(id).frames(cursor);
      const bus = frames.filter((f) => f.event === 'feature_bus');
      return { run_id: id, resumed_after: cursor, frames, cursor: bus.length ? bus[bus.length - 1].event_id : cursor };
    }, cursor),
    clusterStatus: () => call('cluster', null, () => ({ core: { ok: true }, engines: server.engines })),
  });
  return server;
}

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

/** Open the hook and let every first answer come. `drawn` counts how often it was drawn. */
async function follow() {
  const drawn: HarnessLive[] = [];
  const hook = renderHook(() => {
    const live = useHarnessLive();
    drawn.push(live);
    return live;
  });
  await pass(0);
  const now = () => hook.result.current;
  const run = (id: string) => now().runs.find((r) => r.run.run_id === id);
  const types = (id: string) => run(id)?.frames.map((f) => f.data.event_type ?? f.event);
  const story = (id: string) => overviewAt({ runs: [run(id)!] }, Infinity)[0];
  return { ...hook, drawn, now, run, types, story };
}

/** A story whose pull request was opened, in a run that ended a minute ago or before. */
function opened(id: string, created = START - MINUTE): Run {
  const run = new Run(id, 'done', 'done', created);
  run.say('story.story_started', {}, created);
  run.say('phase.start', { phase: 'REVIEW' }, created);
  run.say('phase.end', { next_state: 'pr_open' }, created);
  run.say('story.pr_opened', {}, created);
  run.say('run.terminal', { status: 'done' }, created);
  return run;
}

/** The same with a change that a restart cut off: the harness answers from its disk, without a reason. */
function cutOff(id: string, created: number): Run {
  const run = opened(id, created);
  run.say('story.revise_requested', { number: 1 }, created);
  run.say('story.revise_started', { number: 1 }, created);
  run.say('phase.start', { phase: 'CODE' }, created);
  run.state = 'coding';
  return run;
}

/** The user resumes that change. The list still says the same of the run. */
function resume(run: Run): void {
  run.say('story.revise_requested', { number: 1, resumed: true });
  run.reason = 'revise 1 running';
}

/** Finished runs, all older than an hour; each holds a done story, so a change may come to each. */
const finished = (n: number, state = 'done') =>
  Array.from({ length: n }, (_, i) => new Run(`old${i}`, 'done', state, START - (60 + i) * MINUTE));

/** Every call in a quiet and in a busy minute, with n live runs and 320 finished ones, and none after unmount. */
async function countCalls(n: number): Promise<void> {
  const live = Array.from({ length: n }, (_, i) => new Run(`live${i}`, 'running', 'coding'));
  const server = serve(...live, ...finished(320));
  const { now, unmount } = await follow();
  expect(now().runs.filter((r) => r.live)).toHaveLength(n);
  // The start: the list, the state of the harness, and ten finished runs with their events.
  expect(server.calls).toHaveLength(2 + 2 * n + 20);

  const minute = async () => {
    const before = server.calls.length;
    await pass(MINUTE);
    const calls = server.calls.slice(before);
    const of = (kind: string, isLive: boolean) => calls.filter((c) => c.kind === kind && Boolean(c.id?.startsWith('live')) === isLive).length;
    return { list: of('list', false), cluster: of('cluster', false), events: of('events', true), reply: of('reply', true),
      old: of('events', false) + of('reply', false), all: calls.length };
  };
  await minute();
  const quiet = { list: 12, cluster: 2, events: 40 * n, reply: 6 * n, old: 10, all: 24 + 46 * n };
  // Two quiet minutes, then one in which every live run has an event for every poll.
  expect(await minute()).toEqual(quiet);
  expect(await minute()).toEqual(quiet);
  const talk = setInterval(() => live.forEach((run) => run.say('story.blackboard_note')), 500);
  const busy = await minute();
  clearInterval(talk);
  expect(busy).toMatchObject({ list: 12, cluster: 2, events: 40 * n, old: 10 });
  expect(busy.reply).toBeLessThanOrEqual(46 * n);
  expect(server.most).toBe(1);

  const calls = server.calls.length;
  unmount();
  await pass(10 * MINUTE);
  expect(server.calls).toHaveLength(calls);
}

// Each test runs through many minutes of a fake clock, which takes a second or two, and longer on a busy machine.
jest.setTimeout(60_000);

describe('useHarnessLive (KC-S2.1.12)', () => {
  beforeEach(() => { jest.useFakeTimers({ now: START }); });
  afterEach(() => { jest.useRealTimers(); });

  it('polls two live runs, each with its own cursor', async () => {
    const [a, b] = [new Run('a', 'running', 'coding'), new Run('b', 'running', 'refining', START - MINUTE)];
    a.say('story.story_started');
    b.say('phase.start', { phase: 'REFINE' });
    const server = serve(b, a);
    const { now, run, types } = await follow();
    expect(now().runs.map((r) => [r.run.run_id, r.live])).toEqual([['a', true], ['b', true]]);

    a.say('phase.start', { phase: 'CODE' });
    await pass(1.5 * SECOND);
    b.say('phase.end', { next_state: 'planning' });
    b.say('phase.start', { phase: 'PLAN' });
    await pass(1.5 * SECOND);
    expect(types('a')).toEqual(['kit.story.story_started', 'kit.phase.start']);
    expect(types('b')).toEqual(['kit.phase.start', 'kit.phase.end', 'kit.phase.start']);
    const cursors = (id: string) => server.calls.filter((c) => c.kind === 'events' && c.id === id).map((c) => c.cursor);
    expect(cursors('a')).toEqual([null, 'a#0', 'a#1']);
    expect(cursors('b')).toEqual([null, 'b#0', 'b#0']);

    // A harness that does not know the cursor sends everything again.
    const known = a.frames.bind(a);
    a.frames = () => known(null);
    a.say('phase.end', { next_state: 'qa_functional' });
    await pass(3 * SECOND);
    expect(types('a')).toEqual(['kit.story.story_started', 'kit.phase.start', 'kit.phase.end']);
    expect(now().runs.map((r) => r.frames.every((f) => f.data.run_id === r.run.run_id))).toEqual([true, true]);

    // An answer may leave out the cursor. It is then that of the last event.
    server.fail = (kind, id) => (kind === 'events' && id === 'a' ? { success: true, data: { frames: known(null) } } : null);
    await pass(3 * SECOND);
    expect(cursors('a').slice(-1)).toEqual(['a#2']);
    server.fail = () => null;

    // A run that only waits is unfinished too, and is polled the same way.
    const states = ['decomposing', 'queued', 'paused', 'awaiting_approval'];
    server.runs.push(...states.map((status) => new Run(status, status, 'queued')));
    await pass(5 * SECOND);
    const before = states.map((id) => server.count('events', id));
    await pass(6 * SECOND);
    expect(states.map((id, i) => [id, run(id)?.live, server.count('events', id) - before[i]])).toEqual(states.map((id) => [id, true, 4]));
  });

  it('slows only the run whose calls fail', async () => {
    const [a, b] = [new Run('a', 'running', 'coding'), new Run('b', 'running', 'coding')];
    const server = serve(a, b);
    const { now, types } = await follow();
    server.fail = (kind, id) => (id === 'a' ? (kind === 'events' ? new Error('no answer') : OFFLINE) : null);
    b.say('phase.start', { phase: 'CODE' });
    await pass(80 * SECOND);
    // 1.5 s after a good answer, then twice as long each time, up to 15 s.
    expect(server.times('events', 'a')).toEqual([0, 1.5, 4.5, 10.5, 22.5, 37.5, 52.5, 67.5]);
    expect(server.times('reply', 'a')).toEqual([0, 10, 25, 40, 55, 70]);
    expect(server.times('events', 'b')).toHaveLength(54);
    expect(server.times('events', 'b')[53]).toBe(79.5);
    expect(types('b')).toEqual(['kit.phase.start']);
    expect(now().status).toBe('ready');

    server.fail = () => null;
    a.say('phase.start', { phase: 'CODE' });
    await pass(4 * SECOND);
    expect(server.times('events', 'a').slice(8)).toEqual([82.5, 84]);
    expect(types('a')).toEqual(['kit.phase.start']);
  });

  it('goes on after an answer that it cannot read', async () => {
    const [a, b] = [new Run('a', 'running', 'coding'), new Run('b', 'running', 'coding')];
    const server = serve(a, b, opened('c'), opened('d', START - 2 * MINUTE));
    // The reply of a names no stories, and the events of c are no events.
    server.fail = (kind, id) => {
      if (kind === 'reply' && id === 'a') return { success: true, data: { run_id: 'a', status: a.status } };
      return kind === 'events' && id === 'c' ? { success: true, data: {} } : null;
    };
    const { now, run, types } = await follow();
    expect([now().status, run('d')?.live, run('c')?.frames]).toEqual(['ready', false, []]);
    a.status = 'done';
    await pass(8 * SECOND);
    expect(run('a')?.live).toBe(false);

    // One list answer is no list, at 10 s. The next call comes after the longest wait.
    const odd = server.fail;
    server.fail = (kind, id) => (kind === 'list' ? { success: true, data: { runs: [] } } : odd(kind, id));
    await pass(2 * SECOND);
    server.fail = () => null;
    b.say('phase.start', { phase: 'CODE' });
    await pass(20 * SECOND);
    expect(server.times('list')).toEqual([0, 5, 10, 25, 30]);
    expect([types('b'), types('c')?.length, now().status]).toEqual([['kit.phase.start'], 6, 'ready']);
  });

  it('picks up a run that starts and drops one that ends, after its last events', async () => {
    const a = new Run('a', 'running', 'reviewing', START - 90 * MINUTE);
    a.say('phase.start', { phase: 'REVIEW' });
    const server = serve(...finished(12), a);
    const { run, types, story } = await follow();
    const b = new Run('b', 'queued', 'queued');
    server.runs.push(b);
    await pass(5 * SECOND);
    expect(run('b')?.live).toBe(true);

    // The end of a: the list says it at 10 s, and its last events are there only when that answer has come.
    a.status = 'done';
    a.state = 'done';
    await pass(4.999 * SECOND);
    a.rows.push(['2026-12-23T10:00:10.001Z', 'S1', 'phase.end', { next_state: 'pr_open' }]);
    a.rows.push(['2026-12-23T10:00:10.001Z', 'S1', 'story.pr_opened']);
    a.rows.push(['2026-12-23T10:00:10.001Z', null, 'run.terminal', { status: 'done' }]);
    await pass(2 * SECOND);
    expect(run('a')?.live).toBe(false);
    expect(types('a')).toEqual(['kit.phase.start', 'kit.phase.end', 'kit.story.pr_opened', 'kit.run.terminal', 'terminal']);
    expect(run('a')?.run.status).toBe('done');
    expect(story('a')).toMatchObject({ kind: 'done', station: 'pr' });

    await pass(80 * SECOND);
    const polls = server.count('events', 'a');
    await pass(2 * MINUTE);
    expect(server.count('events', 'a')).toBe(polls);
    expect(run('a')).toBeDefined(); // it stays, although ten finished runs are newer

    // Ten older runs start, and end one after another: a stays until the tenth has ended.
    const later = Array.from({ length: 10 }, (_, i) => new Run(`later${i}`, 'running', 'coding', START - (100 + i) * MINUTE));
    server.runs.push(...later);
    await pass(5 * SECOND);
    for (const [i, one] of later.entries()) {
      expect([i, run('a')?.live]).toEqual([i, false]);
      one.status = 'done';
      one.state = 'failed';
      await pass(11 * SECOND);
      expect([i, run(one.id)?.live]).toEqual([i, false]);
    }
    expect(run('a')).toBeUndefined();
    expect(later.map((one) => run(one.id)?.live)).toEqual(Array(10).fill(false));
    // The first of them runs again. It ends after the others now, so the second one leaves for the next end.
    for (const one of [later[0], new Run('last', 'running', 'coding', START - 200 * MINUTE)]) {
      if (one !== later[0]) server.runs.push(one);
      one.status = 'running';
      await pass(11 * SECOND);
      one.status = 'done';
      one.state = 'failed';
      await pass(11 * SECOND);
    }
    expect(['later0', 'later1', 'later2', 'last'].map((id) => run(id)?.live)).toEqual([false, undefined, false, false]);

    // Runs that the harness does not list any more are gone, also a live one with new events on the way.
    expect(run('b')?.live).toBe(true);
    server.slow = (kind) => (kind === 'events' ? 7 * SECOND : 0);
    b.say('story.blackboard_note');
    await pass(1.5 * SECOND);
    server.runs = server.runs.filter((r) => r !== later[9] && r !== b);
    await pass(5 * SECOND);
    expect([run('later9'), run('b')]).toEqual([undefined, undefined]);
    const rest = server.calls.filter((c) => c.id === 'b').length;
    await pass(MINUTE);
    expect(server.calls.filter((c) => c.id === 'b')).toHaveLength(rest);
  });

  it('reads a run again after its end, as its last event comes late', async () => {
    // The harness says that a run has ended, and only then saves its summary and writes one more event. The
    // times are those of the events calls from 5 s on, for a run that ends at 4.9 s, or 1 s before the app opens. The list,
    // which comes every 5 s, starts the calls that are due.
    const cases = [
      { late: 2.5, clock: 0, first: 6, times: [6, 6, 20, 80] },
      { late: 39, clock: 0, first: 6, times: [6, 6, 20, 80, 140] },
      { late: 2.5, clock: 1, first: 6, times: [6, 6, 20, 30, 90] }, // the clock of the harness is an hour ahead
      { late: 2.5, clock: -1, first: 6, times: [6, 6, 20, 80] },
      { late: 2.5, clock: 0, first: 0, times: [10, 20, 80] },
    ];
    for (const { late, clock, first, times } of cases) {
      jest.setSystemTime(START);
      const a = new Run('a', 'running', 'coding', START - 90 * MINUTE);
      const frames = a.frames.bind(a);
      const shift = (time: string) => new Date(Date.parse(time) + clock * 60 * MINUTE).toISOString();
      a.frames = (cursor) => frames(cursor).map((f) => ({ ...f, timestamp: shift(f.timestamp), data: { ...f.data, timestamp: shift(f.timestamp) } }));
      a.say('phase.start', { phase: 'CODE' }, START - 80 * MINUTE);
      const server = serve(a, ...finished(5));
      const end = (at: number) => {
        [a.status, a.state] = ['cancelled', 'cancelled'];
        a.say('phase.end', { next_state: 'cancelled' }, at);
        a.say('run.terminal', { status: 'cancelled' }, at);
        a.say('run.kemory_written', {}, at + late * SECOND);
      };
      if (!first) end(START - SECOND);
      const { run, types, unmount } = await follow();
      await pass(4.9 * SECOND);
      if (first) end(Date.now());
      await pass(1.5 * SECOND);
      expect([late, run('a')?.live, types('a')?.slice(-2)]).toEqual([late, false, ['kit.run.terminal', 'terminal']]);
      await pass(80 * SECOND);
      expect([late, types('a')?.slice(-1)]).toEqual([late, ['kit.run.kemory_written']]);
      await pass(10 * MINUTE);
      expect(server.times('events', 'a').filter((at) => at >= 5)).toEqual(times);
      expect(server.times('reply', 'a').filter((at) => at >= 5)).toEqual(times.slice(first ? 1 : 0));
      unmount();
    }
  });

  it('polls a run fast until its open change has ended', async () => {
    jest.setSystemTime(Date.parse('2026-12-22T13:13:00.000Z'));
    const server = serve(new RealRun(REAL));
    const { run, story, types } = await follow();
    /** Set the clock to 15 s before a time, and poll until then. */
    const at = async (time: string) => {
      jest.setSystemTime(Date.parse(`2026-12-22T${time}Z`) - 15 * SECOND);
      await pass(15 * SECOND);
    };
    // The run is done and has its terminal frame, and the change waits.
    expect(types(REAL.run_id)).toContain('terminal');
    expect(run(REAL.run_id)?.live).toBe(true);
    expect(story(REAL.run_id).kind).toBe('waiting');

    for (const time of ['13:14:00', '13:30:00', '13:41:00']) {
      await at(time);
      expect([time, run(REAL.run_id)?.live, story(REAL.run_id).kind]).toEqual([time, true, 'work']);
      const polls = server.count('events');
      await pass(6 * SECOND);
      expect(server.count('events') - polls).toBe(4);
    }
    expect(types(REAL.run_id)).toContain('kit.story.revise_ready');
    await at('13:41:10');
    expect(run(REAL.run_id)?.live).toBe(true);
    await pass(5 * SECOND);
    expect(types(REAL.run_id)!.slice(-1)).toEqual(['kit.story.revise_failed']);
    expect(run(REAL.run_id)?.live).toBe(false);
    expect(story(REAL.run_id)).toMatchObject({ kind: 'done', change: { number: 1, state: 'failed' } });
    await pass(80 * SECOND);
    const polls = server.count('events');
    await pass(40 * SECOND);
    expect(server.count('events')).toBe(polls);
    // The second change is asked for at 13:43:42 and waits until 15:07.
    await pass(MINUTE + 35 * SECOND);
    expect(run(REAL.run_id)?.live).toBe(true);
    expect(story(REAL.run_id)).toMatchObject({ kind: 'waiting', change: { number: 2 } });
  });

  it('finds a change that waits within a minute', async () => {
    const old = finished(11);
    const [late, tenth] = [old[10], old[9]];
    // It was cancelled, so it gets no change although a story of it is done.
    const gone = new Run('gone', 'cancelled', 'done', START + SECOND);
    const server = serve(gone, ...old, ...Array.from({ length: 12 }, (_, i) => new Run(`f${i}`, 'done', 'failed', START - i * MINUTE)));
    const { run, story } = await follow();
    expect(server.count('reply', late.id)).toBe(0);
    const reads = server.count('reply', tenth.id);

    // Asked for: the list still counts the story as done, and only the reply says it.
    for (const asked of [tenth, late]) {
      asked.reason = 'revise 1 running';
      asked.say('story.revise_requested', { number: 1 });
    }
    await pass(MINUTE + 5 * SECOND);
    expect(server.count('reply', tenth.id)).toBeGreaterThan(reads);
    expect(run(tenth.id)?.live).toBe(true);
    expect(story(tenth.id)).toMatchObject({ kind: 'waiting', station: 'pr' });
    expect(run(late.id)).toBeUndefined(); // the eleventh is not read again
    expect(server.count('reply', 'gone')).toBe(1);

    // It starts: now the list shows it, however old the run is.
    late.state = 'coding';
    late.answer = () => ({ status: 'done', state: 'done', reason: late.reason });
    late.say('story.revise_started', { number: 1 });
    late.say('phase.start', { phase: 'CODE' });
    await pass(5 * SECOND);
    expect(run(late.id)?.live).toBe(true);
    expect(story(late.id)).toMatchObject({ kind: 'work', station: 'coder' });
  });

  it('stops at a change that a restart cut off, until it goes on', async () => {
    const a = opened('a');
    a.say('story.revise_requested', { number: 1 });
    a.say('story.revise_started', { number: 1 });
    a.say('phase.start', { phase: 'CODE' });
    a.reason = 'revise 1 running';
    const server = serve(a);
    const { run, story, unmount } = await follow();
    expect(run('a')?.live).toBe(true);
    // The harness starts again and answers from its disk: the saved state and no reason.
    a.state = 'coding';
    a.reason = '';
    await pass(15 * SECOND);
    expect(story('a')).toMatchObject({ kind: 'needs_you', ask: 'resume_change' });
    expect(run('a')?.live).toBe(false);
    await pass(80 * SECOND);
    const polls = server.count('events');
    await pass(5 * MINUTE);
    expect(server.count('events')).toBe(polls);
    resume(a);
    await pass(MINUTE + 5 * SECOND);
    expect(run('a')?.live).toBe(true);
    expect(story('a').kind).toBe('waiting');
    unmount();

    // Twelve such runs, all older than the ten newest finished ones: ten of them are asked for their reply too.
    const now = Date.now();
    const cut = Array.from({ length: 12 }, (_, i) => cutOff(`cut${i}`, now - (300 + i) * MINUTE));
    // For the first one the clock of the harness is ten hours ahead of the app's.
    const frames = cut[0].frames.bind(cut[0]);
    const ahead = (time: string) => new Date(Date.parse(time) + 600 * MINUTE).toISOString();
    cut[0].frames = (cursor) => frames(cursor).map((f) => ({ ...f, timestamp: ahead(f.timestamp), data: { ...f.data, timestamp: ahead(f.timestamp) } }));
    const many = serve(...finished(12), ...cut);
    const { result, ...older } = await follow();
    await pass(2 * MINUTE);
    expect(cut.map(({ id }) => older.story(id).ask)).toEqual(Array(12).fill('resume_change'));
    const before = many.calls.length;
    await pass(MINUTE);
    const calls = many.calls.slice(before).filter((c) => c.id !== null);
    expect(calls.map((c) => c.kind)).toEqual(Array(20).fill('reply'));
    // The app asks for everything after a resume. Without that the change is found within a minute.
    resume(cut[9]);
    act(() => { result.current.refresh(); });
    await pass(1 * SECOND);
    expect([older.run('cut9')?.live, older.story('cut9').kind]).toEqual([true, 'waiting']);
    resume(cut[0]);
    await pass(MINUTE + 5 * SECOND);
    expect([older.run('cut0')?.live, older.story('cut0').kind]).toEqual([true, 'waiting']);
  });

  it('is offline only after two failed rounds of all calls', async () => {
    const server = serve(new Run('a', 'running', 'coding'));
    const { now, run } = await follow();
    await pass(8 * SECOND);
    // The list fails and the events still come: that is not offline.
    server.fail = (kind) => (kind === 'list' ? OFFLINE : null);
    await pass(MINUTE);
    expect(now()).toMatchObject({ status: 'ready', lastSeen: null });

    // Now nothing answers. The last answer came at 67.5 s; the list fails at 70 s and at 75 s.
    server.fail = () => OFFLINE;
    await pass(6 * SECOND);
    expect(now()).toMatchObject({ status: 'ready', lastSeen: null });
    await pass(1.5 * SECOND);
    expect(now()).toMatchObject({ status: 'offline', error: 'KIT Harness unreachable', lastSeen: START + 67.5 * SECOND });
    await pass(MINUTE);
    expect(now().lastSeen).toBe(START + 67.5 * SECOND);
    expect(run('a')?.run.status).toBe('running'); // the last known state stays
    expect(now().list).toHaveLength(1);

    server.fail = () => null;
    await pass(5 * SECOND);
    expect(now()).toMatchObject({ status: 'ready', lastSeen: null, error: undefined });
  });

  it('is loading until the live runs are read, and says at once what is not set up', async () => {
    // A live run whose story waits, and a finished one with a story at work, which is read before newer ones.
    for (const [a, ready] of [[new Run('a', 'queued', 'queued'), 900], [new Run('a', 'done', 'qa_functional', START - 3 * MINUTE), 1200]] as const) {
      const slow = serve(a, opened('z', START - 2 * MINUTE));
      slow.slow = (kind) => (kind === 'events' ? 500 : kind === 'reply' ? 300 : 400);
      const first = await follow();
      await pass(ready - 50); // the list is there, and the run is not, or only its reply
      expect([first.now().list.length, first.now().status, first.run('a')]).toEqual([2, 'loading', undefined]);
      await pass(100);
      expect(first.now().status).toBe('ready');
      expect(first.run('a')).toBeDefined();
      first.unmount();
    }

    // A cancelled run whose story has not stopped yet cannot get a change, so it is not waited for.
    const both = serve(new Run('a', 'running', 'coding'), new Run('c', 'cancelled', 'refining', START - MINUTE));
    both.slow = (kind, id) => (id === 'c' && kind === 'events' ? 9 * SECOND : 0);
    const zeroth = await follow();
    expect([zeroth.now().status, zeroth.run('a')?.live, zeroth.run('c')]).toEqual(['ready', true, undefined]);
    zeroth.unmount();

    const server = serve(new Run('a', 'running', 'coding'));
    server.fail = () => OFFLINE;
    const second = await follow();
    expect(second.now().status).toBe('loading');
    await pass(5 * SECOND);
    expect(second.now()).toMatchObject({ status: 'offline', lastSeen: null });
    server.fail = () => REFUSED;
    await pass(5 * SECOND);
    expect(second.now()).toMatchObject({ status: 'unauthorized', error: 'KIT Harness refused the token' });
    second.unmount();

    installHarnessApi();
    (window as any).api.harness = undefined;
    const third = await follow();
    expect(third.now().status).toBe('unconfigured');
  });

  it('reads the newest finished runs once, and one again when its entry changes', async () => {
    const [failed, question, stopped] = [
      new Run('failed', 'failed', 'failed', START - MINUTE),
      new Run('question', 'done', 'blocked', START - 2 * MINUTE),
      new Run('stopped', 'cancelled', 'refining', START - 3 * MINUTE),
    ];
    failed.say('phase.end', { next_state: 'failed' }, START - MINUTE);
    const done = opened('done', START - 4 * MINUTE);
    const server = serve(...finished(30, 'failed'), failed, question, stopped, done);
    const { now, run, types, story } = await follow();
    expect(now().list).toHaveLength(34);
    expect(now().runs.map((r) => r.run.run_id)).toEqual(
      ['failed', 'question', 'stopped', 'done', 'old0', 'old1', 'old2', 'old3', 'old4', 'old5']);
    expect(now().runs.some((r) => r.live)).toBe(false);
    expect(types('failed')).toEqual(['kit.phase.end']);
    // The reply comes second, so it is younger than the events.
    expect(server.calls.filter((c) => c.id === 'failed').map((c) => c.kind)).toEqual(['events', 'reply']);
    await pass(5 * MINUTE);
    // The run with a done story is asked for its reply once a minute, as a change may be waiting in it.
    expect([server.count('reply', 'done'), server.count('events', 'done')]).toEqual([6, 1]);
    expect([server.count('reply'), server.count('events')]).toEqual([9 + 6, 10]);

    // An answer starts the story again in the same run.
    question.state = 'queued';
    question.status = 'running';
    await pass(5 * SECOND);
    expect(run('question')?.live).toBe(true);
    // The story of a cancelled run stops a little later than its run.
    stopped.state = 'cancelled';
    stopped.say('phase.end', { next_state: 'cancelled' });
    await pass(5 * SECOND);
    expect(types('stopped')).toEqual(['kit.phase.end']);
    expect(server.count('events', 'stopped')).toBe(2);
    expect(server.count('events', 'failed')).toBe(1);

    // A change that is asked for and refused between two readings: only the reply says that there is news. The
    // first call for the events fails.
    done.say('story.revise_requested', { number: 1 });
    done.say('story.revise_refused', { number: 1, reason: 'no findings' });
    done.reason = 'revise refused: no findings';
    let failures = 0;
    server.fail = (kind, id) => (kind === 'events' && id === 'done' && !failures++ ? OFFLINE : null);
    await pass(MINUTE + 5 * SECOND);
    expect(failures).toBeGreaterThan(1);
    expect(types('done')?.slice(-2)).toEqual(['kit.story.revise_requested', 'kit.story.revise_refused']);
    expect(story('done')).toMatchObject({ kind: 'done', change: { number: 1, state: 'refused' } });

    // An entry that changes while its run is read: what was read may be older, so it is read again.
    server.slow = (kind) => (kind === 'list' ? 0 : 7 * SECOND);
    failed.state = 'blocked';
    await pass(6 * SECOND);
    failed.state = 'failed';
    failed.say('phase.end', { next_state: 'failed' });
    await pass(MINUTE);
    expect(types('failed')).toEqual(['kit.phase.end', 'kit.phase.end']);
  });

  it('tries a finished run that cannot be read less and less often', async () => {
    const server = serve(opened('a'), opened('b', START - 2 * MINUTE));
    server.fail = (kind, id) => (id === 'a' && kind === 'events' ? OFFLINE : null);
    const { run } = await follow();
    expect(run('b')).toBeDefined();
    await pass(4 * MINUTE);
    expect(server.times('events', 'a')).toEqual([0, 5, 15, 35, 75, 135, 195]);
    server.fail = () => null;
    await pass(MINUTE);
    expect(run('a')?.frames).toHaveLength(6);

    // After a good answer it begins with 5 s again. The run is asked for its reply at 255 s and at 315 s.
    server.fail = (kind, id) => (id === 'a' && kind === 'reply' ? OFFLINE : null);
    await pass(MINUTE + 30 * SECOND);
    expect(server.times('reply', 'a').filter((at) => at >= 300)).toEqual([315, 320, 330, 350, 390]);
  });

  it('makes a bounded number of calls without a live run, with one and with two', async () => {
    for (const n of [0, 1, 2]) await countCalls(n);
  });

  it('makes a bounded number of calls with ten live runs', () => countCalls(10));

  it('never has two calls of one kind open for one run', async () => {
    const [a, b] = [new Run('a', 'running', 'coding'), opened('b')];
    const server = serve(a, b, ...finished(12));
    server.slow = () => 7 * SECOND;
    const { result, unmount } = await follow();
    const talk = setInterval(() => a.say('story.blackboard_note'), 500);
    await pass(MINUTE);
    a.status = 'done';
    a.state = 'done';
    await pass(MINUTE);
    b.state = 'coding';
    await pass(MINUTE);
    act(() => { result.current.refresh(); result.current.refresh(); });
    await pass(MINUTE);
    clearInterval(talk);
    expect(server.most).toBe(1);
    // The next list call begins 5 s after the last one has ended.
    expect(server.times('list').slice(0, 4)).toEqual([0, 12, 24, 36]);

    // Only the replies are slow. Then a run ends, and goes on, while its reply is on the way.
    server.slow = (kind) => (kind === 'reply' ? 7 * SECOND : 0);
    const c = new Run('c', 'running', 'coding');
    server.runs.push(c);
    await pass(20 * SECOND);
    for (let i = 0; i < 12; i++) {
      c.status = i % 2 ? 'running' : 'done';
      c.say('story.blackboard_note');
      await pass(6 * SECOND);
    }
    expect(server.most).toBe(1);
    await pass(30 * SECOND);
    const polls = server.count('events', 'c');
    await pass(30 * SECOND);
    expect(server.count('events', 'c') - polls).toBe(20); // it is followed once, however often it began
    expect(result.current.runs.find((r) => r.run.run_id === 'c')).toMatchObject({ live: true, run: { status: 'running' } });

    // One list answer leaves out two runs while they are read, a live one and one whose change waits. Both are
    // back in the next answer, which refresh brings early. Then each is followed once.
    unmount();
    const d = opened('d');
    d.say('story.revise_requested', { number: 1 });
    d.reason = 'revise 1 running';
    const other = serve(d, new Run('e', 'running', 'coding'));
    other.slow = (kind) => (kind === 'list' ? 0 : 9 * SECOND);
    const again = await follow();
    await pass(4 * SECOND);
    other.hidden = true;
    await pass(2 * SECOND);
    other.hidden = false;
    act(() => { again.result.current.refresh(); });
    await pass(MINUTE);
    expect(other.most).toBe(1);
    other.slow = () => 0;
    await pass(MINUTE);
    const before = ['d', 'e'].map((id) => other.count('events', id));
    await pass(30 * SECOND);
    expect(['d', 'e'].map((id, i) => other.count('events', id) - before[i])).toEqual([20, 20]);
    again.unmount();
    await pass(10 * SECOND);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('draws nothing again while nothing is new', async () => {
    const [a, b] = [new Run('a', 'running', 'coding'), new Run('b', 'running', 'coding')];
    a.say('phase.start', { phase: 'CODE' });
    const server = serve(a, b, opened('c'), ...finished(20));
    const { now, drawn, run } = await follow();
    await pass(MINUTE);
    const before = [drawn.length, now().runs, now().list, run('b')] as const;
    await pass(3 * MINUTE);
    expect(server.calls.length).toBeGreaterThan(400);
    expect(drawn).toHaveLength(before[0]);

    a.say('phase.end', { next_state: 'qa_functional' });
    await pass(1.5 * SECOND);
    expect(drawn.length - before[0]).toBeLessThanOrEqual(2); // the events, and the reply after them
    expect(now().runs).not.toBe(before[1]);
    expect(now().list).toBe(before[2]);
    expect(run('b')).toBe(before[3]); // only the run that changed is a new object
  });

  it('reads the reply again after an event', async () => {
    const a = new Run('a', 'running', 'awaiting_plan_approval');
    a.say('phase.end', { next_state: 'awaiting_plan_approval' });
    const server = serve(a);
    const { run, story } = await follow();
    expect(run('a')?.readAt).toBe(START);
    await pass(2 * SECOND);
    a.state = 'blocked';
    a.reason = 'which of the two?';
    a.say('story.triage', { action: 'none' });
    await pass(1 * SECOND);
    // Twice at the start, as its first events came after the first call.
    expect(server.times('reply')).toEqual([0, 0, 3]);
    expect(run('a')?.readAt).toBe(START + 3 * SECOND);
    expect(story('a')).toMatchObject({ kind: 'needs_you', ask: 'answer' });
    // The same reply, but younger than an event, counts as read again.
    await pass(0.5 * SECOND);
    a.say('story.blackboard_note');
    await pass(1 * SECOND);
    expect(run('a')?.readAt).toBe(START + 4.5 * SECOND);
    // A slow answer is as old as its question.
    server.slow = (kind) => (kind === 'reply' ? 3 * SECOND : 0);
    a.state = 'coding';
    await pass(15 * SECOND);
    expect(run('a')?.run.stories[0].state).toBe('coding');
    expect(run('a')?.readAt).toBe(START + 14.5 * SECOND);
  });

  it('gives the state of the harness and the aliases of the roles', async () => {
    const server = serve();
    const { now } = await follow();
    expect(now().cluster?.core?.ok).toBe(true);
    expect(now().engines).toEqual({ coder: { model: 'kit-builder' } });
    server.fail = (kind) => (kind === 'cluster' ? OFFLINE : null);
    await pass(30 * SECOND);
    expect(now().cluster).toBeNull();
    expect(now().engines).toEqual({ coder: { model: 'kit-builder' } });
    server.fail = () => null;
    server.engines = { coder: { model: 'kit-builder-large' } };
    await pass(30 * SECOND);
    expect(now().engines).toEqual({ coder: { model: 'kit-builder-large' } });
    expect(server.times('cluster')).toEqual([0, 30, 60]);
  });

  it('asks for everything at once on refresh', async () => {
    const a = new Run('a', 'running', 'coding');
    a.say('phase.start', { phase: 'CODE' });
    const server = serve(a, opened('b'));
    const { result } = await follow();
    await pass(1 * SECOND);
    const { refresh } = result.current;
    await act(async () => { refresh(); await jest.advanceTimersByTimeAsync(0); });
    expect(server.calls.filter((c) => c.at === START + SECOND).map((c) => `${c.kind} ${c.id}`).sort())
      .toEqual(['cluster null', 'events a', 'list null', 'reply a', 'reply b']);
    expect(server.calls.find((c) => c.kind === 'events' && c.at === START + SECOND)?.cursor).toBe('a#0');
    await pass(5 * SECOND);
    expect(server.times('list')).toEqual([0, 1, 6]);
    expect(result.current.refresh).toBe(refresh);
  });

  it('makes no call after unmount, also with answers still open', async () => {
    const b = opened('b');
    const server = serve(new Run('a', 'running', 'coding'), b, ...finished(12));
    server.slow = () => 300;
    // At the last one the reply of b, which has just changed, is on the way.
    for (const ms of [0, 200, 400, 700, 1000, 2000, 60_800]) {
      setTimeout(() => { b.reason = `at ${ms}`; }, 30_000);
      const { result, unmount, drawn } = await follow();
      await pass(ms);
      const { refresh } = result.current;
      unmount();
      const [calls, draws] = [server.calls.length, drawn.length];
      act(() => { refresh(); });
      await pass(5 * MINUTE);
      expect([ms, server.calls.length, drawn.length]).toEqual([ms, calls, draws]);
      expect(jest.getTimerCount()).toBe(0);
    }
  });
});
