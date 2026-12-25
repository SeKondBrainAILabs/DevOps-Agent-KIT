/**
 * KC-S2.1.17: the terminal of the Coding tab with the output of the commands. The route of KIT Harness is
 * tests/kanvas/fixtures/harness/outputRoute.ts; the journal of each story is made by hand.
 */

import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { onGraph } from '../../../renderer/components/features/coding/FlowGraph';
import { TerminalPane } from '../../../renderer/components/features/coding/TerminalPane';
import * as output from '../../../shared/harness-output';
import { overviewAt, type OverviewRun } from '../../../shared/harness-overview';
import type { HarnessOutputQuery } from '../../../shared/harness-types';
import { installHarnessApi } from '../fixtures/harness/mockHarness';
import { command, failure, OutputFile, RECORDED } from '../fixtures/harness/outputRoute';

const SECOND = 1000;
const START = Date.parse('2026-12-24T20:05:00.000Z');
const QA = { s: 'qa_functional:1', of: 4 };

/** A run of one story that came to each phase so many seconds before the start, and is in this state. */
function story(id: string, phases: [seconds: number, phase: string][], state = 'qa_functional'): OverviewRun {
  const run_id = `20261224T200000-${id.replace(/\D/g, '').padStart(6, '0')}`;
  const rows: [number, string, object?][] = [[phases[0][0], 'story.story_started']];
  phases.forEach(([seconds, phase], i) => {
    if (i) rows.push([seconds, 'phase.end', { phase: phases[i - 1][1], next_state: 'on' }]);
    rows.push([seconds, 'phase.start', { phase }]);
  });
  const time = (seconds: number) => new Date(START - seconds * SECOND).toISOString();
  return {
    readAt: START,
    run: { run_id, status: state === 'done' ? 'done' : 'running', created_at: time(phases[0][0]), stories: [{ story_id: id, title: id, state }] },
    frames: rows.map(([seconds, type, payload], i) => ({
      schema_version: '1', event: 'feature_bus', event_id: `${run_id}#${i}`, timestamp: time(seconds),
      data: { run_id, event_type: `kit.${type}`, timestamp: time(seconds), correlation_id: id, payload: { story_id: id, ...payload } },
    })),
  } as unknown as OverviewRun;
}
/** At QA since 20.9 s, as the recorded output is. */
const atQa = (state?: string) => story('KC-S9.1', [[40, 'CODE'], [20.9, 'QA_FUNC']], state);

function serve(files: Record<string, OutputFile>) {
  const server = { files, code: '', calls: [] as [number, string, HarnessOutputQuery][], open: 0, most: 0, wait: 0 };
  installHarnessApi({
    storyOutput: async (_run: string, id: string, query: HarnessOutputQuery) => {
      server.calls.push([(Date.now() - START) / SECOND, id, query]);
      server.most = Math.max(server.most, server.open += 1);
      const answer = server.code ? failure(server.code) : await server.files[id].answer(query);
      if (server.wait) await new Promise((done) => setTimeout(done, server.wait));
      server.open -= 1;
      return answer;
    },
  });
  return server;
}

function Tab({ runs, lastSeen = null }: { runs: OverviewRun[]; lastSeen?: number | null }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [at, all] = useMemo(() => [Date.now(), overviewAt({ runs }, Date.now())], [runs]);
  return (
    <TerminalPane
      stories={all} shown={onGraph(all, at)} runs={runs} at={at} lastSeen={lastSeen} loading={false} places={null} chosen={chosen}
      onChoose={setChosen} room onRoom={() => undefined} larger={false} onLarger={() => undefined}
    />
  );
}

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** Looked for once and not by a selector each time, which takes long among thousands of lines. */
let found: HTMLElement | null = null;
const log = () => (found?.isConnected ? found : (found = screen.getByTestId('terminal-log')));
const foot = () => screen.getByTestId('terminal-foot');
const rows = () => ([...log().childNodes] as Element[]).filter((el) => !el.classList.contains('note') && !el.hasAttribute('aria-hidden'));
const lines = () => rows().map((el) => el.lastChild!.textContent);
const note = () => (log().firstElementChild?.matches('.note') ? log().firstElementChild!.textContent : undefined);
/** A button above or below the lines. */
const press = (name: RegExp) => fireEvent.click([...log().closest('.ov-box')!.children].filter((part) => !part.contains(log()))
  .flatMap((part) => [...part.querySelectorAll('button')]).find((button) => name.test(button.textContent!))!);
const checks = () => [...screen.getByTestId('terminal-checks').querySelectorAll('h3, li')].map((el) => el.textContent);
const numbered = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `line ${from + i}`);

let hidden = false;
/** False is a terminal within something that is not displayed. */
let displayed = true;
/** Of the lines. In a narrow window each of them has two rows. */
let width = 900;
const high = () => (width < 900 ? 40 : 20);
const tops = new WeakMap<Element, number>();
const scrollTo = (top: number) => { log().scrollTop = top; fireEvent.scroll(log()); };

describe('Output in the terminal (KC-S2.1.17)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    [hidden, displayed, width] = [false, true, 900];
    const mock = (prop: string, of: (el: HTMLElement) => number) =>
      jest.spyOn(HTMLElement.prototype, prop as 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return of(this); });
    // A line is 20 px high here, and ten of them fit.
    mock('clientHeight', () => (displayed ? 200 : 0));
    mock('clientWidth', () => (displayed ? width : 0));
    mock('scrollHeight', (el) => (!displayed ? 0 : el.matches('.ov-checks') ? 1000 : high() * el.childNodes.length));
    mock('offsetTop', (el) => (el.classList.contains('ov-line') ? high() * [...el.parentNode!.childNodes].indexOf(el) : 0));
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get(this: HTMLElement) { return Math.max(0, Math.min(tops.get(this) ?? 0, this.scrollHeight - 200)); },
      set(this: HTMLElement, to: number) { tops.set(this, Math.max(0, Math.min(to, this.scrollHeight - 200))); },
    });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
  });
  afterEach(() => {
    delete (HTMLElement.prototype as any).scrollTop;
    delete (document as any).hidden;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('says that no output is kept, and shows the journal as before', async () => {
    const file = new OutputFile();
    file.live = false;
    const server = serve({ 'KC-S9.1': file });
    const page = render(<Tab runs={[atQa()]} />);
    expect(note()).toBe(output.NOT_READ);
    await pass(100);
    expect(note()).toBe('The harness has kept no output of this story: these are the lines of its journal.');
    expect(lines()).toEqual(['moves to QA']);
    expect(log()).toHaveAccessibleName('Journal of KC-S9.1, QA');
    expect(foot().nextElementSibling).toHaveTextContent('From the journal');
    expect(screen.queryByTestId('terminal-checks')).not.toBeInTheDocument();
    // The harness can begin to keep it while the story is at work.
    await pass(29 * SECOND);
    expect(server.calls.map(([at]) => at)).toEqual([0, 15]);
    page.rerender(<Tab runs={[atQa('done')]} />);
    await pass(600 * SECOND);
    expect(server.calls).toHaveLength(3);
    page.unmount();
    server.code = 'HARNESS_UNKNOWN_STORY';
    render(<Tab runs={[atQa()]} />);
    await pass(100);
    expect(note()).toBe(output.NOTHING_KEPT);
    await pass(20 * SECOND);
    expect(server.calls).toHaveLength(5); // the harness can know it later
    // It keeps some, and none of an earlier visit.
    server.code = '';
    server.files['KC-S9.1'] = new OutputFile().add(...command(START, QA, 'a'));
    await pass(15 * SECOND);
    expect(note()).toBeUndefined();
    press(/^✓?Coder/);
    expect(note()).toBe('There is no output of this visit: these are the lines of the journal.');
  });

  it('asks an older harness once for each story', async () => {
    const server = serve({});
    server.code = 'HARNESS_NOT_SUPPORTED';
    render(<Tab runs={[atQa(), story('KC-S9.2', [[30, 'CODE']], 'coding')]} />);
    await pass(20 * SECOND);
    expect([note(), lines()]).toEqual([output.JOURNAL_ONLY, ['starts', 'moves to Coder']]);
    press(/^KC-S9\.1/);
    await pass(20 * SECOND);
    press(/^KC-S9\.2/);
    expect(note()).toBe(output.JOURNAL_ONLY);
    await pass(20 * SECOND);
    expect(server.calls.map(([, id]) => id)).toEqual(['KC-S9.2', 'KC-S9.1']);
  });

  it('shows what the commands print as plain text, in one order with the journal', async () => {
    const file = new OutputFile().add(...RECORDED);
    const server = serve({ 'KC-S9.1': file });
    render(<Tab runs={[atQa()]} />);
    await pass(100);
    expect(lines()).toEqual([
      'moves to QA', 'AC1 $ npx jest tests/a.test.ts', 'PASS tests/a.test.ts', '  <b>✓</b> adds (3 ms)', '', '100% done', 'exit code 0 after 0 s',
      'AC2 $ git show HEAD:.env', 'harness: content left out: it may hold secrets', 'exit code 0 after 0 s',
      'lint $ uv run ruff check', 'one', 'two without an end', 'exit code 1 after 0 s',
      'suite $ npx jest', 'y'.repeat(70), 'harness: 76,609 bytes left out', 'harness: 9 bytes left out: a line cut by the stop', 'exit code 124 after 0 s',
    ]);
    expect(note()).toBeUndefined();
    expect(log().querySelectorAll('a, img, span b:not(.ov-lead)')).toHaveLength(0);
    expect([...log().querySelectorAll('.own')].every((el) => el.textContent!.includes('harness:'))).toBe(true);
    expect(log()).toHaveAccessibleName('Output of KC-S9.1, QA');
    expect(log()).toHaveAttribute('aria-live', 'off');
    expect(foot().nextElementSibling).toHaveTextContent('Output and journal');
    expect(foot()).toHaveTextContent(/^Follows KC-S9\.1\. Last line 19 s ago$/);

    // Each poll goes on behind the last line. What stood there is not drawn again, and the journal is not read again.
    const [first, read, sorted] = [log().children[3], jest.spyOn(output, 'journalOf'), jest.spyOn(output, 'outputIn')];
    await pass(1300);
    expect([server.calls.length, sorted.mock.calls.length]).toEqual([2, 0]);
    await pass(200);
    expect([server.calls.length, sorted.mock.calls.length]).toEqual([3, 0]); // nothing new
    const times = jest.spyOn(Date.prototype, 'toTimeString');
    file.add(...command(START + 2000, { ...QA, n: 4, ac: 'suite' }, 'npx jest', [`${'é'.repeat(60_000)}\n`]));
    await pass(3 * SECOND);
    expect(lines().slice(-2)).toEqual(['suite $ npx jest', 'é'.repeat(60_000)]);
    expect(log().children[3]).toBe(first);
    expect(times).toHaveBeenCalledTimes(2); // only the new lines work out their time
    expect(read).not.toHaveBeenCalled();
    const ends = server.calls.map(([, , { after }]) => Number(after ?? -1));
    expect(ends).toEqual([-1, 0, ...ends.slice(2)]);
    expect(server.calls.slice(1).map(([at]) => at)).toEqual([0, 1.5, 3, 3.001, 4.501]); // the long line is more than fits an answer
    expect(server.most).toBe(1);

    // An ended visit has the lines of its own time.
    press(/^✓?Coder/);
    expect(lines().slice(-11)).toEqual([
      "$ printf 'a\nb'", 'a', 'b', 'exit code 0 after 0 s', '$ npm ci', 'added 1 package', 'next', 'exit code 0 after 0 s',
      'attempt 2, AC1 $ npx jest tests/a.test.ts', 'attempt 2 | a', 'attempt 2 | ended without an exit code after 0 s',
    ]);
  });

  it('loses and doubles no line, whatever the harness does between two calls', async () => {
    const file = new OutputFile().add(...command(START - 20_000, QA, 'a', numbered(0, 80).map((line) => `${line} ${'x'.repeat(4000)}\n`)));
    const server = serve({ 'KC-S9.1': file });
    const runs = [atQa()];
    const page = render(<Tab runs={runs} />);
    const printed = () => lines().filter((line) => line!.startsWith('line')).map((line) => line!.split(' x')[0]);
    await pass(100);
    press(/^Pause/);
    const more = (from: number, to: number) => numbered(from, to).forEach((line) =>
      file.add({ k: 'out', id: `${START - 20_000}`, t: new Date(START).toISOString(), text: `${line} ${'x'.repeat(4000)}\n` }));
    const read = printed().length;
    expect(note()).toBe('There are older lines. Scroll up to read them.');
    page.rerender(<Tab runs={runs} lastSeen={START} />);
    expect(note()).toBe('There are older lines. They cannot be read while the harness does not answer.');
    page.rerender(<Tab runs={runs} />);
    scrollTo(0);
    await pass(10 * SECOND);
    expect(printed()).toEqual(numbered(80 - printed().length, 80));
    expect(printed().length - read).toBe(15); // 64 kB for each time that the user gets to the top
    // While that fails it is tried after 3 and 6 seconds, however often the pane is drawn.
    server.code = 'HARNESS_PROTOCOL_ERROR';
    server.calls = [];
    scrollTo(0);
    for (let i = 0; i < 16; i += 1) {
      page.rerender(<Tab runs={[...runs]} />);
      await pass(500);
    }
    expect(server.calls).toHaveLength(2);
    server.code = '';
    await pass(5 * SECOND);
    more(80, 105); // the end is further away now than where the older lines are looked for
    for (let i = 0; i < 3; i += 1) { scrollTo(0); await pass(1600); }
    expect(printed()).toEqual(numbered(0, 80));
    press(/^Go to the newest/);
    // The harness is started again, and half a line is what it wrote last.
    server.code = 'HARNESS_OFFLINE';
    await pass(5 * SECOND);
    file.text += '{"t": "2026';
    server.code = '';
    await pass(20 * SECOND);
    file.text += '\n';
    file.add({ k: 'out', id: `${START - 20_000}`, t: new Date(START).toISOString(), text: `${numbered(105, 108).join('\n')}\n` });
    // The story ends between two calls, with more than one answer holds.
    more(108, 150);
    file.live = false;
    await pass(1500);
    page.rerender(<Tab runs={[atQa('done')]} />);
    await pass(100);
    expect(printed()).toEqual(numbered(0, 150));
    const calls = server.calls.length;
    await pass(600 * SECOND);
    expect(server.calls).toHaveLength(calls);

    // Another output under the same name has less than was read.
    server.files['KC-S9.1'] = new OutputFile().add(...command(START, QA, 'b', ['line 7\n']));
    page.rerender(<Tab runs={[atQa()]} />);
    await pass(100);
    expect(printed()).toEqual(['line 7']);
    page.unmount();

    // So it is when older lines are read of it, whether it is shorter or longer than what was read.
    const long = (word: string, length: number, count: number) =>
      new OutputFile().add(...command(START - 20_000, QA, word, numbered(0, count).map((line) => `${line} ${word} ${' '.repeat(length)}\n`)));
    for (const other of [long('new', 900, 9), long('new', 7000, 60)]) {
      server.files['KC-S9.1'] = long('old', 4000, 80);
      const { unmount } = render(<Tab runs={runs} />);
      await pass(100);
      server.files['KC-S9.1'] = other;
      scrollTo(0);
      await pass(100);
      press(/^Go to the newest/);
      const all = lines().filter((line) => line!.startsWith('line'));
      expect([all.length > 7, all.every((line) => line!.includes('new'))]).toEqual([true, true]);
      unmount();
    }
  });

  it('has one call at a time, for the story on screen only', async () => {
    const [one, two] = [1, 2].map((n) => new OutputFile().add(...command(START - 10_000, QA, `story ${n}`)));
    const server = serve({ 'KC-S9.1': one, 'KC-S9.2': two });
    server.wait = 4000;
    const { unmount } = render(<Tab runs={[atQa(), story('KC-S9.2', [[30, 'QA_FUNC']])]} />);
    await pass(1000);
    [/^KC-S9\.1/, /^KC-S9\.2/, /^KC-S9\.1/].forEach(press);
    await pass(1000);
    expect(server.calls.map(([, id]) => id)).toEqual(['KC-S9.2']);
    await pass(10_100);
    expect(server.calls.slice(1).every(([, id]) => id === 'KC-S9.1')).toBe(true);
    expect(lines()).toEqual(['moves to QA', '$ story 1']);
    expect(server.most).toBe(1);
    server.wait = 0;
    await pass(6 * SECOND);

    hidden = true;
    let calls = server.calls.length;
    await pass(2 * SECOND);
    await pass(60 * SECOND);
    expect(server.calls.length).toBe(calls);
    one.add(...command(START, QA, 'while hidden'));
    hidden = false;
    fireEvent(document, new Event('visibilitychange'));
    await pass(10);
    expect(server.calls.length).toBe(calls += 1);
    expect(lines().pop()).toBe('$ while hidden');
    const leaves = jest.spyOn(document, 'removeEventListener');
    unmount();
    expect(leaves).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    await pass(60 * SECOND);
    expect([server.calls.length, jest.getTimerCount()]).toEqual([calls, 0]);

    // The terminal is closed and opened again while an answer is on its way.
    server.wait = 4000;
    const closed = render(<Tab runs={[atQa()]} />);
    await pass(1000);
    closed.unmount();
    render(<Tab runs={[atQa()]} />);
    await pass(2000);
    expect(server.calls.length).toBe(calls + 1);
    await pass(9 * SECOND);
    expect([server.most, lines().pop()]).toEqual([1, '$ while hidden']);
    server.wait = 0;
    await pass(4 * SECOND);
  });

  it('waits longer and longer for a harness that does not answer', async () => {
    const file = new OutputFile().add(...command(START - 10_000, QA, 'a'));
    const server = serve({ 'KC-S9.1': file });
    server.code = 'HARNESS_OFFLINE';
    const runs = [atQa()];
    const page = render(<Tab runs={runs} />);
    await pass(60 * SECOND);
    expect(server.calls.map(([at]) => at)).toEqual([0, 3, 9, 21, 36, 51]);
    expect(note()).toBe(output.NOT_READ);
    page.rerender(<Tab runs={runs} lastSeen={START} />);
    server.code = '';
    page.rerender(<Tab runs={runs} />);
    await pass(10); // at once when it is back
    expect(lines()).toEqual(['moves to QA', '$ a']);
    server.code = 'HARNESS_OFFLINE';
    server.calls = [];
    await pass(5 * SECOND);
    expect(server.calls.map(([at]) => Math.round(at * 10) / 10)).toEqual([61.5, 64.5]); // and it begins with a short wait again
    // Known not to answer, it is not asked, neither by a terminal that was open nor by one that is opened then.
    page.rerender(<Tab runs={runs} lastSeen={START} />);
    server.calls = [];
    await pass(100);
    const timers = jest.spyOn(globalThis, 'setTimeout');
    await pass(120 * SECOND);
    expect([server.calls.length, timers.mock.calls.length]).toEqual([0, 0]);
    server.code = '';
    page.rerender(<Tab runs={runs} />);
    await pass(10);
    expect(server.calls).toHaveLength(1);
    page.unmount();
    server.calls = [];
    server.wait = 4000;
    const late = render(<Tab runs={runs} />);
    await pass(1000);
    late.rerender(<Tab runs={runs} lastSeen={START} />); // between the first call and the second
    await pass(60 * SECOND);
    expect(server.calls).toHaveLength(1);
    late.unmount();
    server.calls = [];
    render(<Tab runs={runs} lastSeen={START} />);
    await pass(60 * SECOND);
    expect(server.calls).toEqual([]);
    expect(foot()).toHaveTextContent('Stopped: no line can come in while the harness does not answer.');
  });

  it('has 2,000 lines on the page, and the older ones after scrolling up', async () => {
    const file = new OutputFile().add(...command(START - 39_000, { s: 'coding:1' }, 'first', ['of the Coder\n'], 0));
    file.add(...command(START - 20_000, QA, 'npx jest', Array.from({ length: 26 }, (_, i) => `${numbered(i * 100, i * 100 + 100).join('\n')}\n`)));
    serve({ 'KC-S9.1': file });
    render(<Tab runs={[atQa()]} />);
    await pass(100);
    const ends = () => {
      const all = rows();
      const [first, second, last] = [all[0], all[1], all[all.length - 1]].map((el) => el.lastChild!.textContent);
      return [first, second, all.length, last];
    };
    expect(ends()).toEqual(['line 600', 'line 601', 2000, 'line 2599']);
    expect(note()).toBe('There are older lines. Scroll up to read them.');
    expect(log().scrollTop).toBe(log().scrollHeight - 200);

    // More lines come in above, and the one that the user reads stays where it is.
    const seen = () => log().childNodes[Math.round(log().scrollTop / 20)].textContent!.slice(8);
    log().scrollTop = 180;
    const line = seen();
    fireEvent.scroll(log());
    expect(ends()).toEqual(['line 100', 'line 101', 2000, 'line 2099']);
    expect([seen(), log().scrollTop]).toEqual([line, 180 + 500 * 20]);
    scrollTo(0);
    expect(ends()).toEqual(['moves to QA', '$ npx jest', 2000, 'line 1997']);
    expect(note()).toBeUndefined();
    scrollTo(log().scrollHeight); // and down again
    expect(ends()).toEqual(['line 498', 'line 499', 2000, 'line 2497']);
    expect(foot()).toHaveTextContent('Paused. The story goes on.');
    press(/^Go to the newest/);
    expect([ends().pop(), log().scrollTop]).toEqual(['line 2599', log().scrollHeight - 200]);
  });

  it('shows an ended visit from its first line on, and stands still while paused', async () => {
    const file = new OutputFile().add(...command(START - 39_000, { s: 'coding:1' }, 'first', numbered(0, 30).map((line) => `${line}${' '.repeat(4000)}\n`), 0));
    file.add(...command(START - 30_000, { s: 'coding:1' }, 'second', [`${numbered(30, 2000).join('\n')}\n`], 0));
    for (let i = 0; i < 20; i += 1) file.add(...command(START - 20_000 + i, { ...QA, id: `${i}` }, `check ${i}`, ['x\n']));
    serve({ 'KC-S9.1': file });
    render(<Tab runs={[atQa()]} />);
    await pass(100);
    expect(note()).toBeUndefined(); // what is not read is not of this visit
    press(/^✓?Coder/);
    expect(note()).toBe('Reads the older lines…');
    await pass(100);
    // Part of it was read, and the rest comes in above without a move of the lines from their start.
    expect(lines().map((line) => line!.trimEnd()).slice(-1998)).toEqual(['$ first', ...numbered(0, 30), 'exit code 0 after 1 s', '$ second', ...numbered(30, 1995)]);
    expect([lines().length, log().scrollTop, note()]).toEqual([2000, 0, undefined]);
    expect(foot()).toHaveTextContent('Coder has ended.');

    press(/^Go to the newest/);
    scrollTo(300);
    const before = lines();
    file.add(...command(START, QA, 'new', ['one\n', 'two\n']));
    await pass(2 * SECOND);
    expect([lines(), log().scrollTop]).toEqual([before, 300]);
    expect(foot()).toHaveTextContent('Paused, 3 new lines. The story goes on.');
    scrollTo(log().scrollHeight);
    expect(lines().slice(-3)).toEqual(['$ new', 'one', 'two']);
    expect(log().scrollTop).toBe(log().scrollHeight - 200);
  });

  it('keeps the line that the user reads while the older ones of an ended visit come', async () => {
    const file = new OutputFile().add(...command(START - 39_000, { s: 'coding:1' }, 'first', numbered(0, 30).map((line) => `${line}${' '.repeat(4000)}\n`), 0));
    file.add(...command(START - 30_000, { s: 'coding:1' }, 'second', [`${numbered(30, 3500).join('\n')}\n`], 0));
    serve({ 'KC-S9.1': file });
    const ended = render(<Tab runs={[atQa()]} />);
    await pass(100);
    press(/^✓?Coder/);
    log().scrollTop = 1000 * 20;
    const seen = () => log().childNodes[Math.round(log().scrollTop / 20)].textContent!.slice(8);
    const [line, first] = [seen(), lines()[0]];
    fireEvent.scroll(log());
    await pass(100);
    expect([seen(), lines()[0] === first]).toEqual([line, false]);
    // Something hides the terminal when all is read: without a height no end of the lines is near.
    for (let i = 0; i < 2; i += 1) { scrollTo(0); await pass(100); }
    displayed = false;
    scrollTo(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    ended.unmount();
    displayed = true;

    // One line of many rows takes the place of the sentence above the lines.
    const [long, printed] = ['x'.repeat(5000), numbered(0, 20).map((line) => `${line}${' '.repeat(3100)}\n`)];
    const one = new OutputFile().add(...command(START - 39_000, { s: 'coding:1' }, 'of the Coder', [...printed, ...printed], 0));
    serve({ 'KC-S9.1': one.add(...command(START - 20_000, QA, long, printed)) });
    const run = atQa();
    const page = render(<Tab runs={[run]} />);
    await pass(100);
    const came = () => (note() ? 0 : 400);
    expect([lines().length, came()]).toEqual([21, 0]);
    jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return 20 * this.childNodes.length + came(); });
    jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('.ov-line') ? 20 * [...this.parentNode!.childNodes].indexOf(this) + came() : 0;
    });
    scrollTo(100);
    for (let i = 0; i < 2; i += 1) {
      page.rerender(<Tab runs={[{ ...run }]} />); // the second time nothing comes in
      await pass(100);
      expect([lines()[1], log().scrollTop]).toEqual([`$ ${long}`, 500]);
    }
  });

  it('does not move its lines when the window has another width', async () => {
    // Once with the journal alone, which has 300 lines here, and once with an output.
    const [run, off] = [atQa(), new OutputFile()];
    off.live = false;
    const commits = Array.from({ length: 300 }, (_, i) => {
      const [first, timestamp] = [run.frames[0], new Date(START - 20_000 + i).toISOString()];
      return { ...first, event_id: `commit#${i}`, timestamp, data: { ...first.data, event_type: 'kit.story.commit', timestamp, payload: { story_id: 'KC-S9.1', role: 'coder', files: ['a.py'] } } };
    });
    const file = new OutputFile().add(...command(START - 39_000, { s: 'coding:1' }, 'first', numbered(0, 90).map((line) => `${line}${' '.repeat(4000)}\n`), 0));
    file.add(...command(START - 20_000, QA, 'npx jest', [`${numbered(0, 300).join('\n')}\n`]));
    for (const [kept, frames] of [[off, [...run.frames, ...commits]], [file, run.frames]] as [OutputFile, OverviewRun['frames']][]) {
      serve({ 'KC-S9.1': kept });
      width = 900;
      const page = render(<Tab runs={[{ ...run, frames }]} />);
      const draw = async () => { page.rerender(<Tab runs={[{ ...run, frames }]} />); await pass(10); };
      await pass(100);
      expect(lines().length).toBeGreaterThan(300);
      scrollTo(2000);
      for (const other of [500, 900]) {
        width = other;
        await draw();
        expect(log().scrollTop).toBe(2000);
      }
      expect(foot()).toHaveTextContent('Paused. The story goes on.');
      if (kept === off) page.unmount();
    }

    // Older lines that come in above still move them, also when the width is another one since the last draw.
    press(/^✓?Coder/);
    let count = lines().length;
    const seen = () => log().childNodes[Math.round(log().scrollTop / high())].textContent!.slice(8, 30);
    for (const other of [500, 900]) {
      width = other;
      log().scrollTop = 160;
      const line = seen();
      fireEvent.scroll(log());
      await pass(100);
      expect([seen(), lines().length > count]).toEqual([line, true]);
      count = lines().length;
    }
    scrollTo(160);
    width = 500; // while the answer is on its way: they move by no less than what came in
    await pass(100);
    expect(log().scrollTop).toBeGreaterThanOrEqual(160 + (lines().length - count) * 40);
    expect(lines().length).toBeGreaterThan(count);
  });

  it('reads the older lines without a scroll when the pane is not full', async () => {
    const wide = (from: number, to: number) => numbered(from, to).map((line) => `${line}${' '.repeat(30_000)}\n`);
    const file = new OutputFile().add(...command(START - 20_000, QA, 'npx jest', wide(0, 40)));
    const server = serve({ 'KC-S9.1': file });
    const runs = [atQa()];
    const page = render(<Tab runs={runs} />);
    const steps = async (tenths: number) => { for (let i = 0; i < tenths; i += 1) await pass(100); };
    await steps(1);
    expect(lines().map((line) => line!.trimEnd())).toEqual(['moves to QA', ...numbered(32, 40)]);
    expect(foot()).toHaveTextContent(/^Follows KC-S9\.1\./);
    server.calls = [];
    await steps(40);
    expect(server.calls.every(([, , { after }]) => after)).toBe(true); // it is full, so only what is new is asked for
    page.unmount();

    // A terminal that is not displayed is not full either, and needs none.
    displayed = false;
    const again = render(<Tab runs={runs} />);
    await steps(3);
    expect(lines()).toHaveLength(3);
    displayed = true;
    // While they cannot be read it waits longer and longer, however often the pane is drawn.
    server.code = 'HARNESS_PROTOCOL_ERROR';
    server.calls = [];
    for (let i = 0; i < 8; i += 1) { again.rerender(<Tab runs={[...runs]} />); await steps(10); }
    expect([lines().length, server.calls.length]).toEqual([3, 2]);
  });

  it('lists the checks of QA, with the one that runs', async () => {
    const file = new OutputFile().add(...command(START - 30_000, { ...QA, s: 'coding:1', coder_attempt: 3, n: 1, ac: 'AC1' }, 'stopped'), ...RECORDED);
    serve({ 'KC-S9.1': file });
    const runs = [atQa()];
    const page = render(<Tab runs={runs} />);
    await pass(100);
    expect(checks()).toEqual([
      'Checks: 4 of 4', '✓AC1exit code 0, 0 s', '✓AC2exit code 0, 0 s', '✗lintexit code 1, 0 s', '✗suiteexit code 124, 0 s',
    ]);
    file.add(...command(START + 1000, { ...QA, n: 4, ac: 'suite' }, 'npx jest'));
    await pass(5 * SECOND);
    expect(checks().filter((_, i) => i === 0 || i === 4)).toEqual(['Checks: 3 of 4', expect.stringMatching(/^suiteruns, 4 s/)]);
    expect(screen.getByTestId('terminal-checks')).toHaveAccessibleName('Checks');
    expect(screen.getByTestId('terminal-checks')).toHaveAttribute('tabindex', '0'); // the keys can scroll it
    expect(screen.getByText('suite', { selector: 'li b' }).parentElement).toHaveAttribute('title', 'npx jest');
    const dots = () => screen.getByTestId('terminal-checks').querySelectorAll('.ov-live').length;
    expect(dots()).toBe(1);
    page.rerender(<Tab runs={runs} lastSeen={Date.now()} />);
    expect(dots()).toBe(0);
    expect(checks()[4]).toContain('ran when last seen, 4 s');
    page.rerender(<Tab runs={runs} />);
    press(/^✓?Coder/); // which has ended, so nothing runs there
    expect(checks()).toEqual(['Attempt 3: 0 of 4', '–AC1no end is known', 'Attempt 2: 1 of 4', '✗AC1no exit code, 0 s']);
    press(/^QA/);
    page.rerender(<Tab runs={[atQa('done')]} />);
    expect(checks()[4]).toBe('–suiteno end is known');

    // With a long output only its last checks are read.
    page.unmount();
    const long = new OutputFile();
    for (let n = 1; n <= 52; n += 1) long.add(...command(START - 20_000 + n, { ...QA, n, of: 54, ac: `AC${n}` }, `check ${n}`, [`${'x'.repeat(9000)}\n`], 0, 0));
    serve({ 'KC-S9.1': long });
    render(<Tab runs={[atQa()]} />);
    await pass(100);
    expect([checks()[0], checks()[1], checks().slice(-1)[0]]).toEqual(['Checks: 52 of 54', expect.stringMatching(/^·1 to 4\dended$/), '✓AC52exit code 0, 0 s']);
    expect(screen.getByTestId('terminal-checks').scrollTop).toBe(800); // the newest is in view
  });

  it('keeps the spaces of an output, and shows its tones on the dark surface', () => {
    const [css, pane, graph] = ['styles/terminal.css', 'components/features/coding/TerminalPane.tsx', 'components/features/coding/FlowGraph.tsx'].map((path) => readFileSync(join(process.cwd(), 'renderer', path), 'utf8'));
    // The whole app has both style sheets, so a class of the graph is no name for a part of the terminal.
    const names = new Set((css + pane).match(/(?<!-)ov-[\w-]+/g));
    expect([...new Set(graph.match(/ov-[\w-]+/g))].filter((name) => names.has(name))).toEqual(['ov-flow']);
    const [, narrower, narrow] = css.split(/@container \(max-width: (?:1100|760)px\) \{/);
    expect(css).toMatch(/\n\.ov-checks \{[^}]*\n {2}width: 236px;/);
    expect(narrower).toMatch(/^\s*\.ov-checks \{\n {4}width: 178px;/);
    expect(css).toMatch(/\n\.ov-checks h3 \{\n {2}position: sticky;\n {2}top: 0;[^}]*\n {2}background: var\(--ov-card\);/);
    expect(narrow).toMatch(/^[^@]*\.ov-output \{\n {4}flex-direction: column;[^@]*\.ov-checks ul \{\n {4}display: none;/);
    expect(css).toMatch(/\.ov-line\.out span,\n\.ov-line\.move span \{\n {2}white-space: pre-wrap;/);
    expect(css).toMatch(/\.ov-output \.ov-tty \{[^}]*overflow-anchor: none;/);
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const tones = [...css.matchAll(/\.ov-lead[^{}]*\{[^}]*?\scolor: (#\w{6});/g)].map(([, tone]) => tone);
    expect(tones).toHaveLength(2);
    // On the lightest dark that a surface of the app has.
    tones.forEach((tone) => expect((light(tone) + 0.05) / (light('#2a2d31') + 0.05)).toBeGreaterThan(4.5));
  });
});
