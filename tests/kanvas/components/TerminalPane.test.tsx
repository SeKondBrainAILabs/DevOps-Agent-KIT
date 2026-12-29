/**
 * KC-S2.1.15: the terminal of the Coding tab, with the lines of the journal. The harness below replays the recorded
 * runs of the fixture of KC-S2.1.10, each from a moment of its own.
 */

import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { onGraph } from '../../../renderer/components/features/coding/FlowGraph';
import { flowLayout, hasRoomForBoth } from '../../../renderer/components/features/coding/flowLayout';
import { TerminalPane } from '../../../renderer/components/features/coding/TerminalPane';
import { useUIStore } from '../../../renderer/store/uiStore';
import * as output from '../../../shared/harness-output';
import { overviewAt, STATION_NAMES, type OverviewRun } from '../../../shared/harness-overview';
import { installHarnessApi } from '../fixtures/harness/mockHarness';

type Row = [time: string, story: string | null, type: string, payload?: Record<string, unknown>];
type Reply = [time: string, story: string | null, state: string, reason?: string];
interface Recorded { run_id: string; created_at: string; stories: string[]; events: Row[]; replies: Reply[] }

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = new Date(2026, 11, 23, 15, 0).getTime();
const recorded: Recorded[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
const source = (path: string) => readFileSync(join(process.cwd(), 'renderer', path), 'utf8');

/** A recorded run that is at `moment` when the test starts, and goes on from there. */
class Run {
  readonly recorded: Recorded;
  readonly shift: number;
  constructor(part: string | Recorded, moment: string) {
    this.recorded = JSON.parse(JSON.stringify(typeof part === 'string' ? recorded.find(({ run_id }) => run_id.includes(part)) : part));
    this.shift = START - Date.parse(moment);
  }
  get id() { return this.recorded.run_id; }
  past<T extends Row | Reply>(rows: T[], now = Date.now()): T[] {
    return rows.filter(([time]) => Date.parse(time) + this.shift <= now);
  }
  answer(now = Date.now()) {
    const last = (id: string | null) => this.past(this.recorded.replies, now).filter(([, story]) => story === id).pop();
    return {
      run_id: this.id, status: last(null)?.[2] ?? 'running', created_at: new Date(Date.parse(this.recorded.created_at) + this.shift).toISOString(),
      role_totals: {}, totals: { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 },
      stories: this.recorded.stories.map((id) => ({ story_id: id, title: `Title of ${id}`, state: last(id)?.[2] ?? 'queued', reason: last(id)?.[3] ?? '' })),
    };
  }
  frames(now = Date.now()) {
    return this.past(this.recorded.events, now).map(([time, story, type, payload], i) => {
      const timestamp = new Date(Date.parse(time) + this.shift).toISOString();
      const data = { run_id: this.id, event_type: `kit.${type}`, timestamp, correlation_id: story, payload: { ...(story ? { story_id: story } : {}), ...payload } };
      return { schema_version: '1', event: 'feature_bus', event_id: `${this.id}#${i}`, timestamp, data };
    });
  }
  entry = (now: number): OverviewRun => ({ run: this.answer(now), frames: this.frames(now), readAt: now });
  /** Something that happens `seconds` after the start of the test. */
  then(seconds: number, type: string, payload?: Record<string, unknown>, story: string | null = this.recorded.stories[0]) {
    this.recorded.events.push([new Date(START - this.shift + seconds * SECOND).toISOString(), story, type, payload]);
  }
}
/** A run of one story by hand; the times are minutes before the start. */
let made = 0;
function byHand(id: string, rows: [number, string, Record<string, unknown>?][], replies: [number, string | null, string, string?][] = []): Run {
  const time = (minutes: number) => new Date(START - minutes * MINUTE).toISOString();
  const first = Math.max(...rows.map(([m]) => m), ...replies.map(([m]) => m));
  made += 1;
  return new Run({
    run_id: `20261223T100000-${String(made).padStart(6, '0')}`, created_at: time(first), stories: [id],
    events: rows.map(([m, type, payload]) => [time(m), type.startsWith('run.') ? null : id, type, payload]),
    replies: [[time(first), null, 'running'], ...replies.map(([m, ...rest]): Reply => [time(m), ...rest])],
  }, new Date(START).toISOString());
}
const coding = (id: string, minutes: number) => byHand(id, [[minutes + 1, 'story.story_started'], [minutes, 'phase.start', { phase: 'CODE' }]]);
/** Its Coder asks a question, and its run is over. */
const blocked = (id: string) => byHand(id, [
  [9, 'story.story_started'], [8, 'phase.start', { phase: 'CODE' }], [3, 'phase.end', { phase: 'CODE', next_state: 'blocked', reason: 'coder is blocked' }],
], [[3, id, 'blocked', 'coder is blocked'], [2, null, 'done']]);
const held = (id: string) => byHand(id, [[4, 'run.run_proposed', { stories: [id] }]], [[4, null, 'awaiting_approval']]);

function serve(...runs: Run[]) {
  const server = { runs, down: false, calls: [] as string[] };
  const call = async (kind: string, answer: () => unknown) => {
    server.calls.push(kind);
    return server.down
      ? { success: false, error: { code: 'HARNESS_OFFLINE', message: 'No answer' } }
      : { success: true, data: JSON.parse(JSON.stringify(answer())) };
  };
  const find = (id: string) => server.runs.find((run) => run.id === id)!;
  const api = installHarnessApi({
    listRuns: () => call('list', () => server.runs.map((run) => {
      const { stories, ...head } = run.answer();
      return { ...head, stories: Object.fromEntries(stories.map(({ state }) => [state, 1])) };
    })),
    getRun: (id: string) => call('reply', () => find(id).answer()),
    events: (id: string, cursor: string | null) => call('events', () => {
      const all = find(id).frames();
      return { run_id: id, resumed_after: cursor, frames: all.slice(all.findIndex((f) => f.event_id === cursor) + 1), cursor: all[all.length - 1]?.event_id ?? cursor };
    }),
    getStory: (_run: string, id: string) => call('story', () => ({ story_id: id, title: `Title of ${id}`, state: 'coding', story: { id }, plan: null, evidence: null })),
    clusterStatus: () => call('cluster', () => ({ core: { ok: true }, devops_agent: { ok: true }, engines: {}, scheduling: { open_stories: { used: 5, limit: 5 } } })),
  });
  return Object.assign(server, { api });
}

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** Open the tab on these runs, and the terminal in it. */
async function open(...runs: Run[]) {
  const server = serve(...runs);
  const page = render(<CodingView />);
  await pass(100);
  fireEvent.click(tool());
  return { server, ...page };
}
const tool = () => screen.getByRole('button', { name: 'Terminal' });
const pane = () => screen.getByTestId('terminal');
const log = () => screen.getByTestId('terminal-log');
const foot = () => screen.getByTestId('terminal-foot').textContent;
const card = (id: string) => screen.getByTestId(`flow-card-${id}`);
const words = (el: Element) => { const copy = el.cloneNode(true) as Element; copy.querySelectorAll('.sr-only').forEach((x) => x.remove()); return copy.textContent; };
const row = (name: RegExp) => within(pane()).queryByRole('group', { name });
const buttons = (name: RegExp) => { const group = row(name); return group ? within(group).getAllByRole('button') : []; };
const pressed = (name: RegExp) => buttons(name).filter((b) => b.getAttribute('aria-pressed') === 'true').map(words);
const stories = () => buttons(/^Stories$/).map(words);
const visits = () => buttons(/^Stations of /).map(words);
/** The lines, without the sentence on top. */
const lines = () => [...log().querySelectorAll('.ov-line:not(.note):not([aria-hidden]) > span')].map((el) => el.textContent);
const press = (name: string | RegExp) => fireEvent.click(within(pane()).getByRole('button', { name }));
const cursors = () => pane().querySelectorAll('.ov-cursor, .ov-live').length;

/** Four stories at work and one in the pause of self-repair, of five real runs. */
const busy = () => [
  new Run('a439db', '2026-11-24T15:28:00Z'), new Run('1be200', '2026-12-22T10:24:00Z'), new Run('88b2f4', '2026-12-22T13:24:00Z'),
  new Run('ece16b', '2026-12-22T22:45:30Z'), new Run('c28ff9', '2026-12-20T11:57:00Z'),
];

let stage = 700;
let scrolled = 0;
let resized: (() => void)[] = [];
describe('Terminal of the Coding tab (KC-S2.1.15)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    [stage, scrolled, resized] = [700, 0, []];
    const size = (prop: string, of: (el: HTMLElement) => number) =>
      jest.spyOn(HTMLElement.prototype, prop as 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return of(this); });
    size('clientWidth', () => 1070);
    // A line is 20 px high here, and five of them fit.
    size('clientHeight', (el) => (el.matches('.ov-tty') ? 100 : el.matches('.ov-stage') ? stage : 500));
    size('scrollHeight', (el) => 20 * el.querySelectorAll('.ov-line').length);
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', { configurable: true, get: () => scrolled, set(this: HTMLElement, to: number) {
      if (this.matches('.ov-tty')) scrolled = Math.max(0, Math.min(to, this.scrollHeight - this.clientHeight));
    } });
    (globalThis as any).ResizeObserver = class {
      constructor(private changed: () => void) {}
      observe(el: Element) { if (el.matches('.ov-stage')) resized.push(this.changed); }
      disconnect() { resized = resized.filter((changed) => changed !== this.changed); }
    };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as any).scrollTop;
    jest.restoreAllMocks();
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
  });
  const scrollTo = (top: number) => { scrolled = top; fireEvent.scroll(log()); };

  it('opens under the graph with its button, and closes with it', async () => {
    const server = serve(...busy());
    render(<CodingView />);
    await pass(100);
    expect(tool()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('terminal')).not.toBeInTheDocument();
    tool().focus();
    fireEvent.click(tool());
    expect(tool()).toHaveAttribute('aria-pressed', 'true');
    expect(tool()).toHaveFocus();
    expect(screen.getByTestId('flow-graph').nextElementSibling).toContainElement(pane());
    expect(screen.getByRole('region', { name: 'Terminal' })).toBe(pane());
    fireEvent.click(tool());
    expect(screen.queryByTestId('terminal')).not.toBeInTheDocument();
    expect(resized).toEqual([]);
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();

    // While the story view is open there is no button for the terminal.
    fireEvent.click(card('KC-S1.8.5'));
    fireEvent.click(screen.getByText('Open the story view'));
    await pass(100);
    expect(screen.getByTestId('story-run-view')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terminal' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('← Overview'));
    expect(tool()).toHaveAttribute('aria-pressed', 'false');
    expect(server.calls).toContain('events');
  });

  it('has a button for each story at work or in need of the user', async () => {
    const asks = byHand('KC-S9.1.1', [[9, 'story.story_started'], [8, 'phase.start', { phase: 'PLAN' }], [1, 'phase.end', { phase: 'PLAN', next_state: 'awaiting_plan_approval' }]]);
    await open(...busy(), asks);
    expect(stories()).toEqual(['KC-S9.1.1 needs you', 'KC-S1.3.108 QA', 'KC-S1.3.107 Review', 'KC-S4.1.3 Test writer', 'KC-S1.8.5 Coder']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.1.1 needs you']);
    expect(foot()).toBe('Waits for you to approve the plan.');
    press(/^KC-S4\.1\.3/);
    expect(pressed(/^Stories$/)).toEqual(['KC-S4.1.3 Test writer']);
    expect(log()).toHaveAccessibleName('Journal of KC-S4.1.3, Test writer');

    // A card does the same while the terminal is open. A story that waits gets its button with that.
    card('KC-S1.8.5').focus();
    fireEvent.click(card('KC-S1.8.5'));
    expect(screen.queryByTestId('story-run-view')).not.toBeInTheDocument();
    expect(log()).toHaveAccessibleName('Journal of KC-S1.8.5, Coder, round 2 of the change');
    expect(within(pane()).getByRole('status')).toHaveTextContent('The terminal shows KC-S1.8.5');
    expect(screen.getByRole('region', { name: 'Details of KC-S1.8.5' })).toHaveFocus();
    fireEvent.click(card('KC-S4.3.2'));
    expect(stories()).toEqual(['KC-S4.3.2 waits', 'KC-S9.1.1 needs you', 'KC-S1.3.108 QA', 'KC-S1.3.107 Review', 'KC-S4.1.3 Test writer', 'KC-S1.8.5 Coder']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S4.3.2 waits']);
    press(/^KC-S1\.8\.5/);
    expect(stories()).toHaveLength(5);
  });

  it('tells two attempts of one story apart, and shows a held run without leaving', async () => {
    await open(coding('KC-S9.1.2', 3), coding('KC-S9.1.2', 8), held('KC-S9.1.3'));
    expect(stories()).toEqual(['KC-S9.1.3 needs you', 'KC-S9.1.2 from 14:51 Coder', 'KC-S9.1.2 from 14:56 Coder']);
    press(/14:56/);
    press(/14:51/);
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.1.2 from 14:51 Coder']);
    fireEvent.click(card('KC-S9.1.3'));
    expect(screen.queryByTestId('coding-board')).not.toBeInTheDocument();
    expect(lines()).toEqual([expect.stringMatching(/^It waits 4 min\. Its run waits for your approval\. /)]);
    expect(foot()).toBe('Waits for the start of KC-S9.1.3.');
  });

  it('has a button for each visit, with its round, its time and its mark', async () => {
    await open(new Run('88b2f4', '2026-12-22T13:24:00Z'));
    expect(visits()).toEqual([
      '✓Set up 10 s', '✓Refiner 2.2 min', '✓Planner 2 min', '✓Test writer 1.1 min', '✓Coder 8.8 min', '✓QA 2.7 min', '✓Review 6.4 min', '✓Pull request 4 s',
      '✓Coder, round 1 of the change 4.7 min', '←QA, round 1 of the change 3.3 min', 'Coder, round 2 of the change 2.3 min',
    ]);
    expect(pressed(/^Stations of KC-S1\.8\.5$/)).toEqual(['Coder, round 2 of the change 2.3 min']);
    expect(buttons(/^Stations of /)[9]).toHaveAccessibleName(/^QA, round 1 of the change ?, sent it back 3\.3 min$/);
    await pass(30 * SECOND);
    expect(visits().pop()).toBe('Coder, round 2 of the change 2.8 min');

    press(/^QA, round 1/);
    expect(pressed(/^Stations of /)).toEqual(['←QA, round 1 of the change 3.3 min']);
    expect(lines()).toEqual(['moves to QA', 'QA: 4 checks failedAC5, AC13, AC14, lint']);
    expect(foot()).toBe('QA, round 1 of the change has ended.');
    expect(cursors()).toBe(1); // the dot of the visit that goes on
    press('Go to the newest');
    expect(log()).toHaveAccessibleName('Journal of KC-S1.8.5, Coder, round 2 of the change');
    expect(foot()).toMatch(/^Follows KC-S1\.8\.5\. Last line 2\.8 min ago$/);
    press(/^✓?Refiner/);
    press(/^Coder, round 2/); // the last one is the newest
    expect(foot()).toMatch(/^Follows/);
  });

  it('marks a stopped and a failed visit, in the path too', async () => {
    stage = 500;
    const { unmount } = await open(new Run('c28ff9', '2026-12-20T11:57:00Z'));
    expect(visits().pop()).toBe('–Coder, round 3 54 min');
    const path = () => [...screen.getByTestId('path-strip').children].map(words);
    expect(path()).toEqual(['✓Set up 16 s', '✓Refiner 2.2 min', '✓Planner 2.5 min', '✓Plan gateby policy', '✓Test writer 1.7 min', '–Coder 54 min', 'QA', 'Review', 'Pull request']);
    expect(foot()).toBe('This story was cancelled: cancelled by the operator.');
    unmount();
    await open(new Run('ece16b', '2026-12-22T23:01:00Z'));
    expect(visits().filter((name) => name!.includes('Refiner')).map((name) => name![0])).toEqual(['✗', '✗', '✗']);
    expect(path().slice(0, 3)).toEqual(['✓Set up 37 s×3', '✗Refiner 16 min×3', 'Planner']);
    expect(screen.getByTestId('path-strip').children[1]).toHaveTextContent('Refiner, failed');
    expect(foot()).toBe('This story failed: refiner session failed.');
  });

  it('shows the lines of the journal, says so, and asks for no output', async () => {
    const run = new Run('88b2f4', '2026-12-22T13:24:00Z');
    const { server } = await open(run);
    expect(log().firstElementChild).toHaveTextContent(output.JOURNAL_ONLY);
    expect([...log().querySelectorAll('.ov-line')].map((el) => [el.className, ...[...el.children].map((part) => part.textContent)])).toEqual([
      ['ov-line note', '', output.JOURNAL_ONLY],
      ['ov-line bad', '14:57:40', 'QA sends it back to the Coder'],
      ['ov-line', '', ''],
    ]);
    // What a check printed can hold anything: it is cleaned, and drawn as text.
    run.recorded.events = run.recorded.events.filter(([time]) => time < '2026-12-22T13:24');
    run.then(2, 'story.engine_retry', { role: 'coder', error: 'no answer of 192.168.7.20 <b>for</b> /home/ann/work/kit/run.py' });
    await pass(4 * SECOND);
    expect(log()).toHaveTextContent(/the Coder had an error and tries again.*run\.py/);
    expect(log().textContent).not.toMatch(/192\.168|\/home/);
    expect(log().querySelector('b')).toBeNull();
    expect(pane()).toHaveTextContent('From the journal');
    await pass(20 * SECOND);
    expect(new Set(server.calls)).toEqual(new Set(['list', 'reply', 'events', 'cluster']));
    expect(Object.entries(server.api).filter(([, fn]) => (fn as any).mock?.calls.length)).toEqual([]);
  });

  it('follows the newest line, stands still after scrolling up, and goes on', async () => {
    const run = coding('KC-S9.2.1', 5);
    for (let i = 1; i <= 8; i += 1) run.recorded.events.push([new Date(START - (300 - i) * SECOND).toISOString(), 'KC-S9.2.1', 'story.commit', { role: 'coder', files: Array(i).fill('a.py') }]);
    run.then(10, 'story.commit', { role: 'coder', files: Array(9).fill('a.py') });
    run.then(20, 'phase.end', { phase: 'CODE', next_state: 'qa_functional' });
    run.then(20, 'phase.start', { phase: 'QA_FUNC' });
    run.then(30, 'story.qa_functional', { failed: ['AC2'] });
    const { server } = await open(run);
    const end = () => log().scrollHeight - log().clientHeight;
    expect(lines()).toHaveLength(9);
    expect(scrolled).toBe(end());
    scrollTo(end() - 10); // still at the end
    expect(foot()).toMatch(/^Follows/);

    scrollTo(40);
    expect(foot()).toBe('Paused. The story goes on.');
    await pass(12 * SECOND);
    expect([lines().length, scrolled]).toEqual([9, 40]);
    expect(foot()).toBe('Paused, 1 new line. The story goes on.');
    scrollTo(20); // scrolling on is no new pause
    expect([lines().length, foot()]).toEqual([9, 'Paused, 1 new line. The story goes on.']);
    await pass(20 * SECOND);
    expect(foot()).toBe('Paused, 3 new lines. The story goes on.');
    expect(log()).toHaveAccessibleName('Journal of KC-S9.2.1, Coder'); // the visit on screen stays as well
    const button = within(pane()).getByRole('button', { name: 'Go to the newest' });
    button.focus();
    fireEvent.click(button);
    expect(log()).toHaveAccessibleName('Journal of KC-S9.2.1, QA');
    expect(lines()).toEqual(['moves to QA', 'QA: 1 criterion failedAC2']);
    expect(within(pane()).getByRole('button', { name: 'Pause' })).toHaveFocus();

    // Pause holds it too, and the end of the lines does not release that. After scrolling up it does.
    press('Pause');
    run.then(33, 'phase.end', { phase: 'QA_FUNC', next_state: 'coding' });
    run.then(33, 'phase.start', { phase: 'CODE' });
    await pass(6 * SECOND);
    scrollTo(end());
    expect(foot()).toBe('Paused, 1 new line. The story goes on.');
    press('Go to the newest');
    expect(lines()).toEqual(['QA sends it back to the Coder']);
    for (let i = 1; i <= 6; i += 1) run.then(40 + i, 'story.commit', { role: 'coder', files: ['a.py'] });
    await pass(15 * SECOND);
    scrollTo(0);
    expect(foot()).toMatch(/^Paused/);
    scrollTo(end());
    expect(foot()).toMatch(/^Follows/);
    expect(scrolled).toBeGreaterThan(0);
    press(/^✓?Coder, finished|^Coder /);
    expect(lines()).toHaveLength(10);
    expect(scrolled).toBe(0); // an ended visit from its first line on
    press('Go to the newest');
    press('Pause');
    const other = byHand('KC-S9.2.2', [[2, 'story.story_started'], [1, 'phase.start', { phase: 'REFINE' }]]);
    server.runs.push(other);
    await pass(6 * SECOND);
    press(/^KC-S9\.2\.2/); // a pause is one of the story on screen
    expect(foot()).toMatch(/^Follows KC-S9\.2\.2/);
    // A story that has ended stands still after scrolling up as well, and is opened at its last line.
    press(/^KC-S9\.2\.1/);
    run.then(62, 'phase.end', { phase: 'CODE', next_state: 'failed', reason: 'coder session failed' });
    await pass(6 * SECOND);
    expect(lines().pop()).toMatch(/^failed in Coder/);
    scrollTo(20);
    await pass(6 * SECOND);
    expect(scrolled).toBe(20);
    press(/^KC-S9\.2\.2/);
    fireEvent.click(card('KC-S9.2.1'));
    expect([scrolled, scrolled > 20]).toEqual([end(), true]);
  });

  it('keeps a story that ends, and says how it ended', async () => {
    const run = new Run('88b2f4', '2026-12-22T13:40:55Z');
    const { server } = await open(run, coding('KC-S9.3.1', 2));
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.3.1 Coder']);
    press(/^KC-S1\.8\.5/);
    expect(foot()).toMatch(/^Follows/);
    await pass(20 * SECOND);
    expect(foot()).toBe('The change to its pull request failed: no green after 3 fix rounds.');
    expect(stories()).toEqual(['KC-S1.8.5 failed', 'KC-S9.3.1 Coder']);
    expect(lines().slice(-2)).toEqual(['QA: 3 criteria failedAC12, AC13, AC14', 'the change to the pull request failedno green after 3 fix rounds']);
    expect(pane().querySelectorAll('.ov-cursor')).toHaveLength(0);
    // It stays after its card has left the graph.
    jest.setSystemTime(START + 26 * MINUTE);
    run.recorded.events = run.recorded.events.filter(([time]) => time < '2026-12-22T13:42');
    run.recorded.replies = run.recorded.replies.filter(([time]) => time < '2026-12-22T13:42');
    await pass(12 * SECOND);
    expect(screen.queryByTestId('flow-card-KC-S1.8.5')).not.toBeInTheDocument();
    expect(pressed(/^Stories$/)).toEqual(['KC-S1.8.5 failed']);
    // The focus does not get lost with the button that leads to the end.
    press(/^✓?Planner/);
    press('Go to the newest');
    expect(log()).toHaveFocus();
    // It keeps its button also beside a newer attempt of the same story.
    server.runs.push(coding('KC-S1.8.5', 0));
    await pass(8 * SECOND);
    expect(stories()).toEqual([expect.stringMatching(/^KC-S1\.8\.5 from \d\d:\d\d failed$/), 'KC-S9.3.1 Coder', 'KC-S1.8.5 from 14:59 Coder']);
    expect(pressed(/^Stories$/)).toEqual([expect.stringMatching(/failed$/)]);
  });

  it('goes on with a blocked story when it is submitted again', async () => {
    const { server } = await open(blocked('KC-S9.7.10'), coding('KC-S9.7.2', 2));
    expect(stories()).toEqual(['KC-S9.7.10 needs you', 'KC-S9.7.2 Coder']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.7.10 needs you']);
    // Two more attempts, of which the first is over: the newest one counts, and no other story, such as KC-S9.7.1.
    server.runs.push(byHand('KC-S9.7.10', [[1, 'run.run_submitted'], [0.5, 'run.run_cancelled']], [[0.5, 'KC-S9.7.10', 'cancelled'], [0.5, null, 'cancelled']]), coding('KC-S9.7.10', 0), coding('KC-S9.7.1', 0));
    await pass(8 * SECOND);
    expect(stories()).toEqual(['KC-S9.7.2 Coder', 'KC-S9.7.1 Coder', 'KC-S9.7.10 Coder']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.7.10 Coder']);
  });

  it('shows a story that has not started, and its lines when it starts', async () => {
    await open(new Run('88b2f4', '2026-12-22T12:37:20Z'), new Run('1be200', '2026-12-22T10:24:00Z'));
    expect(pressed(/^Stories$/)).toEqual(['KC-S4.1.3 Test writer']);
    fireEvent.click(card('KC-S1.8.5'));
    expect(log().firstElementChild).toHaveTextContent('KC-S1.8.5 has not started.');
    expect(lines()).toEqual(['It waits 2 h 24 min. 5 of 5 places are in use. The lines of its journal appear here as soon as it starts.']);
    expect(row(/^Stations/)).toBeNull();
    expect([cursors(), within(pane()).queryByRole('button', { name: 'Pause' })]).toEqual([0, null]);
    expect(foot()).toBe('Waits for the start of KC-S1.8.5.');
    await pass(20 * SECOND);
    expect(visits()).toEqual([expect.stringMatching(/^Set up \d s$/)]);
    expect(lines()).toEqual(['starts']);
    expect(foot()).toMatch(/^Follows KC-S1\.8\.5\. Last line \d s ago$/);
    await pass(12 * SECOND);
    expect(lines()).toEqual(['moves to Refiner']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S1.8.5 Refiner']);
  });

  it('keeps the old visits of a story in the pause of self-repair', async () => {
    await open(new Run('ece16b', '2026-12-22T22:45:40Z'));
    expect(visits()).toEqual(['✓Set up 10 s', '✗Refiner 5.5 min']);
    expect(lines()).toEqual(['moves to Refiner', 'failed in Refinerrefiner session failed', 'self-repair looks at the failure']);
    expect([foot(), cursors()]).toEqual(['Waits: self-repair runs it again after a pause.', 0]);
    await pass(25 * SECOND);
    expect(visits()[2]).toMatch(/^Set up, try 2 \d s$/);
    expect(foot()).toMatch(/^Follows KC-S4\.3\.2/);
  });

  it('stands still when the harness does not answer', async () => {
    const { server } = await open(...busy(), byHand('KC-S9.8.1', [[4, 'run.run_submitted']]), blocked('KC-S9.8.2'),
      byHand('KC-S9.8.3', [[2, 'story.story_started'], [1, 'phase.start', { phase: 'PLAN' }], [0.5, 'run.run_paused']], [[0.5, null, 'paused']]));
    press(/^KC-S1\.8\.5/);
    expect(cursors()).toBe(3);
    server.down = true;
    await pass(12 * SECOND);
    expect(foot()).toBe('Stopped: no line can come in while the harness does not answer.');
    expect([cursors(), within(pane()).queryByRole('button', { name: 'Pause' })]).toEqual([0, null]);
    const before = pane().innerHTML;
    await pass(30 * SECOND);
    expect(pane().innerHTML).toBe(before);
    // What is there can still be read, by a card too, and is told in the past.
    expect(card('KC-S9.8.1')).not.toHaveAttribute('aria-disabled');
    fireEvent.click(card('KC-S9.8.1'));
    expect(stories().slice(0, 2)).toEqual(['KC-S9.8.1 waited', 'KC-S9.8.2 needed you']);
    expect(log()).toHaveTextContent(/^KC-S9\.8\.1 had not started when last seen\.It had waited 4(\.\d)? min\.$/);
    // So are the marks: the tooltip and the spoken name of the last visit, and of its station in the path.
    fireEvent.click(card('KC-S9.8.3'));
    press('Larger');
    const told = () => [buttons(/^Stations of /).pop()!, screen.getByTestId('path-strip').querySelector<HTMLElement>('.now, .still, .you')!].map((el) => [el.title, el.textContent]);
    const twice = (word: string, name: string) => Array(2).fill([word, expect.stringMatching(`^${name}, ${word} [\\d.]+ min$`)]);
    expect(told()).toEqual(twice('there when last seen', 'Planner'));
    press(/^KC-S9\.8\.2/);
    expect(told()).toEqual(twice('waited for you', '!Coder'));
    press(/^KC-S4\.1\.3/);
    expect(told()).toEqual(twice('there when last seen', 'Test writer'));
    expect(log()).toHaveAccessibleName('Journal of KC-S4.1.3, Test writer');
    server.down = false;
    await pass(16 * SECOND);
    expect(foot()).toMatch(/^Follows KC-S4\.1\.3/);
  });

  it('gives its place to the path and not to the graph when there is no room', async () => {
    const { unmount } = await open(new Run('1be200', '2026-12-22T10:40:00Z'));
    const alone = () => [screen.queryByTestId('flow-graph') === null, screen.queryByTestId('path-strip') !== null];
    expect(alone()).toEqual([false, false]);
    const larger = within(pane()).getByRole('button', { name: 'Larger' });
    larger.focus();
    fireEvent.click(larger);
    expect(alone()).toEqual([true, true]);
    expect(within(pane()).getByRole('button', { name: 'Smaller' })).toHaveFocus();
    expect(screen.getByRole('list', { name: 'Path of KC-S4.1.3' })).toHaveTextContent(/Test writer, finished 4\.6 min.*QA, now 13 min.*Review, not yet/);
    press('Smaller');
    expect(alone()).toEqual([false, false]);
    // Without the terminal there is always the graph, and it is there when the terminal opens again.
    press('Larger');
    fireEvent.click(tool());
    expect(alone()).toEqual([false, false]);
    fireEvent.click(tool());
    expect(alone()).toEqual([false, false]);

    const room = (height: number) => { stage = height; act(() => resized.forEach((changed) => changed())); };
    room(567);
    expect(alone()).toEqual([true, true]);
    fireEvent.click(tool());
    expect(alone()).toEqual([false, false]);
    fireEvent.click(tool());
    expect(alone()).toEqual([true, true]);
    expect(within(pane()).queryByRole('button', { name: /Larger|Smaller/ })).toBeNull();
    room(568);
    expect(alone()).toEqual([false, false]);
    unmount();

    // The function knows the numbers of the style sheet, and every station has its place beside the terminal.
    const css = source('styles/terminal.css');
    expect(css).toMatch(/\.ov-stage \{[^}]*gap: 12px;\s+min-height: 259px;/);
    expect(css).toMatch(/\.ov-tty \{[^}]*\soverflow: auto;/);
    expect(css).toMatch(/\.ov-stage \.ov-flow \{\s+flex: 1 1 24px;/);
    expect(css).toMatch(/\.ov-box \{[^}]*flex: 1 1 0;/);
    expect([567, 568].map(hasRoomForBoth)).toEqual([false, true]);
    expect([560, 1070, 1570].map((width) => flowLayout(width, 288, {}).height)).toEqual([288, 288, 288]);
  });

  it('leaves the graph without needless scrollbars', async () => {
    serve(...busy());
    // As in a browser: the box has a border of 1 px, and a scrollbar that shows takes 6 px from the client size.
    let box = { width: 1200, height: 600 };
    const drawn = (side: 'width' | 'height') => parseFloat(document.querySelector<HTMLElement>('.ov-canvas')!.style[side]);
    const bars = () => {
      const { overflowX, overflowY } = screen.getByTestId('flow-graph').style;
      const right = (less: number) => overflowY !== 'hidden' && drawn('height') > box.height - less;
      const below = overflowX !== 'hidden' && drawn('width') > box.width - (right(0) ? 6 : 0);
      return { right: right(below ? 6 : 0), below };
    };
    const size = (prop: string, of: () => number, other: number) => jest.spyOn(HTMLElement.prototype, prop as 'clientHeight', 'get')
      .mockImplementation(function (this: HTMLElement) { return this.matches('.ov-flow') ? of() : other; });
    size('clientWidth', () => box.width - (bars().right ? 6 : 0), 1070);
    size('clientHeight', () => box.height - (bars().below ? 6 : 0), 700);
    size('offsetWidth', () => box.width + 2, 0);
    size('offsetHeight', () => box.height + 2, 0);
    size('clientLeft', () => 1, 0);
    size('clientTop', () => 1, 0);
    const watched = new Set<() => void>();
    (globalThis as any).ResizeObserver = class {
      constructor(private changed: () => void) {}
      observe() { watched.add(this.changed); }
      disconnect() { watched.delete(this.changed); }
    };
    /** The bars at the right and below, and the size of the graph, after each of three measurements. */
    const settled = (width: number, height: number) => {
      box = { width, height };
      return [1, 2, 3].map(() => {
        act(() => watched.forEach((changed) => changed()));
        return [bars().right, bars().below, drawn('width'), drawn('height')];
      });
    };
    const always = (...state: unknown[]) => [state, state, state];
    render(<CodingView />);
    await pass(100);
    expect(settled(1200, 600)).toEqual(always(false, false, 1200, 600));
    // The box shrinks when the terminal opens, or with the window. The graph has its old size for a moment, and no bar shows for it.
    fireEvent.click(tool());
    box = { width: 1100, height: 294 };
    expect([bars(), drawn('width'), drawn('height')]).toEqual([{ right: false, below: false }, 1200, 600]);
    expect(settled(1100, 294)).toEqual(always(false, false, 1100, 294));
    // Below the smallest graph it scrolls, in one direction only, and nothing is hidden behind the bar at the right.
    expect(settled(1100, 259)).toEqual(always(true, false, 1094, 274));
    box = { width: 1000, height: 259 };
    expect(bars()).toEqual({ right: true, below: false });
    expect(settled(500, 294)).toEqual(always(false, true, 560, 294));
    expect(settled(978, 260)).toEqual(always(false, false, 972, 260));
    expect(settled(1200, 600)).toEqual(always(false, false, 1200, 600));
    expect(source('styles/globals.css')).toMatch(/::-webkit-scrollbar \{\s+width: 6px;\s+height: 6px;/);
  });

  it('keeps a fault of its own in its box', async () => {
    const real = output.journalOf;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = jest.spyOn(output, 'journalOf').mockImplementation((story, ...rest) => {
      if (story.story_id === 'KC-S1.8.5') throw new Error('broken');
      return real(story, ...rest);
    });
    await open(new Run('88b2f4', '2026-12-22T13:24:35Z'), new Run('1be200', '2026-12-22T10:24:00Z'));
    fireEvent.click(card('KC-S1.8.5'));
    expect(within(pane()).getByRole('alert')).toHaveTextContent('This story cannot be shown here. Everything else goes on.');
    const time = () => card('KC-S1.8.5').querySelector('time')!.textContent;
    const before = time();
    expect(screen.getByTestId('overview-headline')).toHaveTextContent('2 stories at work, none waiting.');
    await pass(15 * SECOND);
    expect(time()).not.toBe(before);
    expect(screen.getByTestId('overview-headline')).toHaveTextContent('2 stories at work, none waiting.');
    fireEvent.click(card('KC-S4.1.3'));
    expect(log()).toHaveAccessibleName(/^Journal of KC-S4\.1\.3/);
    expect(broken).toHaveBeenCalled();
    // Without the graph the buttons are the way on. A fault of the path leaves the lines, and the paths of the other stories.
    const path = output.pathOf;
    jest.spyOn(output, 'pathOf').mockImplementation((story) => {
      if (story.story_id === 'KC-S4.1.3') throw new Error('broken');
      return path(story);
    });
    press('Larger');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(log()).toBeInTheDocument();
    press(/^KC-S1\.8\.5/);
    expect(within(pane()).getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Path of KC-S1.8.5' })).toBeInTheDocument();
    press(/^KC-S4\.1\.3/);
    expect(log()).toHaveAccessibleName(/^Journal of KC-S4\.1\.3/);
  });

  it('draws every story of the fixture at every step, with the round of overviewAt', () => {
    const show = (runs: OverviewRun[], at: number, lastSeen: number | null, chosen: string | null) => {
      const all = overviewAt({ runs }, at);
      return (
        <TerminalPane
          stories={all} shown={onGraph(all, at)} runs={runs} at={at} lastSeen={lastSeen} loading={false} places={null} chosen={chosen}
          onChoose={() => undefined} room onRoom={() => undefined} larger onLarger={() => undefined}
        />
      );
    };
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = render(show([], START, null, null));
    expect(pane()).toHaveTextContent('There is no story to show yet.');
    const kinds = new Set<string>();
    // The states that the recorded runs do not have.
    const others = [
      held('KC-S9.6.1'),
      byHand('KC-S9.6.2', [[2, 'story.story_started'], [1, 'run.run_paused']], [[1, null, 'paused']]),
      byHand('KC-S9.6.3', [[2, 'story.story_started'], [1, 'phase.end', { phase: 'CODE', next_state: 'polishing' }]], [[1, 'KC-S9.6.3', 'polishing']]),
      byHand('KC-S9.6.4', [[2, 'run.run_submitted'], [1, 'run.run_cancelled']], [[1, 'KC-S9.6.4', 'cancelled'], [1, null, 'cancelled']]),
    ];
    for (const { run_id, events, stories: ids } of [...recorded, ...others.map((run) => run.recorded)]) {
      const run = others.find(({ id }) => id === run_id) ?? new Run(run_id, events[0][0]);
      // Before the first event, after each fifth one, and at the end.
      const moments = events.filter((_, i) => i % 5 === 4 || i === events.length - 1).map(([time]) => Date.parse(time));
      for (const moment of [Date.parse(events[0][0]) - 1, ...moments]) {
        const at = moment + run.shift;
        const entry = run.entry(at);
        for (const id of ids) {
          const story = overviewAt({ runs: [entry] }, at).find(({ story_id }) => story_id === id)!;
          kinds.add(`${story.kind} ${story.visits.length > 0}`);
          jest.setSystemTime(at);
          page.rerender(show([entry], at, null, story.key));
          const last = story.visits[story.visits.length - 1];
          expect(log()).toHaveAccessibleName(['Journal of ' + id, last && (last.station ? STATION_NAMES[last.station] : last.rawState), last?.round.text].filter(Boolean).join(', '));
          expect(visits()).toHaveLength(story.visits.length);
          expect(foot()).not.toBe('');
        }
      }
    }
    expect([...kinds].sort()).toEqual([
      'cancelled false', 'cancelled true', 'done true', 'failed true', 'needs_you false', 'paused true', 'unknown true', 'waiting false', 'waiting true', 'work true',
    ]);
    expect(quiet).not.toHaveBeenCalled();
    expect(stories()).toEqual(['KC-S9.6.4 not started']);
  });

  it('is there before the first answer and with no story', async () => {
    const run = coding('KC-S9.4.1', 3);
    const server = serve();
    const { unmount } = render(<CodingView />);
    fireEvent.click(tool());
    expect(pane()).toHaveTextContent('Connecting to KIT Harness…');
    await pass(100);
    expect(pane()).toHaveTextContent('There is no story to show yet.');
    server.runs.push(run);
    await pass(6 * SECOND);
    expect(pressed(/^Stories$/)).toEqual(['KC-S9.4.1 Coder']);
    unmount();
    // With nothing at work it shows the story with the latest change, and one that starts later does not push it away.
    const next = await open(new Run('88b2f4', '2026-12-22T15:30:00Z'), new Run('ece16b', '2026-12-22T23:27:00Z'));
    expect(pressed(/^Stories$/)).toEqual(['KC-S1.8.5 done']);
    expect(foot()).toBe('This story is finished: its pull request was changed.');
    next.server.runs.unshift(coding('KC-S9.4.2', 0));
    await pass(6 * SECOND);
    expect(stories()).toEqual(['KC-S1.8.5 done', 'KC-S9.4.2 Coder']);
    expect(pressed(/^Stories$/)).toEqual(['KC-S1.8.5 done']);
  });

  it('counts the time up without drawing the lines again', async () => {
    // Each button is 150 px wide here, so seven of twelve fit into the 1070 px of the row.
    jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 150);
    jest.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return 150 * [...this.parentElement!.children].indexOf(this); });
    const twelve = Array.from({ length: 12 }, (_, i) => coding(`KC-S9.5.${i}`, 0.5 + i));
    await open(...twelve);
    expect(stories()).toHaveLength(12);
    const at = () => Math.max(0, row(/^Stories$/)!.scrollLeft); // as a browser does
    expect(at()).toBe(0);
    press(/^KC-S9\.5\.0/);
    expect(at()).toBe(12 * 150 + 40 - 1070);
    press(/^KC-S9\.5\.1 /); // is in view, so nothing moves
    expect(at()).toBe(12 * 150 + 40 - 1070);
    press(/^KC-S9\.5\.10/);
    expect(at()).toBe(150 - 40);
    press(/^KC-S9\.5\.0/);
    await pass(5 * SECOND);
    const work = jest.spyOn(output, 'journalOf');
    const changed = new Set<Node>();
    const watch = new MutationObserver((all) => all.forEach(({ target }) => changed.add(target)));
    watch.observe(pane(), { subtree: true, childList: true, characterData: true, attributes: true });
    const [seen, times] = [new Set<string | null>(), new Set<string | null>()];
    for (let i = 0; i < 10; i += 1) {
      await pass(SECOND);
      seen.add(foot());
      times.add(visits().pop()!);
    }
    watch.disconnect();
    expect([seen.size, times.size]).toEqual([10, 10]);
    expect([...changed].every((node) => (node.parentElement ?? (node as Element)).closest('time, [data-testid="terminal-foot"]'))).toBe(true);
    expect(work.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('is a log that does not speak, and moves only its mark', async () => {
    await open(...busy());
    expect(log()).toHaveAttribute('role', 'log');
    expect(log()).toHaveAttribute('aria-live', 'off');
    expect(log()).toHaveAttribute('tabindex', '0');
    expect(log()).toHaveClass('selectable');
    const moving: string[] = [];
    postcss.parse(source('styles/terminal.css')).walkDecls(/^(animation|transition)/, ({ parent }) => {
      const { selector, parent: media } = parent as Rule;
      moving.push(`${(media as AtRule).name} ${(media as AtRule).params}: ${selector}`);
    });
    expect(moving).toEqual(['media (prefers-reduced-motion: no-preference): .ov-cursor']);
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const tones = [...source('styles/terminal.css').matchAll(/\.ov-(?:line|tty)[^{}]*\{[^}]*?\scolor: (#\w{6});/g)].map(([, tone]) => tone);
    expect(tones).toHaveLength(7);
    for (const tone of tones) expect((light(tone) + 0.05) / (light('#12121a') + 0.05)).toBeGreaterThan(4.5);
    // jest loads no style sheet, so nothing else would tell that the app forgot this one.
    expect(source('index.tsx')).toMatch(/overview\.css';\nimport '\.\/styles\/terminal\.css';/);
  });
});
