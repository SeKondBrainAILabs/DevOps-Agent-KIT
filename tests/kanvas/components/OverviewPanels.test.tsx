/** The panels around the graph of the Overview: the list with its tabs, what needs the user, and what has just finished (KC-S2.1.20). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import {
  atWork, cancelled, changeEnded, done, dropped, failed, held, interrupted, leftBehind, paused, plan, question, run, secondRound, serve, START, unknown, waiting,
} from '../fixtures/harness/panelRuns';
import { DAK, MINUTE, runOf, WAY, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const DAY = 24 * 60 * MINUTE;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** `ms` later: the clock jumps, and then six seconds pass, so that everything is drawn once more. */
async function later(ms: number) {
  jest.setSystemTime(Date.now() + ms - 6 * SECOND);
  await pass(6 * SECOND);
}
/** What a run has come to since: `now` is the same one with more events. */
const goesOn = (then: Served, now: Served): Served => JSON.parse(JSON.stringify(now).split(now.entry.run_id).join(then.entry.run_id));
/** Open the tab on these runs, the oldest first, and let the first answers come. */
async function open(...runs: Served[]) {
  const server = serve([...runs].reverse());
  const page = render(<CodingView />);
  await pass(100);
  return { server, ...page };
}
const list = () => screen.getByTestId('overview-list');
const finished = () => screen.getByTestId('just-finished');
const asks = () => screen.queryByTestId('needs-you');
const rows = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLElement>('[data-row]')];
const row = (id: string) => within(list()).getByTestId(`list-row-${id}`);
const end = (id: string) => within(finished()).getByTestId(`end-row-${id}`);
const cells = (el: Element) => [...el.children].map((cell) => cell.textContent);
const ids = (panel: HTMLElement) => rows(panel).map((el) => el.querySelector('b')!.textContent);
const cards = () => screen.queryAllByTestId(/^flow-card-/).map((card) => card.getAttribute('data-testid')!.slice(10));
const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const headline = () => screen.getByTestId('overview-headline').textContent;
/** The boxes of what needs the user: the title, the lines under it and the button. */
const boxes = () => [...asks()!.children].map((box) => cells(box));
/** Click on `el`, for a card or a row also on the button of its details, and see that the page of its own story opens, and of its own attempt. */
async function visit(el: HTMLElement) {
  const read = jest.spyOn(window.api.harness, 'getStory');
  el.focus();
  fireEvent.click(el);
  if (!el.closest('.ov-ask')) fireEvent.click(screen.getByText('Open the story view'));
  await pass(100);
  expect(screen.queryByTestId('coding-overview')).toBeNull();
  expect(read.mock.calls.pop()!.join('/')).toBe(el.dataset.row!.split(' ').pop());
}
const back = () => fireEvent.click(screen.getByRole('button', { name: '← Overview' }));
/** Close the details after Back: the focus goes to the row that they came from. */
const close = () => fireEvent.click(screen.getByText('Close'));
let parsed: ReturnType<typeof postcss.parse> | undefined;
const sheets = () => (parsed ??= postcss.parse(['globals', 'overview', 'terminal', 'panels'].map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n')));
/** What the rule with this selector says, in the query `around` or outside of any. */
function said(selector: string, around = ''): Record<string, string> {
  const found: Record<string, string> = {};
  sheets().walkRules((rule) => {
    const at = rule.parent as AtRule;
    if (rule.selectors.includes(selector) && (at.type === 'atrule' ? `@${at.name} ${at.params}` : '') === around) rule.walkDecls(({ prop, value }) => { found[prop] = value; });
  });
  return found;
}
/** What a query of panels.css says in vain, as a later rule without a query says something else. */
function inVain(): string[] {
  const vain: string[] = [];
  const all: { selector: string; prop: string; query: boolean }[] = [];
  postcss.parse(readFileSync(join(process.cwd(), 'renderer/styles/panels.css'), 'utf8')).walkDecls(({ parent, prop }) => {
    for (const selector of (parent as Rule).selectors) all.push({ selector, prop, query: parent!.parent!.type === 'atrule' });
  });
  all.forEach(({ selector, prop, query }, i) => {
    if (query && all.slice(i).some((d) => !d.query && d.selector === selector && `${prop}-`.startsWith(`${d.prop}-`))) vain.push(`${selector} ${prop}`);
  });
  return vain;
}
/** All that is written on the page, also in names and tooltips. */
const written = () => [document.body, ...document.body.querySelectorAll('*')]
  .flatMap((el) => [el === document.body ? el.textContent : '', el.getAttribute('aria-label'), el.getAttribute('title')]).filter(Boolean).join('\n');
const titled = (served: Served, title: unknown): Served => {
  Object.assign(served.reply.stories[0], { title });
  return served;
};

describe('Panels of the Overview (KC-S2.1.20)', () => {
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

  it('lists every story that is not over, in the order of the graph', async () => {
    await open(
      done('KC-S9.1.9', 2), titled(unknown('KC-S9.1.8', 6), 'KC-S9.1.8'), titled(paused('KC-S9.1.7', 8), 'A title without an id'), waiting('KC-S9.1.6', 5, 'no free place'),
      titled(waiting('KC-S9.1.5', 9), 'KC-S9.1.50 needs it'), run('KC-S9.1.11', [
        [40, 'story.story_started'], [39, 'phase.start', { phase: 'CODE' }], [20, 'phase.end', { phase: 'CODE', next_state: 'pr_open' }],
        [20, 'story.pr_opened', { url: 'https://git.example/pull/11' }], [7, 'story.revise_requested', { number: 1 }], [6, 'phase.start', { phase: 'CODE' }],
      ], { state: 'done', reason: 'revise 1 running' }),
      atWork('KC-S9.1.4', 'QA_FUNC', 3, [2, 'story.session', { role: 'coder', tokens_in: 12_000, tokens_out: 3_400 }]),
      atWork('KC-S9.1.1', 'TEST_WRITE', 2, [2, 'story.test_writer_skipped']), atWork('KC-S9.1.10', 'TEST_WRITE', 1), secondRound('KC-S9.1.3', 7), plan('KC-S9.1.2', 4), dropped('KC-S9.1.0', 3),
    );
    expect(rows(list()).map((el) => [el.children[0].textContent, ...cells(el).slice(2)])).toEqual([
      ['KC-S9.1.2', 'Approve the plan, waits 4 min', '', ''],
      ['KC-S9.1.3', 'Coder, round 2, 7 min', 'expected: kit-builder', ''],
      ['KC-S9.1.11', 'Coder, round 2, 6 min', 'expected: kit-builder', ''],
      ['KC-S9.1.4', 'QA 3 min', 'no model here', '15.4k tokens'],
      ['KC-S9.1.1', 'Test writer 2 min', 'tests from the card', ''],
      ['KC-S9.1.10', 'Test writer 1 min', '', ''],
      ['KC-S9.1.5', 'Waits 9 min: not started', '', ''],
      ['KC-S9.1.6', 'Waits 5 min: no free place', '', ''],
      ['KC-S9.1.7', 'Coder 8 min, paused', '', ''],
      ['KC-S9.1.8', 'Unknown state: dreaming, 6 min', '', ''],
    ]);
    // The harness sends a title that begins with the id. The id stands once in a row, and only a whole one is cut.
    expect(['4', '8', '7', '5'].map((n) => cells(row(`KC-S9.1.${n}`).children[1])[0])).toEqual(['Title of KC-S9.1.4', '', 'A title without an id', 'KC-S9.1.50 needs it']);
    expect(screen.getByTestId('flow-card-KC-S9.1.4').title).toMatch(/^KC-S9\.1\.4: Title of KC-S9\.1\.4\n/);
    // The spoken name has every fact, and a time that does not count.
    expect(row('KC-S9.1.3')).toHaveAccessibleName('KC-S9.1.3, Title of KC-S9.1.3, Coder, round 2, since 23 Dec, 14:53, 2 criteria failed, expected: kit-builder');
    expect(row('KC-S9.1.4')).toHaveAccessibleName('KC-S9.1.4, Title of KC-S9.1.4, QA since 23 Dec, 14:57, no model here, 15.4k tokens');
    expect(row('KC-S9.1.4').title.split('\n')).toEqual(['KC-S9.1.4', 'Title of KC-S9.1.4', 'QA since 23 Dec, 14:57', 'no model here', '15.4k tokens']);
    expect(row('KC-S9.1.11')).toHaveAccessibleName(/, Coder, round 2 of the change, since /);
    expect(list()).toHaveTextContent('10 stories');
    expect(tab('At work and waiting')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('terminal')).toBeNull();
    // Nothing is there twice, and nothing of the graph or the headline is missing.
    expect(ids(finished())).toEqual(['KC-S9.1.9']);
    expect([...ids(list()), ...ids(finished())].filter((id) => id !== 'KC-S9.1.8').sort()).toEqual(cards().sort());
    expect(headline()).toMatch(/^1 story needs you.*5 stories at work, 2 waiting, 1 paused, 1 in an unknown state\./);
  });

  it('counts the time up by itself and says when a story is late', async () => {
    const usual = Array.from({ length: 5 }, (_, i) => runOf(DAK, WAY, { ended: START - (i + 2) * 60 * MINUTE }));
    const timers = jest.spyOn(window, 'setInterval');
    const { server } = await open(...usual.reverse(), atWork('KC-S9.2.1', 'REVIEW', 8), atWork('KC-S9.2.2', 'REVIEW', 1), atWork('KC-S9.2.3', 'CODE', 50));
    // One timer for the headline, the cards and the rows: a second is one drawing and not one for each of them.
    expect(timers.mock.calls.filter(([, ms]) => ms === SECOND)).toHaveLength(1);
    timers.mockRestore();
    await pass(5 * SECOND);
    const time = (id: string) => row(id).querySelector('time')!;
    expect(['KC-S9.2.1', 'KC-S9.2.3'].map((id) => time(id).textContent)).toEqual(['8 min of ~4.5 min', '50 min']);
    const changes: Node[] = [];
    const watch = new MutationObserver((all) => changes.push(...all.map(({ target }) => target)));
    watch.observe(screen.getByTestId('coding-overview'), { childList: true, subtree: true, characterData: true, attributes: true });
    for (let i = 0; i < 4; i += 1) await pass(SECOND);
    watch.disconnect();
    const inTime = (node: Node) => (node instanceof Element ? node : node.parentElement!).closest('time') !== null;
    expect(changes.filter((node) => list().contains(node)).length).toBeGreaterThan(0);
    expect(changes.filter((node) => list().contains(node) && !inTime(node))).toEqual([]);
    await later(70 * SECOND);
    expect(time('KC-S9.2.1')).toHaveTextContent('9.3 min, late, ~4.5 min');
    expect(time('KC-S9.2.1')).toHaveClass('late');
    expect(time('KC-S9.2.2')).not.toHaveClass('late');
    expect(row('KC-S9.2.1')).toHaveAccessibleName(/longer than usual, usual 4\.5 min/);
    expect(screen.getByTestId('flow-card-KC-S9.2.1')).toHaveAccessibleName(/longer than usual, usual 4\.5 min/);
    expect(screen.getByTestId('overview-second')).toHaveTextContent('KC-S9.2.1 takes longer than usual');
    // One of them ends, and the others count on.
    server.runs.unshift(atWork('KC-S9.2.4', 'CODE', -1.3));
    await pass(10 * SECOND);
    server.runs[2] = goesOn(server.runs[2], failed('KC-S9.2.2', -1.4));
    await pass(10 * SECOND);
    expect(end('KC-S9.2.2')).toBeVisible();
    const seen = new Set<string | null>();
    for (let i = 0; i < 4; i += 1) {
      await pass(SECOND);
      seen.add(time('KC-S9.2.4').textContent);
    }
    expect([...seen].join()).toMatch(/^(\d+ s,){3}\d+ s$/);
  });

  it('tells two attempts of one story apart by their start', async () => {
    // Of the second one only a proposal that nobody approved was there before, and no panel shows that.
    await open(dropped('KC-S9.3.2', 40), failed('KC-S9.3.1', 30, 'no tests'), atWork('KC-S9.3.1', 'CODE', 9), atWork('KC-S9.3.2', 'CODE', 2));
    expect([row('KC-S9.3.1'), row('KC-S9.3.2')].map((el) => el.children[1].textContent)).toEqual(['from 14:50 Title of KC-S9.3.1', 'Title of KC-S9.3.2']);
    expect(end('KC-S9.3.1').children[2]).toHaveTextContent('from 14:25 no tests');
    expect(row('KC-S9.3.1')).toHaveAccessibleName(/^KC-S9\.3\.1, from 14:50, /);
  });

  it('shows the path in words for one or two stories and in signs for more', async () => {
    const two = [secondRound('KC-S9.4.1', 7), waiting('KC-S9.4.2', 5)];
    const { server } = await open(...two);
    expect(screen.getAllByTestId('list-path').map((path) => path.textContent)).toEqual([
      expect.stringMatching(/^✓Set up.*Test writer, left outCoder, now 11 min×2←QA, sent it back 4 min/), expect.stringMatching(/^Set up, not yetRefiner, not yet/),
    ]);
    expect([list().className, list().getAttribute('style')]).toEqual(['ov-box ov-list words two', '--rows: 2; --paths: 2;']);
    const kept = screen.getAllByTestId('list-path');
    await pass(6 * SECOND);
    expect(screen.getAllByTestId('list-path').every((path, i) => path === kept[i])).toBe(true);
    server.runs.unshift(atWork('KC-S9.4.3', 'PLAN', 1));
    await pass(10 * SECOND);
    expect(screen.queryAllByTestId('list-path')).toEqual([]);
    expect([list().className, list().getAttribute('style')]).toEqual(['ov-box ov-list', '--rows: 3; --paths: 0;']);
    const signs = [...row('KC-S9.4.1').querySelectorAll('.ov-pips polygon')].map((pip) => pip.getAttribute('class'));
    expect(signs).toEqual(['tick', 'skipped', 'skipped', 'skipped', 'skipped', 'now', 'back', '', '']);
    const tones = { tick: '--c-success', now: '--c-blue', you: '--c-warning', cross: '--c-danger', back: '--ov-idle' };
    for (const [mark, tone] of Object.entries(tones)) expect([mark, said(`.ov-pips .${mark}`).fill]).toEqual([mark, `var(${tone})`]);
  });

  it('stays the same when an answer brings nothing new, and has room for many stories', async () => {
    const many = Array.from({ length: 12 }, (_, i) => atWork(`KC-S9.5.${i + 1}`, 'CODE', 30 - i));
    const { server } = await open(...many);
    expect(ids(list())).toEqual(many.map(({ reply }) => reply.stories[0].story_id));
    expect(list()).toHaveTextContent('12 stories');
    const before = [list(), ...rows(list())];
    server.calls.length = 0;
    await pass(6 * SECOND);
    expect(server.calls).toContain('list');
    expect([list(), ...rows(list())].every((el, i) => el === before[i])).toBe(true);
    // The height depends on the number of rows and paths alone, the graph keeps its least height, and the rest scrolls.
    expect(list().getAttribute('style')).toBe('--rows: 12; --paths: 0;');
    expect(said('.ov-list')).toMatchObject({ flex: '0 1 calc(43px + var(--rows) * 31px + var(--paths) * 70px)', 'min-height': '88px', 'max-height': '45%' });
    expect(said('.ov-main > .ov-stage')['min-height']).toBe(`${259 + 12 + 88}px`);
    expect([said('.ov-flow')['min-height'], said('.ov-stage').gap]).toEqual(['259px', '12px']);
    expect(said('.ov-rows')).toMatchObject({ overflow: 'auto', 'scrollbar-gutter': 'stable' });
  });

  it('puts the column under the list in a narrow window and saves room in a low one', () => {
    const narrow = '@container (max-width: 980px)';
    expect([said('.ov-side').width, said('.ov-side', '@container (min-width: 1373px)').width]).toEqual(['300px', '372px']);
    expect(said('.ov-main', narrow)['flex-direction']).toBe('column');
    expect(said('.ov-main > .ov-stage', narrow)).toEqual({ flex: 'none', height: '100%' });
    expect(said('.ov-side', narrow)).toEqual({ width: 'auto', overflow: 'visible' });
    expect([said('.ov-main').overflow, said('.ov-side').overflow]).toEqual(['auto', 'auto']);
    // The title keeps its room: first the tokens go, then the model, and both stay in the tooltip.
    expect(said('.ov-spent', '@container (max-width: 860px)').display).toBe('none');
    expect(said('.ov-model', '@container (max-width: 720px)').display).toBe('none');
    expect(said('.ov-list .ov-pips', '@container (max-width: 720px)').display).toBe('none');
    expect([said('.ov-side .ov-finished').flex, said('.ov-side .ov-finished', narrow)['flex-basis']]).toEqual(['1 0 160px', '240px']);
    expect(inVain()).toEqual([]);
    const low = '@media (max-height: 759px)';
    expect([said('.two .ov-path', low).display, said('.two .ov-pips', low).display, said('.words .ov-pips').display]).toEqual(['none', 'block', 'none']);
    expect(said('.ov-list.two', low)['flex-basis']).toBe('calc(43px + var(--rows) * 31px)');
    expect(readFileSync(join(process.cwd(), 'renderer/index.tsx'), 'utf8')).toMatch(/terminal\.css';\nimport '\.\/styles\/panels\.css';/);
  });

  it('says that a run is split, that nothing is there, and that it connects', async () => {
    const server = serve([]);
    const page = render(<CodingView />);
    expect([list().textContent, finished().textContent]).toEqual([
      'At work and waitingTerminalConnecting to KIT Harness…', 'Just finishedopened is not merged',
    ]);
    await pass(100);
    expect(list()).toHaveTextContent('No story is at work and none waits. New stories show up here as soon as they are submitted.');
    expect(finished()).toHaveTextContent('None of the newest runs has a result yet.');
    expect(asks()).toBeNull();
    const splitting = run('KC-S9.6.1', [[1, 'run.run_submitted']], { status: 'decomposing' });
    splitting.reply.stories = [];
    splitting.entry.stories = {};
    server.runs.unshift(splitting);
    await pass(10 * SECOND);
    expect(list().querySelector('.ov-rows')!.textContent).toBe('1 run is being split into stories.');
    expect(headline()).toContain('1 run is being split into stories.');
    server.down = true;
    await pass(20 * SECOND);
    expect(list().querySelector('.ov-rows')!.textContent).toBe('1 run was being split into stories.');
    expect(finished()).toHaveTextContent('None of the newest runs had a result when last seen.');
    // After a story the line has the height of a row, as the list counts it.
    expect(said('.ov-rows > li + .ov-note')).toEqual({ padding: '6px 14px', 'line-height': '18px' });
    page.unmount();
    const idle = await open();
    idle.server.down = true;
    await pass(20 * SECOND);
    expect(list().querySelector('.ov-rows')!.textContent).toBe('No story was at work and none waited when last seen.');
  });

  it('has a box for each decision, and one for all stories of a held run', async () => {
    await open(
      interrupted('KC-S9.7.4', 20), question('KC-S9.7.3', 12, ['Which way?', 'And why?']), held('KC-S9.7.5', 9, 'KC-S9.7.6'), plan('KC-S9.7.1', 4),
      held('KC-S9.7.8', 2), atWork('KC-S9.7.7', 'CODE', 3),
    );
    expect(boxes()).toEqual([
      ['The change to KC-S9.7.4 was interrupted', 'Title of KC-S9.7.4', 'It waits 20 min.', 'The harness goes on with it after harness_revise_pr.', 'Open the story'],
      ['KC-S9.7.3 waits for your answer', 'Title of KC-S9.7.3', 'It waits 12 min.', 'Which way?', 'And why?', 'Read and answer'],
      ['A run with 2 stories waits for your approval', 'KC-S9.7.5, KC-S9.7.6', 'It waits 9 min.', 'Decide on the board'],
      ['KC-S9.7.1 waits for your approval', 'Title of KC-S9.7.1', 'It waits 4 min.', 'Read the plan and decide'],
      ['A run with 1 story waits for your approval', 'KC-S9.7.8', 'It waits 2 min.', 'Decide on the board'],
    ]);
    expect(headline()).toMatch(/^3 stories and 2 runs need you/);
    expect([list(), asks()!, finished()].map((panel) => panel.getAttribute('aria-label'))).toEqual(['At work and waiting', 'Needs you', 'Just finished']);
    expect(rows(list()).slice(0, 5).map((el) => el.children[2].textContent)).toEqual([
      'Resume the change, waits 20 min', 'Answer a question, waits 12 min', 'Approve the run, waits 9 min', 'Approve the run, waits 9 min', 'Approve the plan, waits 4 min',
    ]);
    fireEvent.click(within(asks()!).getAllByRole('button', { name: 'Decide on the board' })[0]);
    await pass(100);
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
  });

  it('opens the page for the answer also while the terminal is open, and comes back to its button', async () => {
    await open(question('KC-S9.8.1', 12), plan('KC-S9.8.2', 4), atWork('KC-S9.8.3', 'CODE', 3));
    const decide = async (name: string) => {
      const button = () => within(asks()!).getByRole('button', { name });
      await visit(button());
      if (name === 'Read and answer') expect(screen.getByLabelText(/Which way\?/)).toBeInTheDocument();
      back();
      await pass(100);
      expect(button()).toHaveFocus();
    };
    await decide('Read and answer');
    fireEvent.click(tab('Terminal'));
    await decide('Read and answer');
    await decide('Read the plan and decide');
    expect(screen.getByTestId('terminal')).toBeInTheDocument();
  });

  it('shows a question that only the list of runs names by its id and with its button', async () => {
    const asking = question('KC-S9.9.1', 90);
    (asking.entry as HarnessRunSummary).blocked = [{ id: 'KC-S9.9.1', since: new Date(START - 90 * MINUTE).toISOString(), later_run: null }];
    const later = Array.from({ length: 10 }, (_, i) => done(`KC-S9.9.${i + 10}`, 80 - i));
    const { server } = await open(asking, ...later);
    await pass(SECOND);
    expect(boxes()).toEqual([['KC-S9.9.1 waits for your answer', 'Read and answer']]);
    expect(cells(row('KC-S9.9.1'))).toEqual(['KC-S9.9.1', '', 'Answer a question', '', '']);
    expect([screen.queryByTestId('list-path'), list().getAttribute('style')]).toEqual([null, '--rows: 1; --paths: 0;']);
    await visit(within(asks()!).getByRole('button'));
    // It was answered elsewhere: with no button to go back to, the focus is on what holds the panels.
    (server.runs[server.runs.length - 1].entry as HarnessRunSummary).blocked = [];
    await pass(20 * SECOND);
    back();
    await pass(100);
    expect(asks()).toBeNull();
    expect(list().closest('.ov-main')).toHaveFocus();
  });

  it('has no row and no box for a question that is older than 14 days', async () => {
    const [old, young] = [question('KC-S9.10.1', 14 * 24 * 60 + 1), question('KC-S9.10.2', 14 * 24 * 60 - 60)];
    await open(old, young);
    expect(ids(list())).toEqual(['KC-S9.10.2']);
    expect(boxes()).toHaveLength(1);
    expect(headline()).toMatch(/^1 story needs you.*1 old question still needs you\.$/);
    expect(ids(finished())).toEqual([]);
  });

  it('shows how the newest stories ended, the last one first', async () => {
    const changed = changeEnded('KC-S9.11.7', 5, 'pr_revised', {});
    await open(
      failed('KC-S9.11.1', 40, 'too many test disputes'), done('KC-S9.11.2', 87), cancelled('KC-S9.11.3', 30), failed('KC-S9.11.4', 20),
      changeEnded('KC-S9.11.5', 10, 'revise_refused', { why: 'it is closed' }), changeEnded('KC-S9.11.6', 8, 'revise_crashed', { error: 'no session' }), changed,
      dropped('KC-S9.11.8', 3),
    );
    expect(cells(finished().firstElementChild!)).toEqual(['Just finished', 'opened is not merged']);
    expect(rows(finished()).map(cells)).toEqual([
      ['✓', 'KC-S9.11.7', 'PR #7 changed', '5 min ago'],
      ['✗', 'KC-S9.11.6', 'change to PR #6 failed: no session', '8 min ago'],
      ['–', 'KC-S9.11.5', 'change to PR #5 refused: it is closed', '10 min ago'],
      ['✗', 'KC-S9.11.4', 'failed at Coder', '20 min ago'],
      ['–', 'KC-S9.11.3', 'cancelled', '30 min ago'],
      ['✗', 'KC-S9.11.1', 'too many test disputes', '40 min ago'],
      ['✓', 'KC-S9.11.2', 'PR #2 opened', '1 h ago'],
    ]);
    expect(end('KC-S9.11.6')).toHaveAccessibleName('KC-S9.11.6, Title of KC-S9.11.6, failed, change to PR #6 failed: no session, 23 Dec, 14:52');
    expect(end('KC-S9.11.6').title.split('\n')).toEqual(['KC-S9.11.6', 'Title of KC-S9.11.6', 'failed', 'change to PR #6 failed: no session', '23 Dec, 14:52']);
    expect(ids(list())).toEqual([]);
    await later(60 * SECOND);
    expect(end('KC-S9.11.7')).toHaveTextContent('6 min ago');
  });

  it('opens a story with a click on its row as on its card, and gives the focus back', async () => {
    const { server } = await open(
      failed('KC-S9.12.5', 30), done('KC-S9.12.5', 25), atWork('KC-S9.12.6', 'PLAN', 2), atWork('KC-S9.12.6', 'CODE', 1),
      done('KC-S9.12.1', 20), atWork('KC-S9.12.2', 'CODE', 3), held('KC-S9.12.3', 2),
    );
    fireEvent.click(tab('Terminal'));
    fireEvent.click(tab('At work and waiting'));
    await visit(row('KC-S9.12.2'));
    back();
    await pass(100);
    close();
    expect(row('KC-S9.12.2')).toHaveFocus();
    expect(screen.queryByTestId('terminal')).toBeNull();
    // Each row opens its own story, and of two attempts its own one.
    const keys = [...rows(list()).slice(1), ...rows(finished())].map((el) => el.dataset.row);
    expect(new Set(keys).size).toBe(6);
    for (const key of keys) {
      await visit(document.querySelector<HTMLElement>(`[data-row="${key}"]`)!);
      back();
      await pass(100);
      close();
      expect(document.activeElement).toHaveAttribute('data-row', key);
    }
    // It ends while its page is open: then its row is in the other panel.
    await visit(row('KC-S9.12.2'));
    server.runs[1] = goesOn(server.runs[1], failed('KC-S9.12.2', -0.05));
    await pass(20 * SECOND);
    back();
    await pass(20 * SECOND);
    close();
    expect(end('KC-S9.12.2')).toHaveFocus();
    // A card still gets its own focus.
    await visit(screen.getByTestId('flow-card-KC-S9.12.2'));
    back();
    await pass(100);
    close();
    expect(screen.getByTestId('flow-card-KC-S9.12.2')).toHaveFocus();
    // With the switch of the view the focus stays there.
    await visit(end('KC-S9.12.1'));
    const button = screen.getByRole('button', { name: 'Overview' });
    button.focus();
    fireEvent.click(button);
    await pass(100);
    expect(button).toHaveFocus();
    fireEvent.click(row('KC-S9.12.3'));
    fireEvent.click(within(screen.getByTestId('overview-detail')).getByText('Decide on the board'));
    await pass(100);
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
  });

  it('selects a finished story in the open terminal', async () => {
    const { server } = await open(failed('KC-S9.13.3', 60), done('KC-S9.13.1', 50), atWork('KC-S9.13.2', 'CODE', 3), done('KC-S9.13.4', 9));
    fireEvent.click(tab('Terminal'));
    expect(screen.getByTestId('terminal-log')).toHaveAccessibleName('Journal of KC-S9.13.2, Coder');
    fireEvent.click(end('KC-S9.13.1'));
    expect(screen.getByTestId('terminal-log')).toHaveAccessibleName(/^Journal of KC-S9\.13\.1/);
    server.down = true;
    await pass(20 * SECOND);
    close();
    fireEvent.click(end('KC-S9.13.4'));
    expect(screen.getByTestId('terminal-log')).toHaveAccessibleName(/^Journal of KC-S9\.13\.4/);
  });

  it('speaks of the past and opens nothing while the harness is away', async () => {
    const { server } = await open(
      done('KC-S9.14.1', 20), waiting('KC-S9.14.2', 9, 'no free place'), atWork('KC-S9.14.3', 'QA_FUNC', 3), plan('KC-S9.14.4', 4), interrupted('KC-S9.14.5', 7),
      held('KC-S9.14.6', 2), done('KC-S9.14.7', 0.5),
    );
    server.down = true;
    await pass(20 * SECOND);
    expect(tab(/work/)).toHaveTextContent('Last known: at work and waiting');
    expect(rows(list()).map((el) => cells(el).slice(2, 4))).toEqual([
      ['Resume the change, waited 7 min', ''], ['Approve the plan, waited 4 min', ''], ['Approve the run, waited 2 min', ''], ['QA 3 min', 'no model there'], ['Waited 9 min', ''],
    ]);
    expect(boxes()).toEqual([
      ['The change to KC-S9.14.5 was interrupted', 'Title of KC-S9.14.5', 'It had waited 7 min.', 'Open the story'],
      ['KC-S9.14.4 waited for your approval when last seen', 'Title of KC-S9.14.4', 'It had waited 4 min.', 'Read the plan and decide'],
      ['A run with 1 story waited for your approval when last seen', 'KC-S9.14.6', 'It had waited 2 min.', 'Decide on the board'],
    ]);
    expect(rows(finished()).map((el) => el.children[3].textContent)).toEqual(['30 s before', '20 min before']);
    const before = ['overview-list', 'needs-you', 'just-finished'].map((id) => screen.getByTestId(id).innerHTML);
    for (const el of rows(asks()!)) {
      expect(el).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(el);
    }
    await later(30 * SECOND);
    expect(['overview-list', 'needs-you', 'just-finished'].map((id) => screen.getByTestId(id).innerHTML)).toEqual(before);
    server.down = false;
    await pass(20 * SECOND);
    expect(rows(asks()!).some((el) => el.hasAttribute('aria-disabled'))).toBe(false);
  });

  it('changes between the tabs with the mouse, the arrow keys and the button in the header', async () => {
    await open(atWork('KC-S9.15.1', 'CODE', 3));
    const tabs = () => screen.getAllByRole('tab').map((el) => [el.textContent, el.getAttribute('aria-selected'), el.tabIndex]);
    const [first, second] = ['At work and waiting', 'Terminal'];
    expect(screen.getByRole('tablist', { name: 'Under the graph' })).toBeInTheDocument();
    expect(tabs()).toEqual([[first, 'true', 0], [second, 'false', -1]]);
    fireEvent.click(tab(second));
    expect(tabs()).toEqual([[first, 'false', -1], [second, 'true', 0]]);
    expect(tab(second)).toHaveFocus();
    expect(screen.queryByTestId('overview-list')).toBeNull();
    fireEvent.keyDown(tab(second), { key: 'ArrowLeft' });
    expect(tab(first)).toHaveFocus();
    expect(screen.getByTestId('terminal')).not.toBeVisible();
    fireEvent.keyDown(tab(first), { key: 'a' });
    expect(tabs()[0][1]).toBe('true');
    fireEvent.keyDown(tab(first), { key: 'ArrowRight' });
    expect(tab(second)).toHaveFocus();
    fireEvent.click(tab(second));
    const button = screen.getByRole('button', { name: 'Terminal' });
    button.focus();
    fireEvent.click(button);
    expect([tabs()[0][1], screen.queryByTestId('terminal')]).toEqual(['true', null]);
    expect(button).toHaveFocus();
  });

  it('keeps the story and the place of the terminal behind the list, and asks for nothing there', async () => {
    const { server } = await open(atWork('KC-S9.16.1', 'CODE', 5), secondRound('KC-S9.16.2', 7));
    fireEvent.click(tab('Terminal'));
    await pass(3 * SECOND);
    expect(server.calls).toContain('output');
    fireEvent.click(within(screen.getByTestId('terminal')).getByRole('button', { name: /^KC-S9\.16\.1/ }));
    fireEvent.click(within(screen.getByTestId('terminal')).getByRole('button', { name: 'Pause' }));
    const log = screen.getByTestId('terminal-log');
    const name = log.getAttribute('aria-label');
    fireEvent.click(tab('At work and waiting'));
    const drawn = () => screen.getByTestId('terminal').innerHTML.replace(/<time>.*?<\/time>/g, '');
    const kept = drawn();
    // The class would show it all the same.
    expect(screen.getByTestId('terminal').closest('[hidden]')).not.toHaveClass('contents');
    server.calls.length = 0;
    server.runs[1] = goesOn(server.runs[1], atWork('KC-S9.16.1', 'CODE', 5, [-0.02, 'phase.end', { phase: 'CODE', next_state: 'qa_functional' }], [-0.02, 'phase.start', { phase: 'QA_FUNC' }]));
    await pass(12 * SECOND);
    expect(server.calls).toContain('list');
    expect(server.calls).not.toContain('output');
    expect(drawn()).toBe(kept);
    fireEvent.click(tab('Terminal'));
    expect(screen.getByTestId('terminal-log')).toBe(log);
    expect([log.getAttribute('aria-label'), name]).toEqual(['Journal of KC-S9.16.1, Coder', name]);
    expect(screen.getByTestId('terminal-foot')).toHaveTextContent('Paused, 1 new line. The story goes on.');
    expect(log).toBeVisible();
    await pass(5 * SECOND);
    expect(server.calls).toContain('output');
  });

  it('draws what it can of an answer that makes no sense', async () => {
    const odd = (id: string, over: Record<string, unknown>) => {
      const served = question(id, 5);
      Object.assign(served.reply.stories[0], over);
      return served;
    };
    const values = [null, 7, {}, [], [null, {}, 'Which one?'], 'text'];
    const runs = values.flatMap((value, i) => [
      odd(`KC-S9.17.${i}1`, { title: value }), odd(`KC-S9.17.${i}2`, { questions: value }), unknown(`KC-S9.17.${i}3`, 4, value),
      failed(`KC-S9.17.${i}4`, 4, value as string), waiting(`KC-S9.17.${i}5`, 4, value as string),
    ]);
    runs.forEach(({ entry, reply }) => { entry.status = reply.status = 'running'; });
    const nameless = [null, undefined, 7, {}, ''].map((value) => odd('KC-S9.17.99', { story_id: value }));
    const twins = [atWork('KC-S9.17.60', 'CODE', 5), atWork('KC-S9.17.60', 'CODE', 4)];
    twins.forEach(({ reply }) => { reply.created_at = 'some day'; });
    // Without an event of its own a story has the state of the reply.
    const stateless = [undefined, null, {}, []].map((state, i) => {
      const served = waiting(`KC-S9.17.7${i}`, 4);
      Object.assign(served.reply.stories[0], { state });
      return served;
    });
    const broken = [{}, [null, {}, 'It broke']].map((reason, i) => failed(`KC-S9.17.8${i}`, 3, reason as string));
    // The reason of the event alone is of a wrong type.
    broken.forEach(({ reply }) => { reply.stories[0].reason = ''; });
    await open(...nameless, ...twins, ...broken, ...stateless, ...runs);
    // A run whose reason is no text is left out as a whole, as before. Everything else has its row.
    expect(ids(list())).toHaveLength(26);
    expect(rows(finished()).map((el) => el.children[2].textContent)).toEqual(['It broke', 'failed at Coder', 'text', 'failed at Coder']);
    expect(row('KC-S9.17.01').children[1].firstElementChild).toBeEmptyDOMElement();
    const box = [...asks()!.children].find((el) => el.textContent!.startsWith('KC-S9.17.42'))!;
    expect([...box.querySelectorAll('blockquote')].map((el) => el.textContent)).toEqual(['Which one?']);
    expect(within(list()).getAllByTestId('list-row-KC-S9.17.60').map((el) => el.children[1].textContent)).toEqual(Array(2).fill('Title of KC-S9.17.60'));
    const states = rows(list()).map((el) => el.children[2].textContent!).filter((words) => words.startsWith('Unknown'));
    expect(states.sort()).toEqual([
      'Unknown state: 7, 4 min', 'Unknown state: Which one?, 4 min', ...Array(3).fill('Unknown state: no word for it'), 'Unknown state: no word for it, 4 min', 'Unknown state: text, 4 min',
    ]);
    expect(written()).not.toMatch(/undefined|null|NaN|\[object/);
  });

  it('shows no secret and no long text', async () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`;
    const long = 'word '.repeat(200);
    const asking = question('KC-S9.18.1', 5, [`Is ${secret} right?`, long]);
    titled(asking, `KC-S9.18.1 Title with ${secret}`);
    await open(failed('KC-S9.18.2', 4, `it printed ${secret}`), waiting('KC-S9.18.3', 3, secret), unknown('KC-S9.18.4', 2, secret), asking);
    expect(row('KC-S9.18.1').children[1].firstElementChild).toHaveTextContent(/^Title with \*\*\*$/);
    expect(document.body.outerHTML).not.toContain(secret);
    expect(asks()!.querySelectorAll('blockquote')[1].textContent!.length).toBeLessThanOrEqual(300);
    fireEvent.click(tab('Terminal'));
    expect(document.body.outerHTML).not.toContain(secret);
  });

  it('reads well in the light and in the dark theme', async () => {
    const usual = Array.from({ length: 5 }, (_, i) => runOf(DAK, WAY, { ended: START - (i + 2) * 60 * MINUTE }));
    const splitting = run('KC-S9.19.0', [[1, 'run.run_submitted']], { status: 'decomposing' });
    splitting.reply.stories = [];
    const { server } = await open(
      ...usual.reverse(), done('KC-S9.19.1', 20), failed('KC-S9.19.2', 4), cancelled('KC-S9.19.7', 4), waiting('KC-S9.19.3', 9), secondRound('KC-S9.19.4', 3), question('KC-S9.19.5', 4),
      paused('KC-S9.19.6', 3), unknown('KC-S9.19.8', 3), atWork('KC-S9.19.9', 'REVIEW', 20), splitting,
    );
    await pass(5 * SECOND);
    expect([list().querySelector('.late'), list().querySelector('.ov-note'), finished().querySelector('.cancelled')]).not.toContain(null);
    const faint: unknown[] = [];
    let seen = 0;
    const read = () => {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark);
        for (const panel of [list(), asks()!, finished()]) {
          for (const el of panel.querySelectorAll('*')) {
            if (![...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()) || el.closest('.sr-only')) continue;
            const ground = groundOf(el);
            const [a, b] = [light(over(ground, faded(el))), light(ground)].sort((x, y) => y - x);
            seen += 1;
            if ((a + 0.05) / (b + 0.05) < 4.5) faint.push([dark ? 'dark' : 'light', el.textContent, (a + 0.05) / (b + 0.05)]);
          }
        }
      }
    };
    read();
    server.down = true;
    await pass(20 * SECOND);
    read();
    expect(faint).toEqual([]);
    expect(seen).toBeGreaterThan(100);
  });

  it('shows a story that never began because its run ended without it', async () => {
    const quiet = leftBehind('KC-S9.20.5', 'KC-S9.20.6', 8, false);
    quiet.frames = quiet.frames.filter(({ data }) => data.event_type !== 'kit.story.story_skipped');
    const [bare, again] = [leftBehind('KC-S9.20.10', 'KC-S9.20.11', 12, false), leftBehind('KC-S9.20.12', 'KC-S9.20.2', 9)];
    bare.reply.stories[1].reason = 'no machine is left';
    Object.assign(again.reply.stories[1], { state: 'cancelled', reason: 'superseded by run 20261223T100000-abcdef' });
    const stopped = waiting('KC-S9.20.7', 7);
    stopped.entry.status = stopped.reply.status = 'cancelled';
    const [going, over] = [6, 6].map((minutes) => leftBehind('KC-S9.20.8', 'KC-S9.20.9', minutes));
    going.entry.status = going.reply.status = 'running';
    going.frames = going.frames.filter(({ data }) => !/terminal/.test(data.event_type ?? 'terminal'));
    const { server } = await open(
      leftBehind('KC-S9.20.1', 'KC-S9.20.2', 20), leftBehind('KC-S9.20.3', 'KC-S9.20.4', 10, false), quiet, bare, again, stopped, going, atWork('KC-S9.20.2', 'CODE', 3),
    );
    const why = (id: string) => end(id).children[2].textContent;
    expect([2, 4, 6, 11].map((n) => why(`KC-S9.20.${n}`))).toEqual([
      'from 14:35 did not start: waiting on KC-S9.20.1', "did not start: dependencies not done: ['KC-S9.20.3']", 'did not start: its run ended before it started',
      'did not start: no machine is left',
    ]);
    expect(end('KC-S9.20.2')).toHaveAccessibleName('KC-S9.20.2, from 14:35, Title of KC-S9.20.2, stopped, did not start: waiting on KC-S9.20.1, 23 Dec, 14:40');
    expect(end('KC-S9.20.2').children[3]).toHaveTextContent('20 min ago');
    expect(row('KC-S9.20.2').children[1]).toHaveTextContent('from 14:56 Title of KC-S9.20.2');
    // While its run goes on it waits. One whose run was cancelled is in no panel, and one that was submitted again only with its new attempt.
    expect(row('KC-S9.20.9').children[2]).toHaveTextContent(/^Waits \d+ min: waiting on KC-S9\.20\.8$/);
    expect([ids(list()), ids(finished())].map((all) => all.map((id) => Number(id.slice(9))).sort((a, b) => a - b))).toEqual([[2, 9], [1, 2, 3, 4, 5, 6, 8, 10, 11, 12]]);
    server.runs[1] = goesOn(going, over);
    await pass(20 * SECOND);
    expect([ids(list()), why('KC-S9.20.9')]).toEqual([['KC-S9.20.2'], 'did not start: waiting on KC-S9.20.8']);
    expect(screen.getByTestId('overview-second')).toHaveTextContent('6 failed, 0 cancelled');
  });
});

interface Declared { selector: string; prop: string; value: string; weight: number }
let declared: Map<string, Declared[]> | undefined;
/** The colours and the opacity of the four style sheets, of each the one that wins first. */
const colourRules = () => {
  const found: Declared[] = [];
  sheets().walkDecls(/^(--|color$|opacity$|background)/, ({ parent, prop, value }) => {
    if (parent?.type !== 'rule' || (parent.parent as AtRule).name === 'keyframes') return;
    for (const selector of (parent as Rule).selectors.filter((s) => !s.includes(':') || s === ':root')) {
      const parts = selector.match(/[.:#[]/g) ?? [];
      found.push({ selector, prop, value, weight: 100 * parts.length + selector.split(/[ >]+/).length });
    }
  });
  // Of two with the same weight the later one wins.
  found.reverse().sort((a, b) => b.weight - a.weight);
  return new Map([...new Set(found.map(({ prop }) => prop))].map((prop) => [prop, found.filter((d) => d.prop === prop)]));
};
/** What the style sheets say of an element, its tones filled in. What it does not say itself comes from its parent. */
function look(el: Element, prop: string, own = false): string {
  declared ??= colourRules();
  const mine = declared.get(prop)?.find((d) => el.matches(d.selector));
  if (!mine) return own || !el.parentElement ? '' : look(el.parentElement, prop);
  return mine.value.replace(/var\((--[\w-]+)(?:, ([^()]+\([^()]*\)))?\)/g, (_, name, other = '') => look(el, name) || other);
}
type Colour = number[];
const colours = (value: string): Colour[] => (value.match(/#[\da-f]{6}|rgba?\([^)]*\)/gi) ?? []).map((c) =>
  (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g)!.map(Number)));
/** The colour of its text, as pale as all that it stands in makes it. */
function faded(el: Element): Colour {
  const [r, g, b, a] = colours(look(el, 'color'))[0];
  let pale = a;
  for (let at: Element | null = el; at; at = at.parentElement) pale *= Number(look(at, 'opacity', true) || 1);
  return [r, g, b, pale];
}
const over = (under: Colour, [r, g, b, a = 1]: Colour): Colour => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)).concat(1);
const light = (c: Colour) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The backgrounds of all that a text stands in. Of the layers of one background the first is on top. */
function groundOf(el: Element): Colour {
  const around: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) around.unshift(look(at, 'background', true));
  return around.flatMap((value) => colours(value).reverse()).reduce(over, [255, 255, 255, 1]);
}
