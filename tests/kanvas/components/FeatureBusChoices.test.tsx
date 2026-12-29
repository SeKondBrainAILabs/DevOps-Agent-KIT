/** The choices in the FeatureBus drawer: the filters, the events of one story, and an answer of HAI as a table (KC-S2.1.23). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { BUS_FILTERS, busCard, busEvents } from '../../../shared/harness-bus';
import { runsOfWeek } from '../../../shared/harness-today';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import { atWork, done, dropped, run, serve, START, type Row } from '../fixtures/harness/panelRuns';
import { DAK, framesOf, MINUTE, runOf, WAY, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Minutes of a day, for the rows of a run. */
const DAYS = 24 * 60;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** In steps, so that the page is drawn between the answers. */
const steps = async (seconds: number) => { for (let i = 0; i < 2 * seconds; i += 1) await pass(SECOND / 2); };
let written = 0;
/** One more event of the run, of its first story or, for `run.`, of the run itself. */
function say(served: Served, type: string, payload: Record<string, unknown> = {}, story: unknown = served.reply.stories[0].story_id, at = Date.now()) {
  const [frame] = framesOf(served.entry.run_id, [[at, `kit.${type}`, type.startsWith('run.') ? null : (story as string), payload]]);
  written += 1;
  served.frames.push({ ...frame, event_id: `${served.entry.run_id}/more-${written}` });
  return served.frames[served.frames.length - 1];
}
/** The list names the last event of the run. */
function dated(served: Served): Served {
  const last = () => served.frames.map(({ timestamp }) => timestamp).filter((time) => typeof time === 'string').sort().pop() ?? null;
  return { ...served, entry: Object.defineProperty({ ...served.entry }, 'last_event_at', { enumerable: true, configurable: true, get: last }) };
}
const api = () => (window as any).api.harness;
/** Open the tab on these runs, the oldest first, and then the drawer. */
async function open(runs: Served[], shut = false) {
  const server = serve(runs.map(dated).reverse());
  api().events = jest.fn(api().events);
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
const times = () => cards().map((el) => el.querySelector('time')!.textContent);
const filter = (name: string) => within(panel()).getByRole('button', { name });
const choice = () => within(panel()).getByRole<HTMLSelectElement>('combobox', { name: 'Which story' });
const names = () => [...choice().options].map((el) => el.textContent!);
const chosen = () => names()[choice().selectedIndex];
/** Choose this story, or `all stories`. */
const choose = async (name: string) => {
  fireEvent.change(choice(), { target: { value: choice().options[names().indexOf(name)].value } });
  await pass(100);
};
const scroll = (top: number) => {
  box().scrollTop = top;
  fireEvent.scroll(box());
};
/** The runs that were asked for by the drawer or for the usual times: the Overview names a cursor, be it null. */
const extra = () => api().events.mock.calls.filter((args: unknown[]) => args.length === 1).map(([id]: string[]) => id) as string[];
/** Ten finished runs of yesterday: the Overview follows them, and no older finished run. */
const newer = () => Array.from({ length: 10 }, (_, i) => done(`KC-S8.1.${i}`, DAYS - i));
/** A finished run of two events that ended so many days ago. */
const old = (id: string, days: number, ...rows: Row[]) =>
  run(id, [[days * DAYS + 5, 'story.story_started'], [days * DAYS, 'phase.end', { phase: 'CODE' }], ...rows], { status: 'cancelled', state: 'cancelled' });
/** What the answer of HAI on a card says: its text and its rows. */
const answer = (el: Element) => [el.querySelector('.ov-answer')!.textContent, ...[...el.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent).join('|'))];
const find = (name: unknown, confidence: unknown, artifact_type: unknown = 'skill', reusable: unknown = false) =>
  ({ name, confidence, artifact_type, reusable, skill_id: 'skill-1', suggested_strategy: 'make_new' });
/** The card of an answer with these finds. */
const cardOf = (candidates: unknown, more: object = {}) =>
  busCard(busEvents('r', framesOf('r', [[START, 'kit.story.reuse_check', 'KC-1', { call: 1, exists: false, suggested_strategy: 'make_new', candidates, ...more }]]))[0]);
const sheet = (...files: string[]) => postcss.parse(files.map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n'));
/** What panels.css says of this selector. */
function rule(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  sheet('panels').walkRules((one) => { if (one.selectors.includes(selector)) one.walkDecls(({ prop, value }) => { found[prop] = value; }); });
  return found;
}

describe('Choices in the FeatureBus drawer (KC-S2.1.23)', () => {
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

  it('gives the types of the real journals to one filter or only to All', () => {
    const of = (type: string) => BUS_FILTERS.filter(([, , mine]) => mine.test(type)).map(([name]) => name).join(' ');
    const real = {
      'All HAI': 'hai.search_started story.reuse_check story.reuse_check_failed',
      // Of these the harness has the code, and no journal so far has one.
      'All HAI  ': 'story.hai_registered story.hai_registration_failed story.hai_registration_pending story.hai_registration_skipped run.hai_chain_registered', 'All Kemory  ': 'story.kemory_share_failed',
      'All Steps  ': 'story.outage_wait_expired story.host_wait_expired story.review_not_an_outage story.revise_cancelled story.revise_crashed story.revise_refused run.run_paused run.run_resumed', 'All   ': 'story.memory_wait_skipped story.reuse_suggested story.skill_reused',
      'All Kemory': 'run.kemory_write_failed run.kemory_written story.blackboard_note story.kemory_blackboard_failed story.kemory_recall_failed story.kemory_recalled story.kemory_tag_dropped story.memory_citation_unknown story.memory_cited',
      'All Steps': 'phase.end phase.start run.run_cancelled run.run_decision run.run_proposed run.run_reopened run.run_submitted run.terminal story.answer_resumed story.answered story.outage_wait story.plan_decision story.plan_gate story.pr_opened story.pr_revised story.resumed '
        + 'story.review_resumed story.revise_failed story.revise_requested story.revise_started story.story_crashed story.story_requeued story.story_skipped story.story_started story.suspected_harness_bug story.triage story.waiting_for_story',
      // Among them the wait for the memory of the machine, waits that are over, and names that hold the word of a step.
      All: 'run.run_recovered run.session story.answers_carried story.commit story.commit_refused story.environment_answered story.host_recovered story.outage_over story.plan_overlap_released story.pr_not_opened story.qa_functional story.review story.revise_ready story.session story.session_started story.story_memory_wait_ended story.story_reused_plan story.story_waiting_for_memory',
      // Names that nobody knows yet.
      'All  ': 'story.never_seen story.story_dreams phase',
      'All HAI ': 'hai.dreams story.reuse_check_again', 'All Kemory ': 'story.kemory_dreams story.memory_read', 'All Steps ': 'phase.dreams',
    };
    for (const [filters, list] of Object.entries(real)) {
      for (const type of list.split(' ')) expect([type, of(`kit.${type}`)]).toEqual([type, filters.trim()]);
    }
    expect(['', 'kemory', '\u0000'].map(of)).toEqual(['All', 'All Kemory', 'All']);
  });

  it('shows and counts the events of each filter', async () => {
    const going = atWork('KC-S9.1.1', 'REFINE', 9, [7, 'hai.search_started', { call: 1 }], [6, 'story.reuse_check', { call: 1, candidates: [] }], [5, 'story.kemory_recalled', { ids: [] }], [4, 'story.session']);
    const { server } = await open([old('KC-S9.1.2', 2), ...newer(), going]);
    const all = ['session', 'kemory_recalled', 'reuse_check', 'hai.search_started', 'phase.start', 'story_started'];
    const pressed = () => within(within(panel()).getByRole('group', { name: 'Which events' })).getAllByRole('button').map((el) => `${el.textContent} ${el.getAttribute('aria-pressed')}`);
    expect([pressed(), title(), types()]).toEqual([['All true', 'HAI false', 'Kemory false', 'Steps false'], '6 events today', all]);
    const before = extra().length;
    await press(filter('HAI'));
    expect([pressed(), title(), types()]).toEqual([['All false', 'HAI true', 'Kemory false', 'Steps false'], '2 HAI events today', all.slice(2, 4)]);
    await press(filter('Kemory'));
    expect([title(), types()]).toEqual(['1 Kemory event today', ['kemory_recalled']]);
    await press(filter('Steps'));
    expect([title(), types()]).toEqual(['2 steps today', all.slice(4)]);
    // A new event counts where it belongs, and only there.
    say(going, 'story.commit');
    say(going, 'phase.end', { phase: 'REFINE' });
    await pass(3 * SECOND);
    expect([title(), types()[0]]).toEqual(['3 steps today', 'phase.end']);
    await press(filter('All'));
    expect([title(), types().slice(2)]).toEqual(['8 events today', all]);
    // A filter asks the harness for nothing.
    expect([extra().length, server.calls.filter((call) => call === 'story').length]).toEqual([before, 0]);
  });

  it('says in words that there is nothing', async () => {
    const late = run('KC-S9.2.1', [[2405, 'story.story_started'], [9, 'run.run_cancelled']], { status: 'cancelled', state: 'cancelled' });
    await open([late, ...newer(), atWork('KC-S9.2.2', 'CODE', 5)], true);
    const real = api().events.getMockImplementation();
    let go: () => void = () => undefined;
    api().events.mockImplementation((id: string, ...rest: unknown[]) => (id !== late.entry.run_id ? real(id, ...rest) : new Promise((give) => { go = () => give(real(id, ...rest)); })));
    await press();
    await press(filter('Kemory'));
    // It is not said that there is none before all is read.
    expect([title(), box().textContent]).toEqual(['Reading the events of today…', 'Not read yet.']);
    await act(async () => go());
    expect([title(), box().textContent]).toEqual(['0 Kemory events today', 'No Kemory event here.']);
    await press(filter('HAI'));
    expect([title(), box().textContent, hai()]).toEqual(['0 HAI events today', 'No HAI event here.', 'No answer of HAI came today.']);
    await press(filter('Steps'));
    expect([title(), cards().length]).toEqual(['3 steps today', 3]);
    // Of a story too.
    await choose('KC-S9.2.2');
    await press(filter('Kemory'));
    expect([title(), box().textContent]).toEqual(['0 Kemory events of KC-S9.2.2', 'No Kemory event here.']);
    expect(panel().querySelector('.bad, [role="alert"]')).toBeNull();
  });

  it('begins at the top with the 70 newest of a choice, and holds still when scrolled', async () => {
    const many = Array.from({ length: 80 }, (_, i): Row[] => [[200 - i, 'phase.start', { phase: 'CODE' }], [100 - i, 'story.commit', { files: [`${i}`] }]]).flat();
    const going = atWork('KC-S9.3.1', 'CODE', 300, ...many);
    await open([going]);
    expect(new Set(types())).toEqual(new Set(['commit']));
    scroll(300);
    await press(filter('Steps'));
    // Those of the filter are counted, not those of all.
    expect([box().scrollTop, cards().length, new Set(types()), title(), box().lastElementChild!.textContent]).toEqual([0, 70, new Set(['phase.start']), '82 steps today', '12 older events not shown']);
    expect(filter('Steps')).toBeInTheDocument();
    const go = () => within(panel()).queryByRole('button', { name: /newest/ });
    expect(go()).toBeNull();
    scroll(300);
    const before = box().innerHTML;
    say(going, 'story.commit');
    say(going, 'phase.end', { phase: 'CODE' });
    await pass(3 * SECOND);
    // Only a new step counts here, and nothing moves.
    expect([box().innerHTML === before, box().scrollTop, go()!.textContent, title()]).toEqual([true, 300, 'Go to the newest, 1 new', '83 steps today']);
    // The same filter again is no other choice.
    await press(filter('Steps'));
    expect([box().innerHTML === before, box().scrollTop]).toEqual([true, 300]);
    await choose('KC-S9.3.1');
    expect([box().scrollTop, go(), types()[0], title()]).toEqual([0, null, 'phase.end', '83 steps of KC-S9.3.1']);
    expect(cards()).toHaveLength(70);
    scroll(300);
    await choose('all stories');
    expect([box().scrollTop, go()]).toEqual([0, null]);
  });

  it('shows all events of one story, also of other days and runs', async () => {
    const id = 'KC-S9.4.10';
    const [first, second, other] = [old(id, 6), old(id, 3, [3 * DAYS - 1, 'run.run_cancelled']), old('KC-S9.4.9', 2)];
    const { unmount } = await open([first, second, other, ...newer(), atWork(id, 'CODE', 9, [5, 'story.commit']), atWork('KC-S9.4.9', 'CODE', 3)]);
    expect([title(), chosen(), times()[0]]).toEqual(['5 events today', 'all stories', '14:57:00']);
    // The ids are in their own order, 9 before 10.
    expect(names()).toEqual(['all stories', ...Array.from({ length: 10 }, (_, i) => `KC-S8.1.${i}`), 'KC-S9.4.9', id]);
    await choose(id);
    await pass(SECOND);
    expect([title(), chosen()]).toEqual([`8 events of ${id}`, id]);
    expect(types()).toEqual(['commit', 'phase.start', 'story_started', 'run.run_cancelled', 'phase.end', 'story_started', 'phase.end', 'story_started']);
    expect(times()).toEqual(['23 Dec, 14:55:00', '23 Dec, 14:51:00', '23 Dec, 14:50:00', '20 Dec, 15:01:00', '20 Dec, 15:00:00', '20 Dec, 14:55:00', '17 Dec, 15:00:00', '17 Dec, 14:55:00']);
    await press(filter('Steps'));
    expect(title()).toBe(`7 steps of ${id}`);
    // The first entry of the list is the way back.
    await choose('all stories');
    expect([title(), times()[0]]).toEqual(['4 steps today', '14:57:00']);
    unmount();
    // A run that is older than seven days can have the story too. It is not read, and that is said.
    const far = old(id, 9);
    const { server } = await open([far, second, ...newer(), atWork(id, 'CODE', 9)]);
    expect(title()).toBe('2 events today');
    await choose(id);
    await pass(SECOND);
    expect(title()).toBe(`At least 5 events of ${id}. Not all runs older than 7 days are read.`);
    expect(extra()).not.toContain(far.entry.run_id);
    // Of another run the list names an event that does not come. Both are said.
    const { entry: late } = server.runs.find((served) => served.entry.run_id === second.entry.run_id)!;
    Object.defineProperty(late, 'last_event_at', { value: new Date(START - DAY).toISOString() });
    await pass(20 * SECOND);
    expect(title()).toBe(`At least 5 events of ${id}. Not all runs older than 7 days are read. 1 run cannot be read in full.`);
    // With a harness that does not name the last events it is the same, and today has its own words.
    for (const { entry } of server.runs) delete entry.last_event_at;
    await pass(20 * SECOND);
    expect(title()).toBe(`At least 5 events of ${id}. Not all runs older than 7 days are read.`);
    await choose('all stories');
    expect(title()).toBe('At least 2 events today, in the runs of the last 7 days');
    const [now, week] = [START, START - 15 * HOUR - 7 * DAY];
    const of = (...runs: object[]) => { const { runs: mine, older } = runsOfWeek(runs as HarnessRunSummary[], now); return [mine.length, older.length]; };
    const entry = (created: number, last?: number | null, status = 'done') => ({ run_id: 'a', status, created_at: new Date(created).toISOString(), stories: {}, ...(last === undefined ? {} : { last_event_at: last && new Date(last).toISOString() }) });
    // Seven days before midnight, not finished, or with an event today. A run without any event has none of the story.
    expect([of(entry(week, week)), of(entry(week - 1, week)), of(entry(week - 1, week, 'paused')), of(entry(week - DAY, now)), of(entry(week - DAY, null)), of(entry(week)), of(entry(week - 1))])
      .toEqual([[1, 0], [0, 1], [1, 0], [1, 0], [0, 0], [1, 0], [0, 1]]);
    expect([undefined, null, 7, {}, [], 'soon', { toString: 1 }].map((created_at) => of({ ...entry(week, week), created_at }))).toEqual(Array(7).fill([0, 1]));
    cleanup();
    // Older runs that the Overview follows are here, so the number is exact.
    const { server: small } = await open([old(id, 12), old(id, 10), atWork(id, 'CODE', 9)]);
    await choose(id);
    expect(title()).toBe(`6 events of ${id}`);
    for (const { entry: one } of small.runs) delete one.last_event_at;
    await pass(20 * SECOND);
    expect(title()).toBe(`6 events of ${id}`);
  });

  it('counts an event of the whole run for a story that is alone in it', async () => {
    const two = run('KC-S9.5.1', [[20, 'run.run_submitted', { stories: ['KC-S9.5.1', 'KC-S9.5.2'] }], [19, 'story.story_started']], { more: ['KC-S9.5.2'] });
    const alone = run('KC-S9.5.3', [[10, 'run.run_submitted'], [9, 'story.story_started']]);
    // Of a run without any event of a story it is not known whose it is.
    await open([two, alone, dropped('KC-S9.5.4', 5)]);
    expect([title(), names().slice(1)]).toEqual(['6 events today', ['KC-S9.5.1', 'KC-S9.5.3']]);
    await choose('KC-S9.5.3');
    expect([title(), types(), cards()[1].querySelector('small')!.textContent]).toEqual(['2 events of KC-S9.5.3', ['story_started', 'run.run_submitted'], `whole run …${alone.entry.run_id.slice(-6)}`]);
    // As long as no other story has an event there.
    await choose('KC-S9.5.1');
    expect(title()).toBe('2 events of KC-S9.5.1');
    say(two, 'story.commit', {}, 'KC-S9.5.2');
    say(two, 'run.run_paused');
    await pass(3 * SECOND);
    expect([title(), types()]).toEqual(['1 event of KC-S9.5.1', ['story_started']]);
    await choose('KC-S9.5.2');
    expect([title(), types()]).toEqual(['1 event of KC-S9.5.2', ['commit']]);
  });

  it('asks only for the runs of the week that are not here, each once', async () => {
    const [a, b, c] = [old('KC-S9.6.1', 5), old('KC-S9.6.2', 4), old('KC-S9.6.1', 3)];
    const today = old('KC-S9.6.3', 2, [9, 'run.run_cancelled']);
    const { server } = await open([old('KC-S9.6.1', 20), a, b, c, today, ...newer(), atWork('KC-S9.6.1', 'CODE', 9)], true);
    const before = extra().length;
    const ids = (...runs: Served[]) => runs.map(({ entry }) => entry.run_id).sort();
    const asked = () => extra().slice(before).sort();
    await press();
    expect(asked()).toEqual(ids(today));
    await choose('KC-S9.6.1');
    await pass(SECOND);
    expect([asked(), title()]).toEqual([ids(a, b, c, today), 'At least 6 events of KC-S9.6.1. Not all runs older than 7 days are read.']);
    // Another story, all of them and the first one again need no more.
    for (const name of ['KC-S9.6.2', 'all stories', 'KC-S9.6.1']) await choose(name);
    await pass(61 * SECOND);
    expect(asked()).toEqual(ids(a, b, c, today));
    // Finished runs go on. The Overview gets no answer for them, so what is shown is what the drawer reads: not the events that are kept.
    const real = api().events.getMockImplementation();
    const mute = ids(today, c);
    api().events.mockImplementation((id: string, ...rest: unknown[]) => (mute.includes(id) && rest.length ? new Promise(() => undefined) : real(id, ...rest)));
    for (const one of [today, c]) {
      const entry = server.runs.find((served) => served.entry.run_id === one.entry.run_id)!.entry;
      entry.status = one.reply.status = 'running';
      say(one, 'story.answer_resumed');
    }
    await pass(9 * SECOND);
    expect([asked(), types().slice(0, 2)]).toEqual([ids(a, b, c, c, today, today), ['answer_resumed', 'phase.start']]);
    await choose('KC-S9.6.3');
    expect(types()).toEqual(['answer_resumed', 'run.run_cancelled', 'phase.end', 'story_started']);
  });

  it('says that the runs of a story are read, and when one cannot be', async () => {
    const id = 'KC-S9.7.1';
    const [good, bad] = [old(id, 4), old(id, 3)];
    const over = done('KC-S9.7.3', 30);
    const { server } = await open([good, bad, ...newer(), over, atWork(id, 'CODE', 9), atWork('KC-S9.7.2', 'REFINE', 5, [1, 'hai.search_started', { call: 1 }])]);
    const real = api().events.getMockImplementation();
    let give: (value: unknown) => void = () => undefined;
    let broken = true;
    api().events.mockImplementation((one: string, ...rest: unknown[]) => (one === bad.entry.run_id && broken ? new Promise((done) => { give = done; }) : real(one, ...rest)));
    const [all, asked] = [title(), 'HAI is asked now by KC-S9.7.2, for '];
    await choose(id);
    await pass(2 * SECOND);
    // What is here is shown, and no number. The sentence about HAI is about all stories and waits for nothing.
    expect([title(), types()]).toEqual([`Reading the events of ${id}…`, ['phase.start', 'story_started']]);
    expect(hai()).toMatch(asked);
    await act(async () => give({ success: true, data: { frames: {} } }));
    expect([title(), cards().length]).toEqual([`At least 4 events of ${id}. 1 run cannot be read in full.`, 4]);
    // The end of a run ends the call of no other run, and today has its own number.
    say(over, 'run.run_cancelled');
    await pass(9 * SECOND);
    expect(hai()).toMatch(asked);
    say(server.runs[0], 'story.reuse_check', { call: 1, candidates: [] });
    await pass(3 * SECOND);
    expect(hai()).toMatch(/^No call to HAI is running\. The last answer came \d s ago, for KC-S9\.7\.2\.$/);
    await choose('all stories');
    expect([all, title()]).toEqual(['10 events today', '12 events today']);
    // It is tried once more.
    broken = false;
    await choose(id);
    expect(title()).toMatch(/^At least 4 /);
    await pass(61 * SECOND);
    expect(title()).toBe(`6 events of ${id}`);
  });

  it('leaves the usual times all that they had', async () => {
    const four = [30, 31, 32, 33].map((hours) => runOf(DAK, WAY, { ended: START - hours * HOUR }));
    const guest = () => runOf(DAK, WAY.slice(0, 5), { since: START - 5 * MINUTE, story: 'KC-S9.8.1' });
    const usual = () => screen.getByTestId('flow-card-KC-S9.8.1').title.includes('usual 17 min');
    // Three runs of one story with more events than are kept for the usual times.
    const big = [6, 5, 4].map((days) => old('KC-S9.8.2', days));
    for (const { entry, frames } of big) for (let i = 0; i < 1700; i += 1) frames.push({ ...frames[0], event_id: `${entry.run_id}/${i}` });
    const young = runOf(DAK, WAY, { ended: START - 29 * HOUR });
    const runs = [...big, old('KC-S9.8.1', 3), ...four, young, ...newer(), guest()];
    const { unmount } = await open(runs, true);
    await steps(3);
    expect(usual()).toBe(true);
    const count = (served: Served) => extra().filter((id) => id === served.entry.run_id).length;
    await press();
    await choose('KC-S9.8.1');
    await steps(2);
    await choose('KC-S9.8.2');
    // Those of the usual times are not asked for again, neither now nor when the Overview is opened anew.
    expect([title(), [...four, young, ...big].map(count)]).toEqual(['5106 events of KC-S9.8.2', Array(8).fill(1)]);
    unmount();
    await open(runs, true);
    await steps(3);
    expect([usual(), [...four, young].map(count)]).toEqual([true, Array(5).fill(0)]);
    cleanup();
    // Two runs end while the drawer still reads them: what it gets then is not all of them.
    const fresh = 'SeKondBrainAILabs/another';
    const there = (served: Served) => { served.entry.repos = served.reply.repos = [fresh]; served.reply.stories[0].repo = fresh; return served; };
    const lates = [1, 2].map((minutes) => there(runOf(DAK, WAY, { ended: START - minutes * MINUTE })));
    const ends = lates.map(({ entry, reply, frames }) => ({ entry, reply, frames }));
    for (const one of lates) Object.assign(one, { entry: { ...one.entry, status: 'running' }, reply: { ...one.reply, status: 'running' }, frames: one.frames.slice(0, 2) });
    const { server } = await open([...[1, 2, 3].map((hours) => there(runOf(DAK, WAY, { ended: START - hours * HOUR }))), there(guest())]);
    const real = api().events.getMockImplementation();
    const held = new Map<string, () => void>();
    api().events.mockImplementation(async (id: string, ...rest: unknown[]) => {
      if (!lates.some(({ entry }) => entry.run_id === id)) return real(id, ...rest);
      if (rest.length) return { success: false };
      const now = await real(id);
      return held.has(id) ? now : new Promise((give) => { held.set(id, () => give(now)); });
    });
    server.runs.unshift(...lates);
    await steps(6);
    expect([lates.map(count), usual()]).toEqual([[1, 1], false]);
    lates.forEach((one, i) => Object.assign(one, ends[i]));
    const [first, second] = [...held.values()];
    // One answer comes before the list says that the run has ended, the other after it.
    first();
    await steps(6);
    second();
    await steps(2);
    expect([lates.map(count).every((calls) => calls > 1), usual()]).toEqual([true, true]);
  });

  it('forgets both choices when it is closed, and leaves nothing behind', async () => {
    const going = atWork('KC-S9.9.1', 'CODE', 9);
    const { server } = await open([old('KC-S9.9.1', 3), ...newer(), going], true);
    const timers = jest.getTimerCount();
    const closes = [() => press(within(panel()).getByRole('button', { name: 'Close' })), async () => { fireEvent.keyDown(choice(), { key: 'Escape' }); }, () => press()];
    for (const close of closes) {
      await press();
      expect([title(), chosen(), filter('All').getAttribute('aria-pressed')]).toEqual(['2 events today', 'all stories', 'true']);
      await press(filter('Steps'));
      await choose('KC-S9.9.1');
      await pass(3 * SECOND);
      expect(title()).toBe('4 steps of KC-S9.9.1');
      await close();
      expect(screen.queryByTestId('feature-bus')).toBeNull();
      // Not one timer more than before it was ever open.
      expect(jest.getTimerCount()).toBe(timers);
    }
    const before = extra().length;
    server.calls.length = 0;
    await pass(60 * SECOND);
    expect(extra().length).toBe(before);
    // The story view closes it as before, and it opens on all events again.
    await press();
    await choose('KC-S9.9.1');
    await press(screen.getByTestId('flow-card-KC-S9.9.1'));
    await press(screen.getByText('Open the story view'));
    await press(screen.getByRole('button', { name: '← Overview' }));
    expect(screen.queryByTestId('feature-bus')).toBeNull();
    await press();
    expect([title(), chosen()]).toEqual(['2 events today', 'all stories']);
  });

  it('keeps the story while its events come and its run leaves the list', async () => {
    const id = 'KC-S9.10.2';
    const going = atWork(id, 'CODE', 9);
    const { server } = await open([...newer(), going]);
    await choose(id);
    const card = cards()[1];
    say(going, 'story.commit');
    // A story in front of it in the list, and a new run of the same one.
    server.runs.unshift(dated(atWork('KC-S9.10.1', 'CODE', 1)), dated(atWork(id, 'PLAN', 2)));
    await steps(9);
    expect([title(), chosen(), names().slice(-2), types()]).toEqual([`5 events of ${id}`, id, ['KC-S9.10.1', id], ['commit', 'phase.start', 'story_started', 'phase.start', 'story_started']]);
    // The card stays the same one, so what was opened on it stays open.
    expect(cards()[4]).toBe(card);
    server.runs = server.runs.filter(({ reply }) => reply.stories[0].story_id !== id);
    await pass(20 * SECOND);
    expect([title(), chosen()]).toEqual([`5 events of ${id}`, id]);
  });

  it('shows an answer of HAI as a table', async () => {
    const long = `markdown_link_extractor${['f2e9bca8', 'e49d05dd', 'bd2917ec'].map((part) => `_repair_${part}`).join('')}`;
    const five = [find('heading_analysis', 0.131), find('HTML Heading Outline and Count Chain', 0.137, 'chain'), find(long, 0.13), find('a_repair_shop', 0.1), find('filter_names', 0.095)];
    await open([atWork('KC-S9.11.1', 'REFINE', 9, [5, 'story.reuse_check', { call: 1, seconds: 22.7, exists: false, suggested_strategy: 'make_new', candidates: [...five, find('last', 0)] }], [4, 'story.reuse_check', { candidates: [] }], [3, 'story.reuse_check_failed', { error: 'timed out' }])]);
    await press(filter('HAI'));
    const [failed, none, full] = cards();
    const rows = ['chain|HTML Heading Outline and Count Chain|0.14', 'skill|heading_analysis|0.13', 'skill|markdown_link_extractor (repair bd2917ec)|0.13', 'skill|a_repair_shop|0.10', 'skill|filter_names|0.10'];
    const text = 'HAI found nothing to reuse. The best fit is 0.14 of 1. The answer took 22 s.';
    expect(answer(full)).toEqual([text, ...rows]);
    expect([within(full).getByRole('table').querySelectorAll('thead th').length, full.querySelector('dl')]).toEqual([3, null]);
    // The sixth waits behind a button, as a value does.
    await press(within(full).getByRole('button', { name: '1 more' }));
    expect(answer(full)).toEqual([text, ...rows, 'skill|last|0.00']);
    await press(within(full).getByRole('button', { name: 'less' }));
    expect(answer(full)).toHaveLength(6);
    expect([answer(none), none.querySelector('table')]).toEqual([['HAI found nothing.'], null]);
    // Before planning the harness leaves out the finds that are not active and names them.
    expect([['skill-1'], [], null, 'word', 7, {}].map((inactive) => cardOf([], { inactive }).answer!.text)).toEqual(['HAI found nothing to reuse.', ...Array(5).fill('HAI found nothing.')]);
    // A call without an answer has its values as before.
    expect([failed.querySelector('dl')!.textContent, failed.querySelector('.ov-answer, table')]).toEqual(['error timed out', null]);
    const reuse = cardOf([find('a', 0.2), find('b', 0.9, 'chain', true)]).answer!;
    expect(reuse).toEqual({ text: 'HAI found something to reuse. The best fit is 0.90 of 1.', finds: [['chain', 'b, can be reused', '0.90'], ['skill', 'a', '0.20']] });
  });

  it('gives a broken answer of HAI plain words', async () => {
    const odd = [undefined, null, '', ' ', 0, -1, 1.01, 87, 'word', '0.5', [], [null], {}, { a: 1 }, true];
    const going = atWork('KC-S9.12.1', 'REFINE', 9);
    const calls = jest.spyOn(console, 'error');
    const tell = (payload: unknown) => { (say(going, 'story.reuse_check').data as any).payload = payload; };
    const good = () => ({ call: 1, seconds: 3, candidates: [find('a', 0.5)] }) as any;
    for (const value of odd) {
      tell(value);
      for (const key of ['candidates', 'seconds', 'exists', 'call', 'story_id', 'suggested_strategy']) tell({ ...good(), [key]: value });
      for (const key of ['name', 'confidence', 'artifact_type', 'reusable', 'skill_id']) tell({ ...good(), candidates: [{ ...good().candidates[0], [key]: value }] });
      tell({ ...good(), candidates: [value, find('a', 0.5), value] });
    }
    const page = () => [...panel().querySelectorAll('*')].flatMap((el) => [...el.attributes].map(({ value }) => value).concat(el.textContent!)).join('\n');
    await open([going]);
    for (const name of ['All', 'HAI']) {
      await press(filter(name));
      expect([cards().length, /undefined|NaN|\[object|\bnull\b/.exec(page())]).toEqual([70, null]);
    }
    const every = busEvents('r', going.frames).map((event) => busCard(event));
    expect(/undefined|NaN|\[object/.exec(JSON.stringify(every))).toBeNull();
    // Without a list it is shown like any other payload, and an entry that is none has a row.
    expect([null, 'word', {}].map((value) => cardOf(value)).map(({ answer: none, values }) => [none, values.find(([name]) => name === 'candidates')])).toEqual([[null, ['candidates', 'none']], [null, ['candidates', 'word']], [null, ['candidates', 'none']]]);
    expect(cardOf([null, find('a', 0.5), 7]).answer).toEqual({ text: 'HAI found nothing to reuse. The best fit is 0.50 of 1.', finds: [['skill', 'a', '0.50'], ['', 'without a name', 'not known'], ['', 'without a name', 'not known']] });
    const one = (name: unknown, confidence: unknown) => cardOf([find(name, confidence)]).answer!.finds[0].slice(1);
    expect([undefined, '0.5', 1.01, -0.1, 87, null].map((fit) => one('a', fit)[1])).toEqual(Array(6).fill('not known'));
    expect([[' ', 1], [7, 0]].map(([name, fit]) => one(name, fit))).toEqual([['without a name', '1.00'], ['without a name', '0.00']]);
    expect([1, 'yes', null].map((value) => cardOf([find('a', 0.5, 'skill', value)]).answer!)).toEqual(Array(3).fill({ text: 'HAI found nothing to reuse. The best fit is 0.50 of 1.', finds: [['skill', 'a', '0.50']] }));
    expect(cardOf([find('a', 87)]).answer!.text).toBe('HAI found nothing to reuse.');
    expect([-1, '3', 1e9].map((seconds) => cardOf([], { seconds }).answer!.text)).toEqual(Array(3).fill('HAI found nothing.'));
    expect(cardOf([], { seconds: 3 }).answer!.text).toBe('HAI found nothing. The answer took 3 s.');
    // Two hundred: five rows, and the others behind the button.
    cleanup();
    await open([atWork('KC-S9.12.2', 'REFINE', 9, [5, 'story.reuse_check', { candidates: Array.from({ length: 200 }, (_, i) => find(`n${i}`, i / 200)) }])]);
    expect([cards()[0].querySelectorAll('tbody tr').length, answer(cards()[0])[1]]).toEqual([5, 'skill|n199|0.99']);
    await press(within(cards()[0]).getByRole('button', { name: '195 more' }));
    expect(cards()[0].querySelectorAll('tbody tr')).toHaveLength(200);
    // A story whose id is no word cannot be chosen, and takes nothing off the list.
    cleanup();
    const strange = atWork('KC-S9.12.3', 'CODE', 9);
    for (const value of odd) (say(strange, 'story.commit').data as any).payload.story_id = value;
    await open([strange]);
    expect(names()).toEqual(['all stories', ' ', '0.5', 'KC-S9.12.3', 'word']);
    expect(calls).not.toHaveBeenCalled();
  });

  it('shows no secret, path, address or mail in a choice or an answer', async () => {
    const key = `sk-${'a1b2c3d4'.repeat(4)}`;
    const bad = [key, ['', 'Users', 'someone', 'work', 'notes.txt'].join('/'), 'https://host.example/x?token=abcdef123456', '10.9.8.7:4000', 'someone@example.org'];
    const going = atWork('KC-S9.13.1', 'CODE', 9);
    for (const word of bad) say(going, 'story.reuse_check', { candidates: [find(word, 0.5, word), find(bad.join(' '), 0.4)] }, `KC ${word}`);
    await open([old('KC-S9.13.2', 3), ...newer(), going]);
    const look = () => { for (const word of [key, 'someone', 'host.example', '10.9.8.7', 'example.org']) expect(panel().outerHTML).not.toContain(word); };
    look();
    expect(names()).toEqual(expect.arrayContaining(['KC [mail]', 'KC ***', 'KC notes.txt']));
    fireEvent.change(choice(), { target: { value: String(names().indexOf('KC [mail]') - 1) } });
    expect(title()).toBe('Reading the events of KC [mail]…');
    look();
    await pass(SECOND);
    expect([title(), chosen()]).toEqual(['1 event of KC [mail]', 'KC [mail]']);
    expect(answer(cards()[0])[1]).toBe('[mail]|[mail]|0.50');
    look();
  });

  it('speaks of the past while the harness is away, and of the next day at midnight', async () => {
    const id = 'KC-S9.14.1';
    const { server } = await open([old(id, 3), ...newer(), atWork(id, 'CODE', 9, [5, 'story.kemory_written'])]);
    server.down = true;
    await pass(20 * SECOND);
    await press(filter('Kemory'));
    expect(title()).toBe('1 Kemory event today until 15:00');
    const before = extra().length;
    await choose(id);
    await pass(20 * SECOND);
    // Its other runs cannot be asked for now.
    expect([title(), extra().length]).toEqual([`At least 1 Kemory event of ${id} until 15:00. Not every run was read.`, before]);
    jest.setSystemTime(START + DAY);
    await pass(6 * SECOND);
    expect(title()).toBe(`At least 1 Kemory event of ${id} until 15:00 on 23 Dec. Not every run was read.`);
    await choose('all stories');
    expect(title()).toBe('1 Kemory event on 23 Dec until 15:00');
    await choose(id);
    await press(filter('All'));
    server.down = false;
    await pass(30 * SECOND);
    expect(title()).toBe(`5 events of ${id}`);
    // At midnight the number of today begins again, and that of a story does not.
    cleanup();
    jest.setSystemTime(new Date(2026, 11, 23, 23, 59, 50));
    await open([...newer(), atWork(id, 'CODE', 9)]);
    await press(filter('Steps'));
    expect(title()).toBe('2 steps today');
    await choose(id);
    await pass(12 * SECOND);
    expect([title(), times()[0]]).toEqual([`2 steps of ${id}`, '23 Dec, 14:51:00']);
    await choose('all stories');
    expect([title(), box().textContent]).toEqual(['0 steps today', 'No step here.']);
  });

  it('has room for the choices in the narrow drawer', () => {
    // The choice of a story goes below the filters, and only the list gives way to them.
    expect(rule('.ov-pick')).toMatchObject({ flex: 'none', display: 'flex', 'flex-wrap': 'wrap', gap: '6px', padding: '7px 14px', 'overflow-wrap': 'anywhere' });
    expect(rule('.ov-pick > div')).toEqual({ display: 'flex', gap: '6px' });
    expect(rule('.ov-pick .ov-tool')).toEqual({ margin: '0', padding: '2px 10px' });
    expect(rule('.ov-pick select')).toMatchObject({ flex: '1 1 100px', 'min-width': '0' });
    // A long name breaks, and the fit stays in one line beside it.
    expect(rule('.ov-events')['overflow-wrap']).toBe('anywhere');
    // So does the kind, in one piece: it is a short word, and a long one is cut.
    expect(rule('.ov-events td:first-child')).toEqual({ 'max-width': '90px', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' });
    expect([rule('.ov-events table').width, rule('.ov-events td:last-child')]).toEqual(['100%', { 'padding-right': '0', 'text-align': 'right', 'white-space': 'nowrap' }]);
  });

  it('reads well in the light and in the dark theme', async () => {
    await open([atWork('KC-S9.15.1', 'REFINE', 9, [5, 'story.reuse_check', { candidates: [find('a', 0.5)] }])]);
    const read = () => [false, true].flatMap((dark) => {
      document.documentElement.classList.toggle('dark', dark);
      const texts = [choice(), ...panel().querySelectorAll('.ov-pick button, .ov-pick option, .ov-answer, td')];
      expect(texts.length).toBeGreaterThan(8);
      return texts.filter((el) => !(contrast(el) >= 4.5)).map((el) => [dark ? 'dark' : 'light', el.className, el.textContent]);
    });
    expect(read()).toEqual([]);
    await press(filter('HAI'));
    await choose('KC-S9.15.1');
    expect([filter('HAI').className, choice().className, read()]).toEqual(['ov-tool', 'on', []]);
    // The pressed filter and the chosen story stand out, and both are said in words too.
    expect(look(filter('HAI'), 'background', true)).not.toBe(look(filter('All'), 'background', true));
    expect(rule('.ov-pick .on')['font-weight']).toBe('600');
  });

  it('can be used with the keyboard and a screen reader', async () => {
    await open([atWork('KC-S9.16.1', 'REFINE', 9, [5, 'story.reuse_check', { candidates: [find('a', 0.5)] }])]);
    const group = within(panel()).getByRole('group', { name: 'Which events' });
    expect(within(group).getAllByRole('button').map((el) => el.textContent)).toEqual(['All', 'HAI', 'Kemory', 'Steps']);
    // Each is a real control, and they come before the list.
    const controls = [...panel().querySelectorAll<HTMLElement>('button, select, [tabindex]')];
    expect(controls.map((el) => el.getAttribute('aria-label') ?? el.textContent)).toEqual(['Close', 'All', 'HAI', 'Kemory', 'Steps', 'Which story', 'Events, the newest first']);
    expect(controls.every((el) => el.tabIndex === 0)).toBe(true);
    filter('HAI').focus();
    await press(filter('HAI'));
    expect(filter('HAI')).toHaveFocus();
    choice().focus();
    await choose('KC-S9.16.1');
    expect(choice()).toHaveFocus();
    // The names of the columns are for a screen reader only, as in the picture.
    expect(within(cards()[0]).getAllByRole('columnheader').map((el) => [el.textContent, el.firstElementChild!.className])).toEqual(['Kind', 'Name', 'Fit'].map((name) => [name, 'sr-only']));
    expect(panel().querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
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
