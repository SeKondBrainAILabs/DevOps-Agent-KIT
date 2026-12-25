/** Open questions of finished runs (KC-S2.1.19): which runs can have one, which are still open, and what the headline says. */
import { headlineAt } from '../../../shared/harness-headline';
import type { OverviewRun } from '../../../shared/harness-overview';
import { askedInList, laterRuns, questionsIn, runsToAsk, runsToCheck, withOpenOnly } from '../../../shared/harness-questions';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import { NOON, novemberRuns } from '../fixtures/harness/questionRuns';
import type { Served } from '../fixtures/harness/usualRuns';

const DAY = 24 * 60 * 60_000;
const runs = novemberRuns();
const list = runs.map(({ entry }) => entry);
const change = (id: string, more: Partial<HarnessRunSummary>) => list.map((entry) => (entry.run_id.endsWith(id) ? { ...entry, ...more } : entry));
const asRead = ({ reply: run, frames }: Served): OverviewRun => ({ run, frames, readAt: Infinity });
const run = (id: string) => asRead(runs.find(({ entry }) => entry.run_id.endsWith(id))!);
const storiesOf = new Map(runs.map(({ reply }) => [reply.run_id, reply.stories.map(({ story_id }) => story_id)]));
const short = (ids: string[]) => ids.map((id) => id.slice(-6));
/** The questions that are open at that time, by the runs of the list. */
const open = (entries = list, now = NOON) => runsToAsk(entries, now)
  .flatMap(({ run_id }) => withOpenOnly(run(run_id.slice(-6)), entries, storiesOf, now).run.stories.map(({ story_id }) => story_id));

describe('Open questions of finished runs (KC-S2.1.19)', () => {
  it('reads only finished runs with a blocked story', () => {
    expect(short(runsToAsk(list, NOON).map(({ run_id }) => run_id))).toEqual(['9cac64', '88e729', 'a4e327', 'bffe96', '024ff1', '41acbe']);
    for (const status of ['running', 'paused', 'awaiting_approval', 'cancelled']) {
      expect(short(runsToAsk(change('9cac64', { status }), NOON).map(({ run_id }) => run_id))).not.toContain('9cac64');
    }
    // Today a run is failed only when it could not be split into stories. The counts decide, and not that word.
    expect(short(runsToAsk(change('9cac64', { status: 'failed' }), NOON).map(({ run_id }) => run_id))).toContain('9cac64');
    // A run of 16 days ago is not read, whatever it holds.
    expect(short(runsToAsk(list, NOON + 0.7 * DAY).map(({ run_id }) => run_id))).toEqual(['9cac64', '88e729', 'a4e327', 'bffe96', '024ff1']);
    expect(runsToAsk([{ ...list[0], stories: undefined as never }], NOON)).toEqual([]);
  });

  it('knows a question by its story, its station and its time', () => {
    const [story, ...more] = questionsIn(run('9cac64'), NOON);
    expect(more).toEqual([]);
    // Its first question, at 07:15, was answered. This is the one that came after the answer.
    expect(story).toMatchObject({ story_id: 'KC-S1.2.2.7', station: 'review', since: Date.parse('2026-11-24T07:37:26Z'), ask: 'answer' });
    expect(story.questions).toEqual([expect.stringMatching(/^QA passed, but the Reviewer still blocks/)]);
    expect(questionsIn(run('024ff1'), NOON).map(({ story_id, station }) => `${story_id} ${station}`)).toEqual(['KC-S1.14.2 setup', 'KC-S1.14.3 setup']);
  });

  it('ends a question with a later run of the same story', () => {
    expect(open()).toEqual(['KC-S1.2.2.7']); // of the seven questions of the last 16 days
    // A later run that was cancelled does not count, as for the harness itself.
    expect(open(change('1569e0', { status: 'cancelled' }))).toEqual(['KC-S1.2.2.7', 'KC-S1.3.101']);
    expect(open(change('7eb725', { status: 'cancelled' }))).toEqual(['KC-S1.2.2.7', 'KC-S1.14.2', 'KC-S1.14.3']);
    // One that is over and was not read can hold the story; one that still goes is read by useHarnessLive.
    const left = (status: string) => withOpenOnly(run('9cac64'), [{ ...list[0], repos: undefined, status }], new Map(), NOON).run.stories.length;
    expect([left('done'), left('running')]).toEqual([0, 1]);
    // The runs to read are those that can still have the story, and none once a run with it was read.
    const check = (unread: string, entries = list) => short(runsToCheck(run('a4e327'), entries,
      new Map([...storiesOf].filter(([id]) => !unread.includes(id.slice(-6)))), NOON).map(({ run_id }) => run_id));
    expect(check('b87456 22ad9f 88e729 44f0d5 9cac64')).toEqual(['b87456', '22ad9f', '88e729']);
    expect([check('22ad9f'), check('b87456 88e729'), check('')]).toEqual([['22ad9f'], [], []]);
    expect(check('22ad9f', change('22ad9f', { status: 'running' }))).toEqual([]);
    expect(open(change('9cac64', { status: 'running' }))).toEqual([]); // its answer does not open the question of the run before it again
  });

  it('asks the later runs of the same repository in their order', () => {
    const later = (id: string, entries = list) => short(laterRuns(entries, questionsIn(run(id), NOON)[0]).map(({ run_id }) => run_id));
    expect(later('a4e327').slice(0, 5)).toEqual(['b87456', '22ad9f', '88e729', '1569e0', '219dd6']); // not 44f0d5, which was cancelled
    expect(later('a4e327')).toHaveLength(15);
    expect(later('bffe96')).toEqual(['9cac64']);
    expect(later('9cac64')).toEqual([]);
    // The same repository can be named by its path, and an older harness names none.
    expect(later('bffe96', change('d03ed5', { repos: ['/work/DevOps-Agent-KIT/'] }))).toEqual(['9cac64', 'd03ed5']);
    expect(later('9cac64', change('d03ed5', { repos: undefined }))).toEqual(['d03ed5']);
    // A question without a repository can be in any later run, and an answer that makes no sense is no error.
    const [question] = questionsIn(run('9cac64'), NOON);
    expect(laterRuns(list, { ...question, repo: null })).toHaveLength(11);
    expect(laterRuns(list, { ...question, repo: 5 as never })).toEqual([]);
    expect(later('9cac64', change('d03ed5', { repos: [null] as never }))).toEqual([]);
    expect(later('9cac64', change('d03ed5', { repos: 'cognition_os' as never }))).toEqual(['d03ed5']);
  });

  it('forgets a question after 14 days', () => {
    const asked = Date.parse('2026-11-24T07:37:26Z');
    expect(open(list, asked + 13 * DAY)).toEqual(['KC-S1.2.2.7']);
    expect(open(list, asked + 14 * DAY - 1)).toEqual(['KC-S1.2.2.7']); // its run began 14.4 days before
    expect(open(list, asked + 14 * DAY)).toEqual([]);
    expect(open(list, asked + 15 * DAY)).toEqual([]);
    expect(questionsIn(run('41acbe'), NOON)).toEqual([]); // of 10 November: its run is read, but the question is over
  });

  it('takes the questions that a newer harness names in the list', () => {
    const since = '2026-11-24T07:37:26.114000+00:00';
    const [entry] = change('9cac64', {}).filter(({ run_id }) => run_id.endsWith('9cac64'));
    const named = (blocked: HarnessRunSummary['blocked'], now = NOON) => askedInList({ ...entry, blocked }, now).flatMap((one) => questionsIn(one, now));
    expect(named([
      { id: 'KC-S1.2.2.7', since, later_run: null },
      { id: 'KC-S1.2.2.3', since, later_run: '20261127T210733-10719b' },
      { id: 'KC-S1.2.2.5', since: '2026-11-12T11:00:00+00:00', later_run: null },
      { id: 'KC-S1.2.2.8', since: null, later_run: null },
    ])).toEqual([
      expect.objectContaining({ story_id: 'KC-S1.2.2.7', ask: 'answer', startedAt: Date.parse(since), station: null }),
      expect.objectContaining({ story_id: 'KC-S1.2.2.8', ask: 'answer', startedAt: Date.parse(entry.created_at), station: null }),
    ]);
    expect(askedInList({ ...entry, blocked: [{ id: 'KC-S1.2.2.7', since, later_run: null }] }, NOON + 12 * DAY)).toEqual([]);
    expect([named([]), named(undefined)]).toEqual([[], []]);
    // One that no one can read does not take the others with it.
    expect(named([null, { since }, { id: 5, since }, { id: 'KC-S1.2.2.7', since, later_run: null }] as never)).toHaveLength(1);
  });

  it('does not say that nothing needs the user before that is known', () => {
    const at = (kinds: string[], more = {}) => {
      const stories = kinds.map((kind, i) => ({ kind, story_id: `KC-S1.3.${i}`, station: 'coder', since: NOON - 60_000, visits: [] }));
      const { needsYou, main, rest } = headlineAt({ stories: stories as never, now: NOON, ...more });
      return [needsYou, main + rest].filter(Boolean).join(' ');
    };
    expect(at(['work'])).toBe('1 story at work: KC-S1.3.0 is in Coder for 1 min. Nothing waits, nothing needs you.');
    expect(at(['work'], { unsure: true })).toBe('1 story at work: KC-S1.3.0 is in Coder for 1 min. Nothing waits.');
    expect(at(['waiting'], { unsure: true })).toBe('1 story waits: KC-S1.3.0 for 1 min. Nothing is at work.');
    expect(at(['work', 'work'])).toBe('2 stories at work, none waiting. Nothing needs you.');
    expect(at(['work', 'work'], { unsure: true })).toBe('2 stories at work, none waiting.');
    expect(at(['work', 'work'], { unsure: true, lastSeen: NOON })).toBe('2 stories were at work, none waited.');
    expect(at(['work', 'needs_you'], { unsure: true })).toBe('1 story needs you 1 story at work, none waiting.');
  });
});
