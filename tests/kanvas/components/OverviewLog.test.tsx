/** The live log of the Overview: one line for each event of all runs, and which story is silent longest (KC-S2.1.21). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { staysIn, usualTimes } from '../../../shared/harness-usual';
import { atWork, cancelled, done, failed, paused, plan, question, run, serve, START, waiting, type Row } from '../fixtures/harness/panelRuns';
import { DAK, eventsOf, framesOf, MINUTE, runOf, WAY, type Event, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const HOUR = 60 * MINUTE;
/** The heights that the page does not know here: a line has 22 px, and the box of the lines has 220. */
const LINE = 22;
const BOX = 220;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** `ms` later: the clock jumps, and then six seconds pass, so that everything is drawn once more. */
async function later(ms: number) {
  jest.setSystemTime(Date.now() + ms - 6 * SECOND);
  await pass(6 * SECOND);
}
let written = 0;
/** One more event of the run, of its first story or, for `run.`, of the run itself. */
function say(served: Served, type: string, payload: Record<string, unknown> = {}, at = Date.now(), story: unknown = served.reply.stories[0].story_id) {
  const { run_id } = served.entry;
  const [frame] = framesOf(run_id, [[at, `kit.${type}`, type.startsWith('run.') ? null : (story as string), payload]]);
  written += 1;
  served.frames.push({ ...frame, event_id: `${run_id}/more-${written}` });
}
/** Open the tab on these runs, the oldest first, and let the first answers come. */
async function open(...runs: Served[]) {
  const server = serve([...runs].reverse());
  const page = render(<CodingView />);
  await pass(100);
  return { server, ...page };
}
const panel = () => screen.getByTestId('overview-log');
const box = () => screen.getByTestId('overview-log-lines');
const foot = () => screen.getByTestId('overview-log-foot').textContent;
const lines = () => [...box().querySelectorAll<HTMLElement>('p')];
/** What stands in the box, line by line, with the days. */
const said = () => [...box().children].map((el) => el.textContent);
const words = () => lines().map((el) => el.textContent!.slice(5));
const newest = () => panel().querySelector<HTMLElement>('.ov-tabs button');
/** The user scrolls. */
const scroll = (top: number) => {
  box().scrollTop = top;
  fireEvent.scroll(box());
};
const end = () => box().scrollHeight - BOX;
/** Five finished runs. Each was in Review for a minute more than it was silent there: for 4.5 min, and one of them for 6.5 min. */
const usual = () => Array.from({ length: 5 }, (_, i) => {
  const ended = START - (i + 2) * HOUR;
  const quiet = (i ? 4.5 : 6.5) * MINUTE;
  const served = runOf(DAK, WAY.map(([state, ms]) => [state, state === 'reviewing' ? quiet + MINUTE : ms]), { ended });
  say(served, 'story.review_lens', { lens: 'card', decision: 'approve' }, ended - 0.1 * MINUTE - quiet);
  served.frames.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return served;
}).reverse();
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

describe('Live log of the Overview (KC-S2.1.21)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(760);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function height(this: HTMLElement) { return this.matches('.ov-said') ? BOX : 700; });
    jest.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function height(this: Element) { return LINE * this.querySelectorAll(':scope > p').length; });
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
  });

  it('mixes the events of all runs in the order of time', async () => {
    const first = atWork('KC-S9.1.1', 'QA_FUNC', 7, [3, 'story.qa_functional', { failed: ['AC2', 'AC1'] }], [3, 'phase.end', { phase: 'QA_FUNC', next_state: 'coding' }], [3, 'phase.start', { phase: 'CODE' }]);
    const second = run('KC-S9.1.2', [[5, 'run.run_submitted', { stories: ['KC-S9.1.2'] }], [4, 'story.story_started'], [3, 'story.workspace_setup', { exit_code: 1, command: 'npm ci' }]]);
    const { server } = await open(first, second);
    const before = [
      '23 Dec', '14:52KC-S9.1.1 starts', '14:53KC-S9.1.1 moves to QA', '14:55KC-S9.1.2 run submitted, 1 story', '14:56KC-S9.1.2 starts',
      // Three events of one moment: those of the older run stand first, and in the order in which it wrote them.
      '14:57KC-S9.1.1 QA: 2 criteria failed', '14:57KC-S9.1.1 QA sends it back to the Coder', '14:57KC-S9.1.2 workspace set-up failed',
    ];
    expect(said()).toEqual(before);
    expect(lines().map((el) => el.className)).toEqual(['move', 'move', 'info', 'move', 'bad', 'bad', 'bad']);
    expect([lines()[1].title, lines()[4].title, lines()[6].title]).toEqual(['23 Dec, 14:53', '23 Dec, 14:57\nAC2, AC1', '23 Dec, 14:57\nnpm ci']);
    // The answer of the younger run comes first, and the event of the older one still stands before it.
    say(second, 'story.session', { role: 'refiner', seconds: 65, model: 'kit-planner', tokens_in: 1200 }, START + 2000);
    await pass(2 * SECOND);
    say(first, 'story.session', { role: 'coder', seconds: 9, model: 'kit-builder', tokens_in: 5 }, START + 2000);
    await pass(2 * SECOND);
    expect(said()).toEqual([
      ...before, '15:00KC-S9.1.1 Coder finished after 9 s on kit-builder, 5 tokens in', '15:00KC-S9.1.2 Refiner finished after 1 min on kit-planner, 1,200 tokens in',
    ]);
    // A third run comes in front of the others in the list, and its lines go where their times are.
    server.runs.unshift(atWork('KC-S9.1.3', 'PLAN', 4));
    await pass(10 * SECOND);
    expect(said().slice(3, 7)).toEqual(['14:55KC-S9.1.2 run submitted, 1 story', '14:55KC-S9.1.3 starts', '14:56KC-S9.1.2 starts', '14:56KC-S9.1.3 moves to Planner']);
  });

  it('tells two attempts of one story apart by their start', async () => {
    const again = atWork('KC-S9.2.1', 'CODE', 9, [8, 'run.run_paused'], [7, 'run.run_resumed']);
    await open(failed('KC-S9.2.1', 30, 'no tests'), again, atWork('KC-S9.2.2', 'CODE', 5));
    expect(words()).toEqual([
      'KC-S9.2.1 from 14:25 starts', 'KC-S9.2.1 from 14:25 moves to Coder', 'KC-S9.2.1 from 14:25 failed in Coder', 'KC-S9.2.1 from 14:50 starts',
      'KC-S9.2.1 from 14:50 moves to Coder', 'KC-S9.2.1 from 14:50 the run is paused', 'KC-S9.2.1 from 14:50 the run goes on', 'KC-S9.2.2 starts', 'KC-S9.2.2 moves to Coder',
    ]);
    expect(screen.getByTestId('list-row-KC-S9.2.1')).toHaveTextContent('from 14:50');
    expect(foot()).toBe('KC-S9.2.1 from 14:50 no new line for 7 min.');
  });

  it('keeps the lines of a run that ends', async () => {
    const going = atWork('KC-S9.3.1', 'REVIEW', 6);
    const { server } = await open(done('KC-S9.3.2', 90), going);
    say(going, 'story.pr_opened', { url: 'https://git.example/pull/1' });
    say(going, 'run.terminal', { status: 'done' });
    going.entry.status = going.reply.status = 'done';
    going.reply.stories[0].state = 'done';
    await pass(30 * SECOND);
    expect(screen.getByTestId('end-row-KC-S9.3.1')).toBeVisible();
    expect(words()).toEqual([
      'KC-S9.3.2 starts', 'KC-S9.3.2 moves to Review', 'KC-S9.3.2 moves to Pull request', 'KC-S9.3.2 pull request #2 opened',
      'KC-S9.3.1 starts', 'KC-S9.3.1 moves to Review', 'KC-S9.3.1 pull request #1 opened',
    ]);
    // They leave with the run itself, as its result in Just finished does.
    server.runs.splice(1, 1);
    await pass(10 * SECOND);
    expect(screen.queryByTestId('end-row-KC-S9.3.2')).toBeNull();
    expect(words()[0]).toBe('KC-S9.3.1 starts');
  });

  it('follows the newest line until the user scrolls up, and then nothing moves', async () => {
    const early = Array.from({ length: 40 }, (_, i): Row => [50 - i, 'story.kemory_recalled', { ids: [] }]);
    const going = atWork('KC-S9.4.1', 'CODE', 60, ...early);
    const { server } = await open(going);
    expect(box().scrollTop).toBe(box().scrollHeight);
    // While it follows only its end is drawn, which is more than the box shows.
    expect(lines()).toHaveLength(Math.ceil(window.innerHeight / 30) + 1);
    say(going, 'story.commit', { role: 'coder', files: ['a'] });
    await pass(3 * SECOND);
    expect(words().pop()).toBe('KC-S9.4.1 commit for the Coder: 1 file');
    expect(box().scrollTop).toBe(box().scrollHeight);
    expect([newest(), panel().querySelector('.ov-tabs')!.textContent]).toEqual([null, 'Live logall stories']);
    // Some px above the end is still the end.
    scroll(end() - 23);
    expect(newest()).toBeNull();
    const [seen, from] = [lines(), end() - 100];
    scroll(from);
    // The older lines have come above, and what the user looks at stands where it was.
    expect(lines()).toHaveLength(43);
    expect(box().scrollTop).toBe(from + (43 - seen.length) * LINE);
    expect(lines().slice(-seen.length).every((el, i) => el === seen[i])).toBe(true);
    expect(box()).not.toHaveTextContent('left out');
    const [kept, top] = [lines(), box().scrollTop];
    say(going, 'story.commit', { role: 'coder', files: ['a', 'b'] });
    say(going, 'story.commit', { role: 'coder', files: ['a', 'b', 'c'] });
    await pass(10 * SECOND);
    expect(newest()).toHaveTextContent('Go to the newest, 2 new');
    expect([lines().length, box().scrollTop]).toEqual([43, top]);
    // The last line of the panel goes on.
    expect(foot()).toBe('KC-S9.4.1 no new line for 10 s.');
    // Also while he scrolls on.
    scroll(top - 30);
    expect([lines().length, box().scrollTop]).toEqual([43, top - 30]);
    expect(lines().every((el, i) => el === kept[i])).toBe(true);
    newest()!.focus();
    fireEvent.click(newest()!);
    expect(words().slice(-2)).toEqual(['KC-S9.4.1 commit for the Coder: 2 files', 'KC-S9.4.1 commit for the Coder: 3 files']);
    expect(box().scrollTop).toBe(box().scrollHeight);
    expect(box()).toHaveFocus();
    expect(newest()).toBeNull();
    // With no news the button has no number, and scrolling to the end goes on too.
    scroll(0);
    expect(newest()).toHaveTextContent(/^Go to the newest$/);
    say(going, 'story.commit', { role: 'coder', files: [] });
    await pass(3 * SECOND);
    scroll(end());
    expect(words().pop()).toBe('KC-S9.4.1 commit for the Coder: 0 files');
    expect([newest(), box().scrollTop]).toEqual([null, box().scrollHeight]);
    // The run whose line was the last that he saw leaves, and one with older lines comes: only what is younger is new.
    const brief = done('KC-S9.4.2', 30);
    say(brief, 'story.commit', { role: 'coder', files: [] });
    server.runs.unshift(brief);
    await pass(10 * SECOND);
    expect(words().pop()).toBe('KC-S9.4.2 commit for the Coder: 0 files');
    scroll(0);
    server.runs[0] = done('KC-S9.4.3', 20);
    say(going, 'story.commit', { role: 'coder', files: [] });
    await pass(10 * SECOND);
    expect(newest()).toHaveTextContent(/^Go to the newest, 1 new$/);
  });

  it('draws only what is new', async () => {
    const going = atWork('KC-S9.5.1', 'CODE', 9);
    const timers = jest.spyOn(globalThis, 'setInterval');
    const { server } = await open(done('KC-S9.5.3', 60), going, atWork('KC-S9.5.2', 'QA_FUNC', 5));
    await pass(5 * SECOND);
    const kept = lines();
    const changes: Node[] = [];
    const watch = new MutationObserver((all) => changes.push(...all.map(({ target }) => target)));
    watch.observe(panel(), { childList: true, subtree: true, characterData: true, attributes: true });
    server.calls.length = 0;
    const times = jest.spyOn(Date.prototype, 'toTimeString');
    for (let i = 0; i < 12; i += 1) await pass(SECOND);
    expect(server.calls).toEqual(expect.arrayContaining(['list', 'events', 'reply']));
    // The time in the last line counts, on the clock that is there already, and nothing else in the panel changes.
    expect(timers.mock.calls.filter(([, ms]) => ms === SECOND)).toHaveLength(1);
    // No line is made anew either: nothing asks for the time of day of the first one, which stands only here.
    expect(times).toHaveBeenCalled();
    expect(times.mock.contexts.map(Number)).not.toContain(START - 65 * MINUTE);
    expect(foot()).toBe('KC-S9.5.1 no new line for 9.2 min.');
    const parts = changes.splice(0).map((node) => (node instanceof Element ? node : node.parentElement!));
    expect(new Set(parts)).toEqual(new Set([screen.getByTestId('overview-log-foot').querySelector('time')]));
    say(going, 'story.commit', { role: 'coder', files: ['a'] });
    await pass(2 * SECOND);
    watch.disconnect();
    expect(lines()).toHaveLength(kept.length + 1);
    expect(kept.every((el, i) => el === lines()[i])).toBe(true);
    expect(changes.filter((node) => kept.some((el) => el.contains(node)))).toEqual([]);
  });

  it('keeps the newest 500 lines and says how many are left out', async () => {
    const many = Array.from({ length: 617 }, (_, i): Row => [620 - i, 'story.commit', { role: 'coder', files: Array(i % 9).fill('a') }]);
    await open(atWork('KC-S9.6.1', 'CODE', 630, ...many), atWork('KC-S9.6.2', 'QA_FUNC', 700, [690, 'story.commit', { role: 'coder', files: [] }]));
    expect(lines()).toHaveLength(Math.ceil(window.innerHeight / 30) + 1);
    expect(panel()).not.toHaveTextContent('left out');
    // The story that is silent longest has no line among them.
    expect(foot()).toBe('KC-S9.6.2 no new line for 11 h 30 min.');
    scroll(0);
    expect(lines()).toHaveLength(500);
    expect(box().firstElementChild).toHaveTextContent('Only the newest 500 lines are here, 122 older ones are left out. The terminal has all lines of one story.');
    expect(words().pop()).toBe('KC-S9.6.1 commit for the Coder: 4 files');
  });

  it('has a heading for each day', async () => {
    const going = atWork('KC-S9.7.1', 'CODE', 16 * 60);
    await open(going);
    expect(said()).toEqual(['22 Dec', '22:59KC-S9.7.1 starts', '23:00KC-S9.7.1 moves to Coder']);
    say(going, 'story.commit', { role: 'coder', files: [] });
    say(going, 'story.commit', { role: 'coder', files: ['a'] });
    await pass(3 * SECOND);
    jest.setSystemTime(new Date(2026, 11, 24, 0, 0, 5));
    say(going, 'story.commit', { role: 'coder', files: [] });
    await pass(15 * SECOND);
    expect(said().slice(3)).toEqual(['23 Dec', '15:00KC-S9.7.1 commit for the Coder: 0 files', '15:00KC-S9.7.1 commit for the Coder: 1 file', '24 Dec', '00:00KC-S9.7.1 commit for the Coder: 0 files']);
    expect(lines()[4].title).toBe('24 Dec, 00:00');
    expect(within(box()).getAllByRole('heading').map((el) => el.textContent)).toEqual(['22 Dec', '23 Dec', '24 Dec']);
    expect(rule('.ov-said h3')).toMatchObject({ position: 'sticky', 'z-index': '1', top: '0', background: 'var(--ov-card)' });
  });

  it('names the story at work that is silent longest', async () => {
    const [one, two] = [atWork('KC-S9.8.1', 'CODE', 30, [8, 'story.commit', { role: 'coder', files: [] }]), atWork('KC-S9.8.2', 'QA_FUNC', 12)];
    // Those that are not at work are silent longer, and no news of them is due.
    await open(waiting('KC-S9.8.3', 50), paused('KC-S9.8.4', 40), plan('KC-S9.8.5', 45), question('KC-S9.8.6', 60), one, two);
    expect(foot()).toBe('KC-S9.8.2 no new line for 12 min.');
    // An event without a line is no news, as the log does not show it.
    say(two, 'story.blackboard_note');
    await pass(3 * SECOND);
    expect(foot()).toBe('KC-S9.8.2 no new line for 12 min.');
    say(two, 'story.verify_rerun', { ac: 'AC3', seconds: 1200 });
    await pass(3 * SECOND);
    expect(foot()).toBe('KC-S9.8.1 no new line for 8.1 min.');
    // A line of its run is one of the story too.
    say(one, 'run.run_paused');
    say(one, 'run.run_resumed');
    await pass(6 * SECOND);
    expect(foot()).toBe('KC-S9.8.2 no new line for 9 s.');
    // It ends, and the other one is left.
    say(two, 'phase.end', { phase: 'QA_FUNC', next_state: 'cancelled' });
    await pass(6 * SECOND);
    expect(foot()).toBe('KC-S9.8.1 no new line for 12 s.');
  });

  it('says if the silence is normal, by that of the finished runs', async () => {
    const { server } = await open(...usual(), atWork('KC-S9.9.1', 'REVIEW', 13, [8, 'story.review_lens', { lens: 'card', decision: 'approve' }]));
    expect(foot()).toBe('KC-S9.9.1 no new line for 8 min. That is normal at Review: usually 4.5 min, up to 13 min.');
    const long = () => screen.getByTestId('overview-log-foot').querySelector('.late');
    expect(long()).toBeNull();
    // The story is late by now, and its silence is not.
    await later(3 * MINUTE);
    expect(screen.getByTestId('overview-second')).toHaveTextContent('KC-S9.9.1 takes longer than usual');
    expect(foot()).toMatch(/no new line for 11 min\. That is normal at Review/);
    jest.setSystemTime(START + 5 * MINUTE - SECOND);
    await pass(SECOND);
    expect(foot()).toBe('KC-S9.9.1 no new line for 13 min. That is normal at Review: usually 4.5 min, up to 13 min.');
    await pass(SECOND);
    expect(foot()).toBe('KC-S9.9.1 no new line for 13 min. That is longer than normal at Review: usually 4.5 min, up to 13 min.');
    expect(long()).toHaveTextContent('That is longer than normal');
    // No finished run says how long the Coder is silent.
    server.runs[0] = atWork('KC-S9.9.2', 'CODE', 200);
    await pass(10 * SECOND);
    expect(foot()).toMatch(/^KC-S9\.9\.2 no new line for 3 h 2\d min\.$/);
  });

  it('knows the longest silence of each stay', () => {
    const whole = eventsOf('KC-S9.10.1', WAY, 0, 'done');
    // QA goes from 9.2 to 26.2 min.
    const at = (minutes: number, type: string, story: string | null = 'KC-S9.10.1', payload = {}): Event => [minutes * MINUTE, type, story, payload];
    const quiet = (...more: Event[]) => {
      const stay = staysIn(framesOf('20261224T080000-abcdef', [...whole, ...more].sort((a, b) => a[0] - b[0]))).find(({ station }) => station === 'qa')!;
      return [stay.quiet! / MINUTE, stay.ms / MINUTE].map((n) => n.toFixed(1));
    };
    // A line after the stay is none in it.
    const refiner = staysIn(framesOf('20261224T080000-abcdee', whole)).find(({ station }) => station === 'refiner')!;
    expect(refiner.quiet).toBe(refiner.ms);
    const rerun = (minutes: number) => at(minutes, 'kit.story.verify_rerun', 'KC-S9.10.1', { ac: 'AC1', seconds: 9 });
    expect(quiet()).toEqual(['17.0', '17.0']);
    expect(quiet(rerun(12.2))).toEqual(['14.0', '17.0']);
    expect(quiet(rerun(12.2), rerun(20.2))).toEqual(['8.0', '17.0']);
    expect(quiet(rerun(24.2))).toEqual(['15.0', '17.0']);
    // What gives no line, and a line of another story, is no news of this one. A line of the run is.
    expect(quiet(at(15, 'kit.story.blackboard_note'), at(15, 'kit.story.commit', 'KC-S9.10.2'))).toEqual(['17.0', '17.0']);
    expect(quiet(at(16.2, 'kit.run.run_cancel_requested', null))).toEqual(['10.0', '17.0']);
    const stays = [3, 4, 5, 6, 40].map((minutes) => ({ station: 'qa' as const, ms: 60 * MINUTE, quiet: minutes * MINUTE }));
    expect(usualTimes(stays).qa).toEqual({
      usual: HOUR, nineInTen: HOUR, lateAfter: 2 * HOUR, silence: { usual: 5 * MINUTE, nineInTen: 40 * MINUTE, lateAfter: 80 * MINUTE },
    });
    expect(usualTimes(stays.slice(1)).qa).toBeUndefined();
    expect(usualTimes(stays.map((stay) => ({ ...stay, quiet: 100 }))).qa!.silence!.lateAfter).toBe(2 * MINUTE);
  });

  it('says that nothing is at work, and keeps the last lines', async () => {
    const server = serve([]);
    render(<CodingView />);
    expect([said(), foot()]).toEqual([['Connecting to KIT Harness…'], '']);
    await pass(100);
    expect([said(), foot()]).toEqual([['There is no line yet.'], 'No story is at work.']);
    server.runs.unshift(cancelled('KC-S9.11.1', 200));
    await pass(10 * SECOND);
    expect([words().pop(), foot()]).toEqual(['KC-S9.11.1 the run was cancelled', 'No story is at work.']);
    // Self-repair waits, or a text is split into stories: no story is at work, but the next line is on its way, and the panel does not deny it.
    const pause = atWork('KC-S9.11.3', 'CODE', 2, [0, 'phase.end', { phase: 'CODE', next_state: 'failed' }], [0, 'story.triage', { action: 'retry' }], [0, 'story.repair_backoff', { attempt: 1, seconds: 60 }]);
    server.runs.unshift(pause);
    await pass(10 * SECOND);
    expect(screen.getByTestId('list-row-KC-S9.11.3')).toHaveTextContent('self-repair pause');
    expect([words().pop(), foot()]).toEqual(['KC-S9.11.3 self-repair waits 1 min, then runs it again', 'No story is at work.']);
    server.runs[0] = run('KC-S9.11.4', [[0, 'run.decomposition_started']], { status: 'decomposing' });
    server.runs[0].reply.stories = [];
    await pass(10 * SECOND);
    expect([words().pop(), foot()]).toEqual(['the run the text is being split into stories', 'No story is at work.']);
    // A story whose events have not come yet.
    const bare = atWork('KC-S9.11.2', 'CODE', 3);
    bare.frames = [];
    server.runs.unshift(bare);
    await pass(10 * SECOND);
    expect(foot()).toBe('No story at work has a line yet.');
  });

  it('shows nothing before every run that is not finished has its first answer', async () => {
    const [one, two, over] = [atWork('KC-S9.12.4', 'CODE', 3), atWork('KC-S9.12.5', 'CODE', 9), done('KC-S9.12.6', 5)];
    serve([one, two, over]);
    const { events } = window.api.harness;
    const answer = new Map<string, () => void>();
    window.api.harness.events = async (...args) => {
      if (!answer.has(args[0])) await new Promise<void>((resolve) => { answer.set(args[0], resolve); });
      return events(...args);
    };
    render(<CodingView />);
    await pass(SECOND);
    answer.get(one.entry.run_id)!();
    await pass(SECOND);
    expect([said(), foot()]).toEqual([['Connecting to KIT Harness…'], '']);
    answer.get(two.entry.run_id)!();
    await pass(SECOND);
    expect(words()).toEqual(['KC-S9.12.5 starts', 'KC-S9.12.5 moves to Coder', 'KC-S9.12.4 starts', 'KC-S9.12.4 moves to Coder']);
    // Those of a finished run come after that, and stand where their times are. The newest line stays in view.
    answer.get(over.entry.run_id)!();
    await pass(SECOND);
    expect(words()).toEqual([
      'KC-S9.12.5 starts', 'KC-S9.12.6 starts', 'KC-S9.12.5 moves to Coder', 'KC-S9.12.6 moves to Review', 'KC-S9.12.6 moves to Pull request',
      'KC-S9.12.6 pull request #6 opened', 'KC-S9.12.4 starts', 'KC-S9.12.4 moves to Coder',
    ]);
    expect(box().scrollTop).toBe(box().scrollHeight);
  });

  it('goes with a clock of the harness that is ahead or behind', async () => {
    const ahead = atWork('KC-S9.12.1', 'CODE', -2);
    const { server } = await open(ahead);
    expect([said().pop(), foot()]).toEqual(['15:02KC-S9.12.1 moves to Coder', 'KC-S9.12.1 no new line for 0 s.']);
    await later(3 * MINUTE);
    expect(foot()).toBe('KC-S9.12.1 no new line for 1 min.');
    expect(screen.getByTestId('list-row-KC-S9.12.1')).toHaveTextContent('Coder 1 min');
    // Behind: a line of now has the time that the harness gives it, and the graph counts from that too.
    server.runs[0] = atWork('KC-S9.12.2', 'CODE', 2);
    await pass(10 * SECOND);
    expect(said().pop()).toBe('14:58KC-S9.12.2 moves to Coder');
    expect(foot()).toBe('KC-S9.12.2 no new line for 5.1 min.');
  });

  it('stands still while the harness is away', async () => {
    const going = atWork('KC-S9.13.1', 'CODE', 9);
    const { server } = await open(...usual(), going);
    await pass(5 * SECOND);
    const kept = lines();
    server.down = true;
    await pass(20 * SECOND);
    const text = panel().innerHTML;
    expect(foot()).toBe('No new line can come in while the harness does not answer.');
    await later(HOUR);
    expect(panel().innerHTML).toBe(text);
    expect(lines().every((el, i) => el === kept[i])).toBe(true);
    // It starts again, and sends all events once more: none is there twice, and its word is news of the story.
    const { events } = window.api.harness;
    window.api.harness.events = (id: string) => events(id);
    const before = words();
    say(going, 'run.run_recovered', { resuming: ['KC-S9.13.1'] });
    server.down = false;
    await pass(20 * SECOND);
    expect(words()).toEqual([...before.slice(1), 'KC-S9.13.1 the harness started again and goes on']);
    expect(foot()).toMatch(/^KC-S9\.13\.1 no new line for \d+ s\.$/);
  });

  it('says that there was no line when the harness goes away before one', async () => {
    const { server } = await open();
    server.down = true;
    await pass(20 * SECOND);
    expect(said()).toEqual(['There was no line when last seen.']);
  });

  it('reads what makes no sense and keeps the lines of the others', async () => {
    const bad = [null, 7, {}, [], [null, {}], undefined];
    const odd = atWork('KC-S9.15.1', 'CODE', 30);
    let minute = 25;
    const at = () => START - (minute -= 0.25) * MINUTE;
    for (const value of bad) {
      say(odd, 'story.readiness', { score: value, threshold: value }, at());
      say(odd, 'story.outage_wait', { lane: value }, at());
      say(odd, 'story.triage', { action: 'retry', reason: value }, at());
      say(odd, 'run.run_recovered', { resuming: [value] }, at());
      say(odd, 'story.commit', { role: 'coder', files: [] }, at(), value ?? {});
      say(odd, 'story.commit', value as Record<string, unknown>, at());
      say(odd, 'story.commit', { role: 'coder', files: [] }, at());
      odd.frames[odd.frames.length - 1].data.event_type = value as string;
    }
    say(odd, 'story.nobody-knows.this_one', {}, at());
    // Its own word, though it looks like one that stands for nothing.
    say(odd, 'story.revise_refused', { why: 'undefined is not a function' }, at());
    // A word of its own excuses no other one.
    say(odd, 'story.plan_rejected', { errors: ['x is null'] }, at());
    for (const name of ['started', 'ended']) say(odd, `story.role_session_${name}`, { step: 'coder' }, at());
    say(odd, 'story.commit', { role: 'coder', files: [] }, at());
    odd.frames[odd.frames.length - 1].data.timestamp = 'some day';
    const broken = [[null, {}, { story_id: 7 }, { story_id: 'KC-S9.15.2' }], null, 'text'].map((stories, i) => {
      const served = run(`KC-S9.15.${i + 2}`, [[4, 'run.run_submitted', { stories: null }]]);
      served.reply.stories = stories as Served['reply']['stories'];
      return served;
    });
    broken[0].reply.created_at = 'some day';
    // A run that ends with a question of a story without an id.
    const nobody = run('KC-S9.15.6', [[6, 'story.story_started']], { status: 'done', state: 'done' });
    say(nobody, 'phase.end', { phase: 'CODE', next_state: 'blocked' }, START - 5 * MINUTE, {});
    say(nobody, 'story.commit', { role: 'coder', files: [] }, START - 5 * MINUTE, []);
    say(nobody, 'story.commit', { role: 'coder', files: [] }, START - 5 * MINUTE, '');
    say(nobody, 'run.terminal', { status: 'done' }, START - 5 * MINUTE);
    const twin = atWork('KC-S9.15.2', 'CODE', 3);
    await open(odd, ...broken, nobody, twin);
    scroll(0);
    const all = [...panel().querySelectorAll('*')].flatMap((el) => [el.textContent!, el.getAttribute('title') ?? '']);
    expect(all.filter((text) => /undefined(?! is not a function)|null|NaN|\[object/.test(text))).toEqual([]);
    const count = (text: string) => words().filter((line) => line === `KC-S9.15.1 ${text}`).length;
    expect([count('readiness'), count('outage wait'), count('self-repair looks at the failure')]).toEqual([4, 4, 6]);
    expect([count('nobody knows this one'), count('the change was refused: undefined is not a function')]).toEqual([1, 1]);
    expect([count('plan rejected'), words().filter((line) => line.includes('role session')).length]).toEqual([1, 0]);
    // One run has a story that can be read, and only its attempt that says when it began has the time.
    expect(words().slice(-3)).toEqual(['KC-S9.15.2 run submitted, 0 stories', 'KC-S9.15.2 from 14:56 starts', 'KC-S9.15.2 from 14:56 moves to Coder']);
    expect(words().filter((line) => line.startsWith(' '))).toEqual([]);
    expect(words().filter((line) => line.startsWith('KC-S9.15.6'))).toEqual(['KC-S9.15.6 starts']);
    expect(words().filter((line) => /^KC-S9\.15\.[34]/.test(line))).toEqual([]);
  });

  it('shows no secret and no long text', async () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`;
    const going = atWork('KC-S9.16.1', 'CODE', 9);
    say(going, 'story.revise_refused', { why: `it printed ${secret}` });
    say(going, 'story.triage', { action: 'retry', reason: `${secret} ${'word '.repeat(200)}` });
    say(going, `story.${secret}`);
    say(going, 'story.commit', { role: 'coder', files: [] }, Date.now(), secret);
    await open(going);
    expect(words().slice(2, 4)).toEqual(['KC-S9.16.1 the change was refused: it printed ***', 'KC-S9.16.1 self-repair looks at the failure']);
    expect(lines()).toHaveLength(6);
    expect(lines()[3].title.length).toBeLessThanOrEqual(320);
    expect(document.body.outerHTML).not.toContain(secret);
  });

  it('has its room in a narrow and in a low window', () => {
    const narrow = '@container (max-width: 980px)';
    // Of the column it takes what is left; below its least height the column scrolls, and the panels above keep theirs.
    expect([rule('.ov-side .ov-log'), rule('.ov-side .ov-finished').flex]).toEqual([{ flex: '3 0 230px' }, '1 0 160px']);
    expect([rule('.ov-side').overflow, rule('.ov-asks').flex, rule('.ov-main > .ov-stage')['min-height']]).toEqual(['auto', 'none', '359px']);
    expect(rule('.ov-side .ov-log', narrow)).toEqual({ flex: 'none', height: '380px' });
    expect(rule('.ov-said')).toMatchObject({ flex: '1 1 0', 'min-height': '0', overflow: 'auto', 'overflow-anchor': 'none', 'scrollbar-gutter': 'stable' });
    expect(rule('.ov-said p')['overflow-wrap']).toBe('anywhere');
    expect(rule('.ov-silence').flex).toBe('none');
    // No later rule undoes that of the narrow window.
    const order: string[] = [];
    sheet('panels').walkRules((one) => { if (one.selector === '.ov-side .ov-log') order.push(one.parent!.type); });
    expect(order).toEqual(['root', 'atrule']);
  });

  it('reads well in the light and in the dark theme', async () => {
    const going = atWork('KC-S9.18.1', 'REVIEW', 20);
    say(going, 'story.outage_wait', { lane: 'kit-reviewer' }, START - 15 * MINUTE);
    say(going, 'story.run_proposed', {}, START - 15 * MINUTE);
    const { server } = await open(...usual(), failed('KC-S9.18.1', 40), question('KC-S9.18.2', 30), done('KC-S9.18.3', 25), going, atWork('KC-S9.18.4', 'REVIEW', 30));
    await pass(5 * SECOND);
    const tones = ['move', 'ok', 'bad', 'warn', 'person', 'info'];
    expect(new Set(lines().map((el) => el.className))).toEqual(new Set(tones));
    // One of each tone is enough.
    const parts = [...panel().querySelectorAll('.ov-tabs *, .ov-silence, .ov-silence *, h3'), ...tones.flatMap((tone) => {
      const line = lines().find((el) => el.className === tone)!;
      return [line, ...line.children];
    })];
    expect([parts.some((el) => el.matches('.late')), parts.some((el) => el.matches('small'))]).toEqual([true, true]);
    const read = () => [false, true].flatMap((dark) => {
      document.documentElement.classList.toggle('dark', dark);
      return parts.filter((el) => el.isConnected && contrast(el) < 4.5).map((el) => [dark ? 'dark' : 'light', el.className, el.textContent]);
    });
    expect(read()).toEqual([]);
    server.down = true;
    await pass(20 * SECOND);
    parts.push(screen.getByTestId('overview-log-foot'));
    expect(read()).toEqual([]);
    // The tone never stands alone: each has its sign, which is not read aloud.
    const signs = tones.map((tone) => rule(`.ov-said .${tone}::before`).content ?? rule('.ov-said p::before').content);
    expect(signs).toEqual(["'→' / ''", "'✓' / ''", "'✗' / ''", "'!' / ''", "'!' / ''", "'·' / ''"]);
    const colour = (tone: string) => rule(`.ov-said .${tone}::before`).color;
    expect([colour('move'), colour('ok'), colour('warn'), colour('person'), rule('.ov-said .bad').color]).toEqual([
      'var(--ov-blue-text)', 'var(--ov-green-text)', 'var(--ov-amber-text)', 'var(--ov-amber-text)', 'var(--ov-red-text)',
    ]);
  });

  it('can be read with the keyboard and is not read aloud line by line', async () => {
    const going = atWork('KC-S9.19.1', 'CODE', 9, ...Array.from({ length: 12 }, (): Row => [8, 'story.kemory_recalled', { ids: [] }]));
    await open(going);
    expect(screen.getByRole('region', { name: 'Live log' })).toBe(panel());
    const log = within(panel()).getByRole('log', { name: 'Lines of all stories' });
    expect([log.getAttribute('aria-live'), log.tabIndex]).toEqual(['off', 0]);
    expect(panel().querySelector('[role="status"], [aria-live="polite"], [role="alert"]')).toBeNull();
    // A line is text: it is no button, and a click on it does nothing.
    expect(within(panel()).queryAllByRole('button')).toEqual([]);
    const before = document.body.innerHTML;
    fireEvent.click(lines()[0]);
    expect(document.body.innerHTML).toBe(before);
    scroll(0);
    expect(newest()).toHaveAccessibleName('Go to the newest');
    expect(newest()!.tagName).toBe('BUTTON');
  });

  it('says the same as the open terminal, and each keeps its own place', async () => {
    const going = atWork('KC-S9.20.1', 'CODE', 9, [5, 'story.commit_refused', { reason: 'a locked file' }]);
    await open(going, atWork('KC-S9.20.2', 'CODE', 3));
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    fireEvent.click(within(screen.getByTestId('terminal')).getByRole('button', { name: /^KC-S9\.20\.1/ }));
    await pass(2 * SECOND);
    const terminal = () => [...screen.getByTestId('terminal-log').querySelectorAll('.ov-line:not(.note) > span:not(.ov-cursor)')].map((el) => el.firstChild!.textContent);
    const mine = () => words().filter((line) => line.startsWith('KC-S9.20.1 ')).map((line) => line.slice(11));
    expect(mine()).toEqual(['starts', 'moves to Coder', 'a commit was refused']);
    expect(terminal()).toEqual(mine().slice(1));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    say(going, 'story.commit', { role: 'coder', files: [] });
    await pass(3 * SECOND);
    expect([terminal().length, mine().length, newest()]).toEqual([2, 4, null]);
  });

  it('shows the ends and the lines of twelve finished stories', async () => {
    const over = Array.from({ length: 8 }, (_, i) => (i % 3 ? done(`KC-S9.21.${i + 1}`, 60 - i) : failed(`KC-S9.21.${i + 1}`, 60 - i, 'no tests')));
    const going = Array.from({ length: 4 }, (_, i) => atWork(`KC-S9.21.${i + 9}`, 'REVIEW', 90 - i));
    await open(...going, ...over);
    for (const served of going) {
      say(served, 'phase.end', { phase: 'REVIEW', next_state: 'pr_open' });
      say(served, 'run.terminal', { status: 'done' });
      served.entry.status = served.reply.status = 'done';
      served.reply.stories[0].state = 'done';
      await pass(6 * SECOND);
    }
    await pass(20 * SECOND);
    const rows = [...screen.getByTestId('just-finished').querySelectorAll('[data-row] b')].map((el) => el.textContent);
    expect(rows).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `KC-S9.21.${n}`));
    scroll(0);
    expect(new Set(lines().map((el) => el.querySelector('b')!.textContent))).toEqual(new Set(rows));
    expect([rule('.ov-rows').overflow, rule('.ov-side .ov-finished').flex]).toEqual(['auto', '1 0 160px']);
  });

  it('gives a card without a title no colon', async () => {
    const [bare, titled] = [atWork('KC-S9.22.1', 'CODE', 3), atWork('KC-S9.22.2', 'CODE', 3)];
    bare.reply.stories[0].title = 'KC-S9.22.1';
    await open(bare, titled);
    const first = (id: string) => screen.getByTestId(`flow-card-${id}`).title.split('\n')[0];
    expect([first('KC-S9.22.1'), first('KC-S9.22.2')]).toEqual(['KC-S9.22.1', 'KC-S9.22.2: Title of KC-S9.22.2']);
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
