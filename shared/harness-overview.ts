/**
 * The state of all stories for the Overview of the Coding tab (KC-S2.1.10). One pure function,
 * overviewAt, turns the runs, their events and a time into one entry per story and run. Every
 * panel draws from it, so two panels cannot disagree.
 *
 * The events of a run win over the run reply. The reply (harness_get_run) is used only for what
 * has no event: a story that waits for its first start, a stop in Set up, at the Plan gate or at
 * the Pull request, questions, a pause, a held run, and a change that a restart interrupted.
 *
 * All times are ms since 1970, as Date.now() gives them.
 */

import type { HarnessFrame, HarnessRun, HarnessStorySummary } from './harness-types';

/** The ten stations in the order of the usual path. The keys are those of the graph. */
export type Station =
  | 'queue' | 'setup' | 'refiner' | 'planner' | 'gate' | 'tests' | 'coder' | 'qa' | 'review' | 'pr';

export const STATION_NAMES: Record<Station, string> = {
  queue: 'Queue',
  setup: 'Set up',
  refiner: 'Refiner',
  planner: 'Planner',
  gate: 'Plan gate',
  tests: 'Test writer',
  coder: 'Coder',
  qa: 'QA',
  review: 'Review',
  pr: 'Pull request',
};

export interface OverviewRun {
  /** The last answer of harness_get_run. */
  run: HarnessRun;
  /** The run's events so far, in the order they came. */
  frames: HarnessFrame[];
  /** When the call for `run` was sent. An event after that is newer than the answer. */
  readAt: number;
}

export interface OverviewInput {
  runs: OverviewRun[];
  /** `engines` of harness_cluster_status: the alias each role is set to now. */
  engines?: Record<string, { model?: string | null }> | null;
}

/**
 * work: at a station. waiting: for a place, or in the pause of self-repair. needs_you: see `ask`.
 * done: its pull request is open, also after a change that failed (see `change`). unknown: the
 * harness named a state this app does not know (see `rawState`).
 */
export type StoryKind = 'work' | 'waiting' | 'needs_you' | 'paused' | 'failed' | 'done' | 'cancelled' | 'unknown';

/** What a story needs from the user: approve its plan, release its held run, answer, or resume its change. */
export type StoryAsk = 'plan' | 'run' | 'answer' | 'resume_change';

/**
 * Where a story is in its rounds. A pass begins with the start, with each new start (try 2) and
 * with each change to the open pull request. The round is how often the Coder began in this pass,
 * by the harness's own count; QA and Review have the round of the Coder they check.
 */
export interface OverviewRound {
  /** 0 at a station without a round, and before the Coder began. */
  round: number;
  /** 1 for the first start of the story. */
  tries: number;
  /** The number of the change to the open pull request, 0 for the story itself. */
  change: number;
  /** For example "try 2, round 3" or "round 1 of change 2"; '' in the first round of the first try. */
  text: string;
  /** The same for a narrow row: "round 2" without "of the change". */
  short: string;
}

/** One model session that has ended. The harness reports a session only then. */
export interface OverviewSession {
  role: string;
  /** The model that served it by its own record; the alias when the record names no model. */
  model: string;
  /** Only 'finished' is a success. */
  end: 'finished' | 'stopped' | 'timed_out' | 'error';
  at: number;
  seconds: number;
  tokensIn: number;
  tokensOut: number;
  /** The lens of a Review session, else null. */
  lens: string | null;
  /** 1 or 2 when two Coders work side by side, else null. */
  attempt: number | null;
}

/** One stay at a station, from its first event to its last. */
export interface OverviewVisit {
  /** null for a state this app does not know; `rawState` is then the harness's word for it. */
  station: Station | null;
  rawState: string | null;
  from: number;
  /** null while the story is there. */
  to: number | null;
  round: OverviewRound;
  /**
   * tick: passed, and a session of it finished when it had any. back: it sent the story to an
   * earlier station. cross: the story failed there. dash: the story was cancelled there. null:
   * still there, blocked or interrupted there, or passed although no session of it finished.
   */
  mark: 'tick' | 'back' | 'cross' | 'dash' | null;
  sessions: OverviewSession[];
}

export interface OverviewChange {
  /** The harness's own number: 1 for the first change to this pull request. */
  number: number;
  /**
   * waiting and work: the change is open. interrupted: the harness stopped in the middle of it, and it
   * goes on only when the user resumes it. The others say how it ended.
   */
  state: 'waiting' | 'work' | 'interrupted' | 'revised' | 'failed' | 'refused' | 'cancelled';
}

export interface OverviewStory {
  /** run_id/story_id: two attempts of one story are two entries. */
  key: string;
  run_id: string;
  story_id: string;
  title: string;
  repo: string | null;
  kind: StoryKind;
  /** Where its card stands; null when that is not known. */
  station: Station | null;
  /** The harness's own word for a state this app does not know, else null. */
  rawState: string | null;
  /** Since when it is so: at this station, waiting, asking, or ended. null when no event says it. */
  since: number | null;
  /** The start of this attempt: when its run was created. */
  startedAt: number | null;
  round: OverviewRound;
  /** The station it came from; 'pr' at the start of a change to the pull request. */
  previous: Station | null;
  /** An earlier station got the story back: the line to it is a way back. */
  back: boolean;
  /** Why it came back, waits, failed or was cancelled; '' when there is nothing to say. */
  reason: string;
  ask: StoryAsk | null;
  /** The questions of a story with ask 'answer'. */
  questions: string[];
  /** The last change to its open pull request, or null. */
  change: OverviewChange | null;
  /**
   * The model at work. No event says it before a session ends, so an alias is only what is
   * expected. none: no model works at this station. card: the card brought the tests. null: the
   * story is not at work.
   */
  model: { state: 'expected'; alias: string | null } | { state: 'none' } | { state: 'card' } | null;
  /** Of its ended sessions. */
  tokens: { in: number; out: number };
  pr_url: string | null;
  /** When its pull request was opened, whatever changes came later. */
  prOpenedAt: number | null;
  /** All stays so far, the oldest first; the waits at the queue are not among them. */
  visits: OverviewVisit[];
}

/** A failure without a later word of self-repair counts as final after this time. */
export const REPAIR_LOOKS_MS = 30_000;

export const PHASES: Record<string, Station> = {
  REFINE: 'refiner',
  PLAN: 'planner',
  TEST_WRITE: 'tests',
  CODE: 'coder',
  QA_FUNC: 'qa',
  QA_VISUAL: 'qa',
  REVIEW: 'review',
};

const STATES: Record<string, Station> = {
  queued: 'queue',
  preparing: 'setup',
  refining: 'refiner',
  planning: 'planner',
  awaiting_plan_approval: 'gate',
  test_writing: 'tests',
  coding: 'coder',
  qa_functional: 'qa',
  qa_visual: 'qa',
  reviewing: 'review',
  pr_open: 'pr',
};

const ORDER = Object.keys(STATION_NAMES) as Station[];
const ROLES: Partial<Record<Station, string>> = {
  refiner: 'refiner',
  planner: 'planner',
  tests: 'test-writer',
  coder: 'coder',
  review: 'reviewer',
};
/** Leaving these writes no phase event, so a stop there is known from the run reply only. */
const SILENT: readonly (Station | null)[] = ['setup', 'gate', 'pr', null];
/** After one of these, or a triage with one of the actions, self-repair runs a failed story again. */
export const GOES_ON = ['retry', 'escalate', 'wait', 'waiting_for_story', 'outage_wait'];
const CHANGE_ENDS: Record<string, OverviewChange['state']> = {
  pr_revised: 'revised',
  revise_failed: 'failed',
  revise_crashed: 'failed',
  revise_refused: 'refused',
  revise_cancelled: 'cancelled',
};

/** What the events say of one story. */
interface Track {
  visits: OverviewVisit[];
  tries: number;
  /** The rounds of the Coder that count in this pass. */
  rounds: number;
  /** The Coder was sent on to a further round and has not ended a session of it. */
  again: boolean;
  /** Where it came from, and if that was a way back. */
  previous: Station | null;
  back: boolean;
  reason: string;
  /** What the station said last: the reason if it now sends the story back. */
  verdict: string;
  /** Waits in the queue again, after self-repair or an answer. */
  queued: { since: number | null; reason: string } | null;
  stop: { kind: StopKind; at: number | null; reason: string; word: 'none' | 'pause' | 'final' } | null;
  done: { at: number | null } | null;
  prUrl: string | null;
  prOpenedAt: number | null;
  change: OverviewChange | null;
  changeAt: number;
  changeReason: string;
  /** The last request was to go on with an interrupted change. */
  resumes: boolean;
  /** The user has decided on the plan and the story has not moved yet. */
  decided: boolean;
  cardTests: boolean;
  /** Aliases that self-repair gave to roles, and the one a Review is tried again on. */
  lanes: Record<string, string>;
  retryAlias: string | null;
  skipped: string;
  /** The word of the run reply for a state this app does not know. */
  rawState: string | null;
  /** When the last event of the story came. */
  last: number | null;
}

/**
 * After one of these the Coder begins again without leaving its station: its commit or its dispute
 * was refused, or the harness answered its question itself. No phase event says so.
 */
const AGAIN = ['commit_refused', 'test_dispute_refused', 'environment_answered', 'repo_state_answered', 'permission_answered'];

type StopKind = 'failed' | 'blocked' | 'cancelled';

interface StoryEvent {
  type: string;
  story: string | null;
  at: number;
  p: Record<string, any>;
}

function here(t: Track): OverviewVisit | undefined {
  return t.visits[t.visits.length - 1];
}

function changeIsOpen(t: Track): boolean {
  return t.change?.state === 'waiting' || t.change?.state === 'work';
}

function roundAt(t: Track, station: Station | null): OverviewRound {
  const round = station === 'coder' || station === 'qa' || station === 'review' ? t.rounds : 0;
  const change = t.change && changeIsOpen(t) ? t.change.number : 0;
  const nth = round > 1 ? `round ${round}` : '';
  if (change) {
    const what = change > 1 ? `change ${change}` : 'the change';
    return { round, tries: t.tries, change, text: round ? `round ${round} of ${what}` : `for ${what}`, short: nth };
  }
  const text = [t.tries > 1 ? `try ${t.tries}` : '', nth].filter(Boolean).join(', ');
  return { round, tries: t.tries, change, text, short: text };
}

function leave(t: Track, at: number | null): void {
  const visit = here(t);
  if (!visit || visit.to !== null) return;
  visit.to = at;
  if (!visit.sessions.length || visit.sessions.some((s) => s.end === 'finished')) visit.mark = 'tick';
}

/** Put the story at a station. `from` is where it came from when that is not the station before. */
function arrive(t: Track, station: Station | null, at: number, from?: Station, rawState: string | null = null): void {
  const last = here(t);
  // Set up, the Plan gate and the Pull request end without an event of their own.
  leave(t, at);
  t.back = false;
  t.reason = '';
  if (from) {
    t.previous = from;
  } else if (last?.station && last.station !== station) {
    t.previous = last.station;
    if (station && ORDER.indexOf(station) < ORDER.indexOf(last.station)) {
      t.back = true;
      t.reason = t.verdict || `sent back by ${STATION_NAMES[last.station]}`;
      last.mark = 'back';
    }
  }
  t.queued = null;
  t.stop = null;
  t.done = null;
  t.verdict = '';
  t.decided = false;
  t.cardTests = false;
  t.retryAlias = null;
  t.again = false;
  if (station === 'coder') t.rounds += 1;
  t.visits.push({ station, rawState, from: at, to: null, round: roundAt(t, station), mark: null, sessions: [] });
}

function halt(t: Track, kind: StopKind, at: number | null, reason: string): void {
  const visit = here(t);
  if (visit) {
    visit.to ??= at;
    visit.mark = kind === 'failed' ? 'cross' : kind === 'cancelled' ? 'dash' : null;
  }
  t.stop = { kind, at, reason, word: 'none' };
}

export function sessionOf(p: Record<string, any>, at: number): OverviewSession {
  return {
    role: String(p.role ?? ''),
    model: String(p.served_model || p.model || ''),
    end: p.cancelled ? 'stopped' : p.timed_out ? 'timed_out' : p.error ? 'error' : 'finished',
    at,
    seconds: Number(p.seconds ?? 0),
    tokensIn: Number(p.tokens_in ?? 0),
    tokensOut: Number(p.tokens_out ?? 0),
    lens: /:lens=(\w+)/.exec(String(p.step ?? ''))?.[1] ?? null,
    attempt: p.coder_attempt == null ? null : Number(p.coder_attempt),
  };
}

function phaseEnd(t: Track, p: Record<string, any>, at: number): void {
  const next = String(p.next_state ?? '');
  const visit = here(t);
  if (visit?.station === 'coder' && t.again) {
    // Its rounds were used up: the further round never began.
    t.rounds -= 1;
    visit.round = roundAt(t, 'coder');
  }
  // A round that ends in the dispute of a test does not count: the Coder does it again.
  if (visit?.station === 'coder' && next === 'test_writing') t.rounds -= 1;
  if (next === 'failed' || next === 'blocked' || next === 'cancelled') {
    halt(t, next, at, String(p.reason ?? ''));
    return;
  }
  leave(t, at);
  if (next === 'done') t.done = { at };
  else if (next === 'awaiting_plan_approval' || next === 'pr_open') arrive(t, STATES[next], at);
  else if (next && !(next in STATES)) arrive(t, null, at, undefined, next);
}

function changeEnds(t: Track, state: OverviewChange['state'], p: Record<string, any>, at: number): void {
  const number = Number(p.number ?? t.change?.number ?? 1);
  t.change = { number, state };
  t.changeAt = at;
  t.changeReason = String(p.reason ?? p.error ?? p.why ?? '');
  const visit = here(t);
  if (visit?.round.change !== number) return;
  if (state === 'revised') leave(t, at);
  visit.to ??= at;
  if (state === 'failed' && p.state !== 'cancelled') visit.mark = 'cross';
  else if (state === 'failed' || state === 'cancelled') visit.mark = 'dash';
}

function storyEvent(t: Track, { type, at, p }: StoryEvent, reply: HarnessStorySummary): void {
  const visit = here(t);
  const name = type.replace('kit.story.', '');
  switch (name) {
    case 'kit.phase.start': {
      if (t.change?.state === 'waiting') t.change.state = 'work';
      // The first station of a change is reached from the pull request, whatever the story did before.
      const first = t.change?.state === 'work' && visit?.round.change !== t.change.number;
      arrive(t, PHASES[p.phase] ?? null, at, first ? 'pr' : undefined, PHASES[p.phase] ? null : String(p.phase));
      return;
    }
    case 'kit.phase.end':
      phaseEnd(t, p, at);
      return;
    case 'story_started':
      // With no stop and no wait before it, the harness itself started again: the story goes on where it was.
      if (visit && !t.stop && !t.queued) return;
      t.tries += 1;
      t.rounds = 0;
      arrive(t, 'setup', at, 'queue');
      return;
    case 'answer_resumed':
    case 'review_resumed': {
      // It goes on after its answer, so the start just before it is no new try.
      if (visit?.station !== 'setup' || t.visits.length < 2) return;
      t.visits.pop();
      t.tries -= 1;
      // The harness's count. The Coder does its last round again, a Review only checks it again.
      t.rounds = Math.max(0, Number(p.rounds ?? 0) - (name === 'answer_resumed' ? 1 : 0));
      t.verdict = 'your answer is in';
      t.previous = t.visits[t.visits.length - 2]?.station ?? 'queue';
      return;
    }
    case 'resumed':
      if (t.change?.state !== 'waiting') return;
      t.change.state = 'work';
      if (visit?.round.change === t.change.number) visit.to = null;
      return;
    case 'answered':
      t.queued = { since: at, reason: 'your answer is in' };
      return;
    case 'story_requeued':
      Object.assign(t.lanes, p.lanes);
      // The harness can start the story before it writes this: then it does not wait any more.
      if (t.stop) t.queued = { since: t.stop.at, reason: 'self-repair runs it again' };
      return;
    case 'story_crashed':
      halt(t, 'failed', at, String(p.error ?? ''));
      return;
    case 'triage':
    case 'waiting_for_story':
    case 'outage_wait':
    case 'suspected_harness_bug':
    case 'review_not_an_outage':
    case 'outage_wait_expired':
    case 'host_wait_expired':
      // A stop in Set up has no phase event: this is the first word of it.
      if (!t.stop) halt(t, reply.state === 'blocked' ? 'blocked' : 'failed', t.last ?? at, String(p.reason ?? ''));
      if (t.stop) t.stop.word = GOES_ON.includes(name === 'triage' ? String(p.action) : name) ? 'pause' : 'final';
      return;
    case 'pr_opened':
      leave(t, at);
      t.prUrl = p.url ?? t.prUrl;
      t.prOpenedAt ??= at;
      if (!changeIsOpen(t)) t.done = { at };
      return;
    case 'revise_requested':
      t.change = { number: Number(p.number ?? 1), state: 'waiting' };
      t.changeAt = at;
      t.changeReason = p.resumed ? 'the change waits to go on' : 'the change waits to start';
      t.resumes = Boolean(p.resumed);
      // It left its station when the harness stopped; no event says when that was.
      if (t.resumes && visit) visit.to ??= t.last;
      return;
    case 'revise_started':
      t.change = { number: Number(p.number ?? t.change?.number ?? 1), state: 'work' };
      t.changeAt = at;
      t.rounds = 0;
      return;
    case 'session':
      visit?.sessions.push(sessionOf(p, at));
      t.again = false;
      return;
    case 'qa_functional': {
      const failed = p.failed?.length ?? 0;
      // With coder_attempt it is a check of one of two Coders, inside the visit to the Coder.
      if (p.coder_attempt == null) t.verdict = failed ? `${failed} ${failed === 1 ? 'criterion' : 'criteria'} failed` : '';
      return;
    }
    case 'review':
      t.verdict = p.decision === 'approve' ? '' : 'changes asked';
      if (t.verdict && p.blocking) t.verdict = `${p.blocking} blocking finding${p.blocking === 1 ? '' : 's'}`;
      return;
    case 'test_dispute':
      t.verdict = 'a test is disputed';
      return;
    case 'plan_decision':
    case 'plan_gate':
      t.decided = true;
      if (p.approved === false || p.decision === 'rejected') t.verdict = 'the plan was sent back';
      return;
    case 'test_writer_skipped':
      t.cardTests = true;
      return;
    case 'review_retry':
      t.retryAlias = p.alias ?? t.retryAlias;
      return;
    case 'story_skipped':
      t.skipped = String(p.reason ?? '');
      return;
    default:
      if (t.resumes && t.change?.state === 'waiting' && ['revise_refused', 'revise_cancelled'].includes(name)) {
        // Only the wait to go on has ended: the harness keeps the change, and it can be resumed again.
        t.change.state = 'interrupted';
      } else if (name in CHANGE_ENDS) {
        changeEnds(t, CHANGE_ENDS[name], p, at);
      }
      if (AGAIN.includes(name) && p.coder_attempt == null && visit?.station === 'coder' && visit.to === null) {
        t.rounds += 1;
        t.again = true;
        visit.round = roundAt(t, 'coder');
      }
  }
}

/** How and when the run ended, or null while it goes on. An answer after its end opens it again. */
function runEnd(run: HarnessRun, events: StoryEvent[]): { status: string; at: number | null } | null {
  let end: { status: string; at: number | null } | null | undefined;
  for (const { type, at, p } of events) {
    if (type === 'kit.run.terminal') end = { status: String(p.status), at };
    else if (type === 'kit.run.run_cancelled') end = { status: 'cancelled', at };
    else if (end && ['kit.story.answered', 'kit.story.story_started', 'kit.run.run_recovered'].includes(type)) end = null;
  }
  if (run.status === 'cancelled') return { status: 'cancelled', at: end?.at ?? null };
  if (end !== undefined) return end;
  return run.status === 'done' || run.status === 'failed' ? { status: run.status, at: null } : null;
}

/** A pause or its end can be newer than the run reply. A restart of the harness ends a pause too. */
function isPaused({ run, readAt }: OverviewRun, events: StoryEvent[]): boolean {
  const last = events.filter(({ type }) => /^kit\.run\.run_(paused|resumed|recovered)$/.test(type)).pop();
  return last && last.at > readAt ? last.type === 'kit.run.run_paused' : run.status === 'paused';
}

/**
 * Did the harness stop in the middle of a change? No event says so. While the change goes on, the reply is
 * the state done with the reason "revise N running". A harness that started again answers for a run it has
 * loaded with a reason of its own. For a run that had ended, the usual case, it answers from its disk: with
 * no reason and the state that was saved last, such as coding, though the pull request is open.
 */
function isCutOff(t: Track, story: HarnessStorySummary, status: string): boolean {
  const reason = story.reason ?? '';
  if (reason.startsWith('revise interrupted by a restart') || (changeIsOpen(t) && !reason)) return true;
  // The events of the change may not have come yet, or no event at all.
  const opened = t.last === null ? Boolean(story.pr_url) : t.prOpenedAt !== null;
  return String(story.state) in STATES && (t.change !== null || (opened && (status === 'done' || status === 'failed')));
}

/** Add what no event says from a run reply that is newer than the story's events. */
function takeReply(t: Track, story: HarnessStorySummary, { run, readAt }: OverviewRun): void {
  const state = String(story.state);
  const reason = story.reason ?? '';
  const running = /^revise (\d+) running$/.exec(reason);
  const visit = here(t);
  if (running) {
    if (Number(running[1]) > (t.change?.number ?? 0) || t.change?.state === 'interrupted') {
      t.change = { number: Number(running[1]), state: 'waiting' };
      t.changeAt = readAt;
      t.changeReason = 'the change waits to start';
    }
  } else if (isCutOff(t, story, run.status)) {
    t.change = { number: t.change?.number ?? 1, state: 'interrupted' };
    if (visit) visit.to ??= t.last;
  }
  if (state === 'cancelled' && t.stop) halt(t, 'cancelled', t.stop.at, reason);
  if (t.change || t.done || t.stop || t.queued || (visit && !SILENT.includes(visit.station))) return;
  // After a new start the harness answers with the old stop until Set up has begun, up to 27 s in the
  // journals. A stop in this Set up is known from the word of self-repair, or once the run has ended.
  const again = visit?.station === 'setup' && t.tries > 1 && !['done', 'failed', 'cancelled'].includes(run.status);
  if (again && (state === 'failed' || state === 'blocked')) return;
  if (state === 'done') {
    leave(t, t.last);
    t.done = { at: t.last };
  } else if (state === 'failed' || state === 'cancelled' || (state === 'blocked' && !reason.startsWith('waiting on '))) {
    halt(t, state, t.last, reason);
  } else if (!(state in STATES) && state !== 'blocked') {
    t.rawState = state;
  }
}

/** Close what the end of its run cut off, so that nothing is at work or waits in a run that is over. */
function runIsOver(t: Track, story: HarnessStorySummary, end: { status: string; at: number | null }): void {
  const at = end.at ?? t.last;
  t.queued = null;
  if (end.status === 'cancelled') {
    if (t.change && (changeIsOpen(t) || t.change.state === 'interrupted')) {
      changeEnds(t, 'cancelled', { reason: 'its run was cancelled' }, at ?? t.changeAt);
    } else if (!t.change && !t.done && !['failed', 'cancelled'].includes(t.stop?.kind ?? '')) {
      halt(t, 'cancelled', at, 'its run was cancelled');
    }
  } else if (!t.change && !t.done && !t.stop) {
    if (here(t)) halt(t, 'failed', at, 'its run ended while it was at work');
    else halt(t, 'cancelled', at, story.reason || t.skipped || 'its run ended before it started');
  }
}

type Place = Pick<OverviewStory, 'kind' | 'station' | 'since' | 'reason'> & { ask?: StoryAsk };

/** The place of the story, once its events and the run reply are read. */
function place(
  t: Track,
  story: HarnessStorySummary,
  run: HarnessRun,
  hasEvents: boolean,
  ended: boolean,
  now: number,
): Place {
  const visit = here(t);
  // Without any event, as before the first answer of the events call, the reply is all there is.
  const station = visit ? visit.station : hasEvents ? 'queue' : (STATES[story.state] ?? null);
  const created = Date.parse(run.created_at) || null;
  const { change, stop } = t;
  if (change?.state === 'waiting') return { kind: 'waiting', station: 'pr', since: t.changeAt, reason: t.changeReason };
  if (change?.state === 'work') {
    const at = visit?.round.change === change.number ? visit : null;
    return { kind: 'work', station: at ? at.station : 'coder', since: at?.from ?? t.changeAt, reason: t.reason };
  }
  if (change?.state === 'interrupted') {
    const at = visit && visit.round.change !== change.number ? 'pr' : (station ?? 'pr');
    return { kind: 'needs_you', station: at, since: t.last, reason: 'the change was interrupted', ask: 'resume_change' };
  }
  if (change) return { kind: 'done', station: 'pr', since: t.changeAt, reason: t.changeReason };
  if (t.done) return { kind: 'done', station: 'pr', since: t.done.at, reason: '' };
  if (t.queued) return { kind: 'waiting', station: 'queue', since: t.queued.since, reason: t.queued.reason };
  if (stop) {
    const { kind, at, reason, word } = stop;
    if (kind === 'cancelled') return { kind, station, since: at, reason };
    if (!ended && word === 'pause') return { kind: 'waiting', station: 'queue', since: at, reason: 'self-repair pause' };
    if (!ended && word === 'none' && at !== null && now - at <= REPAIR_LOOKS_MS) {
      return { kind: 'waiting', station, since: at, reason: `${kind}, self-repair looks at it` };
    }
    if (kind === 'failed') return { kind, station, since: at, reason };
    return { kind: 'needs_you', station, since: at, reason, ask: 'answer' };
  }
  if (t.rawState || (visit && !station)) {
    return { kind: 'unknown', station: null, since: visit?.rawState ? visit.from : null, reason: '' };
  }
  if (!visit && run.status === 'awaiting_approval') {
    return { kind: 'needs_you', station: 'queue', since: created, reason: 'its run waits for your approval', ask: 'run' };
  }
  if (!visit && (hasEvents || station === 'queue' || story.state === 'blocked')) {
    return { kind: 'waiting', station: 'queue', since: created, reason: story.reason || t.skipped };
  }
  if (station === 'gate' && !t.decided) {
    return { kind: 'needs_you', station, since: visit?.from ?? null, reason: '', ask: 'plan' };
  }
  return { kind: 'work', station, since: visit?.from ?? null, reason: t.reason };
}

function modelAt(t: Track, station: Station | null, engines: OverviewInput['engines']): OverviewStory['model'] {
  const role = station && ROLES[station];
  if (!role) return station ? { state: 'none' } : null;
  if (station === 'tests' && t.cardTests) return { state: 'card' };
  const alias = (station === 'review' && t.retryAlias) || t.lanes[role] || engines?.[role]?.model || null;
  return { state: 'expected', alias };
}

function eventsOf(frames: HarnessFrame[], now: number): StoryEvent[] {
  const out: StoryEvent[] = [];
  for (const { event, timestamp, data } of frames) {
    // The `terminal` frame comes at the end of every answer once the run has ended before, also while an
    // answered story is at work again. The event kit.run.terminal stands in its place and is used instead.
    if (event !== 'feature_bus' || !data.event_type) continue;
    const at = Date.parse(data.timestamp ?? timestamp);
    const p = data.payload ?? {};
    if (at <= now) out.push({ type: data.event_type, story: p.story_id ?? data.correlation_id ?? null, at, p });
  }
  return out;
}

function storyAt(
  story: HarnessStorySummary,
  entry: OverviewRun,
  events: StoryEvent[],
  engines: OverviewInput['engines'],
  /** A later run has the same story. */
  replaced: boolean,
  now: number,
): OverviewStory {
  const { run, readAt } = entry;
  const t: Track = {
    visits: [], tries: 0, rounds: 0, again: false, previous: null, back: false, reason: '', verdict: '',
    queued: null, stop: null, done: null, prUrl: null, prOpenedAt: null, change: null, changeAt: 0, changeReason: '', resumes: false,
    decided: false, cardTests: false, lanes: {}, retryAlias: null, skipped: '', rawState: null, last: null,
  };
  for (const e of events) {
    if (e.story !== story.story_id) continue;
    storyEvent(t, e, story);
    t.last = e.at;
  }
  if (readAt >= (t.last ?? 0)) takeReply(t, story, entry);
  if (replaced && t.change?.state === 'interrupted') {
    // The harness refuses to resume it.
    changeEnds(t, 'cancelled', { reason: 'a later run has the story' }, t.last ?? readAt);
  }
  const end = runEnd(run, events);
  if (end) runIsOver(t, story, end);
  const { ask = null, ...at } = place(t, story, run, events.length > 0, end !== null, now);
  // A pause holds a story at its next station. A change to an open pull request goes on.
  const paused = isPaused(entry, events) && !end && !t.change && (at.kind === 'work' || at.kind === 'waiting');
  const visit = here(t);
  // A change that has not come to its first station yet has no part in the stay before it.
  const early = changeIsOpen(t) && visit?.round.change !== t.change?.number;
  const sessions = t.visits.flatMap((v) => v.sessions);
  return {
    key: `${run.run_id}/${story.story_id}`,
    run_id: run.run_id,
    story_id: story.story_id,
    title: story.title,
    repo: story.repo ?? null,
    ...at,
    kind: paused ? 'paused' : at.kind,
    rawState: at.kind === 'unknown' ? (visit?.rawState ?? t.rawState) : null,
    startedAt: Date.parse(run.created_at) || null,
    round: visit && visit.station === at.station && !early ? visit.round : roundAt(t, null),
    previous: early && at.kind === 'work' ? 'pr' : at.station === visit?.station ? t.previous : (visit?.station ?? null),
    back: at.kind === 'work' && t.back,
    ask,
    questions: ask === 'answer' ? (story.questions ?? []) : [],
    change: t.change,
    model: at.kind === 'work' ? modelAt(t, at.station, engines) : null,
    tokens: {
      in: sessions.reduce((sum, s) => sum + s.tokensIn, 0),
      out: sessions.reduce((sum, s) => sum + s.tokensOut, 0),
    },
    pr_url: t.prUrl ?? story.pr_url ?? null,
    prOpenedAt: t.prOpenedAt,
    visits: t.visits,
  };
}

/**
 * Every story of the runs as it is at `now`, in the order of the runs. `now` is the present time: an
 * event after it does not count, but a reply is taken as it is. Nothing in the input is changed.
 *
 * A story that waits for an answer is left out once a later run holds the same story, unless that run
 * was cancelled: the harness itself then takes the later one. Every other attempt is an entry of its own.
 * An interrupted change does not need the user either once a later run holds the story.
 */
export function overviewAt(input: OverviewInput, now: number): OverviewStory[] {
  const later = (runId: string, storyId: string) =>
    input.runs.some(({ run }) => run.run_id > runId && run.status !== 'cancelled' && run.stories.some((s) => s.story_id === storyId));
  return input.runs.flatMap((entry) => {
    const events = eventsOf(entry.frames, now);
    return entry.run.stories.flatMap((story) => {
      const replaced = later(entry.run.run_id, story.story_id);
      const state = storyAt(story, entry, events, input.engines, replaced, now);
      return replaced && state.ask === 'answer' ? [] : [state];
    });
  });
}
