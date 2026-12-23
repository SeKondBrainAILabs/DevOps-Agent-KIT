/**
 * The headline of the Overview (KC-S2.1.11). The day in REAL_DAY is 23 December 2026 at 13:09:12 as
 * the harness's journals have it, and two real runs come from the fixture of harnessOverview.test.ts.
 * A time without a zone is local time, so the tests mean the same day in every time zone.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayText, durationText, headlineAt, isLate, isOldQuestion } from '../../../shared/harness-headline';
import type { Headline, HeadlineInput } from '../../../shared/harness-headline';
import { overviewAt } from '../../../shared/harness-overview';
import type { OverviewStory, OverviewVisit, Station } from '../../../shared/harness-overview';
import type { HarnessFrame, HarnessRun } from '../../../shared/harness-types';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-23T13:09:12');
const ROUND = { round: 0, tries: 1, change: 0, text: '', short: '' };
const VISIT: OverviewVisit = { station: 'setup', rawState: null, from: 0, to: 1, round: ROUND, mark: 'tick', sessions: [] };
/**
 * Middle time and 9 in 10 at three stations in the week before NOW, rounded, as the approved picture has
 * them. They are examples for these tests: headlineAt gets the usual times as an input.
 */
const USUAL = {
  setup: { usual: 15 * SECOND, nineInTen: 40 * SECOND },
  coder: { usual: 6.6 * MINUTE, nineInTen: 47.9 * MINUTE },
  qa: { usual: 22 * MINUTE, nineInTen: 45.5 * MINUTE },
};

function story(story_id: string, kind: OverviewStory['kind'], more: Partial<OverviewStory> = {}): OverviewStory {
  const run_id = more.run_id ?? `run of ${story_id}`;
  return {
    key: `${run_id}/${story_id}`, run_id, story_id, title: `Title of ${story_id}`, repo: null, kind, station: 'coder', rawState: null,
    since: NOW - 5 * MINUTE, startedAt: NOW - HOUR, round: ROUND, previous: null, back: false, reason: '',
    ask: kind === 'needs_you' ? 'answer' : null, questions: [], change: null, model: null, tokens: { in: 0, out: 0 },
    pr_url: null, prOpenedAt: null, visits: [VISIT], ...more,
  };
}

const times = (n: number, make: (i: number) => OverviewStory) => Array.from({ length: n }, (_, i) => make(i));
const working = (n: number) => times(n, (i) => story(`W${i}`, 'work'));
const waiting = (n: number) => times(n, (i) => story(`Q${i}`, 'waiting', { station: 'queue' }));
const oldQuestion = (id: string, asked: string) => story(id, 'needs_you', { since: Date.parse(asked) });
const OLD = [
  oldQuestion('KC-S1.13.15', '2026-11-05T13:25:23'),
  oldQuestion('KC-S5.1.1', '2026-11-07T23:33:01'),
  oldQuestion('KC-B9.1.1', '2026-11-11T00:32:06'),
];

const head = (stories: OverviewStory[], more: Partial<HeadlineInput> = {}) => headlineAt({ stories, now: NOW, ...more });
/** The first line, with the solid amber words in brackets. */
const first = ({ needsYou, main, rest }: Headline) => `${needsYou && `[${needsYou}] `}${main}${rest}`;
const second = (h: Headline) => h.second.map((part) => part.text).join('');
const toned = (h: Headline, tone: string) => h.second.filter((part) => part.tone === tone).map((part) => part.text);

type Row = [id: string, kind: OverviewStory['kind'], station: Station, since: string, prOpenedAt?: string, change?: OverviewStory['change']];
const REAL_ROWS: Row[] = [
  // The second change to its pull request failed on this day. The pull request is open, so no story failed.
  ['KC-S4.1.3', 'done', 'pr', '2026-12-23T01:38:44', '2026-12-22T15:56:00', { number: 2, state: 'failed' }],
  ['KC-S1.2.2.7', 'done', 'pr', '2026-12-23T00:31:14', '2026-12-23T00:31:14'],
  ['KC-S4.3.2', 'failed', 'refiner', '2026-12-23T02:23:45'],
  ['KC-S4.3.2', 'failed', 'refiner', '2026-12-23T02:59:36'],
  ['KC-S4.3.2', 'done', 'pr', '2026-12-23T05:27:34', '2026-12-23T05:27:34'],
  ['KC-S1.4.5', 'done', 'pr', '2026-12-23T06:18:34', '2026-12-23T06:18:34'],
  ['KC-S4.2.2', 'done', 'pr', '2026-12-23T07:18:52', '2026-12-23T07:18:52'],
  ['KC-S1.3.194', 'done', 'pr', '2026-12-23T07:59:28', '2026-12-23T07:59:28'],
  ['KC-S1.3.195', 'done', 'pr', '2026-12-23T08:44:22', '2026-12-23T08:44:22'],
  ['KC-S1.17.1', 'done', 'pr', '2026-12-23T09:55:30', '2026-12-23T09:55:30'],
  ['KC-S1.17.2', 'failed', 'planner', '2026-12-23T10:56:10'],
  ['KC-S1.17.2', 'cancelled', 'tests', '2026-12-23T11:41:41'],
  ['KC-S1.17.2', 'work', 'qa', '2026-12-23T11:59:26'],
  ['KC-S2.1.8', 'work', 'setup', '2026-12-23T13:06:58'],
];
const REAL_DAY = [
  ...OLD,
  // Proposals of November that nobody approved, cancelled in the morning.
  ...times(9, (i) => story(`KC-B9.${i}`, 'cancelled', { station: 'queue', since: Date.parse('2026-12-23T11:51:43'), visits: [] })),
  ...REAL_ROWS.map(([id, kind, station, since, opened, change = null], i) =>
    story(id, kind, { run_id: `R${i}`, station, since: Date.parse(since), prOpenedAt: opened ? Date.parse(opened) : null, change })),
];

/** The stories of a real run at a time (UTC), from the events and replies of the fixture. */
function real(runId: string, time: string): OverviewStory[] {
  const recorded = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
  const { created_at, stories, events, replies } = recorded.find((r: { run_id: string }) => r.run_id === runId);
  const now = Date.parse(time);
  const reply = (id: string | null) => replies.filter((r: string[]) => r[1] === id && Date.parse(r[0]) <= now).pop() ?? [];
  const run = {
    run_id: runId, created_at, status: reply(null)[2],
    stories: stories.map((id: string) => ({ story_id: id, title: id, state: reply(id)[2] ?? 'queued', reason: reply(id)[3] ?? '' })),
  } as HarnessRun;
  const frames = events.map(([timestamp, id, type, payload]: [string, string | null, string, object?]) => ({
    event: 'feature_bus', timestamp, data: { event_type: `kit.${type}`, timestamp, correlation_id: id, payload },
  })) as HarnessFrame[];
  return overviewAt({ runs: [{ run, frames, readAt: now }] }, now);
}

describe('Overview headline', () => {
  it('says that nothing is running and when the last story ended', () => {
    expect(first(head([]))).toBe('Nothing is running.');
    const ended = [
      story('A', 'failed', { since: NOW - 3 * HOUR }),
      // A change to its pull request ended long after that was opened.
      story('B', 'done', { since: NOW - 69 * MINUTE, prOpenedAt: NOW - 5 * HOUR }),
      story('C', 'cancelled', { since: NOW - 2 * HOUR }),
      story('D', 'cancelled', { since: NOW - MINUTE, visits: [] }),
      story('E', 'done', { since: null }),
    ];
    expect(first(head(ended))).toBe('Nothing is running. The last story ended 1 h 9 min ago.');
    expect(first(head([story('E', 'failed', { since: null })]))).toBe('Nothing is running.');
  });

  it('names the only story at work with its station, time and usual time', () => {
    const one = story('KC-S1.17.2', 'work', { station: 'qa', since: NOW - 51 * MINUTE });
    const h = head([one, story('A', 'done')], { usual: USUAL });
    expect(h.main).toBe('1 story at work: KC-S1.17.2 is in QA for 51 min');
    expect(h.rest).toBe(', usual 22 min. Nothing waits, nothing needs you.');
    expect(h.needsYou).toBe('');
    expect(first(head([one]))).toBe('1 story at work: KC-S1.17.2 is in QA for 51 min. Nothing waits, nothing needs you.');
    expect(first(head([story('X', 'work', { station: null, since: null })], { usual: USUAL })))
      .toBe('1 story at work: X. Nothing waits, nothing needs you.');
  });

  it('counts ten stories and names none', () => {
    const h = head([...working(6), ...waiting(4)], { usual: USUAL });
    expect(h.main).toBe('6 stories at work');
    expect(h.rest).toBe(', 4 waiting. Nothing needs you.');
    expect(first(head(working(10)))).toBe('10 stories at work, none waiting. Nothing needs you.');
    expect(first(head([...working(1), ...waiting(1)]))).toBe('1 story at work, 1 waiting. Nothing needs you.');
    expect(first(head(waiting(2)))).toBe('Nothing is at work, 2 waiting. Nothing needs you.');
    expect(first(head([...working(2), story('P', 'paused'), story('U', 'unknown', { station: null })])))
      .toBe('2 stories at work, none waiting, 1 paused, 1 in an unknown state. Nothing needs you.');
    expect(first(head([story('P', 'paused')]))).toBe('Nothing is at work, none waiting, 1 paused. Nothing needs you.');
  });

  it('names the only story when it waits', () => {
    const paused = real('20261222T223917-ece16b', '2026-12-22T22:52:30Z');
    expect(first(headlineAt({ stories: paused, now: Date.parse('2026-12-22T22:52:30Z') })))
      .toBe('1 story waits: KC-S4.3.2 for 44 s. Nothing is at work, nothing needs you.');
  });

  it('puts first how many stories and runs need the user', () => {
    const plan = story('P', 'needs_you', { ask: 'plan', station: 'gate' });
    const change = story('C', 'needs_you', { ask: 'resume_change' });
    const held = times(3, (i) => story(`H${i}`, 'needs_you', { ask: 'run', station: 'queue', run_id: 'held' }));
    const h = head([...working(4), ...waiting(2), plan]);
    expect(h).toMatchObject({ needsYou: '1 story needs you', main: '4 stories at work', rest: ', 2 waiting.' });
    expect(head([plan, change, story('B', 'needs_you')]).needsYou).toBe('3 stories need you');
    expect(head(held).needsYou).toBe('1 run needs you');
    expect(head([...held, plan]).needsYou).toBe('1 story and 1 run need you');
    // As on 21 December 2026 at 12:00, when nine proposals waited: here eight runs of one story and one of three.
    const nine = [...held, ...times(8, (i) => story('KC-B9.3', 'needs_you', { ask: 'run', station: 'queue', run_id: `held ${i}` }))];
    expect(first(head(nine))).toBe('[9 runs need you] Nothing is at work.');
    expect(head([...nine, plan, change]).needsYou).toBe('2 stories and 9 runs need you');
    expect(first(head([plan, ...working(1)]))).toBe('[1 story needs you] 1 story at work, none waiting.');
    expect(first(head([plan, ...waiting(1)]))).toBe('[1 story needs you] Nothing is at work, 1 waiting.');
  });

  it('shows the question of a finished run', () => {
    const stories = real('20261124T143032-a439db', '2026-11-24T16:04:00Z');
    expect(first(headlineAt({ stories, now: Date.parse('2026-11-24T16:04:00Z') }))).toBe('[1 story needs you] Nothing is at work.');
    const later = headlineAt({ stories, now: Date.parse('2026-12-23T09:00:00Z') });
    expect(first(later)).toMatch(/^Nothing is running\. The last story ended 28 days ago\. 1 old question still needs you\.$/);
  });

  it('names old questions in plain text and does not count them', () => {
    expect(first(head(OLD))).toBe('Nothing is running. 3 old questions still need you.');
    expect(first(head([...OLD, ...working(2)]))).toBe('2 stories at work, none waiting. 3 old questions still need you.');
    expect(first(head([...OLD, ...working(1)]))).toMatch(/^1 story at work: W0 .* Nothing waits, 3 old questions still need you\.$/);
    expect(first(head([...OLD, ...waiting(1)]))).toMatch(/^1 story waits: Q0 .* Nothing is at work, 3 old questions still need you\.$/);
    expect(first(head([...OLD, story('B', 'needs_you')]))).toBe('[1 story needs you] Nothing is at work. 3 old questions still need you.');
  });

  it('takes a question as old after 14 days, by the start of its run when nothing else is known', () => {
    const asked = (days: number, more = {}) => story('B', 'needs_you', { since: NOW - days * DAY, ...more });
    expect(head([asked(13)]).needsYou).toBe('1 story needs you');
    expect(head([asked(15)]).needsYou).toBe('');
    expect([asked(14), asked(13.99), asked(15, { ask: 'plan' })].map((s) => isOldQuestion(s, NOW))).toEqual([true, false, false]);
    // Before its events are read, overviewAt has no time for the question of a finished run.
    const run = {
      run_id: 'R', status: 'done', created_at: new Date('2026-11-05T12:05:52').toISOString(),
      stories: [{ story_id: 'KC-S1.13.15', title: '', state: 'blocked' }],
    } as unknown as HarnessRun;
    const h = head(overviewAt({ runs: [{ run, frames: [], readAt: NOW }] }, NOW));
    expect(first(h)).toBe('Nothing is running. 1 old question still needs you.');
    expect(second(h)).toMatch(/ · oldest question from 5 Nov$/);
    expect(head([asked(0, { since: null, startedAt: null })]).needsYou).toBe('1 story needs you');
  });

  it('names a run that is being split into stories', () => {
    expect(first(head([], { splitting: 1 }))).toBe('1 run is being split into stories.');
    expect(first(head(OLD, { splitting: 2 }))).toBe('2 runs are being split into stories. 3 old questions still need you.');
    expect(first(head(working(2), { splitting: 1 })))
      .toBe('2 stories at work, none waiting. Nothing needs you. 1 run is being split into stories.');
    expect(first(head(working(1), { splitting: 1 })))
      .toBe('1 story at work: W0 is in Coder for 5 min. Nothing waits, nothing needs you. 1 run is being split into stories.');
    expect(first(head(waiting(1), { splitting: 1 })))
      .toBe('1 story waits: Q0 for 5 min. Nothing is at work, nothing needs you. 1 run is being split into stories.');
    expect(first(head([story('B', 'needs_you')], { splitting: 1 })))
      .toBe('[1 story needs you] Nothing is at work. 1 run is being split into stories.');
    expect(first(head([...OLD, story('B', 'needs_you'), ...working(1)], { splitting: 2 })))
      .toBe('[1 story needs you] 1 story at work, none waiting. 3 old questions still need you. 2 runs are being split into stories.');
  });

  it('gives the lines of 23 December 2026 at 13:09', () => {
    const given = JSON.stringify(REAL_DAY);
    const h = head(REAL_DAY, { usual: USUAL, places: { used: 2, limit: 2 } });
    expect(first(h)).toBe('2 stories at work, none waiting. 3 old questions still need you.');
    expect(second(h)).toBe('2 of 2 places in use · today: 7 pull requests opened, 3 failed, 1 cancelled'
      + ' · 2 stories take longer than usual · oldest question from 5 Nov');
    expect(h.second.map((part) => part.tone)).toEqual(['plain', 'bad', 'plain', 'plain', 'late', 'plain']);
    expect(toned(h, 'bad')).toEqual(['3 failed']);
    expect(toned(h, 'late')).toEqual(['2 stories take longer than usual']);
    expect(JSON.stringify(REAL_DAY)).toBe(given);
  });

  it('gives the places only when the harness reports them', () => {
    // A place is also held by what is no story at work, such as a story that waits for a plan approval.
    expect(second(head(working(3), { places: { used: 4, limit: 5 } })))
      .toBe('4 of 5 places in use · today: 0 pull requests opened, 0 failed, 0 cancelled');
    expect(second(head([], { places: { used: 0, limit: 5 } }))).toMatch(/^0 of 5 places in use · today: /);
    for (const places of [null, undefined]) {
      expect(second(head(working(3), { places }))).toBe('today: 0 pull requests opened, 0 failed, 0 cancelled');
    }
  });

  it('counts the results from local midnight on, a failure only once it is final', () => {
    const on = (kind: OverviewStory['kind'], time: string) => {
      const since = Date.parse(time);
      return story(kind, kind, { since, prOpenedAt: kind === 'done' ? since : null });
    };
    const before = (['done', 'failed', 'cancelled'] as const).map((kind) => on(kind, '2026-12-22T23:59:59'));
    expect(second(head(before))).toBe('today: 0 pull requests opened, 0 failed, 0 cancelled');
    expect(head(before).second.map((part) => part.tone)).toEqual(['plain', 'plain', 'plain']);
    const after = (['done', 'failed', 'cancelled'] as const).map((kind) => on(kind, '2026-12-23T00:00:00'));
    expect(second(head([...before, ...after]))).toBe('today: 1 pull request opened, 1 failed, 1 cancelled');
    const again = after.map((s) => ({ ...s, run_id: 'second attempt', key: `second attempt/${s.story_id}` }));
    expect(second(head([...after, ...again]))).toBe('today: 2 pull requests opened, 2 failed, 2 cancelled');
    // The pull request of a story whose change is at work was opened all the same.
    const changing = story('C', 'work', { prOpenedAt: NOW - HOUR, change: { number: 1, state: 'work' } });
    expect(second(head([changing]))).toContain('today: 1 pull request opened, 0 failed');
    // A change that failed is no failed story, and a story without the time of its pull request is not counted.
    const unchanged = story('F', 'done', { since: NOW - HOUR, prOpenedAt: NOW - 2 * DAY, change: { number: 2, state: 'failed' } });
    expect(second(head([unchanged, story('G', 'done')]))).toBe('today: 0 pull requests opened, 0 failed, 0 cancelled');
    const failed = (time: string) => second(headlineAt({ stories: real('20261222T223917-ece16b', time), now: Date.parse(time) }));
    expect(failed('2026-12-22T22:52:30Z')).toContain(' 0 failed');
    expect(failed('2026-12-22T22:59:50Z')).toContain(' 1 failed');
  });

  it('names the late story, or counts them', () => {
    const slow = (id: string, minutes: number, kind: OverviewStory['kind'] = 'work') => story(id, kind, { station: 'qa', since: NOW - minutes * MINUTE });
    expect(second(head([slow('KC-S1.16.1', 46)], { usual: USUAL }))).toMatch(/ cancelled · KC-S1\.16\.1 takes longer than usual$/);
    // The late one is neither the first, nor the last, nor the one that is longest at its station.
    const among = [story('A', 'work'), story('B', 'work', { since: NOW - 47 * MINUTE }), slow('C', 46), slow('D', 5)];
    expect(toned(head(among, { usual: USUAL }), 'late')).toEqual(['C takes longer than usual']);
    expect(toned(head([slow('A', 46), slow('B', 50), slow('C', 45.5)], { usual: USUAL }), 'late')).toEqual(['2 stories take longer than usual']);
    expect(toned(head([slow('A', 46)]), 'late')).toEqual([]);
    expect(isLate(slow('A', 45.5), NOW, USUAL)).toBe(false);
    expect(isLate(slow('A', 46), NOW, USUAL)).toBe(true);
    for (const kind of ['needs_you', 'waiting', 'paused'] as const) expect(isLate(slow('A', 46, kind), NOW, USUAL)).toBe(false);
    expect(isLate(story('A', 'work', { station: 'review', since: 0 }), NOW, USUAL)).toBe(false);
    expect(isLate(story('A', 'work', { station: 'qa', since: null }), NOW, USUAL)).toBe(false);
  });

  it('dates the oldest of the old questions only', () => {
    expect(second(head([OLD[2], OLD[0], OLD[1]]))).toMatch(/ cancelled · oldest question from 5 Nov$/);
    expect(second(head([story('B', 'needs_you', { since: NOW - 3 * DAY })]))).toMatch(/ cancelled$/);
  });

  it('speaks of the past when the harness does not answer', () => {
    const asks = story('KC-S4.1.3', 'needs_you', { ask: 'plan', station: 'gate' });
    const inputs: Array<Partial<HeadlineInput> & { stories: OverviewStory[] }> = [
      { stories: [] },
      { stories: OLD },
      { stories: [story('A', 'failed')] },
      { stories: REAL_DAY },
      { stories: [...working(4), ...waiting(2), asks] },
      { stories: [asks, story('B', 'needs_you'), story('H', 'needs_you', { ask: 'run' })] },
      { stories: working(1) },
      { stories: [...working(1), ...OLD] },
      { stories: waiting(1) },
      { stories: waiting(3) },
      { stories: [story('P', 'paused'), story('U', 'unknown'), ...working(1)] },
      { stories: [], splitting: 1 },
      { stories: working(2), splitting: 2 },
    ];
    // The words that would say of a story, a run or a place that something is so now.
    const PRESENT = /\b(waits?|waiting|is|are|needs?|takes?|has|have|now|ago)\b|(?<!(was|were) )at work\b|(?<!were )in use/i;
    const both = (h: Headline) => `${first(h)} ${second(h)}`;
    for (const input of inputs) {
      const more = { usual: { ...USUAL, coder: { usual: MINUTE, nineInTen: 2 * MINUTE } }, places: { used: 5, limit: 5 }, ...input };
      expect(both(head(input.stories, more))).toMatch(PRESENT);
      expect(both(head(input.stories, { ...more, lastSeen: NOW - 2 * MINUTE }))).not.toMatch(PRESENT);
    }
    const off = (i: number) => first(head(inputs[i].stories, { ...inputs[i], usual: USUAL, lastSeen: NOW - 2 * MINUTE }));
    expect(off(0)).toBe('Nothing was running when last seen.');
    expect(off(1)).toBe('Nothing was running when last seen. 3 old questions still needed you.');
    expect(off(2)).toBe('Nothing was running when last seen. The last story ended 3 min before that.');
    expect(off(3)).toBe('2 stories were at work, none waited. 3 old questions still needed you.');
    expect(off(4)).toBe('[1 story needed you] 4 stories were at work, 2 waited.');
    expect(off(5)).toBe('[2 stories and 1 run needed you] Nothing was at work.');
    expect(off(6)).toBe('1 story was at work: W0 in Coder for 3 min, usual 6.6 min. Nothing waited, nothing needed you.');
    expect(off(7)).toBe('1 story was at work: W0 in Coder for 3 min, usual 6.6 min. Nothing waited, 3 old questions still needed you.');
    expect(off(8)).toBe('1 story waited: Q0 for 3 min. Nothing was at work, nothing needed you.');
    expect(off(9)).toBe('Nothing was at work, 3 waited. Nothing needed you.');
    expect(off(10)).toBe('1 story was at work, none waited, 1 paused, 1 in an unknown state. Nothing needed you.');
    expect(off(11)).toBe('1 run was being split into stories.');
    expect(off(12)).toBe('2 stories were at work, none waited. Nothing needed you. 2 runs were being split into stories.');
  });

  it('counts the results of the day it last saw the harness', () => {
    const seen = head(REAL_DAY, { places: { used: 2, limit: 2 }, usual: USUAL, now: NOW + HOUR, lastSeen: NOW });
    expect(second(seen)).toBe('2 of 2 places were in use · today: 7 pull requests opened, 3 failed, 1 cancelled'
      + ' · 2 stories took longer than usual · oldest question from 5 Nov');
    const nextDay = head(REAL_DAY, { places: { used: 2, limit: 2 }, usual: USUAL, now: NOW + 12 * HOUR, lastSeen: NOW });
    expect(second(nextDay)).toBe(second(seen).replace('today', 'on 23 Dec'));
    const asked = story('B', 'needs_you', { since: NOW - 14 * DAY + HOUR });
    expect(head([asked], { now: NOW + 2 * HOUR, lastSeen: NOW }).needsYou).toBe('1 story needed you');
    expect(second(head([working(1)[0]], { usual: USUAL, now: NOW + 9 * HOUR, lastSeen: NOW }))).toMatch(/ cancelled$/);
  });

  it('writes times and days in a short form', () => {
    const texts: Array<[number, string]> = [
      [-1, '0 s'], [59_999, '59 s'], [65 * SECOND, '1 min'], [66 * SECOND, '1.1 min'], [4.95 * MINUTE, '4.9 min'], [599 * SECOND, '9.9 min'],
      [10.9 * MINUTE, '10 min'], [HOUR - 1, '59 min'], [HOUR, '1 h 0 min'], [69 * MINUTE, '1 h 9 min'], [2 * DAY - 1, '47 h 59 min'], [2 * DAY, '2 days'],
    ];
    for (const [ms, text] of texts) expect(durationText(ms)).toBe(text);
    expect(dayText(Date.parse('2026-11-05T00:00:00'))).toBe('5 Nov');
    expect(dayText(Date.parse('2026-12-31T23:59:59'))).toBe('31 Dec');
    const months = Array.from({ length: 12 }, (_, i) => dayText(new Date(2026, i, 7).getTime()));
    expect(months.join()).toBe('7 Jan,7 Feb,7 Mar,7 Apr,7 May,7 Jun,7 Jul,7 Aug,7 Sep,7 Oct,7 Nov,7 Dec');
  });

  it('says each fact whatever stands beside it', () => {
    const plans = times(5, (i) => story(`P${i}`, 'needs_you', { ask: 'plan', station: 'gate' }));
    const runs = ['a', 'a', 'b'].map((run_id, i) => story(`H${i}`, 'needs_you', { ask: 'run', station: 'queue', run_id }));
    const asking: Array<[who: string, asks: OverviewStory[]]> = [
      ['', []], ['1 story', plans.slice(0, 1)], ['2 runs', runs], ['5 stories and 2 runs', [...runs, ...plans]],
    ];
    const results = [
      ...times(7, (i) => story(`D${i}`, 'done', { prOpenedAt: NOW - 5 * MINUTE })),
      ...times(6, (i) => story(`F${i}`, 'failed')), ...times(5, (i) => story(`C${i}`, 'cancelled')),
    ];
    const others = [
      { paused: 0, unknown: 0, ended: false }, { paused: 5, unknown: 0, ended: false }, { paused: 0, unknown: 5, ended: false },
      { paused: 0, unknown: 0, ended: true },
    ];
    const mixes = [0, 1, 6].flatMap((w) => [0, 1, 5].flatMap((q) => [0, 1, 5].flatMap((old) => [0, 1, 2].flatMap((splitting) =>
      asking.flatMap(([who, asks]) => others.flatMap((other) => [false, true].map((offline) => ({ w, q, old, splitting, who, asks, offline, ...other }))))))));
    const several = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    for (const { w, q, old, splitting, who, asks, paused, unknown, ended, offline } of mixes) {
      const stories = [
        ...times(old, (i) => oldQuestion(`O${i}`, '2026-11-05T13:25:23')), ...(ended ? results : []), ...waiting(q), ...asks,
        ...times(paused, (i) => story(`Z${i}`, 'paused')), ...times(unknown, (i) => story(`U${i}`, 'unknown')), ...working(w),
      ];
      const usual = { coder: { usual: MINUTE, nineInTen: 2 * MINUTE } };
      const h = head(stories, { splitting, usual, places: { used: 1, limit: 2 }, lastSeen: offline ? NOW : null });
      const is = (present: string, past: string) => (offline ? past : present);
      const going = w + q + paused + unknown;
      const named = going === 1 && !who;
      const idle = !going && !who && !splitting;
      const facts: Array<[text: string, stands: boolean]> = [
        [several(w, 'story', 'stories') + is(' at work', w === 1 ? ' was at work' : ' were at work'), w > 0],
        [`Nothing ${is('is', 'was')} at work`, !w && (going > 0 || who !== '')],
        [`, ${q || 'none'} ${is('waiting', 'waited')}`, going > 0 && !named],
        [`, ${paused} paused`, paused > 0],
        [`, ${unknown} in an unknown state`, unknown > 0],
        [w ? `: W0 ${is('is in', 'in')} Coder for 5 min, usual 1 min` : ': Q0 for 5 min', named],
        [`${several(old, 'old question')} still ${is(old === 1 ? 'needs' : 'need', 'needed')} you`, old > 0],
        [`othing ${is('needs', 'needed')} you.`, going > 0 && !who && !old],
        [`${several(splitting, 'run')} ${splitting === 1 ? is('is', 'was') : is('are', 'were')} being split into stories`, splitting > 0],
        [`Nothing ${is('is', 'was')} running`, idle],
        [`The last story ended 5 min ${is('ago', 'before that')}.`, idle && ended],
        [`1 of 2 places ${is('in use', 'were in use')} · today: `, true],
        [`today: ${ended ? '7 pull requests opened, 6 failed, 5' : '0 pull requests opened, 0 failed, 0'} cancelled`, true],
        [`${w === 1 ? 'W0' : `${w} stories`} ${is(w === 1 ? 'takes' : 'take', 'took')} longer than usual`, w > 0],
        [' · oldest question from 5 Nov', old > 0],
      ];
      const text = `${h.main}${h.rest} ${second(h)}`;
      const wrong = facts.filter(([fact, stands]) => text.includes(fact) !== stands).map(([fact]) => fact);
      expect({ text, wrong }).toEqual({ text, wrong: [] });
      expect(h.needsYou).toBe(who && `${who} ${is(who === '1 story' ? 'needs' : 'need', 'needed')} you`);
    }
  });
});
