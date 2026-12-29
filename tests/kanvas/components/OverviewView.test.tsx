/**
 * KC-S2.1.13: the Coding tab opens on the master flow of all stories. The harness below replays real runs
 * (the fixture of KC-S2.1.10), each from a moment of its own, and a few made by hand for what no run holds.
 */

import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import * as places from '../../../renderer/components/features/coding/flowLayout';
import { useUIStore } from '../../../renderer/store/uiStore';
import { installHarnessApi } from '../fixtures/harness/mockHarness';

type Row = [time: string, story: string | null, type: string, payload?: Record<string, unknown>];
type Reply = [time: string, story: string | null, state: string, reason?: string];
interface Recorded { run_id: string; created_at: string; stories: string[]; events: Row[]; replies: Reply[] }

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = new Date(2026, 11, 23, 15, 0).getTime();
const FAILED = { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };
const STATES: Record<string, string> = {
  REFINE: 'refining', PLAN: 'planning', TEST_WRITE: 'test_writing', CODE: 'coding', QA_FUNC: 'qa_functional', REVIEW: 'reviewing',
};
const recorded: Recorded[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
const source = (path: string) => readFileSync(join(process.cwd(), 'renderer', path), 'utf8');
const style = (name: string) => postcss.parse(source(`styles/${name}.css`));

interface Declared { selector: string; prop: string; value: string; weight: number }
/** Every declaration of the two style sheets, the one that wins last. */
const read = () => ['globals', 'overview'].flatMap((name) => {
  const found: Declared[] = [];
  style(name).walkDecls(({ parent, prop, value }) => {
    if (parent?.type !== 'rule' || (parent.parent as AtRule).name === 'keyframes') return;
    for (const selector of (parent as Rule).selectors.filter((s) => !s.includes('::'))) {
      const parts = selector.match(/[.:#[]/g) ?? [];
      found.push({ selector, prop, value, weight: 100 * parts.length + selector.split(/[ >]+/).length });
    }
  });
  return found;
}).sort((a, b) => a.weight - b.weight);
let declared: Declared[] | undefined;

/** What the style sheets say of an element, its tones filled in. What it does not say itself comes from its parent. */
function look(el: Element, prop: string, own = false): string {
  declared ??= read();
  const mine = declared.filter((d) => d.prop === prop && el.matches(d.selector)).pop();
  if (!mine) return own || !el.parentElement ? '' : look(el.parentElement, prop);
  return mine.value.replace(/var\((--[\w-]+)(?:, ([^()]+\([^()]*\)))?\)/g, (_, name, other = '') => look(el, name) || other);
}

type Colour = [number, number, number, number];
const colours = (value: string): Colour[] =>
  (value.match(/#[\da-f]{6}|rgba?\([^)]*\)/gi) ?? []).map((c) =>
    (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g)!.map(Number)) as Colour);
const over = (under: Colour, [r, g, b, a = 1]: Colour): Colour => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)).concat(1) as Colour;
const light = (c: Colour) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The ground of a text: the backgrounds of all that it stands in, and for the sign of a station its hexagon. */
function groundOf(el: Element): Colour {
  const around: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) around.unshift(look(at, 'background', true));
  for (const shape of el.closest('.ov-station svg')?.querySelectorAll('.back, .edge') ?? []) around.push(look(shape, 'fill'));
  // Of the layers of one background the first is on top.
  return around.flatMap((value) => colours(value).reverse()).reduce(over, [255, 255, 255, 1]);
}

/** A run that is at `moment` (UTC) of its record when the test starts. It goes on from there. */
class Run {
  /** So far the clock of the harness is ahead of the app's. */
  ahead = 0;
  constructor(readonly recorded: Recorded, readonly shift: number) {}
  get id() { return this.recorded.run_id; }
  time = (text: string) => Date.parse(text) + this.shift;

  past<T extends Row | Reply>(rows: T[]): T[] {
    return rows.filter(([time]) => this.time(time) <= Date.now());
  }

  /** The state of a story as the harness answers it: that of its last step or of its last reply. */
  state(id: string): { state: string; reason: string } {
    const steps = this.past(this.recorded.events).filter(([, story, type]) => story === id && type.startsWith('phase.'));
    const replies = this.past(this.recorded.replies).filter(([, story]) => story === id);
    const [step, reply] = [steps[steps.length - 1], replies[replies.length - 1]];
    if (!step || (reply && reply[0] >= step[0])) return { state: reply?.[2] ?? 'queued', reason: reply?.[3] ?? '' };
    return { state: String(step[3]!.next_state ?? STATES[String(step[3]!.phase)] ?? step[3]!.phase).toLowerCase(), reason: reply?.[3] ?? '' };
  }

  answer() {
    const status = this.past(this.recorded.replies).filter(([, story]) => story === null).pop();
    const stories: unknown = this.recorded.stories.map((id) => {
      const { state, reason } = this.state(id);
      return { story_id: id, title: `Title of ${id}`, state, reason, questions: state === 'blocked' ? ['Which of the two?'] : [] };
    });
    return { run_id: this.id, status: status?.[2] ?? 'running', created_at: new Date(this.time(this.recorded.created_at)).toISOString(), stories };
  }

  frames() {
    return this.past(this.recorded.events).map(([time, story, type, payload], i) => {
      const timestamp = new Date(this.time(time) + this.ahead).toISOString();
      const data = {
        run_id: this.id, event_type: `kit.${type}`, timestamp, correlation_id: story,
        payload: { ...(story ? { story_id: story } : {}), ...payload },
      };
      return { schema_version: '1', event: 'feature_bus', event_id: `${this.id}#${i}`, timestamp, data };
    });
  }
}

/** A real run from `moment` on. */
function real(part: string, moment: string): Run {
  const run = recorded.find(({ run_id }) => run_id.includes(part))!;
  return new Run(run, START - Date.parse(moment));
}

let made = 0;
/** A run made by hand. The times of its rows are in minutes before the start of the test. */
function byHand(stories: string[], events: [number, string | null, string, Record<string, unknown>?][], replies: [number, string | null, string, string?][] = []): Run {
  const time = (minutes: number) => new Date(START - minutes * MINUTE).toISOString();
  const first = Math.max(...events.map(([m]) => m));
  made += 1;
  return new Run({
    run_id: `20261223T100000-${String(made).padStart(6, '0')}`,
    created_at: time(first),
    stories,
    events: events.map(([m, ...rest]): Row => [time(m), ...rest]),
    replies: [[time(first), null, 'running'], ...replies.map(([m, ...rest]): Reply => [time(m), ...rest])],
  }, 0);
}

/** One story that came to a station by the usual steps, each a minute long, and is there for `minutes`. */
function storyAt(id: string, phase: string, minutes: number): Run {
  const steps = Object.keys(STATES).slice(0, Object.keys(STATES).indexOf(phase) + 1);
  const rows = steps.map((step, i): [number, string, string, Record<string, unknown>] => [minutes + steps.length - 1 - i, id, 'phase.start', { phase: step }]);
  return byHand([id], [[minutes + steps.length, id, 'story.story_started'], ...rows]);
}

type Then = [minutes: number, type: string, payload: Record<string, unknown>, reason?: string];
/** A story whose pull request opened 60 minutes ago, and what came after it, with the reason that the harness then gives. */
function afterPr(id: string, ...then: Then[]): Run {
  const rows = then.map(([minutes, type, payload]): [number, string, string, Record<string, unknown>] => [minutes, id, type, payload]);
  const reasons = then.flatMap(([minutes, , , reason]): [number, string, string, string][] => (reason ? [[minutes, id, 'done', reason]] : []));
  return byHand([id], [
    [70, id, 'story.story_started'], [65, id, 'phase.start', { phase: 'REVIEW' }], [60, id, 'phase.end', { phase: 'REVIEW', next_state: 'pr_open' }],
    [60, id, 'story.pr_opened', { url: 'https://git.example/pull/12' }], [60, null, 'run.terminal', { status: 'done' }], ...rows,
  ], [[60, id, 'done'], [60, null, 'done'], ...reasons]);
}
/** A change that was asked for, began, and came to the Coder. */
const asked = (minutes: number): Then => [minutes, 'story.revise_requested', { number: 1 }, 'revise 1 running'];
const CHANGE: Then[] = [
  asked(30), [20, 'story.revise_started', { number: 1 }], [20, 'phase.start', { phase: 'CODE' }],
];

/** One story of each kind: six at the Coder, and four at the Pull request. */
function everyKind(): Run[] {
  const end = (state: string) => (id: string, minutes: number, ...then: [number, string | null, string, Record<string, unknown>?][]) => byHand(
    [id], [[40, id, 'story.story_started'], [39, id, 'phase.start', { phase: 'CODE' }], [minutes, id, 'phase.end', { phase: 'CODE', next_state: state }], ...then]);
  const paused = storyAt('KC-S9.9.4', 'CODE', 8);
  paused.recorded.events.push([new Date(START - MINUTE).toISOString(), null, 'run.run_paused']);
  paused.recorded.replies.push([new Date(START - MINUTE).toISOString(), null, 'paused']);
  return [
    end('cancelled')('KC-S9.9.6', 5, [5, null, 'run.terminal', { status: 'cancelled' }]),
    end('failed')('KC-S9.9.5', 5, [5, null, 'run.terminal', { status: 'failed' }]),
    paused,
    end('failed')('KC-S9.9.3', 0.1), // self-repair looks at it
    storyAt('KC-S9.9.2', 'CODE', 1),
    end('blocked')('KC-S9.9.1', 3, [3, null, 'run.terminal', { status: 'done' }]),
    afterPr('KC-S9.9.9', asked(5), [4, 'story.revise_refused', { why: 'it is closed' }, 'revise refused: it is closed']),
    afterPr('KC-S9.9.8', ...CHANGE, [5, 'story.pr_revised', { number: 1 }, 'revised']),
    afterPr('KC-S9.9.7', asked(5), [4, 'story.revise_crashed', { error: 'no session' }, 'revise crashed: no session']),
    afterPr('KC-S9.9.0', [5, 'story.revise_requested', { number: 1 }, 'revise interrupted by a restart: harness_revise_pr resumes it']),
  ];
}

const CLUSTER = {
  core: { ok: true }, devops_agent: { ok: true },
  engines: { refiner: { model: 'kit-planner' }, planner: { model: 'kit-builder-large' }, coder: { model: 'kit-builder' },
    'test-writer': { model: 'kit-tester' }, reviewer: { model: 'kit-reviewer' } },
};

function serve(...runs: Run[]) {
  const server = { runs, down: false, code: 'HARNESS_OFFLINE', cluster: CLUSTER as unknown, calls: [] as string[], broken: '' };
  const call = async (kind: string, answer: () => unknown): Promise<unknown> => {
    server.calls.push(kind);
    return server.down ? { success: false, error: { code: server.code, message: 'No answer' } } : { success: true, data: JSON.parse(JSON.stringify(answer())) };
  };
  const find = (id: string) => server.runs.find((run) => run.id === id)!;
  installHarnessApi({
    listRuns: () => call('list', () => server.runs.map((run) => {
      const { stories, ...head } = run.answer();
      const states = (stories as { state: string }[]).map((s) => s.state);
      return { ...head, repos: ['kit'], stories: Object.fromEntries(states.map((state) => [state, states.filter((s) => s === state).length])) };
    })),
    getRun: (id: string) => call('reply', () => (id === server.broken ? { ...find(id).answer(), stories: undefined } : find(id).answer())),
    events: (id: string, cursor: string | null) => call('events', () => {
      const all = find(id).frames();
      const frames = all.slice(all.findIndex((f) => f.event_id === cursor) + 1);
      return { run_id: id, resumed_after: cursor, frames, cursor: all[all.length - 1]?.event_id ?? cursor };
    }),
    getStory: (_run: string, id: string) => call('story', () => ({ story_id: id, title: `Title of ${id}`, state: 'coding', story: { id }, plan: null, evidence: null })),
    clusterStatus: () => call('cluster', () => server.cluster),
  });
  return server;
}

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** `ms` later: the clock jumps, and the last ten seconds pass, so that every timer runs once more. */
async function later(ms: number) {
  jest.setSystemTime(Date.now() + ms - 10 * SECOND);
  await pass(10 * SECOND);
}
/** Let `n` seconds pass one by one, so that React draws after each, and give what `look` saw each time. */
async function seconds<T>(n: number, look: () => T): Promise<T[]> {
  const seen: T[] = [];
  for (let i = 0; i < n; i += 1) {
    await pass(SECOND);
    seen.push(look());
  }
  return seen;
}
/** Open the tab on these runs, and let every first answer come. */
async function open(...runs: Run[]) {
  const server = serve(...runs);
  const page = render(<CodingView />);
  await pass(100);
  return { server, ...page };
}

let size = { width: 1070, height: 560 };
let resized: () => void = () => undefined;
const text = (id: string) => screen.getByTestId(id).textContent;
const cards = () => screen.queryAllByTestId(/^flow-card-/);
const card = (story: string) => screen.getByTestId(`flow-card-${story}`);
const station = (name: string) => screen.getByRole('img', { name: new RegExp(`^${name}: `) }).getAttribute('aria-label');
const lines = (kind: string) =>
  [...document.querySelectorAll(`path.${kind}`)].map((line) => line.getAttribute('data-line')).sort();
/** Every button and text of the graph that has a place: left, top, width, height. */
const box = (el: Element) => (['left', 'top', 'width', 'height'] as const).map((side) => parseFloat((el as HTMLElement).style[side]));

/** Six stories of five real runs, at once. */
const busy = () => [
  real('a439db', '2026-11-24T15:28:00Z'), // Review, and QA
  real('1be200', '2026-12-22T10:24:00Z'), // Test writer
  real('88b2f4', '2026-12-22T13:24:00Z'), // Coder, back from QA
  real('ece16b', '2026-12-22T22:45:30Z'), // the pause of self-repair
  real('c28ff9', '2026-12-20T11:57:00Z'), // cancelled two minutes ago
];

describe('Overview of the Coding tab (KC-S2.1.13)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    size = { width: 1070, height: 560 };
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.width);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height);
    (globalThis as any).ResizeObserver = class {
      constructor(changed: () => void) { resized = changed; }
      observe() {}
      disconnect() {}
    };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(() => {
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
  });

  it('opens on the Overview, and the switch to the board is kept', async () => {
    const { server, unmount } = await open(...busy());
    expect(screen.getByTestId('coding-overview')).toBeInTheDocument();
    expect(screen.queryByTestId('coding-board')).not.toBeInTheDocument();
    const [overview, board] = within(screen.getByRole('group', { name: 'View' })).getAllByRole('button');
    expect([overview, board].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Overview', 'true'], ['Board', 'false']]);

    board.focus();
    fireEvent.click(board);
    await pass(100);
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
    expect(screen.queryByTestId('coding-overview')).not.toBeInTheDocument();
    expect(screen.getByTestId('lanes-header')).toBeInTheDocument();
    expect(board).toHaveFocus();
    server.calls.length = 0;
    await pass(20 * SECOND);
    expect(server.calls).not.toContain('events'); // the Overview asks for nothing while it is not on screen

    unmount();
    render(<CodingView />);
    await pass(100);
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    await pass(100);
    expect(screen.getByTestId('coding-overview')).toBeInTheDocument();
    expect(screen.queryByTestId('lanes-header')).not.toBeInTheDocument();
  });

  it('shows each story as a button at the place of its station', async () => {
    const { unmount } = await open(...busy());
    const layout = places.flowLayout(size.width, size.height, { queue: 1, tests: 1, coder: 2, qa: 1, review: 1 });
    const expected = {
      'KC-S4.3.2': ['queue', 0, 'S4.3.2', '30s', 'self-repair pause'],
      'KC-S4.1.3': ['tests', 0, 'S4.1.3', '2m', 'Title of KC-S4.1.3'],
      'KC-S1.8.5': ['coder', 0, 'S1.8.5', '2m', '4 criteria failed'],
      'KC-S1.3.193': ['coder', 1, 'S1.3.193', '–', 'at Coder'],
      'KC-S1.3.108': ['qa', 0, 'S1.3.108', '4m', 'Title of KC-S1.3.108'],
      'KC-S1.3.107': ['review', 0, 'S1.3.107', '2m', 'Title of KC-S1.3.107'],
    } as const;
    expect(cards()).toHaveLength(Object.keys(expected).length);
    for (const [id, [key, nth, ...words]] of Object.entries(expected)) {
      const { x, y, width, height } = layout.stations[key].cards[nth];
      expect(card(id).tagName).toBe('BUTTON');
      expect([id, box(card(id))]).toEqual([id, [x, y, width, height]]);
      expect([...card(id).children].map((part) => part.textContent)).toEqual(words);
    }
    expect(card('KC-S1.8.5')).toHaveAccessibleName('KC-S1.8.5, Coder, round 2 of the change, 4 criteria failed');
    expect(card('KC-S1.8.5').title).toMatch(/^KC-S1\.8\.5: Title of KC-S1\.8\.5\nCoder, round 2 of the change\n4 criteria failed\nRun from /);
    expect(card('KC-S1.3.193')).toHaveAccessibleName('KC-S1.3.193, Coder, round 3, stopped');
    expect(places.FLOW_STATIONS.map(({ name }) => station(name))).toEqual([
      'Queue: 1 story, for a free place', 'Set up: 0 stories, workspace', 'Refiner: 0 stories, kit-planner',
      'Planner: 0 stories, kit-builder-large', 'Plan gate: 0 stories, policy or you', 'Test writer: 1 story, kit-tester',
      'Coder: 1 story, kit-builder', 'QA: 1 story, tests run, no model', 'Review: 1 story, kit-reviewer', 'Pull request: 0 stories, DevOps Agent',
    ]);
    expect([...document.querySelectorAll('.ov-station')].map((el) => el.className.split(' ')[1])).toEqual(
      ['waiting', '', '', '', '', 'work', 'work', 'work', 'work', '']);
    // The reading order, and with it that of the Tab key, is the order of the way.
    const order = [...document.querySelectorAll('[data-testid^="station-"], [data-testid^="flow-card-"]')].map((el) => el.getAttribute('data-testid'));
    expect(order.indexOf('flow-card-KC-S1.8.5')).toBe(order.indexOf('station-coder') + 1);
    expect(order.indexOf('station-qa')).toBe(order.indexOf('flow-card-KC-S1.3.193') + 1);

    // A window of 1100 px: an id and a time fill the line, so only a title gives way to the time.
    size = { width: 770, height: 640 };
    act(() => resized());
    expect(['KC-S1.8.5', 'KC-S4.3.2', 'KC-S4.1.3', 'KC-S1.3.193'].map((id) => [...card(id).children].map((part) => part.textContent))).toEqual([
      ['S1.8.5', '4 criteria failed'], ['S4.3.2', 'self-repair pause'], ['S4.1.3', '2m', 'Title of KC-S4.1.3'], ['S1.3.193', '–', 'at Coder'],
    ]);
    unmount();

    // Two attempts of one story: only the start of the run tells them apart.
    await open(storyAt('KC-S9.1.4', 'CODE', 3), storyAt('KC-S9.1.4', 'QA_FUNC', 3), storyAt('KC-S9.1.5', 'CODE', 2));
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual([
      'KC-S9.1.4, Coder, Run from 23 Dec, 14:53', 'KC-S9.1.5, Coder', 'KC-S9.1.4, QA, Run from 23 Dec, 14:52',
    ]);
  });

  it('moves only the lines into a station at work', async () => {
    const { unmount } = await open(...busy(), storyAt('KC-S9.1.1', 'REFINE', 1));
    expect(lines('moving')).toEqual(['coder-qa', 'gate-tests', 'qa-coder', 'setup-refiner']);
    expect(lines('back')).toEqual(['qa-coder']);
    expect(lines('work')).toEqual(['coder-qa', 'gate-tests', 'setup-refiner']);
    // The record of KC-S1.3.107 leaves out its steps between Refiner and Review: no line goes from one to the other.
    const drawn = () => [...document.querySelectorAll('.ov-lines path')].map((line) => line.getAttribute('data-line')).sort();
    const usual = drawn();
    expect(usual).toEqual([
      'coder-qa', 'coder-tests', 'gate-tests', 'planner-gate', 'pr-coder', 'qa-coder', 'qa-review', 'queue-setup',
      'refiner-planner', 'review-coder', 'review-pr', 'setup-refiner', 'tests-coder', 'tests-qa',
    ]);
    expect(card('KC-S1.3.107')).toHaveClass('work');
    expect(card('KC-S1.3.107')).toHaveAccessibleName('KC-S1.3.107, Review');
    expect(screen.getByTestId('station-review')).toHaveClass('work');
    expect(lines('loop')).toEqual(['coder-tests', 'pr-coder', 'qa-coder', 'review-coder']);
    expect(document.querySelectorAll('.ov-station .pulse')).toHaveLength(0);
    unmount();

    // A change to an open pull request; a story that Review sent back to the Test writer, where no line goes.
    const answered = byHand(['KC-S9.1.2'], [
      [9, 'KC-S9.1.2', 'story.story_started'], [8, 'KC-S9.1.2', 'phase.start', { phase: 'REVIEW' }],
      [5, 'KC-S9.1.2', 'phase.end', { phase: 'REVIEW', next_state: 'test_writing' }], [5, 'KC-S9.1.2', 'phase.start', { phase: 'TEST_WRITE' }],
    ]);
    const second = await open(real('88b2f4', '2026-12-22T13:15:00Z'), answered);
    expect(lines('change')).toEqual(['pr-coder']);
    expect(lines('back')).toEqual([]);
    expect(lines('moving')).toEqual(['pr-coder']);
    expect(drawn()).toEqual(usual);
    expect(card('KC-S9.1.2')).toHaveTextContent('sent back by Review');
    const stroke = (line: string) => look(document.querySelector(`[data-line="${line}"]`)!, 'stroke');
    expect(['pr-coder', 'tests-coder'].map(stroke)).toEqual(['#8B78F5', 'rgba(0, 0, 0, 0.2)']);
    // Along the line, from its beginning to its end.
    expect(source('styles/overview.css')).toMatch(/@keyframes ov-crawl \{\s+to \{\s+stroke-dashoffset: -24;/);
    second.unmount();

    // Self-repair started this one again with its plan: from Set up to the Test writer, and not through the Plan gate.
    const again = await open(byHand(['KC-S9.1.6'], [[4, 'KC-S9.1.6', 'story.story_started'], [3, 'KC-S9.1.6', 'phase.start', { phase: 'TEST_WRITE' }]]));
    expect(card('KC-S9.1.6')).toHaveAccessibleName('KC-S9.1.6, Test writer');
    expect(lines('moving')).toEqual([]);
    expect(drawn()).toEqual(usual);
    again.unmount();

    // It is violet at every station of the change, and red when a station sent it back.
    for (const [moment, line, tone, colour] of [
      ['13:20', 'coder-qa', 'change', '#8B78F5'], ['13:24', 'qa-coder', 'back', '#EF4444'], ['13:31', 'qa-review', 'change', '#8B78F5'],
      ['12:45', 'tests-coder', 'work', '#1A8AF6'],
    ]) {
      const page = await open(real('88b2f4', `2026-12-22T${moment}:00Z`));
      expect([moment, lines('moving'), lines(tone), stroke(line)]).toEqual([moment, [line], [line], colour]);
      page.unmount();
    }

    // Three stories came by one line. It has the tone of the one at work, then of the one that needs the user.
    const asks = storyAt('KC-S9.1.6', 'CODE', 8);
    asks.recorded.events.push([new Date(START - MINUTE).toISOString(), 'KC-S9.1.6', 'phase.end', { phase: 'CODE', next_state: 'blocked' }]);
    const paused = everyKind()[2];
    const shared = await open(paused, asks, storyAt('KC-S9.1.7', 'CODE', 2));
    expect([lines('work'), lines('you'), lines('held'), lines('moving')]).toEqual([['tests-coder'], [], [], ['tests-coder']]);
    shared.unmount();
    const both = await open(paused, asks);
    expect([lines('work'), lines('you'), lines('held'), lines('moving')]).toEqual([[], ['tests-coder'], [], []]);
    both.unmount();

    await open(real('c28ff9', '2026-12-20T11:57:00Z'));
    expect(lines('moving')).toEqual([]);
    expect(drawn()).toEqual(usual);
  });

  it('has no animation with reduced motion', () => {
    const moving: string[] = [];
    style('overview').walkDecls(/^(animation|transition)/, (decl) => {
      const rule = decl.parent as Rule;
      const media = rule.parent as AtRule;
      expect(`@${media.name} ${media.params}`).toBe('@media (prefers-reduced-motion: no-preference)');
      moving.push(rule.selector);
    });
    expect(moving).toEqual(['.ov-lines .moving', '.ov-station .pulse']);
  });

  it('reads well in the light and in the dark theme', async () => {
    size = { width: 1570, height: 840 };
    const faint: unknown[] = [];
    const seen = new Set<string>();
    const readAll = () => {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark);
        for (const el of screen.getByTestId('coding-view').querySelectorAll('*')) {
          const words = [...el.childNodes].map((node) => (node.nodeType === Node.TEXT_NODE ? node.textContent : '')).join('').trim();
          if (!words || el.closest('.sr-only')) continue;
          const ground = groundOf(el);
          const [a, b] = [light(over(ground, colours(look(el, el.tagName === 'text' ? 'fill' : 'color'))[0])), light(ground)].sort((x, y) => y - x);
          seen.add(words);
          if ((a + 0.05) / (b + 0.05) < 4.5) faint.push([dark ? 'dark' : 'light', words, el.className, (a + 0.05) / (b + 0.05)]);
        }
        expect(light(groundOf(cards()[0].querySelector('span')!)) > 0.1).toBe(!dark);
        expect(light(groundOf(screen.getByRole('heading', { name: 'Coding' }))) > 0.5).toBe(!dark);
      }
    };
    // Waiting, paused, cancelled and done; then the others.
    const { unmount } = await open(...everyKind().filter((_, i) => [0, 2, 3, 7].includes(i)));
    readAll();
    unmount();
    const { server } = await open(...everyKind(), real('ece16b', '2026-12-22T22:59:40Z'), storyAt('KC-S9.9.10', 'QA_FUNC', 3));
    readAll();
    server.down = true;
    await pass(12 * SECOND);
    readAll();
    expect(faint).toEqual([]);
    expect([...seen]).toEqual(expect.arrayContaining([
      'KIT Harness', 'Coding', 'Overview', 'Board', 'Harness answers', '2 stories need you', '2 failed', 'Queue', 'sent back', '+ 4 more',
      'paused', 'failed, self-repair looks at it', 'stopped', 'done', 'Your answer', 'PR change', 'Title of KC-S9.9.2',
      '2', '4', '1', '!', '✓', 'KIT Harness is offline.', 'Retry',
    ]));
    // jest loads no style sheet, so nothing else would tell that the app forgot this one.
    expect(source('index.tsx')).toMatch(/import '\.\/styles\/globals\.css';\nimport '\.\/styles\/overview\.css';/);
  });

  it('puts what needs you first', async () => {
    const gate = byHand(['KC-S9.2.1'], [
      [9, 'KC-S9.2.1', 'story.story_started'], [8, 'KC-S9.2.1', 'phase.start', { phase: 'REFINE' }],
      [6, 'KC-S9.2.1', 'phase.end', { phase: 'REFINE', next_state: 'planning' }], [6, 'KC-S9.2.1', 'phase.start', { phase: 'PLAN' }],
      [3, 'KC-S9.2.1', 'phase.end', { phase: 'PLAN', next_state: 'awaiting_plan_approval' }],
    ]);
    const { unmount } = await open(gate, storyAt('KC-S9.2.2', 'CODE', 4), storyAt('KC-S9.2.3', 'CODE', 9));
    expect(text('overview-headline')).toBe('1 story needs you. 2 stories at work, none waiting.');
    expect(look(screen.getByText('1 story needs you'), 'background')).toBe('#F59E0B');
    expect(look(card('KC-S9.2.1'), 'background')).toBe('#F59E0B');
    expect(card('KC-S9.2.1')).toHaveClass('needs_you');
    expect(card('KC-S9.2.1')).toHaveAccessibleName('KC-S9.2.1, Plan gate, Approve plan');
    expect(screen.getByTestId('station-gate')).toHaveClass('needs_you');
    expect(document.querySelectorAll('.pulse')).toHaveLength(1);
    expect(lines('you')).toEqual(['planner-gate']);
    expect(lines('moving')).toEqual(['tests-coder']);
    // The one that is there longest stands nearest to the station.
    expect(box(card('KC-S9.2.3'))[1]).toBeLessThan(box(card('KC-S9.2.2'))[1]);
    unmount();

    // A question in a run that has ended: 107 opened its pull request half an hour before, so it has no card.
    const question = await open(real('a439db', '2026-11-24T16:04:00Z'));
    expect(text('overview-headline')).toBe('1 story needs you. Nothing is at work.');
    expect(cards().map((c) => c.textContent)).toEqual(['S1.3.10842sYour answer']);
    expect(document.querySelectorAll('.pulse')).toHaveLength(0);
    expect(lines('moving')).toEqual([]);
    question.unmount();

    // It stands before a story at work that is there longer.
    const longer = await open(real('a439db', '2026-11-24T16:04:00Z'), storyAt('KC-S9.2.4', 'CODE', 20));
    expect(cards().map((c) => c.textContent)).toEqual(['S1.3.10842sYour answer', 'S9.2.420mTitle of KC-S9.2.4']);
    expect(screen.getByTestId('station-coder')).toHaveClass('needs_you');
    expect(lines('moving')).toEqual(['tests-coder']);
    longer.unmount();

    // One of each kind. Those that have no room are named in the same order.
    size = { width: 1570, height: 840 };
    await open(...everyKind());
    expect(cards().map((c) => c.getAttribute('data-testid'))).toEqual(['1', '2', '0', '7'].map((n) => `flow-card-KC-S9.9.${n}`));
    expect(card('KC-S9.9.0')).toHaveTextContent(/Resume$/);
    expect(screen.getAllByRole('button', { name: /more at/ }).map((more) => more.title.split('\n'))).toEqual([
      ['KC-S9.9.3', 'KC-S9.9.4', 'KC-S9.9.5', 'KC-S9.9.6'], ['KC-S9.9.8', 'KC-S9.9.9'],
    ]);
  });

  it('opens the story view on a click, and Back leads to the same Overview', async () => {
    const view = () => fireEvent.click(screen.getByText('Open the story view'));
    const { server, unmount } = await open(...busy());
    expect(document.body).toHaveFocus();
    fireEvent.click(card('KC-S1.8.5'));
    view();
    await pass(100);
    expect(screen.getByTestId('story-run-view')).toHaveTextContent('KC-S1.8.5 · run 20261222T101240-88b2f4');
    expect(screen.queryByTestId('flow-graph')).not.toBeInTheDocument();
    server.calls.length = 0;
    fireEvent.click(screen.getByText('← Overview'));
    expect(cards()).toHaveLength(6); // at once, without a new start
    expect(screen.getByText('Open the story view')).toHaveFocus();
    expect(server.calls).toEqual([]);

    // After that the focus is the user's, also when the graph was away in between.
    const board = screen.getByRole('button', { name: 'Board' });
    board.focus();
    await pass(10 * SECOND);
    expect(board).toHaveFocus();
    server.code = 'HARNESS_UNAUTHORIZED';
    server.down = true;
    await pass(6 * SECOND);
    expect(screen.queryByTestId('flow-graph')).not.toBeInTheDocument();
    server.down = false;
    await pass(6 * SECOND);
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(board).toHaveFocus();

    // The switch says Overview, so a click on it closes the story view too. The focus stays on the switch.
    const overview = screen.getByRole('button', { name: 'Overview' });
    fireEvent.click(card('KC-S1.3.108'));
    view();
    await pass(100);
    expect(screen.getByTestId('story-run-view')).toBeInTheDocument();
    expect(overview).toHaveAttribute('aria-pressed', 'true');
    server.calls.length = 0;
    overview.focus();
    fireEvent.click(overview);
    expect(screen.queryByTestId('story-run-view')).not.toBeInTheDocument();
    expect(cards()).toHaveLength(6);
    expect(overview).toHaveFocus();
    expect(server.calls).toEqual([]);
    unmount();

    // A story at the Plan gate, and one whose card is gone in the meantime: its details are still there.
    const gate = byHand(['KC-S9.2.5'], [
      [9, 'KC-S9.2.5', 'story.story_started'], [8, 'KC-S9.2.5', 'phase.start', { phase: 'PLAN' }],
      [3, 'KC-S9.2.5', 'phase.end', { phase: 'PLAN', next_state: 'awaiting_plan_approval' }],
    ]);
    await open(gate, afterPr('KC-S9.2.6', ...CHANGE, [5, 'story.pr_revised', { number: 1 }, 'revised']));
    fireEvent.click(card('KC-S9.2.5'));
    view();
    await pass(100);
    expect(screen.getByTestId('story-run-view')).toHaveTextContent('KC-S9.2.5');
    fireEvent.click(screen.getByText('← Overview'));
    fireEvent.click(card('KC-S9.2.6'));
    view();
    await later(2 * MINUTE);
    fireEvent.click(screen.getByText('← Overview'));
    expect(cards()).toHaveLength(1);
    expect(screen.getByText('Open the story view')).toHaveFocus();
  });

  it('leads to the board where only the board can help', async () => {
    const held = byHand(['KC-S9.3.1', 'KC-S9.3.2'], [[4, null, 'run.run_proposed', { stories: ['KC-S9.3.1', 'KC-S9.3.2'] }]], [[4, null, 'awaiting_approval']]);
    size = { width: 1070, height: 400 }; // one card deep
    await open(held);
    expect(text('overview-headline')).toBe('1 run needs you. Nothing is at work.');
    expect(cards()).toHaveLength(0);
    const more = screen.getByRole('button', { name: '2 more at Queue, on the board' });
    expect(more).toHaveTextContent('+ 2 more');
    expect(more.title).toBe('KC-S9.3.1\nKC-S9.3.2');
    fireEvent.click(more);
    await pass(100);
    expect(screen.getByTestId(`run-proposal-${held.id}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    await pass(100);
    size = { width: 1070, height: 560 };
    act(() => resized());
    expect(card('KC-S9.3.1')).toHaveAccessibleName('KC-S9.3.1, Queue, Approve run');
    fireEvent.click(card('KC-S9.3.1'));
    fireEvent.click(within(screen.getByTestId('overview-detail')).getByText('Decide on the board'));
    await pass(100);
    expect(screen.getByTestId(`run-proposal-${held.id}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    act(() => useUIStore.getState().setCodingFocusRunId(held.id)); // the link of Kanvas
    await pass(100);
    expect(screen.getByTestId('coding-focused-run')).toHaveTextContent('waiting for your approval below');
    expect(screen.getByTestId(`run-proposal-${held.id}`)).toBeInTheDocument();
    act(() => useUIStore.getState().setCodingFocusRunId(null));
    expect(useUIStore.getState().codingView).toBe('board');
  });

  it('has a pill for each service', async () => {
    const pills = () => screen.getAllByTestId('health-pill').map((pill) => [pill.textContent, pill.querySelector('i')!.className]);
    const { server } = await open(...busy());
    expect(pills()).toEqual([['Harness answers', 'ok'], ['Model gateway answers', 'ok'], ['DevOps Agent answers', 'ok']]);
    server.cluster = { litellm: { ok: true }, devops_agent: { ok: false } };
    await pass(30 * SECOND);
    expect(pills()).toEqual([['Harness answers', 'ok'], ['Model gateway answers', 'ok'], ['DevOps Agent does not answer', 'bad']]);
    server.down = true;
    await pass(11 * SECOND);
    expect(pills()).toEqual([['Harness does not answer', 'bad'], ['Model gateway: not known', ''], ['DevOps Agent: not known', '']]);
  });

  it('stands still and speaks of the past when offline', async () => {
    const scheduled = { ...CLUSTER, scheduling: { open_stories: { used: 5, limit: 5 } } };
    const server = serve(...busy());
    server.cluster = scheduled;
    const { unmount } = render(<CodingView />);
    await pass(100);
    const pale = () => look(screen.getByTestId('flow-graph'), 'opacity', true);
    expect(pale()).toBe('');
    server.down = true;
    await pass(12 * SECOND);
    expect(screen.getByTestId('overview-offline')).toHaveTextContent(/^KIT Harness is offline\. Showing the last known state, from 1\d s ago\.Retry$/);
    expect(screen.getByTestId('overview-headline').parentElement!.parentElement).toContainElement(screen.getByTestId('overview-offline'));
    expect(text('overview-headline')).toBe('4 stories were at work, 1 waited. Nothing needed you.');
    expect(text('overview-second')).toBe('5 of 5 places were in use · today: 1 pull request opened, 0 failed, 1 cancelled');
    expect(text('overview-spoken')).toBe('');
    expect(screen.getByTestId('coding-overview')).toHaveClass('offline');
    expect(pale()).toBe('0.62');
    expect(lines('moving')).toEqual([]);
    expect(lines('work')).toEqual(['coder-qa', 'gate-tests']); // still there, still
    expect(card('KC-S4.3.2')).toHaveTextContent('waited');

    const before = cards().map((c) => c.textContent);
    await later(3 * MINUTE);
    expect(cards().map((c) => c.textContent)).toEqual(before); // no clock counts, no card leaves
    expect(text('overview-second')).toMatch(/^5 of 5 places were in use/);
    expect(screen.getByTestId('overview-offline')).toHaveTextContent('from 3.');
    fireEvent.click(card('KC-S1.8.5'));
    fireEvent.click(screen.getByText('Open the story view'));
    expect(screen.getByText('Open the story view')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId('story-run-view')).not.toBeInTheDocument();
    size = { width: 1070, height: 400 };
    act(() => resized());
    fireEvent.click(screen.getByRole('button', { name: '2 more at Coder, on the board' }));
    expect(screen.queryByTestId('coding-board')).not.toBeInTheDocument();
    size = { width: 1070, height: 560 };
    act(() => resized());
    expect(cards().map((c) => c.textContent)).toEqual(before);

    server.down = false;
    server.calls.length = 0;
    fireEvent.click(within(screen.getByTestId('overview-offline')).getByText('Retry'));
    expect(server.calls).toContain('list');
    await pass(100);
    expect(screen.queryByTestId('overview-offline')).not.toBeInTheDocument();
    expect(text('overview-headline')).toContain('at work');
    expect(screen.getByText('Open the story view')).not.toHaveAttribute('aria-disabled');
    unmount();

    // The places stay from the first failed call on, whichever that is: here the state of the harness is asked
    // before the second list call fails.
    for (const up of [24, 26, 28]) {
      const next = serve(...busy().slice(2, 3));
      next.cluster = scheduled;
      const page = render(<CodingView />);
      await pass(up * SECOND);
      next.down = true;
      const said = await seconds(14, () => text('overview-second'));
      expect(said.filter((line) => !/^5 of 5 places (were )?in use · today: /.test(line!))).toEqual([]);
      expect(said.pop()).toMatch(/^5 of 5 places were in use/);
      expect(screen.getByTestId('overview-offline')).toBeInTheDocument();
      page.unmount();
    }

    // The harness goes away while a story view is open. The last answer before that came with the view open too.
    const other = serve(...busy().slice(2, 3));
    other.cluster = scheduled;
    render(<CodingView />);
    await pass(100);
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByText('Open the story view'));
    other.cluster = { ...CLUSTER, scheduling: { open_stories: { used: 4, limit: 5 } } };
    await pass(31 * SECOND);
    other.down = true;
    for (let i = 0; i < 8; i += 1) await pass(5 * SECOND);
    fireEvent.click(screen.getByText('← Overview'));
    expect(screen.getByTestId('overview-offline')).toBeInTheDocument();
    expect(text('overview-second')).toMatch(/^4 of 5 places were in use · today: /);
  });

  it('says nothing before the first answer', async () => {
    const first = serve(...busy());
    const { unmount } = render(<CodingView />);
    expect(text('coding-overview')).toContain('Connecting to KIT Harness');
    expect(screen.queryByTestId('overview-headline')).not.toBeInTheDocument();
    expect(screen.queryByTestId('overview-second')).not.toBeInTheDocument();
    expect(station('QA')).toBe('QA: 0 stories, tests run, no model');
    expect(screen.getAllByTestId('health-pill').map((pill) => pill.textContent)).toContain('Harness: not known');
    first.down = true;
    unmount();

    // One run answers late: until then there is no part of the picture.
    const slow = serve(...busy());
    const { events } = window.api.harness;
    window.api.harness.events = async (id: string, cursor?: string | null) => {
      if (id.includes('88b2f4') && !cursor) await new Promise((done) => { setTimeout(done, 4 * SECOND); });
      return events(id, cursor);
    };
    const late = render(<CodingView />);
    await pass(3 * SECOND);
    expect(slow.calls).toContain('reply');
    expect(text('coding-overview')).toContain('Connecting to KIT Harness');
    expect(cards()).toHaveLength(0);
    expect(lines('moving')).toEqual([]);
    await pass(3 * SECOND);
    expect(cards()).toHaveLength(6);
    late.unmount();

    // A harness that never gave its runs, though it answered another call; one that is not set up.
    const { server, unmount: close } = await open();
    close();
    server.down = true;
    installHarnessApi({
      listRuns: async () => FAILED,
      clusterStatus: async () => ({ success: true, data: CLUSTER }),
    });
    const again = render(<CodingView />);
    await pass(11 * SECOND);
    expect(screen.getByTestId('harness-offline')).toHaveTextContent('KIT Harness is offline');
    expect(screen.queryByTestId('flow-graph')).not.toBeInTheDocument();
    again.unmount();

    installHarnessApi({ listRuns: async () => ({ success: false, error: { code: 'HARNESS_NOT_CONFIGURED', message: 'Set the URL' } }) });
    render(<CodingView />);
    await pass(100);
    fireEvent.click(within(screen.getByTestId('harness-offline')).getByText('Open Settings'));
    expect(useUIStore.getState().showSettingsModal).toBe(true);
  });

  it('is calm when nothing runs', async () => {
    const { unmount } = await open(real('ece16b', '2026-12-22T23:27:00Z'));
    expect(text('overview-headline')).toBe('Nothing is running. The last story ended 27 min ago.');
    expect(text('overview-second')).toBe('today: 0 pull requests opened, 1 failed, 0 cancelled');
    expect(cards()).toHaveLength(0);
    expect(places.FLOW_STATIONS.filter(({ name }) => !station(name)!.startsWith(`${name}: 0 stories`))).toEqual([]);
    expect(lines('moving')).toEqual([]);
    unmount();
    const { server } = await open();
    expect(text('overview-headline')).toBe('Nothing is running.');
    server.runs.push(byHand([], [[1, null, 'run.run_started']], [[1, null, 'decomposing']]));
    await pass(6 * SECOND);
    expect(text('overview-headline')).toContain('1 run is being split into stories');
    expect(cards()).toHaveLength(0);
  });

  it('shows a paused story still, and an unknown state at no station', async () => {
    const paused = storyAt('KC-S9.4.1', 'CODE', 5);
    const { recorded: record } = paused;
    record.events.push([new Date(START - MINUTE).toISOString(), null, 'run.run_paused']);
    record.replies.push([new Date(START - MINUTE).toISOString(), null, 'paused']);
    const strange = byHand(['KC-S9.4.2'], [
      [9, 'KC-S9.4.2', 'story.story_started'], [8, 'KC-S9.4.2', 'phase.start', { phase: 'REFINE' }],
      [3, 'KC-S9.4.2', 'phase.end', { phase: 'REFINE', next_state: 'polishing' }],
    ]);
    await open(paused, strange);
    expect(cards().map((c) => c.textContent)).toEqual(['S9.4.15mpaused']);
    expect(card('KC-S9.4.1')).toHaveClass('paused');
    expect(lines('held')).toEqual(['tests-coder']);
    expect(lines('moving')).toEqual([]);
    expect(text('overview-headline')).toBe('Nothing is at work, none waiting, 1 paused, 1 in an unknown state. Nothing needs you.');
  });

  it('lets a story that ended leave by itself', async () => {
    const { unmount } = await open(real('ece16b', '2026-12-22T22:59:40Z'), real('a439db', '2026-11-24T16:19:58Z'), real('c28ff9', '2026-12-20T11:55:30Z'));
    expect(cards().map((c) => c.textContent)).toEqual(['S4.3.2✗at Refiner', 'S1.3.193–at Coder', 'S1.3.108✓PR opened']);
    expect(['refiner', 'coder', 'pr'].map((key) => screen.getByTestId(`station-${key}`).querySelector('text')?.textContent)).toEqual(['!', undefined, '✓']);
    expect(station('Refiner')).toBe('Refiner: 0 stories, kit-planner');
    await later(5 * MINUTE + 50 * SECOND);
    expect(cards()).toHaveLength(3);
    await pass(20 * SECOND);
    expect(cards().map((c) => c.textContent)).toEqual(['S4.3.2✗at Refiner']);
    await later(18 * MINUTE);
    expect(cards()).toHaveLength(1);
    await later(2 * MINUTE);
    expect(cards()).toHaveLength(0);
    unmount();

    jest.setSystemTime(START);
    const change = await open(real('88b2f4', '2026-12-22T13:42:00Z'));
    expect(cards().map((c) => c.textContent)).toEqual(['S1.8.5✗PR change']);
    expect(card('KC-S1.8.5')).toHaveClass('failed');
    expect(card('KC-S1.8.5')).toHaveAccessibleName('KC-S1.8.5, QA, round 3 of the change, failed, PR change');
    expect(card('KC-S1.8.5').title).toContain('\nno green after 3 fix rounds\n');
    expect(screen.getByTestId('station-qa')).toHaveClass('failed');
    expect(screen.getByTestId('station-qa')).toHaveTextContent('!');
    expect(screen.getByTestId('station-pr')).not.toHaveClass('done');
    change.unmount();

    jest.setSystemTime(START);
    size = { width: 1070, height: 600 }; // three cards deep
    await open(
      afterPr('KC-S9.4.3', ...CHANGE, [1, 'story.revise_crashed', { error: 'no session' }, 'revise crashed: no session']),
      afterPr('KC-S9.4.4', ...CHANGE, [1, 'story.revise_failed', { number: 1, state: 'cancelled', reason: 'cancelled' }, 'revise failed: cancelled']),
      afterPr('KC-S9.4.5', asked(5), [1, 'story.revise_refused', { why: 'it is closed' }, 'revise refused: it is closed']),
      afterPr('KC-S9.4.6', ...CHANGE, [1, 'story.pr_revised', { number: 1 }, 'revised']),
      // Its first change failed at the Coder, its second one never began.
      afterPr('KC-S9.4.7', ...CHANGE, [9, 'story.revise_failed', { number: 1, state: 'failed', reason: 'no green' }, 'revise failed: no green'],
        [5, 'story.revise_requested', { number: 2 }, 'revise 2 running'], [2, 'story.revise_refused', { why: 'it is closed' }, 'revise refused: it is closed']),
    );
    const shown = () => cards().map((c) => [c.textContent, c.className]);
    expect(shown()).toEqual([
      ['S9.4.3✗PR change', 'ov-card failed'], ['S9.4.4–PR change', 'ov-card cancelled'],
      ['S9.4.6✓PR #12', 'ov-card done'], ['S9.4.7–PR change', 'ov-card cancelled'], ['S9.4.5–PR change', 'ov-card cancelled'],
    ]);
    await later(6 * MINUTE);
    expect(shown()).toEqual([['S9.4.3✗PR change', 'ov-card failed']]);
    await later(17 * MINUTE);
    expect(cards()).toHaveLength(1);
    await later(2 * MINUTE);
    expect(cards()).toHaveLength(0);
  });

  it('counts the time up without drawing the graph again', async () => {
    const { unmount } = await open(storyAt('KC-S9.5.1', 'REVIEW', 0.5), storyAt('KC-S9.5.2', 'QA_FUNC', 69));
    size = { width: 1200, height: 560 };
    act(() => resized());
    const times = () => ['KC-S9.5.1', 'KC-S9.5.2'].map((id) => card(id).querySelector('time')!.textContent);
    expect(times()).toEqual(['30 s', '1:09 h']);
    await pass(4 * SECOND);
    const layout = jest.spyOn(places, 'flowLayout');
    await pass(100);
    layout.mockClear();
    const changed = new Set<Node>();
    const watch = new MutationObserver((all) => all.forEach(({ target }) => changed.add(target)));
    watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const seen: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      await pass(SECOND);
      seen.push(times()[0]!);
    }
    watch.disconnect();
    expect(new Set(seen).size).toBe(20);
    expect([...changed].every((node) => (node.parentElement ?? node as Element).closest('time'))).toBe(true);
    expect(layout.mock.calls.length).toBeLessThanOrEqual(4);
    unmount();

    await open(storyAt('KC-S9.5.3', 'REVIEW', 0.2));
    const said = new Set<string | null>();
    for (let i = 0; i < 20; i += 1) {
      await pass(SECOND);
      said.add(text('overview-headline'));
    }
    expect(said.size).toBe(20);
  });

  it('believes a harness whose clock is ahead', async () => {
    const run = storyAt('KC-S9.5.4', 'QA_FUNC', 0);
    run.ahead = 40 * SECOND;
    await open(run);
    expect(card('KC-S9.5.4')).toHaveAccessibleName('KC-S9.5.4, QA');
    expect(card('KC-S9.5.4')).toHaveTextContent('S9.5.40s');
  });

  it('keeps the others when one run cannot be read', async () => {
    const [first, ...others] = busy();
    const server = serve(first, ...others);
    server.broken = first.id;
    render(<CodingView />);
    await pass(100);
    expect(cards()).toHaveLength(4);
    expect(text('overview-headline')).toBe('2 stories at work, 1 waiting. Nothing needs you.');
  });

  it('says at least when it has not read every run of the day', async () => {
    const ended = (n: number, minutes: number) => byHand([`KC-S9.6.${n}`],
      [[minutes, `KC-S9.6.${n}`, 'story.story_started'], [minutes - 1, `KC-S9.6.${n}`, 'story.pr_opened', { url: `https://git.example/pull/${n}` }], [minutes - 1, null, 'run.terminal', { status: 'done' }]],
      [[minutes - 1, `KC-S9.6.${n}`, 'done'], [minutes - 1, null, 'done']]);
    const ten = Array.from({ length: 10 }, (_, i) => ended(i, 20 + i));
    const { unmount } = await open(...ten);
    expect(text('overview-second')).toBe('today: 10 pull requests opened, 0 failed, 0 cancelled');
    unmount();
    const second = await open(...ten, ended(10, 30 * 60)); // made yesterday
    expect(text('overview-second')).toBe('today at least: 10 pull requests opened, 0 failed, 0 cancelled');
    second.unmount();
    await open(...ten, ended(11, 40 * 60)); // made the day before yesterday, an hour before midnight
    expect(text('overview-second')).toBe('today: 10 pull requests opened, 0 failed, 0 cancelled');
  });

  it('names the places in use only while the harness reports them', async () => {
    const { server } = await open(...busy());
    expect(text('overview-second')).toBe('today: 1 pull request opened, 0 failed, 1 cancelled');
    server.cluster = { ...CLUSTER, scheduling: { open_stories: { limit: 5, used: 4 } } };
    await pass(30 * SECOND);
    expect(text('overview-second')).toMatch(/^4 of 5 places in use · today: /);
    server.cluster = { ...CLUSTER, scheduling: { error: 'no reading' } };
    await pass(30 * SECOND);
    expect(text('overview-second')).toMatch(/^today: /);
  });

  it('speaks when a story moves, and not with the clock', async () => {
    await open(real('88b2f4', '2026-12-22T13:24:00Z'));
    const spoken = new Set<string | null>();
    const said = new Set<string | null>();
    expect(screen.getByTestId('overview-spoken')).toHaveAttribute('role', 'status');
    for (let i = 0; i < 6; i += 1) {
      spoken.add(text('overview-spoken'));
      said.add(text('overview-headline'));
      await pass(6 * SECOND);
    }
    expect([...spoken]).toEqual(['1 at work, 0 waiting, KC-S1.8.5 in Coder']);
    expect(said.size).toBeGreaterThan(3);
    expect(text('overview-headline')).toBe('1 story at work: KC-S1.8.5 is in Coder for 2.9 min. Nothing waits, nothing needs you.');
    card('KC-S1.8.5').focus();
    await pass(2 * MINUTE);
    expect(text('overview-spoken')).toBe('1 at work, 0 waiting, KC-S1.8.5 in QA');
    expect(card('KC-S1.8.5')).toHaveFocus(); // the card has moved, and the focus with it
    expect(card('KC-S1.8.5')).toHaveAccessibleName('KC-S1.8.5, QA, round 2 of the change');
  });

  it('holds twelve stories in every window', async () => {
    const phases = [...Array(8).fill('QA_FUNC'), 'CODE', 'CODE', 'REVIEW', 'REFINE'];
    await open(...phases.map((phase, i) => storyAt(`KC-S9.7.${i}`, phase, 10 + i)));
    // Windows from 900x700 to 1600x1000, with the sidebar and without it, and the smallest graph.
    for (const [width, height] of [[560, 257], [570, 520], [770, 540], [870, 640], [1070, 640], [1110, 740], [1270, 840], [1570, 840]]) {
      size = { width, height };
      act(() => resized());
      const canvas = document.querySelector<HTMLElement>('.ov-canvas')!;
      expect([canvas.style.width, canvas.style.height]).toEqual([`${width}px`, `${height}px`]);
      const layout = places.flowLayout(width, height, { qa: 8, coder: 2, review: 1, refiner: 1 });
      const stations = Object.values(layout.stations);
      expect(cards().map(box)).toEqual(stations.flatMap(({ cards: all }) => all.map((b) => [b.x, b.y, b.width, b.height])));
      const more = screen.queryAllByRole('button', { name: /more at/ });
      expect(more.map((el) => [el.textContent, box(el)])).toEqual(
        stations.flatMap(({ more: m }) => (m ? [[`+ ${m.count} more`, [m.box.x, m.box.y, m.box.width, m.box.height]]] : [])),
      );
      for (const el of more) {
        expect(el.getAttribute('aria-label')!.split(' ')[0]).toBe(el.textContent!.split(' ')[1]);
        expect(el.title.split('\n')).toHaveLength(parseInt(el.textContent!.slice(2), 10));
        for (const id of el.title.split('\n')) expect(screen.queryByTestId(`flow-card-${id}`)).toBeNull();
      }
      expect(cards().length + more.reduce((sum, el) => sum + parseInt(el.textContent!.slice(2), 10), 0)).toBe(12);
      expect(station('QA')).toBe('QA: 8 stories, tests run, no model');
      expect(document.querySelectorAll('.ov-legend')).toHaveLength(layout.machines ? 1 : 0);
      for (const line of document.querySelectorAll('.ov-lines path')) {
        const [from, to] = line.getAttribute('data-line')!.split('-').map((key) => layout.stations[key as places.StationKey]);
        const at = line.getAttribute('d')!.match(/-?[\d.]+/g)!.map(Number);
        const far = (s: { x: number; y: number }, x: number, y: number) => Math.hypot(s.x - x, s.y - y);
        // It begins and ends beside its stations, outside of both, and leads from one to the other.
        expect(far(from, at[0], at[1])).toBeGreaterThan(from.r + 3);
        expect(far(to, at[4], at[5])).toBeGreaterThan(to.r + 3);
        expect(far(to, at[4], at[5])).toBeLessThan(far(to, at[0], at[1]));
        // Two lines between the same stations bend apart; the next station of a row is reached straight.
        const bend = { 'tests-coder': 0, 'coder-qa': 26, 'qa-coder': 26, 'tests-qa': 68, 'review-coder': 68 }[line.getAttribute('data-line')!];
        const away = far({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, at[2], at[3]);
        if (bend !== undefined) expect(Math.abs(away - bend * (layout.size === 'big' ? 1.3 : 1))).toBeLessThan(0.2);
      }
      const ring = document.querySelector('.ov-station .ring');
      if (layout.halo) expect(ring!.getAttribute('points')).toMatch(new RegExp(`^0\\.0,-${layout.stations.queue.r + layout.halo}\\.0 `));
      else expect(ring).toBeNull();
    }
  });

  it('draws no card for an old question', async () => {
    const old = (days: number, id: string) => byHand([id],
      [[days * 1440 + 9, id, 'story.story_started'], [days * 1440 + 8, id, 'phase.start', { phase: 'CODE' }], [days * 1440, id, 'phase.end', { phase: 'CODE', next_state: 'blocked', reason: 'coder is blocked' }], [days * 1440, null, 'run.terminal', { status: 'done' }]],
      [[days * 1440, id, 'blocked'], [days * 1440, null, 'done']]);
    await open(old(15, 'KC-S9.8.1'), old(13, 'KC-S9.8.2'));
    expect(cards().map((c) => c.textContent)).toEqual(['S9.8.213dYour answer']);
    expect(text('overview-headline')).toBe('1 story needs you. Nothing is at work. 1 old question still needs you.');
  });
});
