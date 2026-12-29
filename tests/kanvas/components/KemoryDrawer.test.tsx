/** The Kemory drawer of the Overview: what was looked up and used, the notes, the summaries and the failures of today (KC-S2.1.24). */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { BUS_FILTERS, busEvents } from '../../../shared/harness-bus';
import { kemoryCard, kemoryNumbers, kemoryRows } from '../../../shared/harness-kemory';
import { atWork, done, run, serve, START, type Row } from '../fixtures/harness/panelRuns';
import { DAK, framesOf, MINUTE, runOf, WAY, type Event, type Served } from '../fixtures/harness/usualRuns';

const SECOND = 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const api = () => (window as any).api.harness;
let written = 0;
/** One more event of the run, of its first story or, for `run.`, of the run itself. */
function say(served: Served, type: string, payload: Record<string, unknown> = {}, story: unknown = served.reply.stories[0].story_id, at = Date.now()) {
  const [frame] = framesOf(served.entry.run_id, [[at, `kit.${type}`, type.startsWith('run.') ? null : (story as string), payload]]);
  written += 1;
  served.frames.push({ ...frame, event_id: `${served.entry.run_id}/more-${written}` });
  return frame;
}
/** The list names the last event of the run, as the harness does since KC-S1.3.212. */
function dated(served: Served): Served {
  const last = () => served.frames.map(({ timestamp }) => timestamp).filter((time) => typeof time === 'string').sort().pop() ?? null;
  return { ...served, entry: Object.defineProperty({ ...served.entry }, 'last_event_at', { enumerable: true, configurable: true, get: last }) };
}
const button = (name = 'Kemory') => screen.getByRole('button', { name, description: /today/ });
const press = async (el: HTMLElement = button()) => {
  fireEvent.click(el);
  await pass(100);
};
/** Open the tab on these runs, the oldest first, and then the drawer. */
async function open(runs: Served[], shut = false) {
  const server = serve(runs.map(dated).reverse());
  api().events = jest.fn(api().events);
  const page = render(<CodingView />);
  await pass(3 * SECOND);
  if (!shut) await press();
  return { server, ...page };
}
const panel = () => screen.getByTestId('kemory');
const box = () => screen.getByTestId('bus-events');
const title = () => screen.getByTestId('bus-count').textContent;
const rows = () => [...box().querySelectorAll('li')];
const text = (el: Element | null) => el?.textContent ?? null;
/** The name of a row and what stands beside it, without the time. */
const heads = () => rows().map((el) => [...el.firstElementChild!.children].slice(0, -1).map(text).join('|'));
const answers = (el: Element) => [...el.querySelectorAll('.ov-answer')].map(text);
const found = (el: Element) => [...el.querySelectorAll('tbody tr')].map((row) => [text(row.querySelector('td')!.firstChild as Element), text(row.querySelector('small')), text(row.lastElementChild)].join('|'));
const filter = (name: string) => within(panel()).getByRole('button', { name });
const scroll = (top: number) => {
  box().scrollTop = top;
  fireEvent.scroll(box());
};
/** The runs that were asked for by the drawer or for the usual times: the Overview names a cursor, be it null. */
const extra = () => api().events.mock.calls.filter((args: unknown[]) => args.length === 1).map(([id]: string[]) => id) as string[];
/** Ten finished runs of yesterday: the Overview follows them, and no older finished run. */
const newer = () => Array.from({ length: 10 }, (_, i) => done(`KC-S8.1.${i}`, 24 * 60 - i));
/** A run of days ago that ended today, so only the drawer reads it. */
const old = (id: string, ...then: Row[]) => run(id, [[4000, 'story.story_started'], ...then, [6, 'run.run_cancelled']], { status: 'cancelled', state: 'cancelled' });

const uuid = (n: number) => `${n.toString(16).padStart(8, '0')}-5d0a-4fd9-ac5e-1b38c942e8ff`;
/** A lookup as an older harness records it, and one with what each memory is (KC-S1.3.215). */
const bare = (ids: unknown, query: unknown = `${DAK} KC-S9.1.1 KC-S9.1.1 The board remembers`) => ({ ids, query });
const full = (...memories: Record<string, unknown>[]) => ({ ...bare(memories.map(({ id }) => id)), memories, received: 5, left_out: 0, seconds: 1.2 });
const memory = (n: number, more: object = {}) => ({ id: uuid(n), title: `Memory ${n}`, date: '2026-11-17T10:59:15.994173+00:00', score: 0.7712, ...more });
const note = (kind: unknown, role: unknown, words: unknown) => ({ agent: `kit-${role}`, kind, role, round: 0, text: words, memory_id: uuid(99), namespace_tag: 'x' });
const APPROVED = note('handoff', 'reviewer', 'Review approved the change.');
/** The rows of the events of one run, one a second. */
const made = (...events: [type: string, payload?: unknown, story?: string | null][]) =>
  kemoryRows(busEvents('r1', framesOf('r1', events.map(([type, payload, story = 'KC-S9.1.1'], i) => [START + i * SECOND, `kit.${type}`, story, payload] as Event))), START);

/**
 * 23 December up to 13:09:12, a run a line: letters are the memories that a lookup found, `>` stands before those that were
 * named, `?` is a wrong id, `+` a plain approval, `-` another note, and `.` the summary.
 */
const REAL = [
  'ab->ab--++++ .', 'cdef cegh cegh .', 'cide cide cide .', 'cdej---++++ .', 'kld->k-++++ .', 'cmedl--++++ .', 'nom- ?>n-++++ .', 'dpl--++++ .',
  'dqcp--++++ .', 'rdcls->rs-- rdcl->rdc-- .', 'rtdcl->tr-- .', 'rdclu--',
];

const sheet = (...files: string[]) => postcss.parse(files.map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n'));
/** What panels.css says of this selector. */
function rule(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  sheet('panels').walkRules((one) => { if (one.selectors.includes(selector)) one.walkDecls(({ prop, value }) => { found[prop] = value; }); });
  return found;
}

describe('Kemory drawer of the Overview (KC-S2.1.24)', () => {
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

  it('counts the real 23 December', () => {
    const midnight = new Date(2026, 11, 23).getTime();
    const events = REAL.flatMap((line, i) => {
      const of = (part: string): [string, object] => {
        if (part === '?') return ['story.memory_citation_unknown', { ids: ['z'] }];
        if (part === '.') return ['run.kemory_written', {}];
        if (part === '+' || part === '-') return ['story.blackboard_note', part === '+' ? APPROVED : note('decision', 'planner', 'A plan')];
        return part[0] === '>' ? ['story.memory_cited', { ids: [...part.slice(1)] }] : ['story.kemory_recalled', bare([...part])];
      };
      const all: [string, object][] = [['story.kemory_recalled', bare(['y'])], ...line.match(/>?[a-u]+|[-+.?]/g)!.map(of)];
      // The first one is of the day before.
      return busEvents(`r${i}`, framesOf(`r${i}`, all.map(([type, payload], n) => [midnight + (n ? n * SECOND : -1), `kit.${type}`, type.startsWith('run.') ? null : `KC-${i}`, payload])));
    });
    const all = kemoryRows(events, midnight);
    expect(kemoryNumbers(all)).toBe('17 lookups, 67 memories found, 11 used, 55 notes, 0 failures, 1 wrong memory id');
    expect(all.filter(({ kind }) => kind === 'summary')).toHaveLength(11);
  });

  it('opens with the numbers of today and says what used means', async () => {
    const going = atWork('KC-S9.1.1', 'REFINE', 9);
    await open([going]);
    expect(title()).toBe('0 lookups, 0 memories found, 0 used, 0 notes, 0 failures today');
    // Nothing is no fault.
    expect([text(box()), panel().querySelector('.bad, [role="alert"]')]).toEqual(['No lookup, note, summary or failure here.', null]);
    expect(text(screen.getByTestId('kemory-about'))).toBe('Found is not used: used is what the Refiner named. What a model itself asks Kemory is not recorded.');
    for (const [name, one] of [['Looked up', 'lookup'], ['Notes', 'note'], ['Summaries', 'summary'], ['Failures', 'failure'], ['All', 'lookup, note, summary or failure']]) {
      await press(filter(name));
      expect(text(box())).toBe(`No ${one} here.`);
    }
    say(going, 'story.kemory_recalled', bare([uuid(1)]));
    say(going, 'story.memory_cited', { ids: [uuid(1)] });
    say(going, 'story.blackboard_note', APPROVED);
    say(going, 'story.kemory_recall_failed', { error: 'HTTP 502' });
    // The wait for the memory of the machine is no event of Kemory, and what nobody knows is in the FeatureBus drawer.
    for (const type of ['story_waiting_for_memory', 'story_memory_wait_ended', 'memory_wait_skipped', 'kemory_dreamed', 'commit']) say(going, `story.${type}`);
    await pass(3 * SECOND);
    expect([title(), rows().length]).toEqual(['1 lookup, 1 memory found, 1 used, 1 note, 1 failure today', 3]);
  });

  it('shows a lookup with what is known of each memory', async () => {
    // The repository can be a local path.
    const mixed = { ...full(memory(3), memory(4, { title: null }), { id: uuid(5) }, memory(6, { date: null }), memory(7, { score: undefined })), query: '/srv/my work/app KC-S9.1.1 KC-S9.1.1 The board remembers' };
    await open([atWork('KC-S9.1.1', 'REFINE', 9, [5, 'story.kemory_recalled', bare([uuid(1), uuid(2)])], [4, 'story.kemory_recalled', full(memory(1), memory(2))], [3, 'story.memory_cited', { ids: [uuid(2)] }], [2, 'story.kemory_recalled', mixed], [1, 'story.kemory_recalled', bare([])])]);
    const [none, some, all, ids] = rows();
    expect(heads()).toEqual(['Looked up|0 found, 0 used', 'Looked up|5 found, 0 used', 'Looked up|2 found, 1 used', 'Looked up|2 found, 0 used']);
    const question = '“The board remembers”';
    expect([answers(all), found(all)]).toEqual([[question], ['Memory 1|17 Nov, relevance 0.77|not used', 'Memory 2|17 Nov, relevance 0.77|used']]);
    // An older harness records only the ids. That is said there, and only there.
    expect([answers(ids), found(ids)]).toEqual([[question, 'Only the ids are recorded, without title, date and relevance.'], ['00000001||not used', '00000002||not used']]);
    expect(answers(some)).toEqual([question, 'Of 1 memory only the id is recorded, without title, date and relevance.']);
    expect(found(some)).toEqual(['Memory 3|17 Nov, relevance 0.77|not used', '00000004|17 Nov, relevance 0.77|not used', '00000005||not used', 'Memory 6|relevance 0.77|not used', 'Memory 7|17 Nov|not used']);
    expect([answers(none), none.querySelector('table')]).toEqual([[question], null]);
    expect([text(all.querySelector('.ov-way span')), text(all.querySelector('small')), text(all.querySelector('time')), all.querySelector('time')!.title]).toEqual(['Refiner and Planner', 'KC-S9.1.1', '14:56:00', '23 Dec']);
    // The text of a memory cannot be asked for yet.
    expect(within(box()).queryAllByRole('button')).toEqual([]);
  });

  it('marks as used only what was named for this lookup', async () => {
    const [a, b] = ['KC-S9.2.1', 'KC-S9.2.2'];
    const two = run(a, [[30, 'story.story_started']], { more: [b] });
    const again = atWork(a, 'REFINE', 20);
    const at = (minutes: number) => START - minutes * MINUTE;
    const ids = [uuid(1), uuid(2)];
    say(two, 'story.memory_cited', { ids }, a, at(29));
    say(two, 'story.kemory_recalled', bare(ids), a, at(28));
    say(two, 'story.kemory_recalled', bare(ids), b, at(27));
    say(two, 'story.memory_cited', { ids: [uuid(1)] }, b, at(26));
    say(two, 'story.kemory_recalled', bare(ids), b, at(25));
    say(two, 'story.memory_cited', { ids: [uuid(2), uuid(2), uuid(3)] }, b, at(24));
    say(again, 'story.kemory_recalled', bare(ids), a, at(15));
    say(two, 'story.memory_cited', { ids: [uuid(1)] }, a, at(10));
    await open([two, again]);
    const used = () => rows().map((el) => found(el).map((one) => (one.endsWith('|used') ? 1 : 0)).join(''));
    // The newest first: another run, the second and the first lookup of the other story, and the one whose second memory was named only before it.
    expect([used(), title()]).toEqual([['00', '01', '10', '10'], '4 lookups, 8 memories found, 3 used, 0 notes, 0 failures today']);
    expect(heads()).toEqual(['Looked up|2 found, 0 used', ...Array(3).fill('Looked up|2 found, 1 used')]);
    expect(rows().map((el) => text(el.querySelector('small')))).toEqual([a, b, b, a]);
  });

  it('turns a row to used without a jump, and holds still when scrolled', async () => {
    const going = atWork('KC-S9.3.1', 'REFINE', 9, [5, 'story.kemory_recalled', full(memory(1), memory(2))], [4, 'story.blackboard_note', APPROVED]);
    await open([going]);
    const [, before] = rows();
    scroll(300);
    say(going, 'story.memory_cited', { ids: [uuid(2)] });
    say(going, 'story.blackboard_note', APPROVED);
    say(going, 'story.blackboard_note', note('decision', 'refiner', 'Refined.'));
    await pass(3 * SECOND);
    const go = within(panel()).getByRole('button', { name: /newest/ });
    // What is on the page says what is known by now, at its place, and the new one waits.
    expect([heads(), rows()[1] === before, box().scrollTop, text(go)]).toEqual([['Note, handover|2 times', 'Looked up|2 found, 1 used'], true, 300, 'Go to the newest, 1 new']);
    expect(found(before).map((one) => one.split('|')[2])).toEqual(['not used', 'used']);
    expect(title()).toBe('1 lookup, 2 memories found, 1 used, 3 notes, 0 failures today');
    await press(go);
    expect([heads()[0], box().scrollTop]).toEqual(['Note, decision', 0]);
  });

  it('shows the notes with their kind in words and folds plain approvals', async () => {
    const [a, b] = [atWork('KC-S9.4.1', 'REVIEW', 40), atWork('KC-S9.4.2', 'REVIEW', 40)];
    const passed = (round: number) => note('handoff', 'qa-functional', `Functional QA round ${round} passed.`);
    const all: [Served, object][] = [
      [a, note('decision', 'refiner', 'Refined.')], [a, note('interface-change', 'planner', 'Touches a.ts.')], [a, note('blocker', 'coder', 'It is blocked.')], [a, note('finding', 'qa-visual', 'It failed.')],
      [a, note('new_kind', 'test-writer', 'Written.')], [a, note('finding', 'qa-functional', 'Functional QA round 1 failed: AC1.')], [a, note('finding', 'qa-functional', 'Functional QA round 1 failed: AC1.')],
      [a, passed(0)], [a, passed(10)], [a, passed(10)], [a, APPROVED], [b, APPROVED], [a, APPROVED], [a, APPROVED], [a, note('handoff', 'coder', 'Changed.')], [a, APPROVED],
    ];
    all.forEach(([served, payload], i) => say(served, 'story.blackboard_note', payload as Record<string, unknown>, undefined, START - (30 - i) * MINUTE));
    await open([a, b]);
    const list = rows().map((el, i) => [heads()[i].replace('Note, ', ''), text(el.querySelector('.ov-way span')), text(el.querySelector('time')), answers(el)[0]].join(' / ')).reverse();
    expect(list).toEqual([
      'decision / Refiner / 14:30:00 / Refined.', 'what it will touch / Planner / 14:31:00 / Touches a.ts.', 'blocked / Coder / 14:32:00 / It is blocked.', 'finding / QA / 14:33:00 / It failed.',
      'new kind / Test writer / 14:34:00 / Written.', 'finding / QA / 14:35:00 / Functional QA round 1 failed: AC1.', 'finding / QA / 14:36:00 / Functional QA round 1 failed: AC1.', 'handover / QA / 14:37:00 / Functional QA round 0 passed.',
      'handover|2 times / QA / 14:39:00 / Functional QA round 10 passed.', 'handover / Reviewer / 14:41:00 / Review approved the change.', 'handover|3 times / Reviewer / 14:43:00 / Review approved the change.',
      'handover / Coder / 14:44:00 / Changed.', 'handover / Reviewer / 14:45:00 / Review approved the change.',
    ]);
    // Each note counts, also the folded ones.
    expect(title()).toMatch(/ 16 notes, /);
    // Nothing is folded into a failure, no failure is folded, and one between two notes keeps them apart.
    expect(made(['story.blackboard_note', APPROVED], ['story.kemory_blackboard_failed', APPROVED], ['story.blackboard_note', APPROVED]).map(({ times }) => times)).toEqual([1, 1, 1]);
  });

  it('shows the summary of a run with its stories', async () => {
    const two = run('KC-S9.5.10', [[4000, 'story.story_started'], [30, 'run.kemory_written', { memory_id: uuid(1), namespace: 'x' }]], { more: ['KC-S9.5.9'] });
    say(two, 'story.commit', {}, 'KC-S9.5.9', START - 4000 * MINUTE);
    const none = run('KC-S9.5.3', [[20, 'run.kemory_written']]);
    await open([two, none]);
    expect(heads()).toEqual(['Run summary saved', 'Run summary saved']);
    expect(rows().map((el) => [answers(el), text(el.querySelector('small'))])).toEqual([[[], `whole run …${none.entry.run_id.slice(-6)}`], [['KC-S9.5.9, KC-S9.5.10'], `whole run …${two.entry.run_id.slice(-6)}`]]);
    expect(title()).toBe('0 lookups, 0 memories found, 0 used, 0 notes, 0 failures today');
  });

  it('shows each failure and each wrong id in red', async () => {
    const error = 'HTTP 502: Bad gateway';
    const all: [string, object][] = [
      ['story.kemory_recall_failed', { error }], ['story.kemory_blackboard_failed', { op: 'read', error }], ['story.kemory_blackboard_failed', { op: 'write', error }], ['story.kemory_blackboard_failed', { op: 'write', error }],
      ['run.kemory_write_failed', { error }], ['run.kemory_share_failed', { error }], ['story.kemory_tag_dropped', { error }], ['story.kemory_other_failed', {}],
      ['story.memory_citation_unknown', { ids: [uuid(1), 'a sentence'] }], ['story.memory_citation_unknown', { ids: [uuid(1), 'a sentence'] }],
    ];
    await open([atWork('KC-S9.6.1', 'REFINE', 30, ...all.map(([type, payload], i): Row => [20 - i, type, payload as Record<string, unknown>]))]);
    const names = ['A lookup failed', 'Reading the notes failed', 'Saving a note failed', 'Saving a note failed', 'Saving a run summary failed', 'Sharing a run summary failed', 'Kemory refused the tag of a note', 'kemory other failed', 'Wrong memory id', 'Wrong memory id'];
    expect([heads().reverse(), rows().map((el) => el.classList.contains('bad'))]).toEqual([names, Array(10).fill(true)]);
    // The whole id: a wrong one can begin like one that was found.
    const wrong = `The lookup had not found what was named: ${uuid(1)}, a sentence.`;
    expect(rows().map((el) => answers(el)[0]).reverse()).toEqual([...Array(7).fill(error), 'No reason is recorded.', wrong, wrong]);
    // A wrong id is no failure of Kemory, so it has a number of its own.
    expect(title()).toBe('0 lookups, 0 memories found, 0 used, 0 notes, 8 failures, 4 wrong memory ids today');
    // It is not used, even if a lookup had it, and without ids it is one.
    const odd = made(['story.kemory_recalled', bare([uuid(1)])], ['story.memory_citation_unknown', { ids: [uuid(1)] }], ['story.memory_citation_unknown']);
    expect(kemoryNumbers(odd)).toBe('1 lookup, 1 memory found, 0 used, 0 notes, 0 failures, 2 wrong memory ids');
  });

  it('has filters that show one kind and change no number', async () => {
    const going = atWork('KC-S9.7.1', 'REFINE', 30, [9, 'story.kemory_recalled', bare([uuid(1)])], [8, 'story.blackboard_note', APPROVED], [7, 'run.kemory_written'], [6, 'story.kemory_recall_failed']);
    await open([going]);
    const [before, numbers] = [extra().length, title()];
    const kinds = { 'Looked up': 'Looked up|1 found, 0 used', Notes: 'Note, handover', Summaries: 'Run summary saved', Failures: 'A lookup failed' };
    for (const [name, head] of Object.entries(kinds)) {
      await press(filter(name));
      expect([heads(), title(), filter(name).getAttribute('aria-pressed'), filter('All').getAttribute('aria-pressed')]).toEqual([[head], numbers, 'true', 'false']);
    }
    await press(filter('All'));
    expect(heads()).toEqual(Object.values(kinds).reverse());
    expect(extra()).toHaveLength(before);
  });

  it('draws the 70 newest and the rest as a number', async () => {
    const many = Array.from({ length: 80 }, (_, i): Row => [100 - i, 'story.blackboard_note', note('decision', 'planner', `Plan ${i}`)]);
    await open([atWork('KC-S9.8.1', 'REFINE', 300, [200, 'story.kemory_recall_failed'], [199, 'story.kemory_recalled', bare([uuid(1)])], ...many)]);
    expect([rows().length, answers(rows()[0])[0], text(box().lastElementChild)]).toEqual([70, 'Plan 79', '12 older records not shown']);
    expect(title()).toBe('1 lookup, 1 memory found, 0 used, 80 notes, 1 failure today');
    // What went wrong early on such a day is found by its filter, and another filter begins at the top.
    scroll(300);
    await press(filter('Failures'));
    expect([heads(), box().scrollTop]).toEqual([['A lookup failed'], 0]);
  });

  it('opens long texts and many memories on a click', async () => {
    const long = 'word '.repeat(1000).trim();
    await open([atWork('KC-S9.9.1', 'REFINE', 30, [9, 'story.kemory_recalled', { ...full(...Array.from({ length: 200 }, (_, i) => memory(i))), query: long }], [8, 'story.blackboard_note', note('decision', 'planner', long)], [7, 'story.blackboard_note', note('decision', 'planner', 'x'.repeat(300))])]);
    const [short, words, look] = rows();
    expect([short.querySelector('button'), answers(short)[0]!.length]).toEqual([null, 300]);
    expect([answers(words)[0]!.length, answers(look)[0]!.length, found(look).length, answers(words)[0]!.at(-1)]).toEqual([300, 300, 5, '…']);
    await press(within(words).getByRole('button', { name: 'all of it' }));
    expect(answers(words)).toEqual([long]);
    await press(within(words).getByRole('button', { name: 'less' }));
    expect(answers(words)[0]).toHaveLength(300);
    await press(within(look).getByRole('button', { name: '195 more' }));
    expect([answers(look), found(look).length]).toEqual([[`“${long}”`], 200]);
  });

  it('gives broken events plain words', async () => {
    const odd = [undefined, null, '', ' ', 0, -1, 1.01, 87, 'word', '0.5', [], [null], [[1]], {}, { a: 1 }, { toString: 1 }, true];
    const going = atWork('KC-S9.10.1', 'REFINE', 9);
    const calls = jest.spyOn(console, 'error');
    const good: [string, () => any][] = [
      ['story.kemory_recalled', () => full(memory(1))], ['story.memory_cited', () => ({ ids: [uuid(1)] })], ['story.memory_citation_unknown', () => ({ ids: [uuid(1)] })],
      ['story.blackboard_note', () => note('decision', 'planner', 'Plan')], ['run.kemory_written', () => ({ memory_id: uuid(1) })], ['story.kemory_blackboard_failed', () => ({ op: 'read', error: 'HTTP 502' })],
    ];
    for (const value of odd) {
      for (const [type, payload] of good) {
        (say(going, type).data as any).payload = value;
        for (const key of [...Object.keys(payload()), 'story_id']) say(going, type, { ...payload(), [key]: value });
      }
      for (const key of ['id', 'title', 'date', 'score']) say(going, 'story.kemory_recalled', full(memory(1, { [key]: value })));
      say(going, 'story.kemory_recalled', { ...bare([value, uuid(1), uuid(1), value]), memories: [value, memory(1), memory(1)] });
      say(going, 'story.memory_citation_unknown', { ids: [value] });
    }
    // JSON brings no undefined, so the pure functions get the same events once more.
    const every = kemoryRows(busEvents('r', going.frames), 0);
    expect(/undefined|NaN|\[object|null/.exec(JSON.stringify(every.map((row) => ({ ...kemoryCard(row), found: kemoryCard(row).found?.map(({ name, about }) => name + about) ?? [] }))) + kemoryNumbers(every))).toBeNull();
    await open([going]);
    const page = () => [...panel().querySelectorAll('*')].flatMap((el) => [...el.attributes].map(({ value }) => value).concat(el.textContent!)).join('\n');
    for (const name of ['All', 'Looked up', 'Notes', 'Summaries', 'Failures']) {
      await press(filter(name));
      expect([rows().length > 0, /undefined|NaN|\[object|\bnull\b/.exec(page())]).toEqual([true, null]);
      if (name === 'Looked up') expect(heads()).toContain('Looked up|What it found is not recorded');
    }
    const one = (more: object) => { const { name, about } = kemoryCard(made(['story.kemory_recalled', full(memory(1, more))])[0]).found![0]; return `${name}|${about}`; };
    expect([null, '0.5', 1.01, -0.1, 87, 0, 1].map((score) => one({ score }))).toEqual([...Array(5).fill('Memory 1|17 Nov'), 'Memory 1|17 Nov, relevance 0.00', 'Memory 1|17 Nov, relevance 1.00']);
    expect([null, 7, 'May 5', '2026-13-45', {}].map((date) => one({ date }))).toEqual(Array(5).fill('Memory 1|relevance 0.77'));
    expect([one({ id: null, title: ' ' }), one({ title: { a: 1 } })]).toEqual(['without an id|17 Nov, relevance 0.77', '00000001|17 Nov, relevance 0.77']);
    expect(kemoryCard(made(['story.kemory_recalled', full({ id: uuid(1), title: 'A title' })])[0]).found).toEqual([{ id: uuid(1), name: 'A title', about: '', bare: false }]);
    // An id twice is one memory, and no list is not the same as nothing found.
    const twice = made(['story.kemory_recalled', bare([uuid(1), uuid(1)])]);
    expect([kemoryCard(twice[0]).found!.length, kemoryNumbers(twice)]).toEqual([1, '1 lookup, 1 memory found, 0 used, 0 notes, 0 failures']);
    expect([null, 'word', {}].map((ids) => kemoryCard(made(['story.kemory_recalled', bare(ids)])[0]).found)).toEqual([null, null, null]);
    expect(kemoryCard(made(['story.blackboard_note', note(null, { a: 1 }, ['x'])])[0])).toEqual({ name: 'Note, of no kind', who: 'a role without a name', text: 'It has no text.', found: [] });
    expect([[7, uuid(1)], [], null].map((ids) => kemoryCard(made(['story.memory_citation_unknown', { ids }])[0]).text.split(': ')[1])).toEqual([`without an id, ${uuid(1)}.`, 'without an id.', 'without an id.']);
    expect(calls).not.toHaveBeenCalled();
  });

  it('shows no secret, path, address or mail', async () => {
    const key = `sk-${'a1b2c3d4'.repeat(4)}`;
    const bad = [key, ['', 'Users', 'someone', 'work', 'notes.txt'].join('/'), 'https://host.example/x?token=abcdef123456', '10.9.8.7:4000', 'someone@example.org'];
    const going = atWork('KC-S9.11.1', 'CODE', 9);
    going.entry.run_id = going.reply.run_id = 'run-of-someone@example.org';
    for (const word of [...bad, bad.join(' ')]) {
      say(going, 'story.kemory_recalled', { ...full(memory(1, { id: word, title: word }), memory(2, { title: '', id: `${word} ` })), query: word });
      say(going, 'story.blackboard_note', note(word, word, word), `KC ${word}`);
      say(going, 'story.kemory_blackboard_failed', { op: word, error: word });
      say(going, 'story.memory_citation_unknown', { ids: [word] });
      say(going, 'run.kemory_written');
    }
    await open([going]);
    expect(rows()).toHaveLength(30);
    for (const word of [key, 'someone', 'host.example', '10.9.8.7', 'example.org']) expect(panel().outerHTML).not.toContain(word);
  });

  it('says that runs are read, and when one cannot be', async () => {
    const [good, bad] = [old('KC-S9.12.1', [30, 'story.blackboard_note', APPROVED]), old('KC-S9.12.2', [30, 'story.kemory_recalled', bare([uuid(1), uuid(2)])], [29, 'story.memory_cited', { ids: [uuid(2)] }])];
    // This one ended days ago, so it is not read while the last events are named.
    const past = run('KC-S9.12.4', [[4500, 'story.story_started'], [4000, 'run.run_cancelled']], { status: 'cancelled', state: 'cancelled' });
    const { server, unmount } = await open([past, good, bad, ...newer(), atWork('KC-S9.12.3', 'CODE', 9, [8, 'story.kemory_recalled', bare([uuid(1)])])], true);
    const real = api().events.getMockImplementation();
    let give: (value: unknown) => void = () => undefined;
    let broken = true;
    api().events.mockImplementation((id: string, ...rest: unknown[]) => (id === bad.entry.run_id && broken ? new Promise((end) => { give = end; }) : real(id, ...rest)));
    await press();
    await pass(2 * SECOND);
    // What is here is shown, and no number. It is not said that there is none before all is read.
    expect([title(), heads()]).toEqual(['Reading the events of today…', ['Looked up|1 found, 0 used']]);
    await press(filter('Failures'));
    expect(text(box())).toBe('Not read yet.');
    await press(filter('All'));
    await act(async () => give({ success: false }));
    expect(title()).toBe('At least 1 lookup, 1 memory found, 0 used, 1 note, 0 failures today. 1 run cannot be read in full.');
    // Tried once more, it is here. A run that leaves the list stays until the drawer is closed.
    broken = false;
    await pass(61 * SECOND);
    expect(title()).toBe('2 lookups, 3 memories found, 1 used, 1 note, 0 failures today');
    server.runs = server.runs.filter(({ entry }) => entry.run_id !== good.entry.run_id);
    await pass(20 * SECOND);
    expect([title(), rows().length]).toEqual(['2 lookups, 3 memories found, 1 used, 1 note, 0 failures today', 3]);
    // Later events of a run can be missing, so it is not said that nothing of it was used.
    Object.defineProperty(server.runs.find(({ entry }) => entry.run_id === bad.entry.run_id)!.entry, 'last_event_at', { value: new Date(START).toISOString() });
    await pass(20 * SECOND);
    expect([heads().filter((head) => head !== 'Note, handover'), found(rows()[1])]).toEqual([['Looked up|1 found, 0 used', 'Looked up|2 found'], ['00000001||not known', '00000002||used']]);
    expect(extra()).not.toContain(past.entry.run_id);
    // A harness that does not name the last events.
    for (const { entry } of server.runs) delete entry.last_event_at;
    await pass(20 * SECOND);
    expect(title()).toBe('At least 2 lookups, 3 memories found, 1 used, 1 note, 0 failures today, in the runs of the last 7 days');
    // Before the first answer of the harness.
    unmount();
    api().listRuns = () => new Promise(() => undefined);
    render(<CodingView />);
    await press();
    expect([title(), text(box())]).toEqual(['Reading the events of today…', 'Not read yet.']);
  });

  it('speaks of the past while the harness is away, and of the next day at midnight', async () => {
    const going = atWork('KC-S9.13.1', 'REFINE', 9, [5, 'story.kemory_recalled', bare([uuid(1)])]);
    const { server } = await open([going]);
    server.down = true;
    await pass(20 * SECOND);
    const numbers = '1 lookup, 1 memory found, 0 used, 0 notes, 0 failures';
    expect([title(), rows().length]).toEqual([`${numbers} today until 15:00`, 1]);
    jest.setSystemTime(START + DAY);
    await pass(6 * SECOND);
    expect(title()).toBe(`${numbers} on 23 Dec until 15:00`);
    server.down = false;
    await pass(30 * SECOND);
    expect([title(), rows().length]).toEqual(['0 lookups, 0 memories found, 0 used, 0 notes, 0 failures today', 0]);
    say(going, 'story.memory_cited', { ids: [uuid(1)] });
    say(going, 'story.blackboard_note', APPROVED);
    await pass(3 * SECOND);
    // What was looked up yesterday belongs to yesterday.
    expect([title(), heads()]).toEqual(['0 lookups, 0 memories found, 0 used, 1 note, 0 failures today', ['Note, handover']]);
  });

  it('is open alone, and closes as the other drawer does', async () => {
    const going = atWork('KC-S9.14.1', 'CODE', 9, [5, 'story.kemory_recalled', bare([uuid(1)])]);
    await open([going], true);
    const timers = jest.getTimerCount();
    const drawers = () => ['feature-bus', 'kemory'].filter((id) => screen.queryByTestId(id));
    const state = () => [drawers(), button('FeatureBus').getAttribute('aria-pressed'), button().getAttribute('aria-pressed')];
    await press(button('FeatureBus'));
    expect([state(), document.activeElement]).toEqual([[['feature-bus'], 'true', 'false'], screen.getByTestId('feature-bus')]);
    // Opening one closes the other, and the focus goes with it.
    await press();
    expect([state(), document.activeElement]).toEqual([[['kemory'], 'false', 'true'], panel()]);
    // What lies under it is hidden, as under the other one.
    expect(screen.getByTestId('coding-overview')).toHaveClass('beside');
    await press(button('FeatureBus'));
    expect([state(), document.activeElement]).toEqual([[['feature-bus'], 'true', 'false'], screen.getByTestId('feature-bus')]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect([drawers(), document.activeElement]).toEqual([[], button('FeatureBus')]);
    for (const close of [() => press(filter('Close')), async () => { fireEvent.keyDown(filter('Notes'), { key: 'Escape' }); }, () => press()]) {
      await press();
      await press(filter('Notes'));
      await close();
      expect([drawers(), document.activeElement, jest.getTimerCount()]).toEqual([[], button(), timers]);
    }
    // Closed it asks for nothing. The filter is forgotten.
    const before = extra().length;
    await pass(30 * SECOND);
    expect(extra()).toHaveLength(before);
    await press();
    expect(filter('All')).toHaveAttribute('aria-pressed', 'true');
    // The terminal leaves it open, the story view and the board close it.
    await press(screen.getByRole('button', { name: 'Terminal' }));
    expect(drawers()).toEqual(['kemory']);
    await press(screen.getByRole('button', { name: 'Terminal' }));
    await press(screen.getByTestId('flow-card-KC-S9.14.1'));
    await press(screen.getByText('Open the story view'));
    await press(screen.getByRole('button', { name: '← Overview' }));
    expect(drawers()).toEqual([]);
    await press();
    await press(screen.getByRole('button', { name: 'Board' }));
    expect(screen.queryByRole('button', { name: 'Kemory' })).toBeNull();
    await press(screen.getByRole('button', { name: 'Overview' }));
    expect(drawers()).toEqual([]);
  });

  it('leaves the FeatureBus drawer what it had, and asks for no run twice', async () => {
    const late = runOf(DAK, WAY, { ended: START - 14 * HOUR });
    const find = { name: 'a', confidence: 0.5, artifact_type: 'skill' };
    const going = atWork('KC-S9.15.1', 'REFINE', 9, [5, 'story.triage_notes', { candidates: [find] }], [4, 'story.reuse_check', { candidates: [find] }], [3, 'story.kemory_recalled', bare([uuid(1)])]);
    const four = [30, 31, 32, 33].map((hours) => runOf(DAK, WAY, { ended: START - hours * HOUR }));
    serve([...four, late, ...newer(), going].map(dated).reverse());
    const real = api().events;
    let go: () => void = () => undefined;
    // The usual times read this run as the drawers are opened.
    api().events = jest.fn((id: string, ...rest: unknown[]) => (id !== late.entry.run_id ? real(id, ...rest) : new Promise((give) => { go = () => give(real(id)); })));
    render(<CodingView />);
    await pass(SECOND);
    const asked = () => extra().filter((id) => id === late.entry.run_id).length;
    expect(asked()).toBe(1);
    await press(button('FeatureBus'));
    await pass(SECOND);
    expect([title(), asked()]).toEqual(['Reading the events of today…', 1]);
    await act(async () => go());
    await pass(SECOND);
    const bus = () => screen.getByTestId('feature-bus');
    const before = bus().innerHTML;
    expect([title(), asked(), box().getAttribute('aria-label')]).toEqual([`${late.frames.length - 1 + 5} events today`, 1, 'Events, the newest first']);
    // Only an answer of HAI has a table, and a type that only begins like a step is none.
    expect(rows().slice(0, 3).map((el) => el.querySelectorAll('table').length)).toEqual([0, 1, 0]);
    expect(BUS_FILTERS.filter(([, , types]) => types.test('kit.story.triage_notes')).map(([name]) => name)).toEqual(['All']);
    await press();
    expect([title(), asked()]).toEqual(['1 lookup, 1 memory found, 0 used, 0 notes, 0 failures today', 1]);
    await press(button('FeatureBus'));
    expect([bus().innerHTML === before, asked()]).toEqual([true, 1]);
    // They have it too.
    expect(screen.getByTestId('flow-card-KC-S9.15.1').title).toMatch(/usual/);
  });

  it('has its room in the narrow drawer', () => {
    // The filters go into a second line, a title breaks, and used keeps its place beside it.
    expect(rule('.ov-pick.ov-kemory > div')).toEqual({ 'flex-wrap': 'wrap' });
    expect(rule('.ov-events .ov-kemory td')).toEqual({ 'max-width': 'none', color: 'var(--ov-text)', 'white-space': 'normal' });
    expect(rule('.ov-events .ov-kemory td + td')).toEqual({ width: '66px', color: 'var(--ov-soft)', 'white-space': 'nowrap' });
    // Those of the other drawer are as they were.
    expect([rule('.ov-pick > div'), rule('.ov-events td + td')]).toEqual([{ display: 'flex', gap: '6px' }, { color: 'var(--ov-text)' }]);
    expect(rule('.ov-events b')['font-family']).toBe('var(--f-mono)');
  });

  it('reads well in the light and in the dark theme', async () => {
    const { server } = await open([atWork('KC-S9.16.1', 'REFINE', 9, [5, 'story.kemory_recalled', full(memory(1), memory(2), { id: uuid(3) })], [4, 'story.memory_cited', { ids: [uuid(1)] }], [3, 'story.blackboard_note', note('decision', 'planner', 'x'.repeat(301))], [2, 'story.kemory_recall_failed', { error: 'gone' }], [1, 'run.kemory_written'])]);
    const read = () => [false, true].flatMap((dark) => {
      document.documentElement.classList.toggle('dark', dark);
      const texts = [button(), ...panel().querySelectorAll('*')].filter((el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()));
      expect(texts.length).toBeGreaterThan(40);
      return texts.filter((el) => !(contrast(el) >= 4.5)).map((el) => [dark ? 'dark' : 'light', el.className, el.textContent]);
    });
    expect(read()).toEqual([]);
    // Used is green and heavier, and it is said in words too.
    const [used, not] = [...box().querySelectorAll('td:last-child')];
    expect([look(used, 'color') === look(not, 'color'), rule('.ov-events .ov-kemory .used')['font-weight'], text(used), text(not)]).toEqual([false, '600', 'used', 'not used']);
    server.down = true;
    await pass(20 * SECOND);
    expect(read()).toEqual([]);
  });

  it('can be used with the keyboard and a screen reader', async () => {
    await open([atWork('KC-S9.17.1', 'REFINE', 9, [5, 'story.kemory_recalled', full(...[1, 2, 3, 4, 5, 6].map((n) => memory(n)))])]);
    expect(screen.getByRole('region', { name: 'Kemory' })).toBe(panel());
    const controls = [...panel().querySelectorAll<HTMLElement>('button, [tabindex="0"]')];
    expect(controls.map((el) => el.getAttribute('aria-label') ?? el.textContent)).toEqual(['Close', 'All', 'Looked up', 'Notes', 'Summaries', 'Failures', 'Records, the newest first', '1 more']);
    expect(controls.every((el) => el.tabIndex === 0)).toBe(true);
    expect(within(panel()).getByRole('group', { name: 'Which records' })).toContainElement(filter('Notes'));
    expect(within(box()).getAllByRole('columnheader').map((el) => [text(el), el.firstElementChild!.className])).toEqual([['Memory', 'sr-only'], ['Used', 'sr-only']]);
    const more = () => within(box()).getByRole('button', { name: /more|less/ });
    more().focus();
    expect(more()).toHaveAttribute('aria-expanded', 'false');
    await press(more());
    expect([more() === document.activeElement, more().getAttribute('aria-expanded')]).toEqual([true, 'true']);
    // Nothing is read aloud by itself.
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
