/** The FeatureBus drawer of the Overview: every event of today, who is connected, and whether HAI is asked now (KC-S2.1.22). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { busCard, busEvents, haiCalls, haiText } from '../../../shared/harness-bus';
import { runsOfToday } from '../../../shared/harness-today';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import { atWork, done, question, run, serve, START, type Row } from '../fixtures/harness/panelRuns';
import { DAK, framesOf, MINUTE, runOf, WAY, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** `ms` later: the clock jumps, and then six seconds pass, so that everything is drawn once more. */
async function later(ms: number) {
  jest.setSystemTime(Date.now() + ms - 6 * SECOND);
  await pass(6 * SECOND);
}
let written = 0;
/** One more event of the run, of its first story or, for `run.`, of the run itself. */
function say(served: Served, type: string, payload: Record<string, unknown> = {}, at = Date.now(), story: unknown = served.reply.stories[0].story_id) {
  const [frame] = framesOf(served.entry.run_id, [[at, `kit.${type}`, type.startsWith('run.') ? null : (story as string), payload]]);
  written += 1;
  served.frames.push({ ...frame, event_id: `${served.entry.run_id}/more-${written}` });
  return served.frames[served.frames.length - 1];
}
/** The list names the last event of the run, as the harness does since KC-S1.3.212. */
function dated(served: Served): Served {
  const last = () => served.frames.map(({ timestamp }) => timestamp).filter((time) => typeof time === 'string' && time.startsWith('2')).sort().pop() ?? null;
  return { ...served, entry: Object.defineProperty({ ...served.entry }, 'last_event_at', { enumerable: true, get: last }) };
}
/** Open the tab on these runs, the oldest first, and then the drawer. */
async function open(runs: Served[], { shut = false, old = false } = {}) {
  const server = serve((old ? runs : runs.map(dated)).slice().reverse());
  const { harness } = (window as any).api;
  harness.events = jest.fn(harness.events);
  const page = render(<CodingView />);
  await pass(3 * SECOND);
  if (!shut) await press();
  return { server, ...page };
}
const button = () => screen.getByRole('button', { name: 'FeatureBus' });
const press = async (el: HTMLElement = button()) => {
  fireEvent.click(el);
  await pass(100);
};
const panel = () => screen.getByTestId('feature-bus');
const box = () => screen.getByTestId('bus-events');
const title = () => screen.getByTestId('bus-count').textContent;
const hai = () => screen.getByTestId('bus-hai').textContent!.trim();
const cards = () => [...box().querySelectorAll('li')];
const types = () => cards().map((el) => el.querySelector('b')!.textContent!.replace(/^kit\.(story\.)?/, ''));
const scroll = (top: number) => {
  box().scrollTop = top;
  fireEvent.scroll(box());
};
/** The runs whose events were asked for. */
const asked = () => (window as any).api.harness.events.mock.calls.map(([id]: string[]) => id) as string[];
/** Those that were asked for by the drawer or for the usual times: the Overview names a cursor, be it null. */
const extra = () => (window as any).api.harness.events.mock.calls.filter((args: unknown[]) => args.length === 1).map(([id]: string[]) => id) as string[];
/** In steps, so that the page is drawn between the answers. */
const steps = async (seconds: number) => { for (let i = 0; i < 2 * seconds; i += 1) await pass(SECOND / 2); };
/** Ten finished runs of yesterday: the Overview follows them, and no older finished run. */
const newer = () => Array.from({ length: 10 }, (_, i) => done(`KC-S8.1.${i}`, 24 * 60 - i));
/** A run of the day before that was cancelled, so nothing else in the app reads it. It has three events of that day. */
const older = (id: string, ...rows: Row[]) =>
  run(id, [[2405, 'story.story_started'], [2404, 'phase.start', { phase: 'CODE' }], [2400, 'phase.end', { phase: 'CODE' }], ...rows], { status: 'cancelled', state: 'cancelled' });
const sheet = (...names: string[]) => postcss.parse(names.map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n'));
/** What panels.css says of this selector, in the query `around` or outside of any. */
function rule(selector: string, around = ''): Record<string, string> {
  const found: Record<string, string> = {};
  sheet('panels').walkRules((one) => {
    const at = one.parent as AtRule;
    if (one.selectors.includes(selector) && (at.type === 'atrule' ? `@${at.name} ${at.params}` : '') === around) one.walkDecls(({ prop, value }) => { found[prop] = value; });
  });
  return found;
}
/** The events of one run of the story KC-S7.1, one a second. */
const made = (...rows: [type: string, payload?: Record<string, unknown>, story?: string | null][]) =>
  busEvents('r1', framesOf('r1', rows.map(([type, payload, story = 'KC-S7.1'], i) => [START + i * SECOND, `kit.${type}`, story, payload])));
const at = (time: number) => new Date(time).toTimeString().slice(0, 5);

/** 23 December up to 13:09:12: for each run with an event on that day the days since its start, its events before the day, those of the day, and the time of its last one. */
const REAL = [
  [47, 245, 7, '11:51:47'], [46, 237, 7, '11:51:46'], [46, 237, 7, '11:51:47'], [46, 237, 7, '11:51:46'], [39, 211, 7, '11:51:45'], [35, 174, 7, '11:51:45'],
  [35, 174, 7, '11:51:44'], [35, 174, 7, '11:51:43'], [34, 160, 7, '11:51:43'], [1, 247, 35, '01:38:45'], [0, 0, 52, '00:31:16'], [0, 0, 40, '02:23:48'],
  [0, 0, 40, '02:59:39'], [0, 0, 58, '05:27:37'], [0, 0, 52, '06:18:37'], [0, 0, 51, '07:18:54'], [0, 0, 53, '07:59:30'], [0, 0, 56, '08:44:24'],
  [0, 0, 53, '09:55:32'], [0, 0, 55, '10:56:12'], [0, 0, 59, '11:41:46'], [0, 0, 32, '12:34:23'], [0, 0, 5, '13:08:06'],
] as const;

describe('FeatureBus drawer of the Overview (KC-S2.1.22)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(760);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
  });

  it('counts the events of the real 23 December by both rules', () => {
    const now = new Date(2026, 11, 23, 13, 9, 12).getTime();
    const midnight = new Date(2026, 11, 23).getTime();
    const runs = REAL.map(([days, before, today, last], i) => {
      const end = new Date(`2026-12-23T${last}`).getTime();
      const times = [...Array(before).fill(midnight - 1), ...Array(today - 1).fill(midnight), end];
      const entry = { run_id: `r${i}`, status: days > 9 ? 'cancelled' : 'done', created_at: new Date(midnight - days * DAY).toISOString(), stories: {} };
      return { entry, times, last_event_at: new Date(end).toISOString() };
    });
    const count = (list: HarnessRunSummary[]) => {
      const { runs: mine, partial } = runsOfToday(list, now);
      const events = mine.flatMap(({ run_id }) => busEvents(run_id, framesOf(run_id, runs.find(({ entry }) => entry.run_id === run_id)!.times.map((time) => [time, 'kit.x', null]))));
      return [mine.length, events.filter((event) => event.at >= midnight).length, partial];
    };
    expect(count(runs.map(({ entry, last_event_at }) => ({ ...entry, last_event_at })))).toEqual([23, 704, false]);
    expect(count(runs.map(({ entry }) => entry))).toEqual([14, 641, true]);
    const one = (last_event_at: unknown, status = 'done', days = 30) =>
      runsOfToday([{ run_id: 'a', status, created_at: new Date(midnight - days * DAY).toISOString(), stories: {}, last_event_at } as HarnessRunSummary], now);
    const yesterday = new Date(2026, 11, 22, 23, 59, 59).toISOString();
    expect([one(yesterday, 'running', 1), one(new Date(midnight).toISOString())].map(({ runs: mine }) => mine.length)).toEqual([0, 1]);
    // Without the field an old run counts only while it is not finished. Null says that the run has no event, and any other word says nothing.
    expect([one(undefined), one(undefined, 'awaiting_approval'), one(undefined, 'done', 7), one(undefined, 'done', 8), one(null, 'running'), one('soon'), one({}, 'paused')].map((r) => [r.runs.length, r.partial]))
      .toEqual([[0, true], [1, true], [1, true], [0, true], [0, false], [0, true], [1, true]]);
  });

  it('says who is really connected', async () => {
    const { server } = await open([atWork('KC-S9.2.1', 'CODE', 5)]);
    const ends = () => [...panel().querySelectorAll('.ov-ends > div')].map((el) => [el.className, el.textContent]);
    const rest = [['', 'Harness to HAI direct calls, not over a bus'], ['', 'HAI to KIT HAI sends no events to KIT yet']];
    expect(ends()).toEqual([['ok', 'Harness to KIT KIT fetches the events'], ...rest]);
    expect(panel().textContent).not.toMatch(/redis|over the bus|live bus/i);
    server.down = true;
    await pass(20 * SECOND);
    expect(ends()).toEqual([['', 'Harness to KIT no answer'], ...rest]);
    cleanup();
    serve([]);
    (window as any).api.harness.listRuns = () => new Promise(() => undefined);
    render(<CodingView />);
    await press();
    expect(ends()).toEqual([['', 'Harness to KIT no answer yet'], ...rest]);
  });

  it('has one true sentence about HAI', async () => {
    const text = (rows: Parameters<typeof made>, now: number | null = START + 20 * SECOND, since: number | null = START, behind: string[] = []) => haiText(haiCalls(made(...rows)), now, at, since, new Set(behind)).join(' ').trim();
    const [start, answer] = [['hai.search_started', { call: 1 }], ['story.reuse_check', { call: 1, candidates: [] }]] as Parameters<typeof made>;
    const idle = 'No call to HAI is running.';
    expect(text([start])).toBe('HAI is asked now by KC-S7.1, for 20 s.');
    expect(text([start, ['hai.search_started', {}, 'KC-S7.2'], ['hai.search_started', {}, 'KC-S7.3']])).toBe('HAI is asked now by KC-S7.1 and 2 more stories, for 20 s.');
    expect(text([start, answer])).toBe(`${idle} The last answer came 19 s ago, for KC-S7.1.`);
    // An answer from before midnight is not said to be the last one, and with events missing nothing is said of all.
    expect(text([start, answer], undefined, START + 5 * SECOND)).toBe(`${idle} The last known answer came 19 s ago, for KC-S7.1.`);
    expect(text([start, answer], undefined, null)).toBe('No call to HAI is known. The last known answer came 19 s ago, for KC-S7.1.');
    expect(text([start, ['story.reuse_check_failed', { call: 1, error: 'x' }]])).toBe(`${idle} The last call got no answer 19 s ago, for KC-S7.1.`);
    // The next move or try of its story and the end of its run close a call, and those of another story do not.
    const [none, still] = [`${idle} No answer of HAI came today.`, 'HAI is asked now by KC-S7.1, for 20 s.'];
    expect([['phase.end'], ['story.story_requeued'], ['run.terminal', {}, null], ['run.run_cancelled', {}, null], ['phase.end', {}, 'KC-S7.2'], ['story.commit']].map((row) => text([start, row as typeof start])))
      .toEqual([none, none, none, none, still, still]);
    expect(text([start, ['run.run_recovered', {}, null]])).toBe('Not known now. The harness stopped while KC-S7.1 asked HAI, and asks again when the story goes on.');
    // A harness that records no start: it is never said that a call runs, nor that none does.
    expect(text([['story.reuse_check', { candidates: [] }]])).toBe('The harness does not record the start of a call. The last answer came 20 s ago, for KC-S7.1.');
    expect([text([]), text([], undefined, null)]).toEqual(['No answer of HAI came today.', 'No answer of HAI is known.']);
    expect([text([start], null), text([start, answer], null), text([], null)]).toEqual([
      'Not known now. When last seen, KC-S7.1 had asked HAI and had no answer yet.', 'Not known now. The last known answer came at 15:00, for KC-S7.1.', 'Not known now. No answer of HAI is known.',
    ]);
    // Of this run later events can be missing, and then the call can be over.
    expect([text([start], undefined, null, ['r1']), text([start], undefined, null, ['r2'])]).toEqual(['Not known now. When last seen, KC-S7.1 had asked HAI and had no answer yet.', still]);
    // On the page it counts.
    const going = atWork('KC-S9.3.1', 'REFINE', 5);
    await open([going]);
    expect(hai()).toBe('No answer of HAI came today.');
    say(going, 'hai.search_started', { call: 1 });
    await pass(5 * SECOND);
    expect(hai()).toBe('HAI is asked now by KC-S9.3.1, for 5 s.');
    for (const seconds of [6, 7, 8]) {
      await pass(SECOND);
      expect(hai()).toBe(`HAI is asked now by KC-S9.3.1, for ${seconds} s.`);
    }
    say(going, 'story.reuse_check', { call: 1, seconds: 8, candidates: [] });
    await pass(4 * SECOND);
    expect(hai()).toBe('No call to HAI is running. The last answer came 4 s ago, for KC-S9.3.1.');
  });

  it('opens over the column and gives the focus back when it is closed', async () => {
    await open([...newer(), question('KC-S9.4.2', 30), atWork('KC-S9.4.1', 'CODE', 5)], { shut: true });
    const page = screen.getByTestId('coding-overview');
    expect([button().getAttribute('aria-pressed'), screen.queryByTestId('feature-bus'), page.matches('.beside')]).toEqual(['false', null, false]);
    for (const close of [() => press(within(panel()).getByRole('button', { name: 'Close' })), () => press(), async () => { fireEvent.keyDown(box(), { key: 'Escape' }); }]) {
      await press();
      expect(panel()).toHaveFocus();
      expect([button().getAttribute('aria-pressed'), page.matches('.beside'), page.contains(panel())]).toEqual(['true', true, true]);
      fireEvent.keyDown(box(), { key: 'a' });
      expect(panel()).toBeVisible();
      await close();
      expect(screen.queryByTestId('feature-bus')).toBeNull();
      expect(button()).toHaveFocus();
      expect(button()).toHaveAttribute('aria-pressed', 'false');
    }
    // The details and the story view close it for good, also from the column, which can be clicked beside it in a narrow window.
    await press();
    await press(screen.getByTestId('flow-card-KC-S9.4.1'));
    expect(screen.queryByTestId('feature-bus')).toBeNull();
    await press();
    await press(screen.getByText('Open the story view'));
    expect(screen.queryByRole('button', { name: 'FeatureBus' })).toBeNull();
    await press(screen.getByRole('button', { name: '← Overview' }));
    expect(screen.queryByTestId('feature-bus')).toBeNull();
    await press();
    await press(within(screen.getByTestId('needs-you')).getByRole('button'));
    await press(screen.getByRole('button', { name: '← Overview' }));
    expect([screen.queryByTestId('feature-bus'), button().getAttribute('aria-pressed')]).toEqual([null, 'false']);
  });

  it('mixes the events of all runs with the newest first', async () => {
    const first = run('KC-S9.5.1', [[9, 'run.run_submitted', { stories: ['KC-S9.5.1'] }], [4, 'story.commit', { role: 'coder', files: ['a.ts'] }], [4, 'story.scope_settled']]);
    first.frames[1].data.source_agent_id = 'kit.coder';
    const second = run('KC-S9.5.2', [[6, 'story.kemory_recalled', { ids: ['m1'] }], [4, 'story.blackboard_note', { memory_id: 'm2' }], [3, 'story.blackboard_note', { memory_id: null }], [2, 'story.kemory_recall_failed', { error: 'gone' }]]);
    const { server } = await open([first, second]);
    const read = () => cards().map((el) => [...el.querySelectorAll('p')].slice(0, 2).map((p) => p.textContent).join('|'));
    const all = [
      'kit.story.kemory_recall_failedfailed14:58:00|kit.harness →to KemoryKC-S9.5.2', 'kit.story.blackboard_note14:57:00|kit.harnessKC-S9.5.2',
      // Of the same moment: the younger run stands above, and each run in its own order.
      'kit.story.blackboard_note14:56:00|kit.harness →to KemoryKC-S9.5.2', 'kit.story.scope_settled14:56:00|kit.harnessKC-S9.5.1', 'kit.story.commit14:56:00|kit.coderKC-S9.5.1',
      'kit.story.kemory_recalled14:54:00|Kemory →to kit.harnessKC-S9.5.2', `kit.run.run_submitted14:51:00|kit.harnesswhole run …${first.entry.run_id.slice(-6)}`,
    ];
    expect(read()).toEqual(all);
    const sides = (type: string) => { const { from, to } = busCard(made([type])[0]); return [from, to]; };
    expect(['story.reuse_check', 'hai.search_started', 'story.reuse_check_failed'].map(sides)).toEqual([['Kora HAI', 'kit.harness'], ['kit.harness', 'Kora HAI'], ['kit.harness', 'Kora HAI']]);
    expect(cards()[4].querySelector('dl')!.textContent).toBe('role coderfiles a.ts');
    expect([cards()[4].querySelector('small')!.title, cards()[4].querySelector('time')!.title]).toEqual([`Run ${first.entry.run_id}`, '23 Dec']);
    // The order stays when the answers come in another one, and when a run comes in front of the others in the list.
    say(second, 'story.a', {}, START + SECOND);
    await pass(2 * SECOND);
    say(first, 'story.b', {}, START + SECOND);
    server.runs.unshift(dated(run('KC-S9.5.3', [[4, 'story.c']])));
    await pass(9 * SECOND);
    expect(types()).toEqual(['a', 'b', 'kemory_recall_failed', 'blackboard_note', 'c', 'blackboard_note', 'scope_settled', 'commit', 'kemory_recalled', 'run.run_submitted']);
  });

  it('asks only for what the app does not hold, and once', async () => {
    const [old, late, ended] = [older('KC-S9.6.1'), older('KC-S9.6.2', [9, 'run.run_cancelled']), done('KC-S9.6.3', 60)];
    await open([old, late, ...newer(), ended, atWork('KC-S9.6.4', 'CODE', 5)], { shut: true });
    await later(5 * MINUTE);
    const before = extra().length;
    expect(asked()).not.toContain(late.entry.run_id);
    await press();
    expect(extra().slice(before)).toEqual([late.entry.run_id]);
    expect(title()).toBe('8 events today');
    // A later event of a run that the Overview reads again itself, also when that takes a while.
    const { events } = (window as any).api.harness;
    const real = events.getMockImplementation();
    events.mockImplementation(async (...args: unknown[]) => { await new Promise((go) => { setTimeout(go, 900); }); return real(...args); });
    say(ended, 'story.kemory_written');
    await steps(9);
    events.mockImplementation(real);
    await press();
    await press();
    expect(title()).toBe('9 events today');
    expect(extra().slice(before)).toEqual([late.entry.run_id]);
    // One of the other run: it is read again, once.
    say(late, 'story.kemory_written');
    await pass(2 * MINUTE);
    expect(title()).toBe('10 events today');
    expect(extra().slice(before)).toEqual([late.entry.run_id, late.entry.run_id]);
    // A run that the drawer reads at its start is read again after its end, as the usual times need all its events. The fifth stay gives the first usual time.
    cleanup();
    const now = Date.now();
    const four = [1, 2, 3, 4].map((hours) => runOf(DAK, WAY, { ended: now - hours * HOUR }));
    const young = runOf(DAK, WAY, { ended: now });
    const { entry, reply, frames } = young;
    Object.assign(young, { entry: { ...entry, status: 'running' }, reply: { ...reply, status: 'running' }, frames: frames.slice(0, 2) });
    const { server } = await open([...four, runOf(DAK, WAY.slice(0, 5), { since: now - 5 * MINUTE, story: 'KC-S9.6.5' })]);
    const answer = (window as any).api.harness.events.getMockImplementation();
    (window as any).api.harness.events.mockImplementation(async (...args: unknown[]) => { await new Promise((go) => { setTimeout(go, 900); }); return answer(...args); });
    const reads = () => extra().filter((id) => id === entry.run_id).length;
    const usual = () => screen.getByTestId('flow-card-KC-S9.6.5').title.includes('usual 17 min');
    server.runs.unshift(young);
    await steps(9);
    expect([reads(), usual()]).toEqual([1, false]);
    Object.assign(young, { entry, reply, frames });
    await steps(9);
    expect([reads(), usual()]).toEqual([2, true]);
  });

  it('says that it reads, and which runs cannot be read', async () => {
    const [good, bad, mute] = [older('KC-S9.7.1', [9, 'run.run_cancelled']), older('KC-S9.7.2', [8, 'run.run_cancelled']), atWork('KC-S9.7.3', 'CODE', 2)];
    // Before the first answer.
    serve([]);
    (window as any).api.harness.listRuns = () => new Promise(() => undefined);
    render(<CodingView />);
    await press();
    expect([title(), hai(), box().textContent]).toEqual(['Reading the events of today…', 'No answer of HAI is known.', 'Not read yet.']);
    cleanup();
    // All is read, and there is none.
    const { unmount } = await open(newer());
    expect([title(), box().textContent]).toEqual(['0 events today', 'No event here.']);
    unmount();
    const { server } = await open([good, bad, ...newer(), atWork('KC-S9.7.4', 'CODE', 5)], { shut: true });
    const api = (window as any).api.harness;
    const real = api.events.getMockImplementation();
    let answer: (value: unknown) => void = () => undefined;
    let broken: unknown = { success: true, data: { frames: {} } };
    api.events.mockImplementation((id: string, ...rest: unknown[]) => (id !== bad.entry.run_id || !broken ? real(id, ...rest) : new Promise((done) => { answer = done; })));
    await press();
    await pass(2 * SECOND);
    // What is here is shown, and no number.
    expect([title(), hai()]).toEqual(['Reading the events of today…', 'No answer of HAI is known.']);
    expect(types()).toEqual(['phase.start', 'story_started']);
    await act(async () => answer(broken));
    expect([title(), hai()]).toEqual(['At least 3 events today. 1 run cannot be read in full.', 'No answer of HAI is known.']);
    expect(types()).toEqual(['phase.start', 'story_started', 'run.run_cancelled']);
    broken = null;
    await pass(61 * SECOND);
    expect([title(), cards().length]).toEqual(['4 events today', 4]);
    // A run at work whose events cannot be read.
    api.events.mockImplementation((id: string, ...rest: unknown[]) => (id !== mute.entry.run_id ? real(id, ...rest) : Promise.resolve({ success: true, data: null })));
    server.runs.unshift(dated(mute));
    for (let i = 0; i < 3; i += 1) {
      await steps(6);
      say(mute, 'story.session');
    }
    expect([title(), cards().length]).toEqual(['At least 4 events today. 1 run cannot be read in full.', 4]);
    expect(extra().filter((id) => id === mute.entry.run_id)).toHaveLength(1);
  });

  it('says when the events of a run at work stop coming', async () => {
    const going = atWork('KC-S9.26.1', 'REFINE', 9, [2, 'hai.search_started', { call: 1 }]);
    // The clock of the harness is ahead, so the time on screen stands still.
    const { server } = await open([going, atWork('KC-S9.26.2', 'CODE', 9, [-10, 'story.commit'])]);
    const all = () => [title(), hai()];
    const wait = async (turns: number) => { for (let i = 0; i < turns; i += 1) await pass(2 * SECOND); };
    expect(all()).toEqual(['6 events today', 'HAI is asked now by KC-S9.26.1, for 2 min.']);
    const api = (window as any).api.harness;
    const real = api.events.getMockImplementation();
    const stop = () => api.events.mockImplementation((id: string, ...rest: unknown[]) => (id === going.entry.run_id ? Promise.resolve({ success: false }) : real(id, ...rest)));
    stop();
    say(going, 'story.reuse_check', { call: 1, candidates: [] });
    // The usual delay of some seconds is not said.
    await wait(6);
    expect(all()).toEqual(['6 events today', 'HAI is asked now by KC-S9.26.1, for 2.2 min.']);
    await wait(7);
    const seen = 'Not known now. When last seen, KC-S9.26.1 had asked HAI and had no answer yet.';
    const late = ['At least 6 events today. 1 run cannot be read in full.', seen];
    expect(all()).toEqual(late);
    // Opened again there is no number until that is known.
    await press();
    await press();
    expect(all()).toEqual(['Reading the events of today…', seen]);
    await wait(10);
    expect(all()).toEqual(late);
    server.down = true;
    await wait(10);
    expect(all()).toEqual(['At least 6 events today until 15:10. 1 run cannot be read in full.', seen]);
    server.down = false;
    await wait(3);
    expect(all()).toEqual(['Reading the events of today…', seen]);
    // It can be read again, and once all is here the usual delay takes no number away.
    api.events.mockImplementation(real);
    await wait(10);
    expect(all()).toEqual(['7 events today', expect.stringMatching(/^No call to HAI is running\. The last answer came .* ago, for KC-S9\.26\.1\.$/)]);
    stop();
    say(going, 'story.session');
    await wait(3);
    expect(title()).toBe('7 events today');
    // Two at the same time, one of them finished: both are said.
    cleanup();
    const two = [atWork('KC-S9.26.3', 'CODE', 9), done('KC-S9.26.4', 30)];
    await open(two);
    const whole = title();
    expect(whole).toMatch(/^\d+ events today$/);
    (window as any).api.harness.events.mockImplementation(() => Promise.resolve({ success: false }));
    two.forEach((served) => say(served, 'story.session'));
    await wait(14);
    expect(title()).toBe(`At least ${whole}. 2 runs cannot be read in full.`);
  });

  it('says at least with a harness that names no last event', async () => {
    const [week, old, held] = [older('KC-S9.8.1', [9, 'story.kemory_written']), done('KC-S9.8.2', 9 * 24 * 60, [7, 'run.run_cancelled']), run('KC-S9.8.3', [[20 * 24 * 60, 'run.run_proposed'], [6, 'run.run_recovered']], { status: 'awaiting_approval' })];
    const empty = older('KC-S9.8.4');
    empty.frames = [];
    // A run without an event is read like the others.
    await open([held, old, week, empty, ...newer()], { old: true });
    expect(title()).toBe('At least 2 events today, in the runs of the last 7 days');
    expect(types()).toEqual(['run.run_recovered', 'kemory_written']);
    expect(asked()).not.toContain(old.entry.run_id);
    expect(hai()).toBe('No answer of HAI is known.');
    // It is over now, and it stays counted.
    held.entry.status = held.reply.status = 'cancelled';
    say(held, 'run.run_cancelled');
    await pass(3 * MINUTE);
    expect(title()).toBe('At least 3 events today, in the runs of the last 7 days');
  });

  it('keeps the events of a run that the Overview leaves', async () => {
    const mine = done('KC-S9.9.1', 24 * 60, [9, 'story.kemory_written']);
    const { server } = await open([mine, ...newer().slice(1)]);
    expect(title()).toBe('1 event today');
    const before = asked().filter((id) => id === mine.entry.run_id).length;
    for (let i = 0; i < 2; i += 1) server.runs.unshift(dated(done(`KC-S9.9.${i + 2}`, 2, [1, 'story.kemory_written'])));
    await pass(20 * SECOND);
    expect(types().filter((type) => type === 'kemory_written')).toHaveLength(3);
    expect(title()).toBe('13 events today');
    expect(asked().filter((id) => id === mine.entry.run_id)).toHaveLength(before);
  });

  it('goes with local midnight and with the clock of the harness', async () => {
    jest.setSystemTime(new Date(2026, 11, 23, 23, 59, 30));
    const going = atWork('KC-S9.10.1', 'CODE', 9);
    const { unmount } = await open([going]);
    say(going, 'story.commit', {}, new Date(2026, 11, 23, 23, 59, 59).getTime());
    await pass(20 * SECOND);
    expect(title()).toBe('3 events today');
    // Also when no event comes.
    await pass(12 * SECOND);
    expect(title()).toBe('0 events today');
    say(going, 'story.session', {}, new Date(2026, 11, 24).getTime());
    await pass(8 * SECOND);
    expect([title(), types()]).toEqual(['1 event today', ['session']]);
    unmount();
    // Ahead: an event of the harness is of today, and no time is below zero. Behind: it is as long ago as the harness says.
    jest.setSystemTime(START);
    for (const [minutes, said] of [[-10, '0 s'], [10, '10 min']] as const) {
      const other = atWork('KC-S9.10.2', 'REFINE', 30, [minutes, 'hai.search_started', { call: 1 }]);
      const page = await open([other]);
      expect([title(), hai()]).toEqual(['3 events today', `HAI is asked now by KC-S9.10.2, for ${said}.`]);
      page.unmount();
      jest.setSystemTime(START);
    }
  });

  it('works beside the open terminal', async () => {
    await open([atWork('KC-S9.13.1', 'CODE', 9), atWork('KC-S9.13.2', 'CODE', 3)], { shut: true });
    await press(screen.getByRole('button', { name: 'Terminal' }));
    await press();
    const chosen = () => within(screen.getByTestId('terminal')).getAllByRole('button', { pressed: true })[0].textContent;
    expect([chosen(), title()]).toEqual([expect.stringMatching(/^KC-S9\.13\.1/), '4 events today']);
    // The terminal's own button for a story leaves it open.
    await press(within(screen.getByTestId('terminal')).getByRole('button', { name: /^KC-S9\.13\.2/ }));
    expect([chosen(), title()]).toEqual([expect.stringMatching(/^KC-S9\.13\.2/), '4 events today']);
    // Escape closes only the drawer, also when the focus is in the terminal, and no one else hears of it.
    const heard = jest.fn();
    window.addEventListener('keydown', heard);
    fireEvent.keyDown(screen.getByTestId('terminal-log'), { key: 'Escape' });
    expect([screen.queryByTestId('feature-bus'), heard.mock.calls.length]).toEqual([null, 0]);
    fireEvent.keyDown(screen.getByTestId('terminal-log'), { key: 'Escape' });
    window.removeEventListener('keydown', heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(chosen()).toMatch(/^KC-S9\.13\.2/);
  });

  it('does not move while the user has scrolled down', async () => {
    const late = older('KC-S9.14.1', [30, 'run.run_cancelled']);
    const going = atWork('KC-S9.14.2', 'CODE', 9);
    const { server } = await open([...newer(), going]);
    const go = () => within(panel()).queryByRole('button', { name: /newest/ });
    scroll(20);
    say(going, 'story.commit');
    await pass(3 * SECOND);
    expect([types()[0], go(), box().scrollTop]).toEqual(['commit', null, 20]);
    scroll(300);
    const before = box().innerHTML;
    say(going, 'story.session');
    say(going, 'story.commit');
    // An older event that comes later is not new, and it moves nothing either.
    server.runs.push(dated(late));
    await pass(9 * SECOND);
    fireEvent.scroll(box());
    expect([box().innerHTML === before, box().scrollTop, go()!.textContent]).toEqual([true, 300, 'Go to the newest, 2 new']);
    expect(title()).toBe('6 events today');
    await press(go()!);
    expect([types().slice(0, 2), box().scrollTop, go()]).toEqual([['commit', 'session'], 0, null]);
    expect(box()).toHaveFocus();
    // The button takes no room: 6 px, its own 28 px and -34 px. The sentence about HAI has two lines, also when it is shorter.
    expect(rule('.ov-bus > .kb-btn-sm')).toEqual({ 'z-index': '1', flex: 'none', margin: '6px auto -34px' });
    expect(sheet('globals').toString()).toMatch(/\.kb-btn-sm \{[^}]*\bheight: 28px;/);
    expect(rule('.ov-hai')['min-height']).toBe('49px');
    // Back at the top it follows again.
    scroll(300);
    expect(go()!.textContent).toBe('Go to the newest');
    scroll(0);
    expect(go()).toBeNull();
  });

  it('draws the 70 newest cards', async () => {
    await open([atWork('KC-S9.15.1', 'CODE', 200, ...Array.from({ length: 80 }, (_, i): Row => [100 - i, 'story.commit', { files: [`${i}`] }]))]);
    expect(cards()).toHaveLength(70);
    expect([cards()[0], cards()[69]].map((el) => el.querySelector('dd')!.textContent)).toEqual(['79', '10']);
    expect(box().lastElementChild!.textContent).toBe('12 older events not shown');
    expect(title()).toBe('82 events today');
  });

  it('shows every payload in words', async () => {
    const payload = { a: 1, b_c: true, d: null, e: [], f: { x: { y: [1, 2] }, z: '' }, g: ['1', '2', '3', '4', '5', '6', '7'], h: [{ tool: 'bash', n: 2 }, { tool: 'read', n: 1 }], i: Array(5).fill('long '.repeat(40)) };
    await open([atWork('KC-S9.17.1', 'CODE', 9, [5, 'story.session', payload])]);
    const values = () => [...cards()[0].querySelectorAll('dl > div')].map((el) => el.textContent);
    const five = ['a 1', 'b c true', 'd none', 'e none', 'f x: (y: (1, 2)), z: none'];
    expect(values()).toEqual(five);
    const more = within(cards()[0]).getByRole('button', { name: '3 more' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(values().slice(0, 7)).toEqual([...five, 'g 1, 2, 3, 4, 5 and 2 more', 'h tool: bash, n: 2; tool: read, n: 1']);
    expect([values()[7].length, values()[7].endsWith('…')]).toEqual([302, true]);
    fireEvent.click(within(cards()[0]).getByRole('button', { name: 'less' }));
    expect(values()).toEqual(five);
    // A failed event says so in a word too.
    const failed = (type: string, p: Record<string, unknown> = {}) => busCard(made([type, p])[0]).failed;
    expect([failed('story.reuse_check_failed'), failed('story.story_crashed'), failed('story.plan_rejected'), failed('phase.end', { next_state: 'failed' }), failed('run.terminal', { status: 'failed' }),
      failed('story.role_session_ended', { ok: false }), failed('story.qa_functional', { failed: ['AC1'] }), failed('story.engine_retry', { error: 'x' }), failed('story.workspace_setup', { exit_code: 1 })]).toEqual(Array(9).fill(true));
    expect([failed('story.qa_functional', { failed: [] }), failed('phase.end', { next_state: 'coding' }), failed('story.tsc_baseline', { exit_code: 2 }), failed('story.session', { error: '' })]).toEqual(Array(4).fill(false));
  });

  it('gives an event in a broken shape a card in plain words', async () => {
    const going = atWork('KC-S9.18.1', 'CODE', 9);
    // The Overview itself leaves out a run with an event without data or with a type that is no word. The drawer does not.
    const out = atWork('KC-S9.18.2', 'CODE', 9);
    const late = atWork('KC-S9.18.3', 'CODE', 9);
    const odd = [undefined, null, '', 0, 7, 'word', [], [null, [{}]], {}, { a: { b: null } }, { toString: 1 }, { list: [{ toString: 1 }] }, true];
    const frame = (of = going) => say(of, 'story.reuse_check', { call: 1, seconds: 3, candidates: [{ name: 'a', confidence: 1, artifact_type: 'skill' }] }) as any;
    for (const value of odd) {
      for (const key of ['payload', 'source_agent_id', 'correlation_id']) frame().data[key] = value;
      frame(out).data.event_type = value;
      frame(out).data = value;
      for (const key of ['candidates', 'seconds', 'story_id', 'call']) frame().data.payload[key] = value;
      for (const key of ['name', 'confidence', 'artifact_type', 'reusable']) frame().data.payload.candidates[0][key] = value;
      const timeless = frame(late);
      timeless.timestamp = timeless.data.timestamp = value;
      frame().data.event_type = 'kit.story.never_seen';
    }
    const calls = jest.spyOn(console, 'error');
    await open([going, out, late]);
    for (const el of cards()) fireEvent.click(el.querySelector('button') ?? el);
    const words = () => [...panel().querySelectorAll('*')].flatMap((el) => [...el.attributes].map(({ value }) => value).concat(el.textContent!)).join('\n');
    expect(words()).not.toMatch(/undefined|NaN|\[object|\bnull\b/);
    // Drawn 70 at a time; so each one is read here too.
    expect([['word'], {}].map((payload) => busCard({ ...busEvents('r', going.frames)[0], frame: { data: { payload } } } as any).values)).toEqual([[['payload', 'word']], []]);
    const every = busEvents('r', [...going.frames, ...out.frames, ...late.frames]).map((event) => JSON.stringify(busCard(event)));
    expect(every.join('')).not.toMatch(/undefined|NaN|\[object/);
    expect(every.some((card) => card.includes('an event without a name')) && every.some((card) => card.includes('an unnamed sender')) && every.some((card) => card.includes('a story without a name'))).toBe(true);
    expect(title()).toMatch(/^\d+ events today$/);
    expect(hai()).toMatch(/^(No call|The harness does not record)/);
    // The time of the frame and the story of the payload stand in for missing ones.
    expect(busEvents('r', [{ ...going.frames[0], data: { event_type: 'kit.x', payload: { story_id: 'KC-1' } } } as any])[0]).toMatchObject({ at: Date.parse(going.frames[0].timestamp), story: 'KC-1' });
    // An event without a time that makes sense belongs to no day.
    expect(busEvents('r', late.frames).map(({ key }) => key)).toEqual(['r 0', 'r 1']);
    // What no one can make a text of is said.
    let deep: unknown = 1;
    for (let i = 0; i < 9999; i += 1) deep = [deep];
    expect([[{ toString: 1 }], deep].map((x) => busCard(made(['story.session', { x }])[0]).values)).toEqual(Array(2).fill([['payload', 'not readable']]));
    expect(calls).not.toHaveBeenCalled();
  });

  it('stays when a run has no id to ask for', async () => {
    const spoil = (served: Served, part: 'entry' | 'reply', change: object) => { Object.assign(served[part], change); return served; };
    const good = () => atWork('KC-S9.25.1', 'CODE', 9);
    const calls = jest.spyOn(console, 'error');
    // In the list: such a run counts as one that cannot be read. One whose last event has no time is read.
    const timeless = spoil(older('KC-S9.25.2', [5, 'run.run_cancelled']), 'entry', { last_event_at: { toString: 1 } });
    const nameless = [undefined, null, '', 7, {}, [], 'two words'].map((run_id) => spoil(older('KC-S9.25.3'), 'entry', { run_id }));
    const { unmount } = await open([...nameless, timeless, ...newer(), good()], { old: true });
    expect(title()).toBe('At least 3 events today, in the runs of the last 7 days. 7 runs cannot be read in full.');
    expect(types()).toEqual(['run.run_cancelled', 'phase.start', 'story_started']);
    unmount();
    // In the reply of a run at work: the Overview cannot follow it, so the drawer reads it itself, once, and says it when more has come.
    const lost = [undefined, null, 7, {}, []].map((run_id) => spoil(atWork('KC-S9.25.4', 'CODE', 5), 'reply', { run_id }));
    const odd = older('KC-S9.25.5', [5, 'run.run_cancelled']);
    odd.frames[0].timestamp = { toString: 1 } as any;
    say(lost[0], 'hai.search_started', { call: 1 }, START - MINUTE);
    await open([odd, ...newer(), ...lost, good()]);
    expect(hai()).toBe('HAI is asked now by KC-S9.25.4, for 1.1 min.');
    await pass(5 * SECOND);
    expect([title(), cards().length, hai()]).toEqual(['14 events today', 14, 'HAI is asked now by KC-S9.25.4, for 1.1 min.']);
    say(lost[0], 'story.session');
    await pass(9 * SECOND);
    expect([title(), cards().length, hai()]).toEqual(['At least 14 events today. 1 run cannot be read in full.', 14, 'Not known now. When last seen, KC-S9.25.4 had asked HAI and had no answer yet.']);
    expect(lost.map(({ entry }) => extra().filter((id) => id === entry.run_id).length)).toEqual(Array(5).fill(1));
    expect(calls).not.toHaveBeenCalled();
  });

  it('shows no secret, path, address or mail', async () => {
    const key = `sk-${'a1b2c3d4'.repeat(4)}`;
    const bad = [key, ['', 'Users', 'someone', 'work', '.env.local'].join('/'), 'https://host.example/x?token=abcdef123456', '10.9.8.7:4000', 'someone@example.org'];
    const going = atWork('KC-S9.19.1', 'CODE', 9);
    going.entry.run_id = going.reply.run_id = `20261223T100000-${bad[4]}`;
    say(going, 'run.run_submitted');
    say(going, 'story.session', { error: bad.join(' '), nested: { list: [{ [key]: bad }] }, password: 'hunter2222' });
    say(going, `story.${key}`);
    say(going, 'story.commit').data.source_agent_id = bad[4];
    say(going, 'story.commit', {}, Date.now(), `KC ${bad[1]}`);
    say(going, 'story.reuse_check', { candidates: [{ name: bad.join(' '), artifact_type: bad[2], confidence: 1 }] });
    say(going, 'hai.search_started', { call: 1 }, Date.now(), `KC ${bad[3]}`);
    await open([going]);
    for (const more of within(panel()).queryAllByRole('button', { name: /more$/ })) fireEvent.click(more);
    const page = panel().outerHTML;
    for (const word of [key, 'someone', 'host.example', '10.9.8.7', 'example.org', 'hunter2222']) expect(page).not.toContain(word);
    expect(page).toContain('.env.local');
    expect(hai()).toBe('HAI is asked now by KC [address], for 3 s.');
  });

  it('speaks of the past while the harness is away, and goes on when it is back', async () => {
    const late = older('KC-S9.20.1', [9, 'run.run_cancelled']);
    const going = atWork('KC-S9.20.2', 'REFINE', 9, [1, 'hai.search_started', { call: 1 }]);
    const { server } = await open([late, ...newer(), going], { shut: true });
    server.down = true;
    await pass(20 * SECOND);
    const before = asked().filter((id) => id === late.entry.run_id).length;
    expect(screen.queryByTestId('feature-bus')).toBeNull();
    await press();
    const page = () => panel().textContent;
    expect(title()).toBe('At least 3 events today until 15:00. Not every run was read.');
    expect(hai()).toBe('Not known now. When last seen, KC-S9.20.2 had asked HAI and had no answer yet.');
    const first = page();
    // Long enough for every late answer, so that only the drawer itself can see the next day.
    await steps(90);
    await later(HOUR);
    expect(page()).toBe(first);
    expect(asked().filter((id) => id === late.entry.run_id)).toHaveLength(before);
    await later(DAY);
    expect(title()).toBe('At least 3 events on 23 Dec until 15:00. Not every run was read.');
    // It started again: it sends all events once more, and one that says so.
    jest.setSystemTime(START + HOUR);
    say(going, 'run.run_recovered', { resuming: ['KC-S9.20.2'] });
    server.down = false;
    const api = (window as any).api.harness;
    const real = api.events.getMockImplementation();
    api.events.mockImplementation((id: string) => real(id));
    await pass(30 * SECOND);
    expect(title()).toBe('5 events today');
    expect(cards()).toHaveLength(5);
    expect(hai()).toBe('Not known now. The harness stopped while KC-S9.20.2 asked HAI, and asks again when the story goes on.');
    // An answer of another day than the state on screen has its day.
    cleanup();
    jest.setSystemTime(START);
    const next = await open([atWork('KC-S9.20.3', 'CODE', 9, [1445, 'story.reuse_check', { call: 1, candidates: [] }])]);
    next.server.down = true;
    await pass(20 * SECOND);
    expect(hai()).toBe('Not known now. The last known answer came at 14:55 on 22 Dec, for KC-S9.20.3.');
  });

  it('draws only what is new, and nothing while it is closed', async () => {
    const going = atWork('KC-S9.21.1', 'CODE', 9, [5, 'story.commit', { files: ['a'] }]);
    const { server } = await open([going]);
    const all = () => [...panel().querySelectorAll('*')];
    const before = all();
    const changes: MutationRecord[] = [];
    const eye = new MutationObserver((records) => changes.push(...records));
    eye.observe(box(), { subtree: true, childList: true, characterData: true, attributes: true });
    await pass(30 * SECOND);
    expect([changes.length, all().every((el, i) => el === before[i])]).toEqual([0, true]);
    const card = cards()[0];
    const timers = jest.getTimerCount();
    say(going, 'story.session');
    await pass(3 * SECOND);
    expect([cards().length, cards()[1] === card, changes.length > 0]).toEqual([4, true, true]);
    eye.disconnect();
    await press();
    // Closed, it has no timer, and no call is one of its own.
    expect(jest.getTimerCount()).toBeLessThanOrEqual(timers);
    server.calls.length = 0;
    await pass(30 * SECOND);
    const closed = server.calls.length;
    await press();
    server.calls.length = 0;
    await pass(30 * SECOND);
    expect(Math.abs(server.calls.length - closed)).toBeLessThanOrEqual(1);
  });

  it('has its room in a narrow and in a low window', () => {
    const [narrow, wide] = ['@container (max-width: 980px)', '@container (min-width: 1373px)'];
    // It lies in the row of the graph and the column, as wide as the column, so nothing else gets another size.
    expect(rule('.ov-page')).toEqual({ display: 'grid', 'grid-template-rows': 'auto minmax(0, 1fr)', 'grid-template-columns': 'minmax(0, 1fr)' });
    expect(rule('.ov-bus')).toEqual({ 'grid-area': '2 / 1', 'z-index': '2', 'justify-self': 'end', width: '300px', overflow: 'auto' });
    expect(rule('.ov-main')['grid-area']).toBe('2 / 1');
    expect([rule('.ov-bus').width, rule('.ov-bus', wide).width]).toEqual([rule('.ov-side').width, rule('.ov-side', wide).width]);
    expect(rule('.ov-bus', narrow)).toEqual({ width: 'min(323px, 100%)' });
    // What lies under it cannot be reached with the keyboard; in a narrow window the column is elsewhere.
    expect([rule('.beside .ov-side', '@container (min-width: 981px)'), rule('.beside .ov-side')]).toEqual([{ visibility: 'hidden' }, {}]);
    // The cards scroll with the hidden words in them, and in a very low window the whole drawer.
    expect(rule('.ov-events')).toMatchObject({ position: 'relative', flex: '1 1 0', 'min-height': '140px', overflow: 'auto', 'overflow-anchor': 'none', 'overflow-wrap': 'anywhere' });
    expect([rule('.ov-count').flex, rule('.ov-ends').flex, rule('.ov-hai').flex]).toEqual(['none', 'none', 'none']);
    expect(rule('.ov-bus', '@media (prefers-reduced-motion: no-preference)')).toEqual({ animation: 'ov-slide 0.18s ease-out' });
    // It begins in the 14 px beside the column, so the page gets no scroll bar.
    expect(rule('from', '@keyframes ov-slide')).toEqual({ transform: 'translateX(14px)' });
    expect(sheet('overview').toString()).toMatch(/\n\.ov-page \{[^}]*\bpadding: 0 14px 12px;/);
    expect(rule('.ov-tool:not(:last-of-type)')).toEqual({ 'margin-right': '0' });
  });

  it('reads well in the light and in the dark theme', async () => {
    const going = atWork('KC-S9.23.1', 'CODE', 9, [5, 'story.session', { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, error: 'x' }], [4, 'story.reuse_check', { candidates: [{ name: 'a', confidence: 0.1 }] }]);
    const { server } = await open([going]);
    const read = () => [false, true].flatMap((dark) => {
      document.documentElement.classList.toggle('dark', dark);
      const texts = [button(), ...panel().querySelectorAll('*')].filter((el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()));
      expect(texts.length).toBeGreaterThan(40);
      return texts.filter((el) => contrast(el) < 4.5).map((el) => [dark ? 'dark' : 'light', el.className, el.textContent]);
    });
    expect(read()).toEqual([]);
    // A colour never stands alone.
    expect([cards()[1].className, cards()[1].querySelector('em')!.textContent, cards()[0].className, cards()[0].querySelector('em')]).toEqual(['bad', 'failed', '', null]);
    expect(rule('.ov-events .bad')).toEqual({ 'border-color': 'var(--c-danger)' });
    server.down = true;
    await pass(20 * SECOND);
    scroll(300);
    expect(read()).toEqual([]);
  });

  it('can be used with the keyboard and a screen reader', async () => {
    await open([atWork('KC-S9.24.1', 'CODE', 9, [5, 'story.kemory_written', { memory_id: 'm' }])]);
    expect(screen.getByRole('region', { name: 'FeatureBus' })).toBe(panel());
    expect(within(panel()).getByRole('heading', { name: 'FeatureBus' })).toBeVisible();
    const events = within(panel()).getByRole('group', { name: 'Events, the newest first' });
    expect([events, events.tabIndex, within(events).getAllByRole('listitem').length]).toEqual([box(), 0, 3]);
    // The way of an event is read as words, and nothing speaks by itself.
    expect(cards()[0].querySelector('.ov-way')!.querySelector('[aria-hidden="true"]')!.textContent).toBe('→');
    expect(cards()[0].querySelector('.sr-only')!.textContent).toBe('to');
    expect(panel().querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect([...panel().querySelectorAll('[tabindex]')].map((el) => (el as HTMLElement).tabIndex)).toEqual([0]);
  });
});

interface Declared { selector: string; prop: string; value: string; weight: number }
let declared: Declared[] | undefined;
/** The colours of the four style sheets, the one that wins first. */
function colourRules(): Declared[] {
  const found: Declared[] = [];
  sheet('globals', 'overview', 'terminal', 'panels').walkDecls(/^(--|color$|background)/, ({ parent, prop, value }) => {
    if (parent?.type !== 'rule' || (parent.parent as AtRule).name === 'keyframes') return;
    for (const selector of (parent as Rule).selectors.filter((s) => !s.includes(':') || s === ':root')) {
      found.push({ selector, prop, value, weight: 100 * (selector.match(/[.:#[]/g) ?? []).length + selector.split(/[ >]+/).length });
    }
  });
  return found.reverse().sort((a, b) => b.weight - a.weight);
}
/** What the style sheets say of an element, its tones filled in. What they do not say comes from its parent. */
function look(el: Element, prop: string, own = false): string {
  declared ??= colourRules();
  const mine = declared.find((d) => d.prop === prop && el.matches(d.selector));
  if (!mine) return own || !el.parentElement ? '' : look(el.parentElement, prop);
  if (mine.value === 'inherit') return look(el.parentElement!, prop);
  return mine.value.replace(/var\((--[\w-]+)(?:, ([^()]+\([^()]*\)))?\)/g, (_, name, other = '') => look(el, name) || other);
}
type Colour = number[];
const colours = (value: string): Colour[] => (value.match(/#[\da-f]{6}|rgba?\([^)]*\)/gi) ?? []).map((c) =>
  (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g)!.map(Number)));
const over = (under: Colour, [r, g, b, a = 1]: Colour): Colour => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)).concat(1);
const light = (c: Colour) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How a text stands out from all backgrounds that it stands in. */
function contrast(el: Element): number {
  const around: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) around.unshift(look(at, 'background', true));
  const ground = around.flatMap((value) => colours(value).reverse()).reduce(over, [255, 255, 255, 1]);
  const [a, b] = [light(over(ground, colours(look(el, 'color'))[0])), light(ground)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
