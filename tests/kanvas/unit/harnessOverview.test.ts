/**
 * The state of all stories for the Overview (KC-S2.1.10). The fixture holds the events of six real
 * runs, cut to the fields that are used; times are UTC. What no run had yet is written by hand below.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { overviewAt, STATION_NAMES } from '../../../shared/harness-overview';
import type { OverviewRun, OverviewStory, OverviewVisit } from '../../../shared/harness-overview';
import type { HarnessFrame, HarnessRun } from '../../../shared/harness-types';

type Row = [time: string, story: string | null, type: string, payload?: Record<string, unknown>];
type Reply = [time: string, story: string | null, state: string, reason?: string];
interface Recorded { run_id: string; created_at: string; stories: string[]; events: Row[]; replies: Reply[] }

const FIXTURE = join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json');
const recorded: Recorded[] = JSON.parse(readFileSync(FIXTURE, 'utf8'));

const NO_USE = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
const ENGINES = {
  refiner: { model: 'kit-planner' },
  planner: { model: 'kit-builder-large' },
  'test-writer': { model: 'kit-builder-large' },
  coder: { model: 'kit-builder' },
  reviewer: { model: 'kit-reviewer' },
};

/** The bus events as harness_get_events gives them. */
function framesOf(runId: string, rows: Row[]): HarnessFrame[] {
  return rows.map(([timestamp, story, type, payload], i) => ({
    schema_version: '1',
    event: 'feature_bus',
    event_id: `${runId}#${i}`,
    timestamp,
    data: {
      run_id: runId,
      event_type: `kit.${type}`,
      timestamp,
      correlation_id: story,
      payload: { ...(story ? { story_id: story } : {}), ...payload },
    },
  }));
}

/** harness_get_run as it answered at `now`. */
function replyAt(run: Recorded, now: number): HarnessRun {
  const past = run.replies.filter(([time]) => Date.parse(time) <= now);
  const status = past.filter(([, story]) => story === null).pop();
  return {
    run_id: run.run_id,
    status: (status?.[2] ?? 'running') as HarnessRun['status'],
    created_at: run.created_at,
    role_totals: {},
    totals: NO_USE,
    stories: run.stories.map((id) => {
      const last = past.filter(([, story]) => story === id).pop();
      return {
        story_id: id,
        title: `Title of ${id}`,
        state: last?.[2] ?? 'queued',
        reason: last?.[3] ?? '',
        questions: last?.[2] === 'blocked' ? ['Which of the two?'] : [],
      };
    }),
  };
}

/** A story of a real run at a time (UTC). */
function real(runId: string, storyId: string, time: string): OverviewStory {
  const run = recorded.find((r) => r.run_id === runId)!;
  const now = Date.parse(time);
  const runs = [{ run: replyAt(run, now), frames: framesOf(runId, run.events), readAt: now }];
  return overviewAt({ runs, engines: ENGINES }, now).find((s) => s.story_id === storyId)!;
}

const START = Date.parse('2026-12-01T10:00:00.000Z');
const minute = (n: number) => START + Math.round(n * 60_000);
const iso = (n: number) => new Date(minute(n)).toISOString();

type Hand = [minute: number, type: string, payload?: Record<string, unknown>];

/** A run made by hand with one story, S1. Its reply was read when the last event was in. */
function made(events: Hand[], state = 'coding', more: Partial<HarnessRun> & { reason?: string; readAt?: number } = {}): OverviewRun {
  const { reason = '', readAt = 1000, ...run } = more;
  const run_id = run.run_id ?? 'R1';
  const rows = events.map(([at, type, payload]): Row => [iso(at), type.startsWith('run.') ? null : 'S1', type, payload]);
  return {
    run: {
      run_id,
      status: 'running',
      created_at: iso(0),
      role_totals: {},
      totals: NO_USE,
      stories: [{ story_id: 'S1', title: 'One', state, reason, questions: state === 'blocked' ? ['Which?'] : [] }],
      ...run,
    },
    frames: framesOf(run_id, rows),
    readAt: minute(readAt),
  };
}

const at = (n: number, ...runs: OverviewRun[]) => overviewAt({ runs, engines: ENGINES }, minute(n));
const one = (n: number, run: OverviewRun) => at(n, run)[0];

/** A story whose pull request opened at minute 8, in a run that ended at minute 9. */
const OPENED: Hand[] = [
  [1, 'story.story_started'],
  [2, 'phase.start', { phase: 'CODE' }],
  [5, 'phase.end', { next_state: 'reviewing' }],
  [5, 'phase.start', { phase: 'REVIEW' }],
  [7, 'phase.end', { next_state: 'pr_open' }],
  [8, 'story.pr_opened', { url: 'https://example.test/pull/1' }],
  [9, 'run.terminal', { status: 'done' }],
];
const CHANGE: Hand[] = [
  ...OPENED,
  [20, 'story.revise_requested', { number: 1 }],
  [25, 'story.revise_started', { number: 1 }],
  [25, 'phase.start', { phase: 'CODE' }],
];
const STARTED: Hand[] = [[1, 'story.story_started'], [2, 'phase.start', { phase: 'CODE' }]];

const REVISED = '20261222T101240-88b2f4';
const REPAIRED = '20261222T223917-ece16b';
const ANSWERED = '20261124T143032-a439db';
const DISPUTED = '20261222T101238-1be200';
const STOPPED = '20261220T105414-c28ff9';

const path = (visits: OverviewVisit[]) => visits.map((v) => `${v.station} ${v.mark}`);

describe('Overview states', () => {
  it('gives one entry per story with its place, model, tokens and times', () => {
    const story = real(REVISED, 'KC-S1.8.5', '2026-12-22T12:55:00Z');
    expect(story).toMatchObject({
      key: `${REVISED}/KC-S1.8.5`,
      run_id: REVISED,
      story_id: 'KC-S1.8.5',
      title: 'Title of KC-S1.8.5',
      repo: null,
      kind: 'work',
      station: 'review',
      since: Date.parse('2026-12-22T12:54:40.993Z'),
      startedAt: Date.parse('2026-12-22T10:12:40.723Z'),
      previous: 'qa',
      back: false,
      reason: '',
      ask: null,
      change: null,
      rawState: null,
      model: { state: 'expected', alias: 'kit-reviewer' },
      tokens: { in: 7542 + 39927 + 996594 + 1491596, out: 4973 + 1570 + 6332 + 8951 },
    });
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T12:00:00Z')).toMatchObject({
      kind: 'waiting', station: 'queue', since: Date.parse('2026-12-22T10:12:40.723Z'), visits: [], previous: null, model: null,
    });
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T12:37:40Z')).toMatchObject({
      kind: 'work', station: 'setup', previous: 'queue', model: { state: 'none' },
    });
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T13:02:00Z')).toMatchObject({
      kind: 'done', station: 'pr', since: Date.parse('2026-12-22T13:01:12.185Z'), previous: 'review', model: null,
    });
    expect(Object.values(STATION_NAMES)).toEqual([
      'Queue', 'Set up', 'Refiner', 'Planner', 'Plan gate', 'Test writer', 'Coder', 'QA', 'Review', 'Pull request',
    ]);
  });

  it('shows nothing at work in a run that is over', () => {
    // The run was cancelled, and its story still says refining.
    const cancelled = real('20261001T161420-f876d3', 'KC-S1.1.8', '2026-10-02T08:00:00Z');
    expect(cancelled).toMatchObject({ kind: 'cancelled', station: 'refiner', model: null });
    expect(path(cancelled.visits)).toEqual(['setup tick', 'refiner dash']);

    const over = (events: Hand[], state: string, more = {}) => one(30, made([...events, [9, 'run.terminal', { status: 'done' }]], state, more));
    expect(over(STARTED, 'coding')).toMatchObject({ kind: 'failed', station: 'coder', since: minute(9) });
    expect(over([], 'queued', { reason: 'dependencies not done' })).toMatchObject({
      kind: 'cancelled', station: 'queue', reason: 'dependencies not done',
    });
    // A run that was held and never let go.
    expect(one(30, made([[9, 'run.run_cancelled']], 'queued', { status: 'cancelled' }))).toMatchObject({
      kind: 'cancelled', station: 'queue', since: minute(9),
    });
    // A pull request that is open stays done when its run is cancelled; a change to it does not go on.
    const open = one(30, made(OPENED, 'done', { status: 'cancelled' }));
    expect(open).toMatchObject({ kind: 'done', station: 'pr' });
    expect(open.visits.pop()!.mark).toBe('tick');
    expect(one(30, made(CHANGE, 'coding', { status: 'cancelled' }))).toMatchObject({ kind: 'done', change: { state: 'cancelled' } });
  });

  it('follows a change to an open pull request from the request to its end', () => {
    const story = (time: string) => real(REVISED, 'KC-S1.8.5', `2026-12-22T${time}Z`);
    expect(story('13:10:00')).toMatchObject({
      kind: 'waiting', station: 'pr', since: Date.parse('2026-12-22T13:07:43.989Z'), change: { number: 1, state: 'waiting' },
    });
    expect(story('13:10:00').round.text).toBe('for the change');
    // revise_ready came at 13:13:40, and it is no end.
    expect(story('13:14:00')).toMatchObject({
      kind: 'work', station: 'coder', previous: 'pr', back: false, reason: '', change: { number: 1, state: 'work' },
    });
    expect(story('13:30:00')).toMatchObject({ kind: 'work', station: 'review' });
    expect(story('13:42:00')).toMatchObject({
      kind: 'done', station: 'pr', reason: 'no green after 3 fix rounds', change: { number: 1, state: 'failed' }, model: null,
    });
    expect(story('14:00:00')).toMatchObject({ kind: 'waiting', station: 'pr', change: { number: 2, state: 'waiting' } });
    // The change before it ended at QA; the way to the Coder starts at the pull request all the same.
    expect(story('15:10:00')).toMatchObject({ kind: 'work', station: 'coder', previous: 'pr', back: false });
    expect(story('16:00:00')).toMatchObject({
      kind: 'done', station: 'pr', reason: '', change: { number: 2, state: 'revised' }, prOpenedAt: Date.parse('2026-12-22T13:01:12.185Z'),
    });
  });

  it('knows every other end of a change', () => {
    const later = (events: Hand[], reason = 'revise 1 running') => one(40, made(events, 'done', { reason, status: 'done' }));
    const requested = CHANGE.slice(0, 8);
    expect(later(CHANGE)).toMatchObject({ kind: 'work', station: 'coder' });
    // The run reply can be ahead of the events, at the start of a change and at its end.
    expect(later(OPENED)).toMatchObject({ kind: 'waiting', station: 'pr', change: { number: 1, state: 'waiting' } });
    expect(later(CHANGE, 'revised')).toMatchObject({ kind: 'work', change: { state: 'work' } });
    expect(later([...CHANGE, [30, 'story.pr_revised', { number: 1 }]])).toMatchObject({ kind: 'done', change: { state: 'revised' } });
    expect(later([...requested, [30, 'story.revise_refused', { why: 'its branch moved' }]])).toMatchObject({
      kind: 'done', station: 'pr', since: minute(30), reason: 'its branch moved', change: { number: 1, state: 'refused' },
    });
    expect(later([...requested, [30, 'story.revise_cancelled', { number: 1 }]])).toMatchObject({ kind: 'done', change: { state: 'cancelled' } });
    const crashed = later([...CHANGE, [30, 'story.revise_crashed', { error: 'OSError' }]]);
    expect(crashed).toMatchObject({ kind: 'done', reason: 'OSError', change: { state: 'failed' } });
    expect(crashed.visits.pop()).toMatchObject({ station: 'coder', mark: 'cross', to: minute(30) });
  });

  it('asks the user to resume a change that a restart cut off', () => {
    const cut = { kind: 'needs_you', ask: 'resume_change', reason: 'the change was interrupted', change: { number: 1, state: 'interrupted' } };
    const text = 'revise interrupted by a restart: harness_revise_pr resumes it';
    const reply = (events: Hand[], state: string, reason = '', more = {}) => one(40, made(events, state, { reason, status: 'done', ...more }));
    // The usual answer after a restart, for a run that had ended: the state as it was saved, and no reason.
    const coder = reply(CHANGE, 'coding');
    expect(coder).toMatchObject({ ...cut, station: 'coder', since: minute(25), round: { text: 'round 1 of the change' }, model: null });
    expect(coder.visits.pop()).toMatchObject({ station: 'coder', to: minute(25), mark: null });
    // The answer for a run that the harness has loaded again.
    expect(reply(CHANGE, 'done', text)).toMatchObject({ ...cut, station: 'coder' });
    // It stopped before the first station of the change; and the same when the app has no event yet.
    expect(reply(CHANGE.slice(0, 9), 'done')).toMatchObject({ ...cut, station: 'pr' });
    const second: Hand[] = [
      ...CHANGE, [30, 'phase.end', { next_state: 'done' }], [30, 'story.revise_failed', { number: 1 }],
      [32, 'story.revise_requested', { number: 2 }], [33, 'story.revise_started', { number: 2 }],
    ];
    expect(reply(second, 'pr_open')).toMatchObject({ ...cut, station: 'pr', change: { number: 2 } });
    const noEvents = made([], 'reviewing', { status: 'done' });
    noEvents.run.stories[0].pr_url = 'https://example.test/pull/1';
    expect(one(40, noEvents)).toMatchObject({ ...cut, station: 'review' });
    // The events of the change are not in yet; and a change that crashed can be resumed after a restart too.
    expect(reply(OPENED, 'coding')).toMatchObject({ ...cut, station: 'pr' });
    expect(reply([...CHANGE, [30, 'story.revise_crashed', { error: 'OSError' }]], 'coding')).toMatchObject({ ...cut, station: 'coder' });
    // An answer from before the restart says nothing of it.
    expect(reply(CHANGE, 'coding', '', { readAt: 24 })).toMatchObject({ kind: 'work', station: 'coder' });

    // The user resumes it: it waits at the pull request, and goes on where it was.
    const again: Hand[] = [...CHANGE, [32, 'story.revise_requested', { number: 1, resumed: true }]];
    const waits = reply(again, 'done', 'revise 1 running');
    expect(waits).toMatchObject({ kind: 'waiting', station: 'pr', since: minute(32), ask: null });
    expect(waits.visits.pop()!.to).toBe(minute(25));
    const goesOn = reply([...again, [34, 'story.resumed']], 'done', 'revise 1 running');
    expect(goesOn).toMatchObject({ kind: 'work', station: 'coder', round: { round: 1, change: 1 } });
    expect(goesOn.visits.pop()!.to).toBeNull();
    const next: Hand[] = [[36, 'phase.end', { next_state: 'qa_functional' }], [36, 'phase.start', { phase: 'QA_FUNC' }]];
    expect(reply([...again, ...next], 'done', 'revise 1 running')).toMatchObject({
      kind: 'work', station: 'qa', round: { text: 'round 1 of the change' },
    });
    // The wait to go on was ended, by a second restart or by the harness: the change can still be resumed.
    for (const end of ['story.revise_cancelled', 'story.revise_refused']) {
      const ended: Hand[] = [...again, [35, end]];
      expect(reply(ended, 'coding')).toMatchObject({ ...cut, station: 'coder', since: minute(35) });
      expect(reply(ended, 'done', text)).toMatchObject(cut);
      expect(reply(ended, 'done', 'revise 1 running', { readAt: 30 })).toMatchObject(cut);
      expect(reply(ended, 'done', 'revise 1 running')).toMatchObject({ kind: 'waiting', change: { state: 'waiting' } });
    }
    // The harness does not resume it once a later run has the story, or in a cancelled run.
    const cutRun = made(CHANGE, 'coding', { status: 'done' });
    expect(at(40, cutRun, made([], 'queued', { run_id: 'R2' }))[0]).toMatchObject({
      kind: 'done', station: 'pr', ask: null, reason: 'a later run has the story', change: { state: 'cancelled' },
    });
    expect(at(40, cutRun, made([], 'queued', { run_id: 'R2', status: 'cancelled' }))[0]).toMatchObject(cut);
  });

  it('counts the rounds and says why a story came back', () => {
    const story = (time: string) => real(REVISED, 'KC-S1.8.5', `2026-12-22T${time}Z`);
    expect(story('13:15:00')).toMatchObject({ station: 'coder', round: { round: 1, change: 1, text: 'round 1 of the change', short: '' } });
    expect(story('13:24:00')).toMatchObject({
      station: 'coder', previous: 'qa', back: true, reason: '4 criteria failed', round: { text: 'round 2 of the change', short: 'round 2' },
    });
    expect(story('13:34:00')).toMatchObject({ station: 'review', back: false, round: { text: 'round 2 of the change' } });
    expect(story('13:37:00')).toMatchObject({
      station: 'coder', previous: 'review', back: true, reason: '7 blocking findings', round: { text: 'round 3 of the change' },
    });
    expect(story('15:10:00').round).toEqual({ round: 1, tries: 1, change: 2, text: 'round 1 of change 2', short: '' });
    // At the Coder before for 5 s, then a test was disputed: that visit does not count.
    const disputed = real(DISPUTED, 'KC-S4.1.3', '2026-12-22T14:15:00Z');
    expect(disputed).toMatchObject({ kind: 'work', station: 'coder', previous: 'tests', round: { text: 'round 1 of the change' } });
    expect(disputed.visits.filter((v) => v.station === 'coder' && v.round.change === 1)).toHaveLength(2);
    expect(real(DISPUTED, 'KC-S4.1.3', '2026-12-22T13:43:00Z')).toMatchObject({ station: 'tests', back: true, reason: 'a test is disputed' });
    // One of two Coders is checked inside the visit to the Coder: that sends nothing back.
    expect(real(ANSWERED, 'KC-S1.3.108', '2026-11-24T15:15:00Z')).toMatchObject({ station: 'qa', back: false, round: { round: 1, text: '' } });
    expect(real(ANSWERED, 'KC-S1.3.108', '2026-11-24T15:22:00Z')).toMatchObject({ station: 'coder', round: { text: 'round 2' } });
    expect(one(6, made([
      ...STARTED, [4, 'story.qa_functional', { failed: ['AC1'], coder_attempt: 1 }],
      [5, 'phase.end', { next_state: 'test_writing' }], [5, 'phase.start', { phase: 'TEST_WRITE' }],
    ]))).toMatchObject({ station: 'tests', back: true, reason: 'sent back by Coder' });
    expect(one(9, made([
      ...STARTED, [5, 'phase.end', { next_state: 'qa_visual' }], [5, 'phase.start', { phase: 'QA_VISUAL' }],
      [6, 'story.qa_functional', { failed: ['AC1'] }], [6, 'phase.end', { next_state: 'coding' }], [6, 'phase.start', { phase: 'CODE' }],
    ]))).toMatchObject({ station: 'coder', previous: 'qa', back: true, reason: '1 criterion failed' });
  });

  it('counts a further round of the Coder that begins without leaving the station', () => {
    const story = (time: string) => real(STOPPED, 'KC-S1.3.193', `2026-12-20T${time}Z`);
    expect(story('11:30:00').round.round).toBe(1);
    // Its commit was refused at 11:38 and again at 11:45.
    expect(story('11:40:00')).toMatchObject({ kind: 'work', station: 'coder', since: Date.parse('2026-12-20T11:01:04.288Z'), round: { text: 'round 2' } });
    expect(story('11:50:00').round.text).toBe('round 3');
    // When no round is left, the further one never began.
    const last: Hand[] = [...STARTED, [5, 'story.session', { role: 'coder', model: 'a' }], [5, 'story.commit_refused']];
    expect(one(6, made(last)).round.round).toBe(2);
    expect(one(6, made([...last, [5, 'phase.end', { next_state: 'failed' }]], 'failed')).round.round).toBe(1);
  });

  it('says when a story needs the user', () => {
    const gate: Hand[] = [
      [1, 'story.story_started'], [2, 'phase.start', { phase: 'PLAN' }], [4, 'phase.end', { next_state: 'awaiting_plan_approval' }],
    ];
    expect(one(6, made(gate, 'awaiting_plan_approval'))).toMatchObject({ kind: 'needs_you', ask: 'plan', station: 'gate', since: minute(4) });
    const decided: Hand[] = [...gate, [7, 'story.plan_decision', { approved: false }]];
    expect(one(8, made(decided, 'awaiting_plan_approval'))).toMatchObject({ kind: 'work', station: 'gate', ask: null });
    expect(one(9, made([...decided, [8, 'phase.start', { phase: 'PLAN' }]], 'planning'))).toMatchObject({
      station: 'planner', back: true, reason: 'the plan was sent back',
    });
    expect(one(6, made([], 'queued', { status: 'awaiting_approval' }))).toMatchObject({ kind: 'needs_you', ask: 'run', station: 'queue' });

    const asked = (id: string, time: string) => real(ANSWERED, id, `2026-11-24T${time}Z`);
    expect(asked('KC-S1.3.107', '16:04:00').kind).toBe('done');
    expect(asked('KC-S1.3.108', '16:04:00')).toMatchObject({
      kind: 'needs_you', ask: 'answer', station: 'coder', questions: ['Which of the two?'], round: { text: 'round 4' },
    });
    // Answered: the same try and the same round go on.
    expect(asked('KC-S1.3.108', '16:06:00')).toMatchObject({
      kind: 'work', station: 'coder', ask: null, questions: [], back: false, round: { tries: 1, text: 'round 4' },
    });
    expect(asked('KC-S1.3.108', '16:18:00')).toMatchObject({ station: 'review', round: { text: 'round 4' } });
    // When only the Review could not be reached, it checks the same round again.
    expect(one(30, made([
      ...STARTED, [5, 'phase.end', { next_state: 'reviewing' }], [5, 'phase.start', { phase: 'REVIEW' }],
      [7, 'phase.end', { next_state: 'blocked' }], [20, 'story.answered'], [21, 'story.story_started'],
      [21, 'story.review_resumed', { rounds: 1 }], [21, 'phase.start', { phase: 'REVIEW' }],
    ]))).toMatchObject({ kind: 'work', station: 'review', round: { round: 1, tries: 1, text: '' } });
  });

  it('leaves a blocked story out once a later run has it', () => {
    const blocked = (more = {}) => made([
      ...STARTED, [5, 'phase.end', { next_state: 'blocked', reason: 'a question' }], [6, 'run.terminal', { status: 'done' }],
    ], 'blocked', { status: 'done', ...more });
    const later = (more = {}) => made([], 'queued', { run_id: 'R2', ...more });
    expect(at(30, blocked()).map((s) => [s.key, s.kind])).toEqual([['R1/S1', 'needs_you']]);
    expect(at(30, blocked(), later()).map((s) => [s.key, s.kind])).toEqual([['R2/S1', 'waiting']]);
    expect(at(30, later(), blocked()).map((s) => s.key)).toEqual(['R2/S1']);
    expect(at(30, made(OPENED, 'done', { run_id: 'R0' }), blocked()).map((s) => s.kind)).toEqual(['done', 'needs_you']);
    expect(at(30, blocked(), later({ status: 'cancelled' })).map((s) => s.kind)).toEqual(['needs_you', 'cancelled']);
    expect(at(30, blocked({ status: 'cancelled' })).map((s) => s.kind)).toEqual(['cancelled']);
  });

  it('counts a failure only when self-repair does not go on', () => {
    const story = (time: string) => real(REPAIRED, 'KC-S4.3.2', `2026-12-22T${time}Z`);
    for (const time of ['22:45:30', '22:52:30']) {
      expect(story(time)).toMatchObject({ kind: 'waiting', station: 'queue', reason: 'self-repair pause', previous: 'refiner' });
    }
    expect(story('22:45:30').since).toBe(Date.parse('2026-12-22T22:45:00.052Z'));
    // Asked for again at 22:46:02.139 and not started yet: it has waited since the failure.
    expect(story('22:46:02.300')).toMatchObject({ kind: 'waiting', station: 'queue', since: Date.parse('2026-12-22T22:45:00.052Z') });
    expect(story('22:55:00')).toMatchObject({ kind: 'work', station: 'refiner', round: { round: 0, tries: 3, text: 'try 3' } });
    expect(story('23:00:00')).toMatchObject({ kind: 'failed', station: 'refiner', reason: 'refiner session failed' });

    const failed: Hand[] = [...STARTED, [5, 'phase.end', { next_state: 'failed', reason: 'no green' }]];
    const next = (n: number, ...more: Hand[]) => one(n, made([...failed, ...more], 'failed'));
    expect(next(5.4)).toMatchObject({ kind: 'waiting', station: 'coder', reason: 'failed, self-repair looks at it' });
    expect(next(5.6)).toMatchObject({ kind: 'failed', station: 'coder', since: minute(5), reason: 'no green' });
    expect(next(5.4, [5.1, 'story.triage', { action: 'file-bug' }]).kind).toBe('failed');
    expect(next(9, [5.1, 'story.waiting_for_story']).kind).toBe('waiting');
    expect(next(9, [5.1, 'story.triage', { action: 'escalate' }], [6, 'story.suspected_harness_bug']).kind).toBe('failed');
    expect(next(9, [5.1, 'story.outage_wait'], [8, 'story.outage_wait_expired']).kind).toBe('failed');
    expect(next(5.4, [5.2, 'run.terminal', { status: 'done' }]).kind).toBe('failed');
    for (const [type, action, kind] of [
      ['triage', 'retry', 'waiting'], ['triage', 'wait', 'waiting'], ['triage', 'none', 'failed'],
      ['review_not_an_outage', '', 'failed'], ['host_wait_expired', '', 'failed'],
    ]) {
      expect([type, action, next(9, [5.1, 'story.outage_wait'], [6, `story.${type}`, { action }]).kind]).toEqual([type, action, kind]);
      expect([type, action, next(5.4, [5.1, `story.${type}`, { action }]).kind]).toEqual([type, action, kind]);
    }
    // The run ended, or was cancelled, in the pause.
    expect(next(9, [5.1, 'story.triage', { action: 'retry' }], [6, 'run.terminal', { status: 'done' }]).kind).toBe('failed');
    expect(next(9, [5.1, 'story.triage', { action: 'retry' }], [6, 'run.run_cancelled']).kind).toBe('failed');
    expect(one(9, made([...STARTED, [5, 'story.story_crashed', { error: 'OSError' }]], 'failed'))).toMatchObject({
      kind: 'failed', station: 'coder', since: minute(5), reason: 'OSError',
    });
    // The harness can start the story just before it writes that it is asked for again.
    const early: Hand[] = [
      ...failed, [5.1, 'story.triage', { action: 'escalate' }], [6, 'story.story_started'],
      [6.001, 'story.story_requeued', { lanes: { refiner: 'kit-builder-large' } }],
    ];
    expect(one(7, made(early, 'preparing'))).toMatchObject({
      kind: 'work', station: 'setup', since: minute(6), previous: 'queue', round: { text: 'try 2' },
    });
    expect(one(7, made([...early, [6.5, 'phase.start', { phase: 'REFINE' }]], 'refining'))).toMatchObject({
      station: 'refiner', model: { alias: 'kit-builder-large' },
    });
    // A stop in Set up has no event of its own: triage or the run reply says it.
    const setup: Hand[] = [[1, 'story.story_started']];
    expect(one(3, made([...setup, [2, 'story.triage', { action: 'none' }]], 'failed'))).toMatchObject({
      kind: 'failed', station: 'setup', since: minute(1),
    });
    expect(one(3, made(setup, 'blocked', { reason: 'setup failed' }))).toMatchObject({ kind: 'needs_you', station: 'setup', reason: 'setup failed' });
  });

  it('names the expected model at work, and the served model of a session that ended', () => {
    const expected = (alias: string) => ({ state: 'expected', alias });
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T13:15:00Z').model).toEqual(expected('kit-builder'));
    // This Review was tried again on another model; the next Review begins with the usual one.
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T13:34:00Z').model).toEqual(expected('kit-builder-large'));
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T15:18:00Z').model).toEqual(expected('kit-reviewer'));
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T12:53:00Z').model).toEqual({ state: 'none' });
    expect(real(REVISED, 'KC-S1.8.5', '2026-12-22T12:42:30Z').model).toEqual({ state: 'card' });
    const requeued: Hand[] = [
      [1, 'story.story_started'], [2, 'phase.start', { phase: 'CODE' }], [3, 'phase.end', { next_state: 'failed' }],
      [3, 'story.triage', { action: 'escalate' }], [4, 'story.story_requeued', { lanes: { coder: 'kit-builder-large' } }],
      [4, 'story.story_started'], [5, 'phase.start', { phase: 'CODE' }],
    ];
    expect(one(6, made(requeued))).toMatchObject({ round: { tries: 2, text: 'try 2' }, model: expected('kit-builder-large') });
    expect(overviewAt({ runs: [made(STARTED)] }, minute(3))[0].model).toEqual({ state: 'expected', alias: null });

    // What a session says of itself stays, also when the table has changed since.
    const sessions = real(REVISED, 'KC-S1.8.5', '2026-12-22T13:02:00Z').visits.flatMap((v) => v.sessions);
    expect(sessions.map((s) => `${s.role} ${s.model} ${s.lens} ${s.attempt}`)).toEqual([
      'refiner gpt-oss-120b null null', 'planner kit-builder-large null null', 'coder kit-builder null 2', 'coder kit-builder null 1',
      'reviewer gpt-oss-120b card null', 'reviewer gpt-oss-120b tests null', 'reviewer qwen35-122b scope null',
    ]);
    expect(real(STOPPED, 'KC-S1.3.193', '2026-12-20T12:00:00Z').visits.pop()!.sessions.pop()).toMatchObject({
      model: 'kit-builder-large', end: 'stopped', tokensIn: 1045005, tokensOut: 1709,
    });
  });

  it('keeps the word of a state it does not know and gives it no station', () => {
    const unknown = { kind: 'unknown', station: null, model: null };
    expect(one(6, made([...STARTED, [5, 'phase.end', { next_state: 'polishing' }]], 'polishing'))).toMatchObject({
      ...unknown, rawState: 'polishing', since: minute(5), previous: 'coder',
    });
    expect(one(6, made([[5, 'phase.start', { phase: 'POLISH' }]], 'polishing'))).toMatchObject({ ...unknown, rawState: 'POLISH' });
    expect(one(6, made([[1, 'story.story_started']], 'polishing'))).toMatchObject({ ...unknown, rawState: 'polishing' });
    expect(one(6, made([], 'polishing'))).toMatchObject({ ...unknown, rawState: 'polishing', since: null });
    expect(one(6, made(STARTED)).rawState).toBeNull();
  });

  it('gives a tick only to a station that was passed with a finished session', () => {
    expect(path(real(REVISED, 'KC-S1.8.5', '2026-12-22T13:42:00Z').visits)).toEqual([
      'setup tick', 'refiner tick', 'planner tick', 'tests tick', 'coder tick', 'qa tick', 'review tick', 'pr tick',
      'coder tick', 'qa back', 'coder tick', 'qa tick', 'review back', 'coder tick', 'qa cross',
    ]);
    const stopped = real(STOPPED, 'KC-S1.3.193', '2026-12-20T12:00:00Z');
    expect(stopped).toMatchObject({ kind: 'cancelled', station: 'coder', reason: 'cancelled by the operator' });
    expect(path(stopped.visits)).toEqual(['setup tick', 'refiner tick', 'planner tick', 'tests tick', 'coder dash']);
    const ends = (end: Record<string, unknown>, ...more: Hand[]) => one(9, made([
      ...STARTED, [5, 'story.session', { role: 'coder', model: 'a', ...end }], ...more,
      [6, 'phase.end', { next_state: 'qa_functional' }], [6, 'phase.start', { phase: 'QA_FUNC' }],
    ], 'qa_functional')).visits[1];
    expect(ends({}).mark).toBe('tick');
    expect(ends({ cancelled: true })).toMatchObject({ mark: null, sessions: [{ end: 'stopped' }] });
    expect(ends({ timed_out: true })).toMatchObject({ mark: null, sessions: [{ end: 'timed_out' }] });
    expect(ends({ error: 'x' })).toMatchObject({ mark: null, sessions: [{ end: 'error' }] });
    expect(ends({ error: 'x' }, [5.5, 'story.session', { role: 'coder', model: 'b' }]).mark).toBe('tick');
  });

  it('gives two attempts of one story as two entries, and changes nothing in its input', () => {
    const first = made(OPENED, 'done', { status: 'done' });
    const second = made(STARTED, 'coding', { run_id: 'R2', created_at: iso(12) });
    const input = { runs: [first, second], engines: ENGINES };
    const before = JSON.stringify(input);
    const both = overviewAt(input, minute(20));
    expect(both.map((s) => [s.key, s.kind, s.startedAt])).toEqual([['R1/S1', 'done', minute(0)], ['R2/S1', 'work', minute(12)]]);
    expect(both[0].pr_url).toBe('https://example.test/pull/1');
    expect(JSON.stringify(input)).toBe(before);
    expect(overviewAt(input, minute(20))).toEqual(both);
  });

  it('takes the events before an older reply, and a restart of the harness for what it is', () => {
    // The reply was read before the last event: it still says blocked, the events know better.
    expect(one(6, made(STARTED, 'blocked', { readAt: 1.5 }))).toMatchObject({ kind: 'work', station: 'coder' });
    const second: Hand[] = [
      [1, 'story.story_started'], [3, 'story.triage', { action: 'retry' }], [4, 'story.story_requeued'], [5, 'story.story_started'],
    ];
    expect(one(6, made(second, 'failed', { readAt: 4.5 }))).toMatchObject({ kind: 'work', station: 'setup', round: { text: 'try 2' } });
    // Just after a new start the reply still has the old stop, until Set up has begun.
    for (const old of ['failed', 'blocked']) {
      expect(one(6, made(second, old, { readAt: 5.5 }))).toMatchObject({ kind: 'work', station: 'setup', ask: null });
    }
    expect(one(6, made([...second, [5.6, 'story.triage', { action: 'none' }]], 'failed')).kind).toBe('failed');
    expect(one(6, made(second, 'failed', { status: 'done', reason: 'no session' }))).toMatchObject({ kind: 'failed', reason: 'no session' });
    // No events yet: the reply alone, without a time.
    expect(one(6, made([], 'reviewing'))).toMatchObject({ kind: 'work', station: 'review', since: null, startedAt: minute(0) });
    // The harness started again: the story goes on where it was, in the same try and round.
    const restarted: Hand[] = [...STARTED, [5, 'story.story_started'], [5, 'story.resumed']];
    expect(one(6, made(restarted))).toMatchObject({ station: 'coder', since: minute(2), round: { round: 1, tries: 1 } });
    // After the end of its run an answered story is at work again, and the run is not over.
    const answered: Hand[] = [
      ...STARTED, [5, 'phase.end', { next_state: 'blocked' }], [6, 'run.terminal', { status: 'done' }], [20, 'story.answered'],
    ];
    expect(one(21, made(answered, 'blocked'))).toMatchObject({ kind: 'waiting', station: 'queue', since: minute(20), ask: null });
    // The start of a story opens an ended run again as well.
    const failed: Hand[] = [...STARTED, [5, 'phase.end', { next_state: 'failed' }], [6, 'run.terminal', { status: 'done' }]];
    expect(one(21, made([...failed, [20, 'story.story_started']], 'preparing'))).toMatchObject({ kind: 'work', station: 'setup' });
    // A pause holds a story, but no change to an open pull request. Its events win over an older reply.
    expect(one(6, made(STARTED, 'coding', { status: 'paused' }))).toMatchObject({ kind: 'paused', station: 'coder' });
    const pause: Hand[] = [...STARTED, [5, 'run.run_paused']];
    expect(one(6, made(pause, 'coding', { readAt: 4 })).kind).toBe('paused');
    expect(one(8, made(pause, 'coding', { readAt: 7 })).kind).toBe('work');
    for (const type of ['run.run_resumed', 'run.run_recovered']) {
      expect(one(8, made([...pause, [7, type]], 'coding', { status: 'paused', readAt: 6 })).kind).toBe('work');
    }
    const change = CHANGE.filter(([, type]) => type !== 'run.terminal');
    expect(one(30, made(change, 'done', { reason: 'revise 1 running', status: 'paused' })).kind).toBe('work');
  });
});
