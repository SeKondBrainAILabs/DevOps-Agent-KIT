/** A click on a story of the Overview: its details beside the graph, its lines in the log and its way in the graph (KC-S2.1.25). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { askedInList } from '../../../shared/harness-questions';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import { atWork, cancelled, changeEnded, done, failed, held, paused, plan, question, run, secondRound, serve, START, unknown, waiting, type Row } from '../fixtures/harness/panelRuns';
import { DAK, framesOf, MINUTE, runOf, WAY, type Event, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const HOUR = 60 * MINUTE;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** Much later, without each second on the way. */
const later = async (ms: number) => {
  jest.setSystemTime(Date.now() + ms);
  await pass(5 * SECOND);
};
/** Open the tab on these runs, the oldest first. */
async function open(...runs: Served[]) {
  const server = serve([...runs].reverse());
  const page = render(<CodingView />);
  await pass(SECOND);
  return { server, ...page };
}
let written = 0;
/** One more event of the run and its first story, now. */
function say(served: Served, type: string, payload: Record<string, unknown> = {}) {
  const [frame] = framesOf(served.entry.run_id, [[Date.now(), `kit.${type}`, type.startsWith('run.') ? null : served.reply.stories[0].story_id, payload]]);
  written += 1;
  served.frames.push({ ...frame, event_id: `${served.entry.run_id}/more-${written}` });
}
const phase = (minutes: number, name: string): Row => [minutes, 'phase.start', { phase: name }];
const left = (minutes: number, name: string, next: string, reason?: string): Row => [minutes, 'phase.end', { phase: name, next_state: next, reason }];
const session = (minutes: number, role: string, more: object = {}): Row =>
  [minutes, 'story.session', { role, model: `kit-${role}`, served_model: `kit-${role}`, step: `x:0:${role}`, seconds: 60, tokens_in: 1000, tokens_out: 100, ...more }];

const card = (id: string) => screen.getByTestId(`flow-card-${id}`);
const row = (id: string) => screen.getByTestId(`list-row-${id}`);
const end = (id: string) => screen.getByTestId(`end-row-${id}`);
const panel = () => screen.queryByTestId('overview-detail');
const inside = (name: string | RegExp) => within(panel()!).getByRole('button', { name });
const tool = (name: string) => screen.getByRole('button', { name, description: /./ });
const press = async (el: HTMLElement) => {
  el.focus();
  fireEvent.click(el);
  await pass(100);
};
const escape = (el: Element = document.activeElement!) => fireEvent.keyDown(el, { key: 'Escape' });
const text = (el: Element | null | undefined) => el?.textContent ?? null;
/** The lines above the way, and the lines of the way: the sign, the visit, its time, and its sessions. */
const lines = () => [...panel()!.querySelectorAll('.ov-told > p:not(.ov-ways), .ov-told > h3')].map(text);
const way = () => [...panel()!.querySelectorAll('li')].map((li) => [...li.children].map(text).join('|'));
const log = () => [...screen.getByTestId('overview-log-lines').querySelectorAll('p')].map((p) => [...p.childNodes].slice(1).map((node) => node.textContent).join(''));
const about = () => screen.getByTestId('overview-log').querySelector('.ov-tabs')!.lastElementChild!.textContent;
const foot = () => text(screen.getByTestId('overview-log-foot'));
const green = () => [...screen.getByTestId('flow-graph').querySelectorAll<SVGElement>('.way')].map((path) => path.dataset.line);
const terminal = () => screen.getByTestId('terminal-log').getAttribute('aria-label');
/** All that is written on the page, also in every attribute. */
const page = () => [document.body.textContent, ...[...document.body.querySelectorAll('*')].flatMap((el) => [...el.attributes].map(({ value }) => value))].join('\n');

const sheet = (...files: string[]) => postcss.parse(files.map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n'));
/** What the style sheet says of this selector, in the query `around` or outside of any. */
function rule(file: string, selector: string, around = ''): Record<string, string> {
  const found: Record<string, string> = {};
  sheet(file).walkRules((one) => {
    const at = one.parent as AtRule;
    if (one.selectors.includes(selector) && (at.type === 'atrule' ? at.params : '') === around) one.walkDecls(({ prop, value }) => { found[prop] = value; });
  });
  return found;
}

const GONE = 'The Overview does not follow it any more. This is how it was last.';

describe('Details of a story on the Overview (KC-S2.1.25)', () => {
  let faults: ReturnType<typeof jest.spyOn>;
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1070);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    faults = jest.spyOn(console, 'error');
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(() => {
    // Such as two parts of the page with the same key.
    const said = faults.mock.calls.map(([first]: unknown[]) => String(first));
    jest.restoreAllMocks();
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
    expect(said).toEqual([]);
  });

  it('says what the story does now and why it came back', async () => {
    await open(...[30, 31, 32, 33, 34].map((hours) => runOf(DAK, [...WAY.slice(0, 4), ['coding', 2 * MINUTE], ...WAY.slice(4)], { ended: START - hours * HOUR })), secondRound('KC-S9.1.1', 3), atWork('KC-S9.1.2', 'QA_FUNC', 4));
    await pass(5 * SECOND);
    expect(panel()).toBeNull();
    await press(card('KC-S9.1.1'));
    // The details stand in the place of what has just finished, above the log.
    expect([...document.querySelector('.ov-side')!.children].map((el) => el.getAttribute('aria-label'))).toEqual(['Details of KC-S9.1.1', 'Live log']);
    expect(text(panel()!.querySelector('h2'))).toBe('KC-S9.1.1');
    expect(lines()).toEqual([
      'Title of KC-S9.1.1', `${DAK} · run from 23 Dec, 14:48`, 'Now', 'Coder, round 2, 3.1 min of ~2 min', 'expected: kit-builder', 'Came back: 2 criteria failed', 'Way so far',
    ]);
    // The time counts by itself, and the story is late as in the list.
    await later(20 * MINUTE);
    expect(lines()[3]).toBe('Coder, round 2, 23 min, late, ~2 min');
    expect(panel()!.querySelector('.ov-where .late')).not.toBeNull();
    // Nothing that is not so: this one did not come back.
    await press(card('KC-S9.1.2'));
    expect(lines().slice(2)).toEqual(['Now', expect.stringMatching(/^QA 24 min/), 'no model here', 'Way so far']);
  });

  it('shows the way so far with the model that served each role', async () => {
    const lens = (name: string, more: object = {}) => session(4, 'reviewer', { model: 'kit-reviewer', served_model: 'gpt-oss-120b', step: `reviewing:1:reviewer:lens=${name}`, ...more });
    await open(run('KC-S9.2.1', [
      [60, 'story.story_started'], phase(59, 'REFINE'), session(56, 'refiner', { model: 'kit-planner', served_model: 'gpt-oss-120b', tokens_in: 9617, tokens_out: 7813 }), left(55, 'REFINE', 'planning'),
      phase(55, 'PLAN'), ...[50, 48].map((at) => session(at, 'planner', { model: 'kit-planner', served_model: undefined, timed_out: true, tokens_in: 0, tokens_out: 0 })), session(46, 'planner', { model: 'kit-planner', served_model: 'kit-planner' }), left(45, 'PLAN', 'coding'),
      phase(45, 'CODE'), session(40, 'coder', { error: 'x' }), session(35, 'coder', { cancelled: true, served_model: '' }), left(30, 'CODE', 'qa_functional'),
      phase(30, 'QA_FUNC'), [20, 'story.qa_functional', { failed: ['AC1'] }], left(20, 'QA_FUNC', 'coding'),
      phase(20, 'CODE'), session(12, 'coder', { tokens_in: 1_400_000 }), left(12, 'CODE', 'qa_functional'), phase(12, 'QA_FUNC'), left(8, 'QA_FUNC', 'reviewing'),
      phase(8, 'REVIEW'), lens('card'), lens('tests'), lens('scope'), lens('card', { model: 'kit-builder-large', served_model: 'qwen35-122b' }),
    ]));
    await press(card('KC-S9.2.1'));
    // A model stands as the record names it: what served it, or else the alias, which is never turned into a model.
    expect(way()).toEqual([
      '✓|Set up, finished|1 min',
      '✓|Refiner, finished|4 min|gpt-oss-120b · 9.6k in, 7.8k out',
      '✓|Planner, finished|10 min|kit-planner, ran out of time ×2|kit-planner · 1.0k in, 100 out',
      '–|Coder, did not finish|15 min|kit-coder, no usable answer · 1.0k in, 100 out|kit-coder, stopped · 1.0k in, 100 out',
      '←|QA, sent it back|10 min',
      '✓|Coder, round 2, finished|8 min|kit-coder · 1.4M in, 100 out',
      '✓|QA, round 2, finished|4 min',
      '•|Review, round 2, now|8 min|gpt-oss-120b ×3 · 3.0k in, 300 out|qwen35-122b · 1.0k in, 100 out',
    ]);
    expect(lines()[1]).toBe(`${DAK} · run from 23 Dec, 14:00 · 1.4M in, 8.6k out`);
    // What did not simply pass is said in a word that can be seen.
    expect([...panel()!.querySelectorAll('.word')].map(text)).toEqual([', did not finish', ', sent it back']);
    expect(['–|Coder', '←|QA'].map((start) => panel()!.querySelectorAll('li')[way().findIndex((line) => line.startsWith(start))].className)).toEqual(['open', 'back']);
  });

  it('narrows the live log to the story', async () => {
    const both = run('KC-S9.3.1', [[9, 'run.run_submitted'], [8, 'story.story_started'], phase(7, 'CODE')], { more: ['KC-S9.3.2'] });
    both.frames.push(...framesOf(both.entry.run_id, [[START - 5 * MINUTE, 'kit.story.commit', 'KC-S9.3.2', { role: 'coder', files: ['b.ts'] }] as Event]).map((frame) => ({ ...frame, event_id: 'other' })));
    await open(atWork('KC-S9.3.1', 'PLAN', 20), both, atWork('KC-S9.3.3', 'QA_FUNC', 3));
    const before = [log(), about(), foot()];
    expect(before[0]).toHaveLength(8);
    expect(before[1]).toBe('all stories');
    // The user has scrolled up, so the lines wait there. For the story it begins anew, at its newest line.
    const box = screen.getByTestId('overview-log-lines');
    Object.defineProperty(box, 'scrollHeight', { value: 2000 });
    fireEvent.scroll(box, { target: { scrollTop: 100 } });
    // Two runs have this story: the log follows the one that was clicked, and leaves out the other story of its run.
    const [second, first] = [...document.querySelectorAll<HTMLElement>('[data-testid="flow-card-KC-S9.3.1"]')].sort((a, b) => (a.dataset.row! < b.dataset.row! ? -1 : 1));
    await press(second);
    expect([first, second].map((el) => el.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(document.querySelectorAll('.ov-rows [aria-pressed="true"]')).toHaveLength(1);
    expect(log()).toEqual(['KC-S9.3.1 starts', 'KC-S9.3.1 moves to Coder']);
    expect([about(), screen.getByTestId('overview-log-lines').getAttribute('aria-label')]).toEqual(['only KC-S9.3.1 from 14:51', 'Lines of KC-S9.3.1 from 14:51']);
    expect(foot()).toMatch(/^KC-S9\.3\.1 from 14:51 no new line for 7 min\./);
    await press(first);
    expect([log(), about()]).toEqual([['KC-S9.3.1 starts', 'KC-S9.3.1 moves to Planner'], 'only KC-S9.3.1 from 14:39']);
    expect(foot()).toMatch(/^KC-S9\.3\.1 from 14:39 no new line for 20 min\./);
    // Without a selection it has all lines again.
    await press(inside('Close'));
    expect([log(), about(), foot()]).toEqual(before);
    // What the run itself says breaks the silence of its story too, as it does in the log of all.
    say(both, 'run.run_resumed');
    await pass(5 * SECOND);
    await press(second);
    expect([log().length, foot()]).toEqual([2, expect.stringMatching(/^KC-S9\.3\.1 from 14:51 no new line for \d+ s\./)]);
  });

  it('opens from a row as from a card', async () => {
    await open(done('KC-S9.4.1', 60), atWork('KC-S9.4.2', 'CODE', 3), atWork('KC-S9.4.3', 'PLAN', 5));
    await press(card('KC-S9.4.2'));
    const [details, one] = [panel()!.innerHTML, log()];
    const pressed = () => [...document.querySelectorAll<HTMLElement>('.ov-main [aria-pressed="true"]')].map((el) => el.dataset.testid);
    expect(pressed()).toEqual(['flow-card-KC-S9.4.2', 'list-row-KC-S9.4.2']);
    expect(card('KC-S9.4.3')).toHaveAttribute('aria-pressed', 'false');
    await press(inside('Close'));
    expect([pressed(), panel()]).toEqual([[], null]);
    await press(row('KC-S9.4.2'));
    expect([panel()!.innerHTML, log(), pressed().length]).toEqual([details, one, 2]);
    // Another story takes its place, from its first line on. A row of what has just finished opens it too, also when its card is gone.
    panel()!.querySelector('.ov-told')!.scrollTop = 40;
    await press(row('KC-S9.4.3'));
    expect(panel()!.querySelector('.ov-told')!.scrollTop).toBe(0);
    expect(panel()).toHaveAccessibleName('Details of KC-S9.4.3');
    escape();
    await press(end('KC-S9.4.1'));
    expect(screen.queryByTestId('flow-card-KC-S9.4.1')).toBeNull();
    expect(lines().slice(2, 5)).toEqual(['How it ended', 'This story is finished: its pull request was opened.', '23 Dec, 14:00']);
    expect(foot()).toBe('KC-S9.4.1 is not at work.');
  });

  it('is undone by a second click, by Close and by Escape', async () => {
    await open(done('KC-S9.5.3', 60), atWork('KC-S9.5.1', 'CODE', 3), atWork('KC-S9.5.2', 'PLAN', 5));
    const all = log();
    for (const from of [() => card('KC-S9.5.1'), () => row('KC-S9.5.1'), () => end('KC-S9.5.3')]) {
      for (const undo of [() => press(inside('Close')), async () => { escape(); }, async () => { escape(inside('Follow the output')); }]) {
        await press(from());
        expect(panel()).toHaveFocus();
        await undo();
        expect([panel(), log(), screen.getByTestId('just-finished').isConnected]).toEqual([null, all, true]);
        expect(from()).toHaveFocus();
      }
    }
    for (const from of [() => card('KC-S9.5.1'), () => row('KC-S9.5.1')]) {
      await press(from());
      await press(from());
      expect([panel(), log()]).toEqual([null, all]);
      expect(from()).toHaveFocus();
    }
    // Any other key does nothing, and an Escape that undoes nothing is heard by others.
    await press(card('KC-S9.5.1'));
    fireEvent.keyDown(panel()!, { key: 'a' });
    expect(panel()).not.toBeNull();
    const heard = jest.fn();
    window.addEventListener('keydown', heard);
    escape();
    expect(heard).toHaveBeenCalledTimes(0);
    escape();
    window.removeEventListener('keydown', heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('leads to the story view and comes back to the same story', async () => {
    const { server } = await open(held('KC-S9.6.3', 2), atWork('KC-S9.6.1', 'CODE', 3), atWork('KC-S9.6.2', 'PLAN', 5));
    await press(row('KC-S9.6.1'));
    await press(inside('Open the story view'));
    expect(screen.getByTestId('story-run-view')).toHaveTextContent(`KC-S9.6.1 · run ${server.runs[1].entry.run_id}`);
    expect(panel()).toBeNull();
    await press(screen.getByRole('button', { name: '← Overview' }));
    expect(panel()).toHaveAccessibleName('Details of KC-S9.6.1');
    expect([about(), inside('Open the story view') === document.activeElement]).toEqual(['only KC-S9.6.1', true]);
    // Close gives the focus back to the row, also after that.
    await press(inside('Close'));
    expect(row('KC-S9.6.1')).toHaveFocus();
    // The switch closes the story view too, and the story stays.
    await press(card('KC-S9.6.2'));
    await press(inside('Open the story view'));
    await press(screen.getByRole('button', { name: 'Overview' }));
    expect(panel()).toHaveAccessibleName('Details of KC-S9.6.2');
    // The story of a held run has no page to decide on.
    await press(card('KC-S9.6.3'));
    expect(lines().slice(2)).toEqual(['Now', 'Approve the run, waits 2 min', 'Way so far', 'It has not started.']);
    await press(inside('Decide on the board'));
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
  });

  it('follows the output in the terminal', async () => {
    const { server } = await open(atWork('KC-S9.7.1', 'CODE', 3), atWork('KC-S9.7.2', 'PLAN', 5), done('KC-S9.7.3', 1));
    await press(card('KC-S9.7.1'));
    await press(inside('Follow the output'));
    expect([terminal(), panel()!.getAttribute('aria-label')]).toEqual(['Journal of KC-S9.7.1, Coder', 'Details of KC-S9.7.1']);
    expect(inside('Follow the output')).toHaveFocus();
    // While it is open both show the same story, whether a card or a button of the terminal is pressed.
    await press(card('KC-S9.7.2'));
    expect(terminal()).toBe('Journal of KC-S9.7.2, Planner');
    const button = (name: RegExp) => within(screen.getByTestId('terminal')).getByRole('button', { name });
    await press(button(/^KC-S9\.7\.1/));
    expect([terminal(), panel()!.getAttribute('aria-label'), about()]).toEqual(['Journal of KC-S9.7.1, Coder', 'Details of KC-S9.7.1', 'only KC-S9.7.1']);
    expect(button(/^KC-S9\.7\.1/)).toHaveFocus();
    // Closed details do not come back with a button of the terminal, and the terminal keeps its story. The focus goes to the story that they showed.
    await press(inside('Close'));
    expect(card('KC-S9.7.1')).toHaveFocus();
    await press(button(/^KC-S9\.7\.2/));
    expect([terminal(), panel()]).toEqual(['Journal of KC-S9.7.2, Planner', null]);
    // The terminal takes another story when its own one is gone. The details stay with theirs.
    await press(card('KC-S9.7.1'));
    const all = server.runs;
    server.runs = all.filter(({ reply }) => reply.stories[0].story_id !== 'KC-S9.7.1');
    await pass(6 * SECOND);
    expect([terminal(), panel()!.getAttribute('aria-label')]).toEqual(['Journal of KC-S9.7.2, Planner', 'Details of KC-S9.7.1']);
    // When it is there again the button leads back to it, and it never closes the terminal.
    server.runs = all;
    await pass(12 * SECOND);
    for (let i = 0; i < 2; i += 1) {
      await press(inside('Follow the output'));
      expect(terminal()).toBe('Journal of KC-S9.7.1, Coder');
    }
  });

  it('draws the way of the story green', async () => {
    const revised = done('KC-S9.8.3', 60, [2, 'story.revise_requested', { number: 1 }], phase(2, 'CODE'));
    const { server } = await open(revised, atWork('KC-S9.8.1', 'REFINE', 9, left(5, 'REFINE', 'planning'), phase(5, 'PLAN'), left(4, 'PLAN', 'test_writing'), phase(4, 'TEST_WRITE')), secondRound('KC-S9.8.2', 3));
    // Three are at work, so none is meant.
    expect(green()).toEqual([]);
    await press(card('KC-S9.8.1'));
    const mine = ['queue-setup', 'setup-refiner', 'refiner-planner', 'planner-gate', 'gate-tests'];
    expect(green()).toEqual(mine);
    // A way back is not green. Where work comes in the line keeps its own tone.
    await press(card('KC-S9.8.2'));
    expect(green()).toEqual(['queue-setup', 'coder-qa']);
    await press(card('KC-S9.8.1'));
    expect(screen.getByTestId('flow-graph').querySelector('[data-line="gate-tests"]')).toHaveClass('way', 'work');
    await press(card('KC-S9.8.3'));
    expect(green()).toEqual(['queue-setup', 'review-pr']);
    const order: string[] = [];
    sheet('overview').walkRules(({ selector }) => { order.push(selector); });
    expect(order.indexOf('.ov-lines .way')).toBeLessThan(order.findIndex((one) => one.startsWith('.ov-lines .work')));
    expect(rule('overview', '.ov-lines .way').stroke).toBe('var(--c-success)');
    await press(inside('Close'));
    expect(green()).toEqual([]);
    // Without a selection it is the way of the only story at work.
    server.runs = [server.runs[1], done('KC-S9.8.4', 1), waiting('KC-S9.8.5', 2), done('KC-S9.8.6', 60)];
    await pass(6 * SECOND);
    expect(green()).toEqual(mine);
    // Also that of a story whose card is gone.
    for (const from of [() => card('KC-S9.8.4'), () => end('KC-S9.8.6')]) {
      await press(from());
      expect(green()).toEqual(['queue-setup', 'review-pr']);
      await press(inside('Close'));
    }
  });

  it('shares its place with the drawers by one rule', async () => {
    const { server } = await open(atWork('KC-S9.9.1', 'REFINE', 9, [5, 'story.kemory_recalled', { ids: ['a'], query: 'x' }]), atWork('KC-S9.9.2', 'PLAN', 5));
    const drawer = () => [screen.queryByTestId('feature-bus') ?? screen.queryByTestId('kemory')].map((el) => el?.getAttribute('aria-label') ?? null)[0];
    const state = () => [drawer(), panel()?.getAttribute('aria-label') ?? null];
    await press(card('KC-S9.9.1'));
    // A drawer lies over the details. Closed, it gives them back.
    for (const close of [() => press(within(screen.getByTestId('feature-bus')).getByRole('button', { name: 'Close' })), async () => { escape(); }, () => press(tool('FeatureBus'))]) {
      await press(tool('FeatureBus'));
      expect([state(), screen.getByTestId('feature-bus') === document.activeElement]).toEqual([['FeatureBus', 'Details of KC-S9.9.1'], true]);
      await close();
      expect([state(), tool('FeatureBus') === document.activeElement]).toEqual([[null, 'Details of KC-S9.9.1'], true]);
    }
    // The choice of a story in a drawer is its own.
    await press(tool('FeatureBus'));
    fireEvent.change(screen.getByTestId('bus-story'), { target: { value: '1' } });
    await pass(100);
    expect([state(), about()]).toEqual([['FeatureBus', 'Details of KC-S9.9.1'], 'only KC-S9.9.1']);
    // A click on a story asks for its details, so the drawer goes, also when it lies over just these.
    await press(card('KC-S9.9.1'));
    expect([state(), panel() === document.activeElement]).toEqual([[null, 'Details of KC-S9.9.1'], true]);
    await press(tool('Kemory'));
    await press(row('KC-S9.9.2'));
    expect([state(), panel() === document.activeElement]).toEqual([[null, 'Details of KC-S9.9.2'], true]);
    // While the harness is away a filter of the drawer changes no word of it, also after midnight.
    await press(tool('Kemory'));
    server.down = true;
    await pass(20 * SECOND);
    await later(10 * HOUR);
    const kemory = () => [text(screen.getByTestId('bus-count')), text(screen.getByTestId('bus-events'))];
    const before = kemory();
    expect(before[0]).toMatch(/1 lookup, .* on 23 Dec until 15:00/);
    for (const name of ['Looked up', 'All']) {
      await press(within(screen.getByTestId('kemory')).getByRole('button', { name }));
      expect(kemory()).toEqual(before);
    }
  });

  it('stays with a story that ends, fails, is cancelled or gets a change', async () => {
    const going = ['done', 'failed', 'cancelled'].map((how, i) => atWork(`KC-S9.10.${i + 1}`, 'CODE', 3 + i, [2, 'story.commit', { role: how }]));
    const never = waiting('KC-S9.10.4', 9);
    const { server } = await open(...going, never);
    const ends: [string, string[]][] = [
      ['pr_open', ['How it ended', 'This story is finished: its pull request was opened.']], ['failed', ['How it ended', 'This story failed: no tests.']], ['cancelled', ['How it ended', 'This story was cancelled.']],
    ];
    for (const [i, [next, said]] of ends.entries()) {
      const mine = going[i];
      await press(row(`KC-S9.10.${i + 1}`));
      const word = next === 'pr_open' ? 'done' : next;
      say(mine, 'phase.end', { phase: 'CODE', next_state: next, reason: next === 'failed' ? 'no tests' : undefined });
      if (next === 'pr_open') say(mine, 'story.pr_opened', { url: 'https://git.example/pull/1' });
      say(mine, 'run.terminal', { status: word });
      mine.entry.status = mine.reply.status = word as never;
      mine.reply.stories[0].state = word;
      mine.entry.stories = { [word]: 1 };
      await pass(12 * SECOND);
      expect([panel()!.getAttribute('aria-label'), ...lines().slice(2, 4)]).toEqual([`Details of KC-S9.10.${i + 1}`, ...said]);
      expect(foot()).toBe(`KC-S9.10.${i + 1} is not at work.`);
      // Close leads to where the story stands now.
      await press(inside('Close'));
      expect(document.activeElement).toHaveAttribute('data-row', `end ${mine.entry.run_id}/KC-S9.10.${i + 1}`);
    }
    // One that never began has no result, and is over all the same.
    await press(row('KC-S9.10.4'));
    say(never, 'run.run_cancelled');
    never.entry.status = never.reply.status = never.reply.stories[0].state = 'cancelled';
    never.entry.stories = { cancelled: 1 };
    await pass(12 * SECOND);
    expect(lines().slice(2, 4)).toEqual(['How it ended', 'This story was cancelled.']);
    expect(lines().slice(-2)).toEqual(['Way so far', 'It did not start.']);
    await press(inside('Close'));
    // The pull request of the first one gets a change.
    await press(end('KC-S9.10.1'));
    going[0].entry.stories = { coding: 1 };
    Object.assign(going[0].reply.stories[0], { state: 'coding', reason: 'revise 1 running' });
    say(going[0], 'story.revise_requested', { number: 1 });
    say(going[0], 'story.revise_started', { number: 1 });
    say(going[0], 'phase.start', { phase: 'CODE' });
    await later(MINUTE);
    await pass(5 * SECOND);
    expect(lines().slice(2, 4)).toEqual(['Now', expect.stringMatching(/^Coder, round 1 of the change, \d/)]);
    expect(way().pop()).toMatch(/^•\|Coder, round 1 of the change, now\|/);
    // A new run of the second one is another attempt: the details stay with theirs.
    await press(inside('Close'));
    await press(end('KC-S9.10.2'));
    server.runs.unshift(atWork('KC-S9.10.2', 'PLAN', 0));
    await pass(10 * SECOND);
    expect(lines()[3]).toBe('This story failed: no tests.');
    expect(about()).toMatch(/^only KC-S9\.10\.2 from 14:5\d$/);
    expect(foot()).toBe('KC-S9.10.2 is not at work.');
  });

  it('keeps the last state when the run leaves the list', async () => {
    const other = atWork('KC-S9.11.2', 'REFINE', 5);
    const { server } = await open(question('KC-S9.11.3', 7), atWork('KC-S9.11.1', 'CODE', 3), other);
    await press(card('KC-S9.11.1'));
    const before = [way().slice(0, 1), log(), green()];
    const all = server.runs;
    server.runs = [all[0], all[2]];
    await pass(10 * SECOND);
    expect(screen.queryByTestId('flow-card-KC-S9.11.1')).toBeNull();
    const now = () => [lines().slice(2), way(), log()];
    const kept = now();
    expect(kept[0]).toEqual([GONE, 'When last seen', expect.stringMatching(/^Coder 3/), 'expected: kit-builder', 'Way so far']);
    expect([way().slice(0, 1), log(), green(), foot()]).toEqual([...before, 'The Overview does not follow it any more.']);
    // The terminal would take another story, so its button is off like that for the page.
    const off = async () => {
      for (const name of ['Open the story view', 'Follow the output']) {
        expect(inside(name)).toHaveAttribute('aria-disabled', 'true');
        await press(inside(name));
        expect([screen.queryByTestId('story-run-view'), screen.queryByTestId('terminal')]).toEqual([null, null]);
      }
    };
    await off();
    // Nothing counts any more, also when the harness goes away later, and Close works as ever.
    await later(HOUR);
    expect(now()).toEqual(kept);
    server.down = true;
    await pass(30 * SECOND);
    expect(now()).toEqual(kept);
    await press(inside('Close'));
    expect([panel(), document.querySelector('.ov-main') === document.activeElement]).toEqual([null, true]);
    server.down = false;
    await pass(20 * SECOND);
    // A line of the log that time would change stays as well.
    say(other, 'phase.end', { phase: 'REFINE', next_state: 'blocked', reason: 'refiner is blocked' });
    await pass(3 * SECOND);
    await press(row('KC-S9.11.2'));
    server.runs = [all[2]];
    await pass(6 * SECOND);
    const last = now();
    expect(last[0][0]).toBe(GONE);
    await later(HOUR);
    expect(now()).toEqual(last);
    // A question is left out as soon as a new run has its story, though its own run is still in the list. The buttons do not lead to the new one.
    await press(row('KC-S9.11.3'));
    server.runs = [atWork('KC-S9.11.3', 'REFINE', 0), all[2]];
    await pass(10 * SECOND);
    expect(lines().slice(2, 5)).toEqual([GONE, 'When last seen', expect.stringMatching(/^Answer a question, waited 2 h/)]);
    await off();
    await press(inside('Close'));
    // An open question goes on when its run is not followed any more and only the list names it: what was read of it stays, and it waits on.
    const asks = question('KC-S9.11.4', 7);
    const twin = JSON.parse(JSON.stringify(asks).replace(/KC-S9\.11\.4/g, 'KC-S9.11.5')) as Served;
    asks.reply.stories.push(...twin.reply.stories);
    asks.frames.unshift(...twin.frames.slice(0, -1).map((frame) => ({ ...frame, event_id: `b${frame.event_id}` })));
    let since = START - 7 * MINUTE;
    const ask = (...ids: string[]) => { asks.entry.blocked = ids.map((id) => ({ id, since: new Date(since).toISOString(), later_run: null })) as never; };
    ask('KC-S9.11.4', 'KC-S9.11.5');
    server.runs = [asks];
    await pass(10 * SECOND);
    await press(row('KC-S9.11.4'));
    const whole = () => [...lines(), ...way(), ...log(), about()];
    const read = whole();
    const waits = read.findIndex((line) => /^Answer a question, waits 2 h/.test(line!));
    expect(read).toHaveLength(11);
    expect(read[1]).toMatch(/run from 23 Dec, 14:51$/);
    server.runs = [...Array.from({ length: 12 }, (_, i) => done(`KC-S9.11.${i + 20}`, 1)), asks];
    await later(HOUR);
    await pass(20 * SECOND);
    read[waits] = expect.stringMatching(/^Answer a question, waits 3 h/) as never;
    expect(whole()).toEqual(read);
    expect(card('KC-S9.11.4')).toHaveAttribute('aria-pressed', 'true');
    await press(inside('Follow the output'));
    expect(screen.getByTestId('terminal-log')).toHaveTextContent('the Coder is blocked');
    await press(tool('Terminal'));
    // What was read is not the question when the list names a later one, as after an answer that was missed here.
    since = Date.now();
    ask('KC-S9.11.4', 'KC-S9.11.5');
    await pass(10 * SECOND);
    expect(screen.getByTestId('needs-you')).not.toHaveTextContent('Which way?');
    since = START - 7 * MINUTE;
    ask('KC-S9.11.4', 'KC-S9.11.5');
    await pass(10 * SECOND);
    // With the answer it goes from the list, the other question of the run stays, and so do the details.
    ask('KC-S9.11.5');
    await pass(10 * SECOND);
    expect([screen.queryByTestId('list-row-KC-S9.11.4'), text(row('KC-S9.11.5'))]).toEqual([null, expect.stringContaining('Title of')]);
    expect(lines().slice(2, 5)).toEqual([GONE, 'When last seen', expect.stringMatching(/^Answer a question, waited 3 h/)]);
  });

  it('has a word for every state', async () => {
    const { server } = await open(
      waiting('KC-S9.12.1', 12, 'no free place'), waiting('KC-S9.12.2', 9), paused('KC-S9.12.3', 8), plan('KC-S9.12.4', 4), question('KC-S9.12.5', 7), unknown('KC-S9.12.6', 6),
      failed('KC-S9.12.7', 5, 'x'.repeat(400)), changeEnded('KC-S9.12.8', 3, 'revise_failed', { error: 'no tests' }),
    );
    const said: Record<string, [string | null, string[]]> = {};
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `KC-S9.12.${n}`)) {
      const ended = id > 'KC-S9.12.6';
      if (ended) await press(inside('Close'));
      await press(ended ? end(id) : row(id));
      said[id] = [lines()[3], way().slice(-1)];
      expect(within(panel()!).getAllByRole('button').map(text)).toEqual(['Close', 'Open the story view', 'Follow the output']);
      if (id < 'KC-S9.12.3') expect(lines().pop()).toBe('It has not started.');
    }
    expect(said).toEqual({
      'KC-S9.12.1': ['Waits 12 min: no free place', []],
      'KC-S9.12.2': ['Waits 9 min: not started', []],
      'KC-S9.12.3': ['Coder 8 min, paused', ['•|Coder, still there|8 min']],
      'KC-S9.12.4': ['Approve the plan, waits 4 min', ['!|Plan gate, waits for you|4 min']],
      'KC-S9.12.5': ['Answer a question, waits 7 min', ['!|Coder, waits for you|1 min']],
      'KC-S9.12.6': ['Unknown state: dreaming, 6 min', ['•|dreaming, still there|6 min']],
      'KC-S9.12.7': [`This story failed: ${'x'.repeat(299)}….`, ['✗|Coder, failed|4 min']],
      'KC-S9.12.8': ['The change to its pull request failed: no tests.', ['✓|Pull request, finished|1 min']],
    });
    // When no event of its run is read, as of an old question that only the list names, nothing is said of a start.
    // An earlier run in which it failed is still followed, as another story of it is done.
    const before = done('KC-S9.12.13', 800);
    before.entry.stories = { done: 1, failed: 1 };
    before.reply.stories.push({ ...before.reply.stories[0], story_id: 'KC-S9.12.9', state: 'failed' });
    before.frames.push(...framesOf(before.entry.run_id, [[START - 803 * MINUTE, 'kit.phase.end', 'KC-S9.12.9', { phase: 'CODE', next_state: 'failed' }]] as Event[]).map((frame) => ({ ...frame, event_id: 'y' })));
    const old = question('KC-S9.12.9', 700);
    old.entry.blocked = [{ id: 'KC-S9.12.9', since: new Date(START - 90 * MINUTE).toISOString(), later_run: null }] as never;
    const unread = [atWork('KC-S9.12.10', 'CODE', 3), done('KC-S9.12.11', 1), cancelled('KC-S9.12.12', 2)];
    Object.assign(unread[2].entry, { status: 'done' });
    Object.assign(unread[2].reply, { status: 'done' });
    unread[2].reply.stories[0].reason = 'cancelled by the operator';
    const { events } = window.api.harness;
    window.api.harness.events = async (id, cursor) => (unread.some(({ entry }) => entry.run_id === id) ? { success: false, error: { code: 'X', message: 'x' } } : events(id, cursor));
    server.runs = [...unread, ...Array.from({ length: 10 }, (_, i) => failed(`KC-S9.12.${i + 20}`, 5)), old, before];
    await pass(20 * SECOND);
    for (const [el, now] of [[() => row('KC-S9.12.9'), 'Answer a question'], [() => row('KC-S9.12.10'), 'Coder'],
      [() => end('KC-S9.12.11'), 'This story is finished.'], [() => end('KC-S9.12.12'), 'This story was cancelled: cancelled by the operator.']] as const) {
      if (panel()) await press(inside('Close'));
      await press(el());
      expect([lines()[1], lines()[3], lines().pop(), way()]).toEqual([expect.not.stringContaining('run from'), now, 'Its journal is not read here.', []]);
      expect([text(screen.getByTestId('overview-log-lines')), about()]).toEqual(['No line of it is here.', expect.stringMatching(/^only [\w.-]+$/)]);
      if (now === 'Coder') expect(foot()).toBe('No line of KC-S9.12.10 is here.');
    }
    // What the list names counts, and a run without its events says no more than the list.
    const named = (ids: string[], frames = old.frames) => askedInList({ ...old.entry, blocked: ids.map((id) => ({ id, since: 'later', later_run: null })) } as HarnessRunSummary, Date.now(), { run: old.reply, frames, readAt: 0 })
      .map(({ run: { created_at, stories } }) => [created_at === 'later' ? 'list' : 'run', ...stories.map(({ story_id }) => story_id)]);
    expect([named([]), named(['KC-S9.12.9']), named(['KC-S9.12.9'], []), named(['KC-S9.12.9', 'x'])]).toEqual([[], [['run', 'KC-S9.12.9']], [['list', 'KC-S9.12.9']], [['list', 'KC-S9.12.9'], ['list', 'x']]]);
  });

  it('does not jump while events come in', async () => {
    const long = run('KC-S9.13.1', [[200, 'story.story_started'], ...Array.from({ length: 36 }, (_, i): Row[] => [
      phase(190 - 5 * i, 'CODE'), left(188 - 5 * i, 'CODE', 'qa_functional'), phase(188 - 5 * i, 'QA_FUNC'), ...(i < 35 ? [left(185 - 5 * i, 'QA_FUNC', 'coding')] : []),
    ]).flat()]);
    await open(long);
    await press(card('KC-S9.13.1'));
    const told = () => panel()!.querySelector<HTMLElement>('.ov-told')!;
    // All 73 stays are there, the oldest first, so a new one comes at the end.
    expect(way()).toHaveLength(73);
    const [frame, stays, above] = [panel(), [...told().querySelectorAll('li')], lines()];
    told().scrollTop = 40;
    say(long, 'story.commit', { role: 'coder', files: ['a.ts'] });
    await pass(3 * SECOND);
    expect(lines()).toEqual(above);
    say(long, 'phase.end', { phase: 'QA_FUNC', next_state: 'coding' });
    say(long, 'phase.start', { phase: 'CODE' });
    await pass(6 * SECOND);
    expect(way()).toHaveLength(74);
    expect([panel() === frame, told().scrollTop]).toEqual([true, 40]);
    expect([...told().querySelectorAll('li')].slice(0, 73).every((li, i) => li === stays[i])).toBe(true);
    // Its height comes from the window and not from what is in it.
    expect(rule('panels', '.ov-side .ov-detail')).toEqual({ flex: '4 0 240px' });
    expect(rule('panels', '.ov-told')).toMatchObject({ flex: '1 1 0', 'min-height': '0', overflow: 'auto', 'overflow-wrap': 'anywhere' });
    // When it moves on, a line above the way can come or go: then the browser keeps the place.
    expect(rule('panels', '.ov-told')).not.toHaveProperty('overflow-anchor');
  });

  it('speaks of the past while the harness is away', async () => {
    const { server } = await open(done('KC-S9.14.4', 60), waiting('KC-S9.14.3', 9, 'no free place'), atWork('KC-S9.14.1', 'QA_FUNC', 3), atWork('KC-S9.14.2', 'PLAN', 5));
    await press(card('KC-S9.14.1'));
    server.down = true;
    await pass(20 * SECOND);
    expect(lines().slice(2)).toEqual(['When last seen', 'QA 3 min', 'no model there', 'Way so far']);
    expect(way()).toEqual(['✓|Set up, finished|1 min', '•|QA, there when last seen|3 min']);
    const before = panel()!.innerHTML;
    await later(10 * HOUR);
    expect(panel()!.innerHTML).toBe(before);
    expect(foot()).toBe('No new line can come in while the harness does not answer.');
    // The page of the story needs the harness, the details and the terminal do not.
    await press(inside('Open the story view'));
    expect(screen.queryByTestId('story-run-view')).toBeNull();
    // Nor does that press take the focus from what is opened next.
    await press(tool('FeatureBus'));
    expect(screen.getByTestId('feature-bus')).toHaveFocus();
    escape();
    expect(tool('FeatureBus')).toHaveFocus();
    await press(inside('Close'));
    await press(end('KC-S9.14.4'));
    expect(lines().slice(2, 4)).toEqual(['How it ended', 'This story is finished: its pull request was opened.']);
    await press(row('KC-S9.14.2'));
    expect(lines().slice(2, 4)).toEqual(['When last seen', 'Planner 5 min']);
    await press(card('KC-S9.14.3'));
    expect(lines().slice(2)).toEqual(['When last seen', 'Waited 9 min', 'Way so far', 'It had not started.']);
    expect(inside('Follow the output')).not.toHaveAttribute('aria-disabled');
    await press(inside('Follow the output'));
    expect(terminal()).toBe('Journal of KC-S9.14.3');
    server.down = false;
    await pass(20 * SECOND);
    expect(lines()[2]).toBe('Now');
    expect(inside('Open the story view')).not.toHaveAttribute('aria-disabled');
  });

  it('survives events in a broken shape', async () => {
    const odd = [null, 7, '', [], {}, { a: 1 }, [null], 'null', -5e6, '1e999'];
    const keys = ['role', 'model', 'served_model', 'step', 'tokens_in', 'tokens_out', 'seconds', 'coder_attempt'];
    const broken = run('KC-S9.15.1', [
      [90, 'story.story_started'], phase(80, 'CODE'),
      ...odd.flatMap((value): Row[] => [...keys.map((key) => session(70, 'coder', { [key]: value })), [70, 'story.session', value as never], [70, 'story.unheard_of', value as never]]),
      left(60, 'CODE', { a: 1 } as never, { b: 2 } as never), left(50, 'CODE', 'qa_functional'), phase(50, 'QA_FUNC'), [40, 'story.qa_functional', { failed: 'AC1' }], left(40, 'QA_FUNC', 'coding', [] as never),
      phase(95, 'CODE'), [30, 'story.revise_requested', { number: { a: 1 } }], phase(20, 'CODE'),
    ]);
    Object.assign(broken.reply.stories[0], { title: { a: 1 }, repo: ['x'] });
    await open(broken);
    await press(document.querySelector<HTMLElement>('[data-row$="KC-S9.15.1"]')!);
    expect(way().length).toBeGreaterThan(4);
    // What is no count adds nothing, and takes nothing from the others on its line.
    expect(panel()!.querySelector('small')).toHaveTextContent(/^kit-coder ×\d+ · 6\d\.\dk in, 6\.\dk out$/);
    expect(panel()).toHaveTextContent('model not known');
    expect(panel()).toHaveTextContent('Unknown state');
    expect(panel()!.outerHTML).not.toMatch(/undefined|NaN|Infinity|\[object|\bnull\b|-\d+ (?:s|min)/);
    expect(way().filter((line) => /\|(?:,|\s|×)/.test(line))).toEqual([]);
    const before = way();
    // Such a reason in the reply makes the whole run one that nobody can read: the details keep what was there.
    Object.assign(broken.reply.stories[0], { reason: { a: 1 } });
    await pass(12 * SECOND);
    expect(document.querySelectorAll('[data-row$="KC-S9.15.1"]')).toHaveLength(2);
    expect(panel()).toHaveTextContent(GONE);
    expect(way().slice(0, -1)).toEqual(before.slice(0, -1));
  });

  it('shows no secret, no path and no address', async () => {
    const [key, path] = [`ghp_${'a1B2'.repeat(10)}`, ['', 'Users', 'someone', 'code', 'app'].join('/')];
    const words = `${key} ${path} http://10.9.8.7:4000/x me@example.com`;
    const leaky = secondRound('KC-S9.16.1', 3);
    leaky.frames.push(...framesOf(leaky.entry.run_id, [[START - MINUTE, 'kit.story.session', 'KC-S9.16.1', { role: 'coder', model: words, served_model: words, error: words, tokens_in: 1 }],
      [START - MINUTE, 'kit.phase.end', 'KC-S9.16.1', { phase: 'CODE', next_state: words, reason: words }]] as Event[]).map((frame, i) => ({ ...frame, event_id: `x${i}` })));
    Object.assign(leaky.reply.stories[0], { title: words, repo: words });
    await open(leaky, failed('KC-S9.16.2', 2, words));
    for (const el of [() => row('KC-S9.16.1'), () => end('KC-S9.16.2')]) {
      await press(el());
      expect(panel()).toHaveTextContent('[address]');
      expect(page()).not.toMatch(/ghp_|someone|10\.9\.8\.7|example\.com/);
      await press(inside('Close'));
    }
  });

  it('meets a card that moves, and leaves the button for more to the board', async () => {
    const moves = atWork('KC-S9.17.1', 'CODE', 3);
    await open(moves, ...Array.from({ length: 12 }, (_, i) => atWork(`KC-S9.17.${i + 10}`, 'PLAN', 2 + i)));
    const mine = card('KC-S9.17.1');
    say(moves, 'phase.end', { phase: 'CODE', next_state: 'qa_functional' });
    say(moves, 'phase.start', { phase: 'QA_FUNC' });
    mine.focus();
    await pass(3 * SECOND);
    expect(card('KC-S9.17.1')).toHaveAccessibleName('KC-S9.17.1, QA');
    fireEvent.click(mine); // the button that was there before the move
    await pass(100);
    expect(lines()[3]).toMatch(/^QA \d s/);
    escape();
    expect(card('KC-S9.17.1')).toHaveFocus();
    await press(screen.getByRole('button', { name: /more at Planner, on the board/ }));
    expect(screen.getByTestId('coding-board')).toBeInTheDocument();
  });

  it('has its room in narrow and low windows', () => {
    const narrow = '(max-width: 980px)';
    // Beside the graph it shares the column with the log, which scrolls when both do not fit. Under the list it has a height of its own.
    expect(rule('panels', '.ov-side')).toMatchObject({ overflow: 'auto', width: '300px' });
    expect(rule('panels', '.ov-side .ov-detail', narrow)).toEqual({ flex: 'none', height: '380px' });
    expect(rule('panels', '.ov-side .ov-log', narrow)).toEqual({ flex: 'none', height: '380px' });
    // The words for a screen reader scroll with a long way, and do not make the page higher.
    expect(rule('panels', '.ov-told')).toMatchObject({ position: 'relative', overflow: 'auto' });
    expect(rule('panels', '.ov-ways')).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap' });
    expect(rule('panels', '.ov-told li')).toMatchObject({ display: 'grid', 'grid-template-columns': '12px minmax(0, 1fr) auto' });
    // A drawer hides the details only where it lies over them.
    expect(rule('panels', '.beside .ov-side', '(min-width: 981px)')).toEqual({ visibility: 'hidden' });
  });

  it('reads well in the light and in the dark theme', async () => {
    const { server } = await open(failed('KC-S9.18.3', 9, 'no tests'), plan('KC-S9.18.2', 4), run('KC-S9.18.1', [
      [30, 'story.story_started'], phase(29, 'CODE'), session(25, 'coder', { timed_out: true }), left(20, 'CODE', 'qa_functional'), phase(20, 'QA_FUNC'),
      [10, 'story.qa_functional', { failed: ['AC1'] }], left(10, 'QA_FUNC', 'coding'), phase(10, 'CODE'),
    ]));
    const read = () => [false, true].flatMap((dark) => {
      document.documentElement.classList.toggle('dark', dark);
      const parts = [panel()!, ...document.querySelectorAll('.ov-main [aria-pressed="true"]')].flatMap((el) => [el, ...el.querySelectorAll('*')]);
      const texts = parts.filter((el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()));
      expect(texts.length).toBeGreaterThan(18);
      return texts.filter((el) => !(contrast(el) >= 4.5)).map((el) => [dark ? 'dark' : 'light', el.className, el.textContent]);
    });
    for (const id of ['KC-S9.18.1', 'KC-S9.18.2', 'KC-S9.18.3']) {
      await press(card(id));
      expect(read()).toEqual([]);
    }
    server.down = true;
    await pass(20 * SECOND);
    expect(read()).toEqual([]);
    // The chosen card and row are marked by more than a tone.
    expect(rule('overview', ".ov-card[aria-pressed='true']")).toEqual({ 'box-shadow': '0 0 0 2px var(--ov-text)' });
    expect(rule('panels', ".ov-rows button[aria-pressed='true']")).toEqual({ background: 'var(--ov-blue-fill)', 'box-shadow': 'inset 3px 0 0 var(--ov-text)' });
  });

  it('can be used with the keyboard and a screen reader', async () => {
    await open(atWork('KC-S9.19.1', 'CODE', 3), atWork('KC-S9.19.2', 'PLAN', 5));
    for (const el of [card('KC-S9.19.1'), row('KC-S9.19.1')]) expect([el.tagName, el.tabIndex, el.getAttribute('aria-pressed')]).toEqual(['BUTTON', 0, 'false']);
    await press(card('KC-S9.19.1'));
    expect(screen.getByRole('region', { name: 'Details of KC-S9.19.1' })).toBe(panel());
    expect(panel()).toHaveFocus();
    const controls = [...panel()!.querySelectorAll<HTMLElement>('button, [tabindex="0"]')];
    expect(controls.map((el) => el.getAttribute('aria-label') ?? el.textContent)).toEqual(['Close', 'What is known of KC-S9.19.1', 'Open the story view', 'Follow the output']);
    expect(controls.every((el) => el.tabIndex === 0)).toBe(true);
    // A sign is not read, a word stands for it, and nothing is read aloud by itself.
    expect([...panel()!.querySelectorAll('li > i')].every((el) => el.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect([...panel()!.querySelectorAll('li > span')].map(text)).toEqual(['Set up, finished', 'Coder, now']);
    expect(panel()!.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });

  it('costs nothing while no story is chosen', async () => {
    const { server } = await open(done('KC-S9.20.3', 60), atWork('KC-S9.20.1', 'CODE', 3), atWork('KC-S9.20.2', 'PLAN', 5));
    const main = () => document.querySelector('.ov-main')!.innerHTML;
    const [timers, before] = [jest.getTimerCount(), main()];
    await press(card('KC-S9.20.1'));
    server.calls.length = 0;
    await pass(100);
    // The details ask the harness for nothing and share the clock of the graph.
    expect([server.calls, jest.getTimerCount()]).toEqual([[], timers]);
    await press(card('KC-S9.20.1'));
    // The graph, the list, what has just finished and the log are as they were.
    expect([main().replace(/\d+ s/g, ''), jest.getTimerCount()]).toEqual([before.replace(/\d+ s/g, ''), timers]);
    const source = readFileSync(join(process.cwd(), 'renderer/components/features/coding/OverviewDetail.tsx'), 'utf8');
    expect(source).not.toMatch(/setInterval|setTimeout|useEffect|useTick/);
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
