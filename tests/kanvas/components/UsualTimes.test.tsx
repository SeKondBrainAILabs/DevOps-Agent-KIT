/** The usual time on the cards and in the headline of the Overview, and how the finished runs are read (KC-S2.1.18). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import * as places from '../../../renderer/components/features/coding/flowLayout';
import type { HarnessLive } from '../../../renderer/hooks/useHarnessLive';
import { useRunEvents } from '../../../renderer/hooks/useRunEvents';
import { useUsualTimes } from '../../../renderer/hooks/useUsualTimes';
import { useUIStore } from '../../../renderer/store/uiStore';
import { overviewAt } from '../../../shared/harness-overview';
import type { HarnessFrame } from '../../../shared/harness-types';
import { installHarnessApi } from '../fixtures/harness/mockHarness';
import { DAK, eventsOf, framesOf, KIT, MINUTE, runOf, WAY, type Served, type Stays } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const START = Date.parse('2026-12-25T03:00:00Z');
const OFFLINE = { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };
let hidden = false;
let looks = 0; // how often someone asked whether the window is hidden
let size = { width: 1200, height: 560 };

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** `n` finished runs, the newest first, an hour apart. */
const finished = (n: number, repo = KIT, stays: Stays = WAY) => Array.from({ length: n }, (_, i) => runOf(repo, stays, { ended: START - (i + 1) * 60 * MINUTE }));
/** A story that came by the usual way to QA, `minutes` ago. */
const inQa = (story: string, minutes: number, repo = KIT) => runOf(repo, WAY.slice(0, 5), { since: START - minutes * MINUTE, story });

/** The harness with these runs. An answer with events takes 100 ms. */
function serve(...runs: Served[]) {
  const server = { runs, down: false, asked: [] as string[], now: 0, most: 0, odd: {} as Record<string, () => unknown> };
  const find = (id: string) => server.runs.find(({ entry }) => entry.run_id === id)!;
  const answer = async (data: unknown) => (server.down ? OFFLINE : { success: true, data: JSON.parse(JSON.stringify(data)) });
  installHarnessApi({
    listRuns: () => answer(server.runs.map(({ entry }) => entry)),
    getRun: (id: string) => answer(find(id).reply),
    clusterStatus: () => answer({ core: { ok: true }, devops_agent: { ok: true } }),
    events: async (id: string, cursor?: string | null) => {
      server.asked.push(id);
      server.now += 1;
      server.most = Math.max(server.most, server.now);
      await new Promise((done) => setTimeout(done, 100));
      server.now -= 1;
      if (server.odd[id]) return server.odd[id]();
      const { frames } = find(id);
      const bus = frames.filter(({ event }) => event === 'feature_bus');
      const rest = frames.slice(cursor ? bus.findIndex((f) => f.event_id === cursor) + 1 : 0);
      return answer({ run_id: id, resumed_after: cursor ?? null, frames: rest, cursor: bus[bus.length - 1].event_id });
    },
  });
  return server;
}

/** useUsualTimes as the Overview uses it, on what useHarnessLive gives. */
function usual(server: ReturnType<typeof serve>, atWork: Served[]) {
  const draws = { n: 0 };
  const props = (status: HarnessLive['status'] = 'ready', working = atWork) => ({
    live: { status, list: server.runs.map(({ entry }) => entry) } as HarnessLive,
    stories: overviewAt({ runs: working.map(({ reply: run, frames }) => ({ run, frames, readAt: START })) }, START),
  });
  const hook = renderHook(({ live, stories }) => {
    React.useEffect(() => { draws.n += 1; });
    return useUsualTimes(live, stories);
  }, { initialProps: props() });
  /** The usual time at QA in minutes, for a story of the repository. */
  const qa = (repo = KIT) => (hook.result.current({ repo } as never).qa?.usual ?? 0) / MINUTE;
  return { ...hook, draws, qa, props };
}
const ids = (runs: Served[]) => runs.map(({ entry }) => entry.run_id);
const see = async (is: boolean) => {
  hidden = !is;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
};

const text = (id: string) => screen.getByTestId(id).textContent;
const card = (story: string) => screen.getByTestId(`flow-card-${story}`);
const bar = (story: string) => card(story).querySelector<HTMLElement>('.ov-usual');
const parts = (story: string) => {
  const [track, words] = bar(story)!.children;
  const [fill, mark] = track.children as unknown as HTMLElement[];
  return [fill.style.width, mark.style.left, words?.textContent];
};
async function open(...runs: Served[]) {
  const server = serve(...runs);
  render(<CodingView />);
  // In steps, as React draws only at the end of each one.
  for (let i = 0; i < 10; i += 1) await pass(250);
  return server;
}

describe('Usual times on the Overview (KC-S2.1.18)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    hidden = false;
    size = { width: 1200, height: 560 };
    jest.spyOn(document, 'hidden', 'get').mockImplementation(() => { looks += 1; return hidden; });
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.width);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height);
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(async () => {
    cleanup();
    await pass(SECOND); // the calls that still run end here, as the lanes outlive a test
    jest.useRealTimers();
  });

  it('draws a bar with a mark on the card of a story at work', async () => {
    // A change that waits to start stands at Pull request, and a paused story in QA: both stations have a usual time.
    const waits = runOf(KIT, WAY, { ended: START - 2 * MINUTE, story: 'KC-S1.3.3' });
    const events = eventsOf('KC-S1.3.3', WAY, Date.parse(waits.entry.created_at), 'done');
    events.splice(-2, 0, [START - 2 * MINUTE, 'kit.story.revise_requested', 'KC-S1.3.3', { number: 1 }]);
    waits.frames = framesOf(waits.entry.run_id, events);
    waits.reply.stories[0].reason = 'revise 1 running';
    const paused = inQa('KC-S1.3.5', 25);
    paused.entry.status = 'paused';
    paused.reply.status = 'paused';
    const done = runOf(KIT, WAY, { ended: START - MINUTE, story: 'KC-S1.3.4' });
    // Their middle time in QA is 17 min and 9 in 10 are 30: it is late, and the bar full, after 60 min.
    const five = [20, 15, 30, 17, 16].map((qa, i) =>
      runOf(KIT, WAY.map(([state, ms]) => [state, state === 'qa_functional' ? qa * MINUTE : ms]), { ended: START - (i + 1) * 60 * MINUTE }));
    await open(inQa('KC-S1.3.1', 25), inQa('KC-S2.1.2', 25, DAK), waits, paused, done, ...five, ...finished(4, DAK));
    expect(parts('KC-S1.3.1')).toEqual(['41.7%', '28.3%', '~17 min']);
    expect(bar('KC-S1.3.1')).not.toHaveClass('late');
    expect([...card('KC-S1.3.1').children].map((el) => el.tagName)).toEqual(['B', 'TIME', 'SPAN']); // in the place of the title
    expect(card('KC-S1.3.1')).toHaveAccessibleName('KC-S1.3.1, QA, usual 17 min');
    expect(card('KC-S1.3.1').title).toMatch(/^KC-S1\.3\.1: Title of KC-S1\.3\.1\nQA\nusual 17 min\nRun from /);
    // Four runs of its repository are not enough, and one that waits, is paused or is done is not at work.
    expect(['KC-S2.1.2', 'KC-S1.3.3', 'KC-S1.3.5', 'KC-S1.3.4'].map(bar)).toEqual([null, null, null, null]);
    expect(card('KC-S1.3.3')).toHaveAccessibleName('KC-S1.3.3, Pull request, for the change, the change waits to start');
    expect(card('KC-S1.3.5')).toHaveClass('paused');
    expect(card('KC-S2.1.2')).toHaveTextContent('Title of KC-S2.1.2');
    expect(card('KC-S2.1.2')).toHaveAccessibleName('KC-S2.1.2, QA');
  });

  it('says late on the card and in the headline within a second', async () => {
    const server = await open(inQa('KC-S1.3.1', 33.8), inQa('KC-S1.3.2', 1), ...finished(5));
    const seen: boolean[][] = [];
    for (let i = 0; i < 16; i += 1) {
      await pass(SECOND);
      seen.push([
        bar('KC-S1.3.1')!.classList.contains('late'), parts('KC-S1.3.1')[2] === 'late, ~17 min',
        /· KC-S1\.3\.1 takes longer than usual$/.test(text('overview-second')!), /, KC-S1\.3\.1 takes longer than usual$/.test(text('overview-spoken')!),
      ]);
    }
    expect(seen.filter((row) => new Set(row).size !== 1)).toEqual([]);
    expect(seen.map(([late]) => late)).toEqual(seen.map((_, i) => i >= 9)); // 34 min and a moment, 12 s after the start
    expect(parts('KC-S1.3.1')[0]).toBe('100%');
    expect(bar('KC-S1.3.2')).not.toHaveClass('late');
    expect(card('KC-S1.3.1')).toHaveAccessibleName('KC-S1.3.1, QA, longer than usual, usual 17 min');

    const before = parseFloat(parts('KC-S1.3.2')[0]!);
    server.down = true;
    await pass(20 * SECOND);
    const last = parts('KC-S1.3.2');
    expect(parseFloat(last[0]!)).toBeLessThanOrEqual(before); // as it was when the harness was last there
    await pass(MINUTE);
    expect(text('overview-second')).toMatch(/KC-S1\.3\.1 took longer than usual$/);
    expect(bar('KC-S1.3.1')).toHaveClass('late');
    expect(parts('KC-S1.3.2')).toEqual(last); // no clock runs while the harness is away
  });

  it('is shorter on a narrow card, and only a line on a very small one', async () => {
    size = { width: 1070, height: 560 };
    await open(inQa('KC-S1.3.1', 17), inQa('KC-S1.3.2', 40), ...finished(5));
    expect([parts('KC-S1.3.1')[2], parts('KC-S1.3.2')[2]]).toEqual(['~17m', 'late']);
    size = { width: 700, height: 560 };
    document.body.replaceChildren();
    const back = runOf(KIT, [...WAY.slice(0, 5), ['test_writing', MINUTE]], { since: START - 2 * MINUTE, story: 'KC-S1.3.5' });
    await open(inQa('KC-S1.3.3', 40), back, ...finished(5));
    expect(card('KC-S1.3.5')).toHaveTextContent(/^S1\.3\.52m$/); // the bar needs the time, and the way back is in its name
    expect(card('KC-S1.3.5')).toHaveAccessibleName('KC-S1.3.5, Test writer, sent back by QA, usual 3 min');
    expect(parts('KC-S1.3.3')).toEqual(['100%', '50%', undefined]);
    expect(card('KC-S1.3.3')).toHaveTextContent(/^S1\.3\.340m$/);
    expect(card('KC-S1.3.3')).toHaveAccessibleName('KC-S1.3.3, QA, longer than usual, usual 17 min');
  });

  it('reads each finished run once, four at a time', async () => {
    const [work, runs, dak] = [inQa('KC-S1.3.1', 5), finished(25), finished(6, DAK)];
    const third = 'SeKondBrainAILabs/Kora_Hai';
    const waits = runOf(third, [['queued', 0]], { since: START });
    waits.frames = waits.frames.slice(0, 1);
    const server = serve(work, waits, ...runs, ...dak, ...finished(5, third)); // nothing is read for a story that only waits
    const { qa, rerender, props, unmount } = usual(server, [work, waits]);
    await pass(10);
    expect(server.asked).toEqual(ids(runs.slice(0, 4)));
    await pass(2 * SECOND);
    expect(server.asked).toEqual(ids(runs.slice(0, 20)));
    expect([server.most, qa(), qa(DAK)]).toEqual([4, 17, 0]);

    // Each poll of the list, and a story that comes and goes, ask for nothing again.
    for (const working of [[work], [], [work, dak[0]]]) rerender(props('ready', working)); // the last one is done
    await pass(5 * MINUTE);
    expect(server.asked).toHaveLength(20);
    const next = runOf(KIT, WAY, { ended: START });
    server.runs.splice(1, 0, next);
    rerender(props());
    await pass(SECOND);
    expect(server.asked.slice(20)).toEqual(ids([next]));
    expect(qa()).toBe(17);

    // A story of another repository begins while the runs of the first are here.
    const other = inQa('KC-S2.1.2', 1, DAK);
    rerender(props('ready', [work, other]));
    await pass(SECOND);
    expect(server.asked.slice(21)).toEqual(ids(dak));
    expect([qa(), qa(DAK)]).toEqual([17, 17]);

    unmount();
    expect(usual(server, [work, other]).qa()).toBe(0);
    await pass(SECOND);
    expect(server.asked).toHaveLength(27); // the Overview was closed and opened again
  });

  it('reads nothing while the harness is away or the window is hidden', async () => {
    const [work, runs] = [inQa('KC-S1.3.1', 5), finished(16)];
    const server = serve(work, ...runs);
    hidden = true;
    looks = 0;
    const { qa, rerender, props, unmount } = usual(server, [work]);
    await pass(MINUTE);
    expect(server.asked).toEqual([]);
    expect(looks).toBeLessThan(10); // it waits for the window, and does not try again and again
    await see(true);
    await pass(10);
    for (let i = 0; i < 3; i += 1) {
      await see(false);
      await pass(MINUTE);
      expect(server.asked).toEqual(ids(runs.slice(0, 4 + 4 * i))); // those that ran already
      if (i === 2) break;
      await see(true);
      await pass(10);
    }
    rerender(props('offline'));
    await see(true);
    await pass(MINUTE);
    expect([server.asked.length, qa()]).toEqual([12, 0]);
    rerender(props('ready'));
    await pass(SECOND);
    expect(server.asked).toEqual(ids(runs));
    expect(qa()).toBe(17);
    rerender(props('offline'));
    expect(qa()).toBe(17); // the last known times stay

    unmount();
    const more = finished(8);
    server.runs = more;
    const second = usual(server, [work]);
    await pass(10);
    second.unmount();
    await pass(MINUTE);
    expect(server.asked.slice(16)).toEqual(ids(more.slice(0, 4))); // and nothing after the Overview is closed
    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves out a run that cannot be read, after a second try', async () => {
    const errors = jest.spyOn(console, 'error');
    const [work, runs] = [inQa('KC-S1.3.1', 5), finished(10)];
    const server = serve(work, ...runs);
    const [refused, thrown, broken, empty, late] = ids(runs);
    server.odd = {
      [refused]: () => OFFLINE, [thrown]: () => { throw new Error('no answer'); },
      [broken]: () => ({ success: true, data: { frames: [{ event: 'feature_bus' }, null] } }), [empty]: () => ({ success: true }),
      [late]: () => OFFLINE,
    };
    const { qa, rerender, props } = usual(server, [work]);
    await pass(50);
    // A run ends while the first calls run, and the window is hidden and shown: no second try comes earlier for that.
    const next = runOf(KIT, WAY, { ended: START });
    server.runs.splice(1, 0, next);
    rerender(props());
    await pass(SECOND);
    expect([server.asked.length, qa()]).toEqual([11, 17]); // the other six are enough
    delete server.odd[late];
    const calls = (id: string) => server.asked.filter((asked) => asked === id).length;
    await pass(20 * SECOND);
    await see(false);
    await pass(2 * SECOND);
    await see(true);
    rerender(props('offline'));
    rerender(props());
    await pass(36 * SECOND);
    expect(calls(late)).toBe(1);
    await pass(2 * SECOND);
    expect(calls(late)).toBe(2);
    await see(true);
    await pass(10 * MINUTE);
    expect(ids(runs).map(calls)).toEqual([2, 2, 1, 2, 2, 1, 1, 1, 1, 1]); // the broken answer is here, and is not asked for again
    expect(qa()).toBe(17);
    expect(errors).not.toHaveBeenCalled();
  });

  it('changes the picture once when all times are in', async () => {
    const [work, runs] = [inQa('KC-S1.3.1', 5), finished(20)];
    const { draws, qa } = usual(serve(work, ...runs), [work]);
    const seen = new Set<number>();
    for (let i = 0; i < 10; i += 1) {
      await pass(100);
      seen.add(qa());
    }
    expect([draws.n, [...seen]]).toEqual([2, [0, 17]]);
    await see(true);
    await pass(2 * MINUTE);
    await see(true);
    await pass(SECOND);
    expect(draws.n).toBe(2); // nothing is new

    // In the page itself: the graph is not drawn for a run that is read, only for the usual times and its own clock.
    const drawn = jest.spyOn(places, 'flowLayout');
    await open(inQa('KC-S1.3.2', 5), ...finished(20));
    drawn.mockClear();
    for (let i = 0; i < 30; i += 1) await pass(SECOND);
    expect([5, 6, 7]).toContain(drawn.mock.calls.length); // every 5 s, as before
    expect(bar('KC-S1.3.2')).toBeInTheDocument();
  });

  it('shares one reading and keeps at most 5,000 events', async () => {
    const runs = Array.from({ length: 8 }, (_, i) => ({ ...runOf(KIT, WAY, { ended: START }), n: i }));
    for (const run of runs) {
      const one = run.frames[2];
      run.frames = Array.from({ length: 1000 }, (_, i): HarnessFrame => ({ ...one, event_id: `${run.entry.run_id}/${i}` }));
    }
    const server = serve(...runs);
    const use = (which: Served[]) => renderHook(() => useRunEvents(ids(which), true, (frames) => frames.length));
    const [first, second] = [use(runs.slice(0, 5)), use(runs.slice(0, 5))];
    await pass(SECOND);
    expect([server.asked.length, server.most]).toEqual([5, 4]);
    expect([...first.result.current.values()]).toEqual([1000, 1000, 1000, 1000, 1000]);
    expect(second.result.current).toEqual(first.result.current);
    use(runs.slice(0, 1)); // asked for again, so it is not the oldest any more
    use(runs.slice(5, 7));
    await pass(SECOND);
    expect(server.asked.slice(5)).toEqual(ids(runs.slice(5, 7)));
    expect(first.result.current.size).toBe(5); // who has made something of them keeps that
    use([runs[0], ...runs.slice(3, 7)]);
    await pass(SECOND);
    expect(server.asked).toHaveLength(7);
    use(runs.slice(1, 3));
    await pass(SECOND);
    expect(server.asked.slice(7)).toEqual(ids(runs.slice(1, 3)));
  });

  it('is readable in light and dark, and late in more than its colour', () => {
    const sheet = postcss.parse(readFileSync(join(process.cwd(), 'renderer/styles/overview.css'), 'utf8'));
    const rule = (selector: string) => {
      const found: Record<string, string> = {};
      sheet.walkRules((r: Rule) => { if (r.selectors.includes(selector)) r.walkDecls(({ prop, value }) => { found[prop] = value; }); });
      return found;
    };
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a: string, b: string) => {
      const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
      return (high + 0.05) / (low + 0.05);
    };
    expect(rule('.ov-second .late').color).toBe('var(--ov-amber-text)');
    expect(rule('.ov-usual.late em').color).toBe('var(--ov-amber-text)');
    expect(contrast(rule('.ov')['--ov-amber-text'], '#ffffff')).toBeGreaterThan(4.5);
    expect(contrast(rule('.dark .ov')['--ov-amber-text'], rule('.dark .ov')['--c-white'])).toBeGreaterThan(4.5);
    expect(rule('.ov-usual i i').background).toBe('var(--c-blue)');
    expect(rule('.ov-usual.late i i').background).toBe('var(--c-warning)');
    expect(rule('.ov-usual u').background).toBe('var(--ov-text)');
    expect(rule('.ov-usual > i').height).toBe('4px');
    expect(rule('.ov-usual > i:only-child')).toMatchObject({ position: 'absolute', bottom: '2px' }); // on a very small card: at its lower edge
    expect(rule('.ov-usual em')['font-size']).toBeUndefined(); // as large as the other texts of the card
  });
});
