/** Open questions of finished runs on the Overview, and how they are read (KC-S2.1.19). */
import '@testing-library/jest-dom';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import type { HarnessLive, LiveRun } from '../../../renderer/hooks/useHarnessLive';
import type { useOpenQuestions } from '../../../renderer/hooks/useOpenQuestions';
import type { useUsualTimes } from '../../../renderer/hooks/useUsualTimes';
import { useUIStore } from '../../../renderer/store/uiStore';
import { installHarnessApi } from '../fixtures/harness/mockHarness';
import { NOON, novemberRuns } from '../fixtures/harness/questionRuns';
import { KIT, runOf, WAY, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const OFFLINE = { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };
let hidden = false;

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const see = async (is: boolean) => {
  hidden = !is;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
};

/** The harness on 26 November. An answer about a run takes 100 ms. */
function serve(runs = novemberRuns()) {
  const server = { runs, down: false, asked: [] as string[], now: 0, most: 0, odd: {} as Record<string, unknown> };
  const find = (id: string) => server.runs.find(({ entry }) => entry.run_id.endsWith(id))!;
  const answer = async (data: unknown) => (server.down ? OFFLINE : { success: true, data: JSON.parse(JSON.stringify(data)) });
  const slowly = async (call: string, data: () => unknown) => {
    server.asked.push(call);
    server.now += 1;
    server.most = Math.max(server.most, server.now);
    await new Promise((done) => setTimeout(done, 100));
    server.now -= 1;
    return call in server.odd ? server.odd[call] : answer(data());
  };
  installHarnessApi({
    listRuns: () => answer(server.runs.map(({ entry }) => entry)),
    clusterStatus: () => answer({ core: { ok: true }, devops_agent: { ok: true } }),
    getRun: (id: string) => slowly(`run ${id.slice(-6)}`, () => find(id).reply),
    getStory: async (id: string, story: string) =>
      answer({ ...find(id).reply.stories.find((s) => s.story_id === story), story: { id: story, title: story }, plan: null, evidence: null }),
    events: (id: string, cursor?: string | null) => slowly(`events ${id.slice(-6)}`, () => {
      const { frames } = find(id);
      const from = frames.findIndex((f) => f.event_id === cursor) + 1;
      return { run_id: id, resumed_after: cursor ?? null, frames: frames.slice(from), cursor: frames[frames.length - 1]?.event_id ?? null };
    }),
  });
  return { ...server, server, find };
}

/** The hook as the Overview uses it: useHarnessLive follows the ten newest finished runs. */
function use(server: ReturnType<typeof serve>['server'], { useOpenQuestions }: Hooks, newest = server.runs.slice(0, 10)) {
  const draws = { n: 0 };
  const props = (more: Partial<HarnessLive> = {}, followed = newest) => ({
    status: 'ready', lastSeen: null, list: server.runs.map(({ entry }) => entry),
    runs: followed.map(({ reply: run, frames }): LiveRun => ({ run, frames, readAt: NOON, live: false })), ...more,
  }) as HarnessLive;
  const hook = renderHook(({ live, tick }) => {
    React.useEffect(() => { draws.n += 1; });
    return useOpenQuestions(live, tick);
  }, { initialProps: { live: props(), tick: 0 } });
  const open = () => hook.result.current.asked.flatMap(({ run }) => run.stories.map(({ story_id }) => story_id));
  const set = (more: Partial<HarnessLive> = {}, followed?: Served[], tick = 0) => hook.rerender({ live: props(more, followed), tick });
  return { ...hook, draws, open, set, unsure: () => hook.result.current.unsure };
}
/** The nth run that ends after noon, with one story of the repository of KC-S1.2.2.7. */
function laterRun(n: number, story_id: string): Served {
  const at = `12:00:${10 + n}`;
  const head = {
    run_id: `20261126T1200${10 + n}-abcd${10 + n}`, status: 'done', created_at: `2026-11-26T${at}+00:00`, repos: ['SeKondBrainAILabs/cognition_os'],
  };
  const totals = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  return { entry: { ...head, stories: { done: 1 } }, reply: { ...head, stories: [{ story_id, title: 'Later', state: 'done' }], role_totals: {}, totals }, frames: [] };
}
type Hooks = { useOpenQuestions: typeof useOpenQuestions; useUsualTimes: typeof useUsualTimes };
/** The hooks anew, as after a start of the app: what they keep while the Overview is closed is gone. */
function afresh(): Hooks {
  let hooks = {} as Hooks;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    hooks = { ...require('../../../renderer/hooks/useOpenQuestions'), ...require('../../../renderer/hooks/useUsualTimes') };
  });
  return hooks;
}

const text = (id: string) => screen.getByTestId(id).textContent;
const card = (story: string) => screen.queryByTestId(`flow-card-${story}`);
async function openPage(server: Pick<ReturnType<typeof serve>, 'server'> & Partial<ReturnType<typeof serve>> = serve()) {
  render(<CodingView />);
  for (let i = 0; i < 24; i += 1) await pass(250);
  return server;
}

describe('Open questions on the Overview (KC-S2.1.19)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOON });
    hidden = false;
    jest.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 1200);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 560);
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(async () => {
    cleanup();
    await pass(SECOND); // the calls that still run end here, as the lanes outlive a test
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('counts an older question and shows its card', async () => {
    await openPage();
    expect(text('overview-headline')).toBe('1 story needs you. Nothing is at work.');
    expect(text('overview-spoken')).toBe('1 story needs you, 0 at work, 0 waiting');
    expect(text('overview-second')).not.toMatch(/question/);
    expect(card('KC-S1.2.2.7')).toHaveClass('needs_you');
    expect(card('KC-S1.2.2.7')).toHaveTextContent('Your answer');
    expect(card('KC-S1.2.2.7')).toHaveAccessibleName('KC-S1.2.2.7, Review, round 3, Your answer');
    expect(screen.getAllByTestId(/^flow-card-/)).toHaveLength(1); // of the other stories of its run none
    const terminal = screen.getByTitle(/^The journal of one story/);
    fireEvent.click(terminal);
    expect(text('terminal-log')).toMatch(/waits for your answer: Review is blocked/);
    fireEvent.click(terminal);
    fireEvent.click(card('KC-S1.2.2.7')!);
    fireEvent.click(screen.getByText('Open the story view'));
    await pass(SECOND);
    expect(screen.getByTestId('story-run-view')).toHaveTextContent('QA passed, but the Reviewer still blocks after 5 review rejections');
  });

  it('reads each run once, one after another', async () => {
    const { server, find } = serve();
    const { open, set, unsure, unmount, result } = use(server, afresh());
    await pass(5 * SECOND);
    expect(result.current.asked).toHaveLength(1);
    // The later runs of a story are read up to the first one with it.
    expect(server.asked).toEqual([
      'events 9cac64', 'run 9cac64', 'events 88e729', 'run 88e729', 'run 1569e0', 'events a4e327', 'run a4e327', 'run b87456', 'run 22ad9f',
      'events bffe96', 'run bffe96', 'events 024ff1', 'run 024ff1', 'run 7eb725', 'events 41acbe', 'run 41acbe',
    ]);
    expect([open(), unsure(), server.most]).toEqual([['KC-S1.2.2.7'], false, 1]);
    for (let tick = 1; tick < 40; tick += 1) {
      set({}, undefined, tick);
      await pass(5 * SECOND);
    }
    expect(server.asked).toHaveLength(16);

    // Its counts change, as another one of its stories has failed: only this run is read again.
    const { entry, reply } = find('9cac64');
    entry.stories = { done: 5, blocked: 1, failed: 1 };
    reply.stories[6].state = 'failed';
    set();
    await pass(SECOND);
    expect(server.asked.slice(16)).toEqual(['events 9cac64', 'run 9cac64']);
    expect(open()).toEqual(['KC-S1.2.2.7']);
    // The story was cancelled a moment after the list. No event says so, but the reply does.
    entry.stories = { done: 4, blocked: 1, failed: 2 };
    reply.stories[4].state = 'failed';
    reply.stories[5].state = 'cancelled';
    set();
    await pass(SECOND);
    expect([open(), unsure()]).toEqual([[], false]);

    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps the later runs while the Overview is closed', async () => {
    const [{ server }, module] = [serve(), afresh()];
    const first = use(server, module);
    await pass(5 * SECOND);
    first.unmount();
    server.asked.length = 0;
    const second = use(server, module);
    expect([second.open(), second.unsure()]).toEqual([[], true]); // a question can have been answered in the meantime
    await pass(5 * SECOND);
    expect(second.open()).toEqual(['KC-S1.2.2.7']);
    expect(server.asked.filter((call) => /1569e0|b87456|22ad9f|7eb725/.test(call))).toEqual([]);
    expect(server.asked).toHaveLength(12);
  });

  it('does not read what useHarnessLive reads', async () => {
    const { server, find } = serve();
    find('b87456').entry.status = 'running'; // it can still get stories
    const newest = [...server.runs.slice(0, 10), find('9cac64'), find('88e729'), find('22ad9f')];
    const { open, set, unsure } = use(server, afresh(), newest);
    await pass(5 * SECOND);
    // It follows the run of KC-S1.3.101, but not the one after it with the same story.
    expect(server.asked).toEqual([
      'run 1569e0', 'events a4e327', 'run a4e327', 'events bffe96', 'run bffe96', 'events 024ff1', 'run 024ff1', 'run 7eb725', 'events 41acbe', 'run 41acbe',
    ]);
    expect([open(), unsure()]).toEqual([[], false]); // its question is among those of useHarnessLive

    // A run that it follows gets the story. The question stays over when it follows neither of them any more.
    const { entry, reply } = laterRun(0, 'KC-S1.3.200');
    entry.status = 'running';
    server.runs.unshift({ entry, reply, frames: [] });
    set({}, server.runs.slice(0, 11));
    expect(open()).toEqual(['KC-S1.2.2.7']);
    const replied = { ...reply, stories: [...reply.stories, { ...reply.stories[0], story_id: 'KC-S1.2.2.7' }] };
    set({}, [{ entry, reply: replied, frames: [] }]);
    entry.status = 'done';
    set({}, []);
    await pass(5 * SECOND);
    expect([open(), unsure()]).toEqual([[], false]);
    expect(server.asked).toHaveLength(10);
  });

  it('starts no more than four calls with the usual times', async () => {
    const { server } = serve();
    const module = afresh();
    // Both from one start of the app, as they share the four places.
    const both = renderHook(({ live }) => [module.useOpenQuestions(live, 0), module.useUsualTimes(live, [{ kind: 'work', repo: KIT } as never])], {
      initialProps: { live: { status: 'loading', list: [], runs: [], lastSeen: null } as unknown as HarnessLive },
    });
    await pass(SECOND);
    expect(server.asked).toEqual([]);
    const list = server.runs.map(({ entry }) => entry);
    both.rerender({ live: { status: 'ready', list, runs: [], lastSeen: null } as unknown as HarnessLive });
    await pass(10);
    expect(server.asked).toHaveLength(4);
    await pass(10 * SECOND);
    expect(server.most).toBe(4);
    // The usual times need the events of these two runs as well.
    expect(server.asked.filter((call, i) => server.asked.indexOf(call) !== i)).toEqual(['events 88e729', 'events a4e327']);
  });

  it('reads nothing while the harness is away or the window is hidden', async () => {
    const { server } = serve();
    hidden = true;
    const { open, set, unsure } = use(server, afresh());
    await pass(MINUTE);
    expect([server.asked, unsure()]).toEqual([[], true]);
    await see(true);
    await pass(250); // while the events of the second run are on their way
    const before = server.asked.length;
    await see(false);
    await pass(20 * SECOND);
    expect(server.asked).toHaveLength(before);
    set({ status: 'offline', lastSeen: NOON });
    await see(true);
    await pass(20 * SECOND);
    expect(server.asked).toHaveLength(before);
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7'], true]);
    set();
    await pass(5 * SECOND);
    expect(open()).toEqual(['KC-S1.2.2.7']);
    expect(server.asked).toHaveLength(16); // it goes on where it stopped
    set({ status: 'offline', lastSeen: NOON });
    await pass(MINUTE);
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7'], false]); // the last known state stays
    // A harness that starts again gives the same list.
    set();
    await pass(MINUTE);
    expect(server.asked).toHaveLength(16);
    // While it is away no question grows old.
    jest.setSystemTime(NOON + 13 * DAY);
    set({ status: 'offline', lastSeen: NOON }, undefined, 1);
    expect(open()).toEqual(['KC-S1.2.2.7']);
    set({}, undefined, 2);
    expect(open()).toEqual([]);
  });

  it('leaves out a question that it cannot be sure of', async () => {
    const errors = jest.spyOn(console, 'error');
    const { server } = serve();
    // One question of its own cannot be read, one has a later run that cannot, and one answer makes no sense.
    server.odd = { 'events 88e729': OFFLINE, 'run b87456': { success: true }, 'run 024ff1': { success: true, data: {} } };
    const { open, unsure } = use(server, afresh());
    await pass(5 * SECOND);
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7'], true]);
    const calls = (call: string) => server.asked.filter((asked) => asked === call).length;
    const odd = () => Object.keys(server.odd).map(calls);
    expect(odd()).toEqual([1, 1, 1]);
    await pass(50 * SECOND);
    await see(true);
    expect(odd()).toEqual([1, 1, 1]);
    await pass(30 * MINUTE);
    expect(odd()).toEqual([2, 2, 2]); // once more after a minute, and then never again
    expect([calls('events a4e327'), calls('run 88e729')]).toEqual([1, 0]);
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7'], true]);
    cleanup();

    // Two questions with the same later run: it is not asked for once more for each of them.
    const shared = serve(novemberRuns().filter(({ entry }) => !/1569e0|22ad9f|b87456/.test(entry.run_id))).server;
    shared.odd = { 'run 219dd6': OFFLINE };
    const second = use(shared, afresh());
    const tries = () => shared.asked.filter((call) => call === 'run 219dd6').length;
    await pass(55 * SECOND);
    expect(tries()).toBe(1);
    await pass(30 * MINUTE);
    expect(tries()).toBe(2);
    expect([second.open(), second.unsure()]).toEqual([['KC-S1.2.2.7'], true]);
    const more = [0, 1].map((n) => laterRun(n, `KC-S1.3.20${n}`));
    for (const { entry } of more) entry.repos = [KIT];
    shared.runs.unshift(more[0]);
    second.set();
    await pass(2 * MINUTE);
    expect(tries()).toBe(2); // also not with another run to check
    // Without that run the questions are known, once the two new ones are read.
    shared.runs.find(({ entry }) => entry.run_id.endsWith('219dd6'))!.entry.status = 'cancelled';
    shared.runs.unshift(more[1]);
    second.set();
    await pass(5 * SECOND);
    expect([second.open(), second.unsure()]).toEqual([['KC-S1.2.2.7', 'KC-S1.3.101', 'KC-S1.3.84'], false]);
    cleanup();

    // useHarnessLive passes on what no one can read, and it must not take the others off the screen.
    const half = novemberRuns();
    const { server: third, find } = serve(half);
    const withList = (run: Served, stories?: unknown) => ({ ...run, reply: { ...run.reply, stories } as never });
    const bad = [withList(find('88e729')), withList(find('a4e327'), [null]), withList(find('bffe96'), find('bffe96').reply.stories.map((s) => ({ ...s, story_id: undefined })))];
    find('9cac64').entry.blocked = 'none' as never;
    for (const { entry } of half.slice(0, 2)) entry.repos = ['SeKondBrainAILabs/cognition_os'];
    third.odd = { 'events 88e729': { success: true, data: { frames: [{ event: 'feature_bus' }] } } };
    const last = use(third, afresh(), [withList(half[0], [{}]), withList(half[1], []), withList(half[2], [null]), withList(half[3], { length: 2 }), ...half.slice(4, 10), ...bad]);
    await pass(5 * SECOND);
    last.set();
    expect([last.open(), last.unsure()]).toEqual([['KC-S1.2.2.7'], true]);
    // Such a list does not say which stories the run has, so these are read, the first two before the question is open.
    expect(third.asked).toEqual(expect.arrayContaining(['run 138d37', 'run 320670', 'events bffe96']));
    cleanup();

    // A story without an id: the page stays. Events that no one can read are read again, and then the question is there.
    const page = serve();
    const { stories } = page.find('9cac64').reply;
    page.server.odd = {
      'run 9cac64': { success: true, data: { ...page.find('9cac64').reply, stories: stories.map((s) => ({ ...s, story_id: undefined })) } },
      'events 88e729': { success: true, data: { frames: [null] } },
    };
    page.server.runs.find(({ entry }) => entry.run_id.endsWith('1569e0'))!.entry.status = 'cancelled';
    await openPage(page);
    expect(text('overview-headline')).toBe('Nothing is running.');
    page.server.odd = {};
    await pass(2 * MINUTE);
    expect(text('overview-headline')).toBe('2 stories need you. Nothing is at work.');
    expect(errors).not.toHaveBeenCalled();
  });

  it('reads no run when the list names the questions', async () => {
    const { server, find } = serve();
    for (const { entry } of server.runs) if (entry.stories.blocked) entry.blocked = [];
    find('9cac64').entry.blocked = [{ id: 'KC-S1.2.2.7', since: '2026-11-24T07:37:26.114000+00:00', later_run: null }];
    find('88e729').entry.blocked = [{ id: 'KC-S1.3.101', since: '2026-11-23T14:04:00.003000+00:00', later_run: '20261123T140844-1569e0' }];
    const { open, unsure, unmount } = use(server, afresh());
    await pass(5 * SECOND);
    expect([server.asked, open(), unsure()]).toEqual([[], ['KC-S1.2.2.7'], false]);
    unmount();
    await openPage({ server });
    expect(text('overview-headline')).toBe('1 story needs you. Nothing is at work.');
    expect(server.asked.filter((call) => /9cac64|88e729/.test(call))).toEqual([]);
  });

  it('ends with the answer, and takes the next question of the run', async () => {
    const { server, find } = serve();
    const { result, open, set } = use(server, afresh());
    await pass(5 * SECOND);
    const run = find('9cac64');
    const counts = run.entry.stories;
    // The answer starts the run again, and useHarnessLive follows it.
    Object.assign(run.entry, { status: 'running', stories: { done: 6, coding: 1 } });
    set();
    expect(open()).toEqual([]);
    set({}, [...server.runs.slice(0, 10), run]);
    await pass(5 * SECOND);
    Object.assign(run.entry, { status: 'done', stories: counts });
    const again = run.frames.filter(({ data }) => data.payload?.next_state === 'blocked').pop()!;
    const asked = new Date(NOON + MINUTE).toISOString();
    const later = { ...again, event_id: 'later', timestamp: asked, data: { ...again.data, timestamp: asked } };
    const followed = { ...run, frames: [...run.frames, later] };
    set({}, [...server.runs.slice(0, 10), followed]);
    await pass(5 * SECOND);
    expect(open()).toEqual([]); // the Overview has it from useHarnessLive
    set();
    expect(open()).toEqual(['KC-S1.2.2.7']);
    expect(result.current.asked[0].frames).toContain(later);
    await pass(5 * SECOND);
    expect(server.asked).toHaveLength(16);
  });

  it('ends with a new run of the story, and with a cancel', async () => {
    const page = await openPage();
    const { server, find } = page;
    const head = { created_at: '2026-11-26T12:00:05+00:00', repos: ['SeKondBrainAILabs/cognition_os'] };
    const next = {
      entry: { run_id: '20261126T120005-abcdef', status: 'running', ...head, stories: { queued: 1 } },
      reply: { ...find('9cac64').reply, run_id: '20261126T120005-abcdef', status: 'running', ...head, stories: [{ story_id: 'KC-S1.2.2.7', title: 'Again', state: 'queued' }] },
      frames: [],
    };
    server.runs.unshift(next);
    await pass(6 * SECOND);
    expect(text('overview-headline')).toMatch(/^1 story waits: KC-S1\.2\.2\.7 for \d s\. Nothing is at work, nothing needs you\.$/);
    // A new run that is cancelled leaves the question where it was.
    next.entry = { ...next.entry, status: 'cancelled', stories: { cancelled: 1 } };
    next.reply = { ...next.reply, status: 'cancelled', stories: [{ ...next.reply.stories[0], state: 'cancelled' }] };
    await pass(20 * SECOND);
    expect(text('overview-headline')).toMatch(/^1 story needs you\./);
    // With its own run cancelled it is over. The harness then counts the question of the run before it again.
    find('9cac64').entry.status = 'cancelled';
    await pass(6 * SECOND);
    expect(card('KC-S1.2.2.7')).toBeNull();
    expect(card('KC-S1.2.2.3')).toHaveClass('needs_you');
  });

  it('stays while its run leaves the ten newest', async () => {
    const { server, ...rest } = serve();
    const newest = server.runs.splice(0, 2);
    await openPage({ server, ...rest });
    expect(text('overview-headline')).toMatch(/^1 story needs you\./);
    server.runs.unshift(...newest);
    server.asked.length = 0;
    const seen = new Set<unknown>();
    for (let i = 0; i < 40; i += 1) {
      await pass(250);
      seen.add(`${text('overview-spoken')} ${!!card('KC-S1.2.2.7')}`);
    }
    expect([...seen]).toEqual(['1 story needs you, 0 at work, 0 waiting true']);
    expect(server.asked.filter((call) => /9cac64/.test(call)).length).toBeLessThan(5); // useHarnessLive reads its ten newest again
  });

  it('says that nothing needs the user only when that is known', async () => {
    const [server, module] = [serve(), afresh()];
    const { draws, open } = use(server.server, module);
    for (let i = 0; i < 40; i += 1) await pass(100);
    expect([draws.n, open()]).toEqual([2, ['KC-S1.2.2.7']]); // one draw for all sixteen answers
    cleanup();

    const work = runOf(KIT, WAY.slice(0, 5), { since: NOON - MINUTE, story: 'KC-S1.3.126' });
    const page = serve([work, ...novemberRuns()]);
    page.find('9cac64').entry.stories = { done: 7 };
    render(<CodingView />);
    const said: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      await pass(100);
      said.push(text('overview-headline') ?? '');
    }
    const last = said.map((line) => /Nothing waits\.$/.test(line)).lastIndexOf(true);
    expect(last).toBeGreaterThan(5);
    expect(said.slice(0, last).filter((line) => /needs you/.test(line))).toEqual([]);
    expect(said[59]).toMatch(/Nothing waits, nothing needs you\.$/);
    cleanup();

    serve([work, ...novemberRuns()]);
    render(<CodingView />);
    said.length = 0;
    for (let i = 0; i < 60; i += 1) {
      await pass(100);
      said.push(text('overview-headline') ?? '');
    }
    expect(said.filter((line) => /nothing needs you/i.test(line))).toEqual([]);
    expect(said[59]).toBe('1 story needs you. 1 story at work, none waiting.');
  });

  it('checks a question again with later runs that it has not read', async () => {
    const { server, find } = serve();
    const { open, set, unsure } = use(server, afresh());
    await pass(5 * SECOND);
    server.asked.length = 0;
    // The runs that ended these questions are cancelled. After the first one there is a run that can have its story too.
    find('1569e0').entry.status = 'cancelled';
    find('7eb725').entry.status = 'cancelled';
    set();
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7', 'KC-S1.14.2', 'KC-S1.14.3'], true]);
    await pass(5 * SECOND);
    expect(server.asked).toEqual(['run 219dd6']);
    expect([open(), unsure()]).toEqual([['KC-S1.2.2.7', 'KC-S1.3.101', 'KC-S1.14.2', 'KC-S1.14.3'], false]);
    cleanup();

    // Twelve runs end between two lists: useHarnessLive reads only ten of them.
    const page = serve([runOf(KIT, WAY.slice(0, 5), { since: NOON - MINUTE, story: 'KC-S1.3.126' }), ...novemberRuns()]);
    // A run that no other test has read, as the page keeps the later runs.
    const { entry, reply } = page.find('219dd6');
    entry.run_id = reply.run_id = '20261125T070830-abcd09';
    await openPage(page);
    const before = text('overview-headline');
    expect(before).toBe('1 story needs you. 1 story at work, none waiting.');
    page.server.asked.length = 0;
    for (let n = 0; n < 12; n += 1) page.server.runs.unshift(laterRun(n, `KC-S1.3.${200 + n}`));
    const said = new Set<string | null>();
    for (let i = 0; i < 40; i += 1) {
      await pass(200);
      said.add(text('overview-headline')!.replace(/ for .*? min/, ''));
    }
    expect([...said]).toEqual([before, '1 story at work: KC-S1.3.126 is in QA. Nothing waits.']);
    expect(text('overview-headline')).toBe(before);
    expect(page.server.asked.filter((call) => /abcd1[01]/.test(call))).toEqual(['run abcd10', 'run abcd11']);

    // The answer is on the screen at once, and not with the next draw.
    page.find('1569e0').entry.status = 'cancelled';
    for (let i = 0; i < 60 && !page.server.asked.includes('run abcd09'); i += 1) await pass(100);
    await pass(200);
    expect(text('overview-headline')).toBe('2 stories need you. 1 story at work, none waiting.');
  });

  it('goes after 14 days, and is never called an old one', async () => {
    jest.setSystemTime(Date.parse('2026-11-24T07:37:26Z') + 14 * DAY - 22.5 * SECOND); // between two draws of the graph
    await openPage(); // six seconds
    const said: string[] = [];
    for (let i = 0; i < 24; i += 1) {
      said.push(`${text('overview-headline')} ${text('overview-second')}`);
      await pass(SECOND);
    }
    expect(said[0]).toMatch(/^1 story needs you\./);
    expect(said[23]).toMatch(/^Nothing is running\./);
    expect(said.filter((line) => /old/.test(line))).toEqual([]);
    expect(card('KC-S1.2.2.7')).toBeNull();
    cleanup();

    // Among the ten newest finished runs, which useHarnessLive follows, it is an old one as before.
    await openPage(serve(novemberRuns().slice(6)));
    expect(text('overview-headline')).toBe('Nothing is running. 1 old question still needs you.');
  });
});
