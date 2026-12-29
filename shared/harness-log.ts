/**
 * The log of the Coding tab in plain words (KC-S2.1.14). logLines turns the events of one run into
 * sentences for its user, each with a tone, or into no line when an event is internal. A sentence says no
 * more than its event proves; what it leaves out, such as a reason, is in `detail` for a tooltip.
 *
 * All texts are cleaned (harness-clean). All times are ms since 1970, as Date.now() gives them.
 */

import { cleanText } from './harness-clean';
import { count, durationText } from './harness-headline';
import { GOES_ON, PHASES, REPAIR_LOOKS_MS, STATION_NAMES, sessionOf } from './harness-overview';
import type { Station } from './harness-overview';
import { PHASE_ROLES } from './harness-types';
import type { HarnessFrame, HarnessRun } from './harness-types';

/** move: it goes on. ok, bad: a result. warn: a wait or a trouble. person: the user has to do something. */
export type LogTone = 'move' | 'ok' | 'bad' | 'warn' | 'person' | 'info';

export interface LogLine {
  event_id: string;
  run_id: string;
  /** null for an event of the run. */
  story_id: string | null;
  /** What the line starts with: the story, or the stories of the run. */
  who: string;
  at: number;
  text: string;
  tone: LogTone;
  /** More to read in a tooltip, or ''. */
  detail: string;
}

type Payload = Record<string, any>;
/** A sentence, its tone and its detail; null for no line. */
type Said = [text: string, tone: LogTone, detail?: unknown] | null;

/** What the log keeps of a story from one event to the next. */
interface Track {
  /** Where it is, and the phase as the harness names it: QA has two. */
  station: Station | null;
  phase: string;
  started: boolean;
  answered: boolean;
  /** A change to its open pull request is under way. */
  changeOpen: boolean;
  /** The seconds of its set-up commands so far; one entry per Coder, and one for the story itself. */
  setup: Record<string, number>;
  /** The suite is checked on the base branch, in a workspace of its own. */
  onBase: boolean;
  /** Its heavy checks that got a line at their start; one entry as in setup. */
  heavy: Record<string, boolean>;
  /** It stopped with a question and has not moved since. */
  blocked: boolean;
}

/** Internal events, and those that another event of the same moment says better. */
const NO_LINE = new Set(
  (
    'answers_carried answers_not_carried auto_dispute base_moved baseline_failures_excused blackboard_note ' +
    'card_code_kept_from_refiner coder_attempt_discarded coder_attempt_finished coder_attempts_skipped ' +
    'coder_graduated commit_skipped dispute_judge dispute_ruling_unchanged edited_test_dispute ' +
    'engine_reattach_failed engine_reattached engine_retries_exhausted escalation_enabled ' +
    'escalation_unavailable exact_source_skipped exact_tests_ignored exact_tests_seeded guard_criteria ' +
    'harness_bug_known harness_raised_dispute kemory_namespace kemory_tag_dropped kemory_written lane_avoided ' +
    'lane_broken lane_slow lint_dispute memory_citation_unknown memory_cited observer_write_detected ' +
    'operator_findings_addressed plan_criteria_normalized plan_decision plan_files_merged ' +
    'plan_regression_guards_normalized plan_seeded plan_verifies_normalized probe_criteria qa_visual_advisory ' +
    'question_sorted questions_settled regression_guards_added repairs_reset review_changes_without_blocking ' +
    'review_details_unchecked review_finding_echo review_finding_refuted review_fix_granted review_not_an_outage ' +
    'review_resumed revise_ready revise_resumed role_session_ended role_session_started run_finished ' +
    'run_reopened run_schedule scope_settled session_attached ' +
    'session_close_failed session_closed session_held session_started stale_sessions_closed static_analysis ' +
    'story_supersedes stuck_rung_skipped stuck_test_dispute suite_base_check_started test_writer_skip_failed ' +
    'test_writer_sources_restored test_writer_unresolved_imports tests_autofixed tests_kept_without_sources ' +
    'tracker_writeback_failed untested_cases untested_cases_dropped verify_extended decline_twin_unmet ' +
    'ambiguous_query_dispute host_overload_capped story_memory_wait_ended'
  ).split(' '),
);

const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const lasted = (seconds: unknown) => (Number(seconds) >= 1 ? durationText(Number(seconds) * 1000) : 'less than 1 s');
const named = (names: unknown[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A role such as test-writer or qa-functional, by the name of its station. */
export function roleName(role: unknown): string {
  if (role === 'reviewer') return 'Reviewer';
  const phase = Object.keys(PHASE_ROLES).find((key) => PHASE_ROLES[key] === role);
  return phase ? STATION_NAMES[PHASES[phase]] : capital(String(role ?? 'role'));
}

/** "the Coder", or which of the two that work side by side. */
const coder = (p: Payload) => (p.coder_attempt == null ? 'the Coder' : `the ${Number(p.coder_attempt) === 1 ? 'first' : 'second'} Coder`);
const theRole = (p: Payload) => (p.role === 'coder' ? coder(p) : `the ${roleName(p.role)}`);
/** Whose check it is: that of one of two Coders is not the word of QA on the story. */
const checker = (p: Payload) => (p.coder_attempt == null ? 'QA' : `the work of ${coder(p)}`);
const attemptOf = (p: Payload) => String(p.coder_attempt ?? '');
/** QA and Review are places, the others are roles. */
const theStation = (station: Station) => (station === 'qa' || station === 'review' ? '' : 'the ') + STATION_NAMES[station];

function sessionEnded(p: Payload): Said {
  const { end, seconds, lens, model, tokensIn } = sessionOf(p, 0);
  const who = capital(theRole(p).replace('the ', '')) + (lens ? ` (${lens} lens)` : '');
  const after = p.seconds == null ? '' : ` after ${lasted(seconds)}`;
  if (end === 'stopped') return [`${who} was stopped${after}`, 'warn'];
  if (end === 'timed_out') return [`${who} ran out of time${after}`, 'warn', p.error];
  if (end === 'error') return [`${who} gave no usable answer${after}`, 'warn', p.error];
  return [`${who} finished${after}${model ? ` on ${model}` : ''}, ${tokensIn.toLocaleString('en-US')} tokens in`, 'ok'];
}

function checked(p: Payload): Said {
  const failed = [...new Set(list(p.failed).map(String))];
  const what = failed.every((id) => /^AC\d+$/.test(id)) ? count(failed.length, 'criterion', 'criteria') : count(failed.length, 'check');
  const said = failed.length ? `${what} failed` : 'every criterion passed';
  const [good, bad]: LogTone[] = p.coder_attempt == null ? ['ok', 'bad'] : ['info', 'warn'];
  return [`${checker(p)}: ${said}`, failed.length ? bad : good, failed.join(', ')];
}

function reviewed(p: Payload): Said {
  const who = `Review${p.lens ? `, ${p.lens} lens` : ''}`;
  if (p.decision === 'approve') return [`${who}: approved`, 'ok'];
  // Without a blocking finding the story can go on all the same.
  if (p.blocking === 0) return [`${who}: changes asked, none blocking`, 'warn'];
  return [`${who}: changes asked${p.blocking ? `, ${p.blocking} blocking` : ''}`, 'bad'];
}

const waitsFor = (stories: unknown[], one: string, many: string) => `waits for ${named(stories) || 'another story'}, which ${stories.length > 1 ? many : one}`;

/** What a story, or a change to its pull request, waits for before it starts. */
function waits(p: Payload): Said {
  const change = p.number == null ? '' : 'the change ';
  const first = list(p.waiting_for)[0] ?? {};
  const stories = [...new Set(list(p.waiting_for).map((w) => w?.story).filter(Boolean))];
  switch (p.kind) {
    case 'dependency':
      return [change + waitsFor(stories, 'has to be done first', 'have to be done first'), 'warn'];
    case 'same_files':
      return [change + waitsFor(stories, 'changes the same files', 'change the same files'), 'warn'];
    case 'run_paused':
      return [`${change}waits, as the run is paused`, 'warn'];
    case 'memory':
      return [`${change}waits for free memory${first.reserve_mib ? `: ${first.available_mib} of ${first.reserve_mib} MiB` : ''}`, 'warn'];
    case 'place':
      return [`${change}waits for a free place${first.position ? `, number ${first.position} in line` : ''}`, 'warn'];
    default:
      return [`${change}waits to start`, 'warn'];
  }
}

/** Heavy checks, such as a whole test suite, wait for each other, also those of the two Coders of a story. */
function waitsForHeavyCheck(p: Payload): Said {
  const first = list(p.waiting_for)[0] ?? {};
  const holderName = (h: Payload) => (h.run_id ? `${h.story} in another run` : h.story === p.story_id ? 'the other Coder' : h.story);
  const holders = named([...new Set(list(first.holders).filter((h) => h?.story).map(holderName))]);
  const who = p.coder_attempt == null ? '' : `${coder(p)} `;
  if (holders) return [`${who}waits with a heavy check until that of ${holders} is over`, 'warn', p.command];
  return [`${who}waits ${first.clearing_containers ? 'with a heavy check until older ones are cleared away' : 'for its turn with a heavy check'}`, 'warn', p.command];
}

function requeued(p: Payload): Said {
  const lanes = Object.entries(p.lanes ?? {}).map(([role, alias]) => `${roleName(role)} on ${alias}`);
  return [['self-repair runs it again', ...lanes].join(', '), 'warn'];
}

const kemoryFailed = (p: Payload): Said => ['a call to Kemory failed; the story goes on', 'warn', p.error];
const changeCancelled = (p: Payload, t: Track): Said => ((t.changeOpen = false), ['the change was cancelled', 'warn', p.reason]);
/** A change that the user stopped ends with the same event as one that failed. */
const changeFailed = (p: Payload, t: Track): Said =>
  p.state === 'cancelled' ? changeCancelled(p, t) : ((t.changeOpen = false), ['the change to the pull request failed', 'bad', p.reason ?? p.error]);
/** Self-repair waited in vain. A story with a question now needs its user; one that failed stays so. */
const waitExpired = (t: Track, said: string): Said => (t.blocked ? [`waits for your answer: ${said}`, 'person'] : [said, 'bad']);
const harnessAnswered = (p: Payload): Said => ['the harness answered a question of the Coder itself', 'info', p.reason];
const testsPutBack = (p: Payload): Said => [`${count(list(p.paths).length, 'locked test file')} changed by ${coder(p)}, put back`, 'warn', list(p.paths).join(', ')];

/** The sentence of each event, by its name without `kit.story.` or `kit.run.`. */
const SENTENCES: Record<string, (p: Payload, t: Track) => Said> = {
  // -- the way of a story
  story_started: (_p, t) => {
    const again = t.started;
    Object.assign(t, { started: true, station: null, setup: {}, onBase: false, blocked: false });
    return [again ? 'starts again' : 'starts', 'move'];
  },
  resumed: () => ['goes on where it stopped', 'move'],
  answered: (_p, t) => ((t.answered = true), ['your answer is in, the story goes on', 'move']),
  answer_resumed: (_p, t) => (t.answered ? ((t.answered = false), null) : ['your answer is in, the story goes on', 'move']),
  story_skipped: (p) => ['does not start', 'warn', p.reason],
  story_crashed: (p) => ['an error in the harness stopped it', 'bad', p.error],
  story_superseded: () => ['a later run has this story now', 'info'],

  // -- set up
  workspace_setup: (p, t) => {
    if (t.onBase) return null;
    if (p.exit_code) return ['workspace set-up failed', 'bad', p.command];
    const key = attemptOf(p);
    t.setup[key] = (t.setup[key] ?? 0) + Number(p.seconds ?? 0);
    return null; // The next command may still fail: setup_held says that it is ready.
  },
  setup_held: (p, t) => {
    const key = attemptOf(p);
    const seconds = t.setup[key];
    delete t.setup[key];
    if (seconds === undefined) return null;
    return [`workspace ${key ? `of ${coder(p)} ` : ''}ready in ${lasted(seconds)}`, 'info'];
  },
  suite_baseline: (p) => {
    if (p.failed > 0) return [`${count(p.failed, 'test')} already failed before the work began`, 'info'];
    return p.exit_code === 0 ? ['the tests passed before the work began', 'info'] : null;
  },
  suite_baseline_rerun: (p) => [`the tests ran out of time and run again, now up to ${lasted(p.seconds)}`, 'warn'],
  suite_baseline_missing: (p) => ['the tests did not run to their end before the work began', 'warn', p.why],
  suite_base_check: (p, t) => {
    t.onBase = false;
    if (p.problem) return ['could not check if the tests fail without the change too', 'warn', p.problem];
    const failed = list(p.failed).length;
    return [failed ? `${count(failed, 'test')} fail${failed === 1 ? 's' : ''} without the change too` : 'the failed tests pass without the change', 'info'];
  },

  // -- Refiner and Planner
  'kit.hai.search_started': () => ['asks HAI for a skill to reuse', 'info'],
  reuse_check: (p) => {
    const found = list(p.candidates);
    if (found.some((c) => c?.reusable)) return ['asked HAI for a skill to reuse: found one', 'info'];
    const best = Math.max(0, ...found.map((c) => Number(c?.confidence) || 0));
    return [`asked HAI for a skill to reuse: nothing fits${best ? ` (best fit ${best.toFixed(2)})` : ''}`, 'info'];
  },
  reuse_check_failed: (p) => ['HAI gave no answer; the story goes on without it', 'warn', p.error],
  kemory_recalled: (p) => [`Kemory gave ${count(list(p.ids).length, 'memory', 'memories')}`, 'info'],
  kemory_recall_failed: kemoryFailed,
  kemory_write_failed: (p) => ['could not write to Kemory', 'warn', p.error],
  kemory_blackboard_failed: kemoryFailed,
  readiness: (p) => {
    const ready = Number(p.score) >= Number(p.threshold);
    return [`card is ${ready ? '' : 'not '}ready: ${p.score}% (needs ${p.threshold}%)`, ready ? 'ok' : 'warn'];
  },
  readiness_overridden: (p) => ['goes on all the same', 'info', p.reason],
  refiner_defaults: (p) => [`the Refiner fills in ${count(list(p.defaults).length, 'default')}`, 'info'],
  refinement_rejected: (p) => [`refined card refused, attempt ${p.attempt}: ${count(list(p.errors).length, 'error')}`, 'bad', list(p.errors).join('; ')],
  plan_written: (p) => [`plan ready: size ${p.size}, ${count(Number(p.files), 'file')}`, 'ok'],
  plan_rejected: (p) => [`plan refused, attempt ${p.attempt}: ${count(list(p.errors).length, 'error')}`, 'bad', list(p.errors).join('; ')],
  plan_gate: (p) => {
    if (p.decision === 'approved') return ['plan approved', 'ok', p.comment];
    if (p.decision === 'rejected') return [`plan sent back${p.comment ? `: ${p.comment}` : ''}`, 'warn'];
    return ['plan gate passed by policy, no person needed', 'info'];
  },

  // -- tests and code
  test_writer_skipped: () => ['tests come from the card', 'info'],
  tests_reused: () => ['keeps the tests of its last try', 'info'],
  tests_locked: (p) => [`${count(list(p.paths).length, 'test file')} locked`, 'ok'],
  tests_rejected: (p) => [`tests refused, attempt ${p.attempt}`, 'bad', list(p.errors).join('; ')],
  test_dispute: (p, t) => {
    // Then the user sends the story to the Test writer, and not the station where it is.
    if (p.raised_by === 'operator') t.station = null;
    return ['a test is disputed', 'warn', p.reason]; // the event does not say who disputes it
  },
  test_dispute_refused: (p) => ['the dispute of a test was refused', 'warn', p.reason],
  test_dispute_resolved: (p) => {
    if (p.decision !== 'revised') return ['the dispute of a test is settled', 'info', p.note]; // upheld is a model's word, not checked
    return [p.test ? 'the disputed test was changed' : 'tests were added or changed', 'info', p.note];
  },
  locked_test_edit_rejected: testsPutBack,
  locked_test_tampered: testsPutBack,
  card_code_applied: (p) => [`code comes from the card: ${count(list(p.paths).length, 'file')}`, 'ok'],
  card_code_not_applied: (p) => ['the code of the card could not be used', 'warn', p.reason],
  coder_attempts_started: (p) => {
    const n = list(p.attempts).length;
    return [n === 2 ? 'two Coders start side by side' : `${count(n, 'Coder')} start side by side`, 'move'];
  },
  coder_attempt_not_started: (p) => [`${coder(p)} could not start`, 'warn', p.error],
  coder_attempt_kept: (p) => [`the work of ${coder(p)} is kept`, 'ok'],
  coder_attempts_inconclusive: (p) => [typeof p.started === 'number' && p.started < 2 ? 'one Coder goes on alone' : 'the two Coders gave no work to keep', 'warn', p.reason],
  commit: (p) => [`commit for the ${roleName(p.role)}: ${count(list(p.files).length, 'file')}`, 'info'],
  commit_refused: (p) => ['a commit was refused', 'warn', p.reason],
  environment_answered: harnessAnswered,
  repo_state_answered: harnessAnswered,
  permission_answered: harnessAnswered,
  stuck_ladder: (p) => ['the Coder is stuck', 'warn', p.reason],
  escalated: (p) => [`the Coder goes on with ${p.alias}`, 'warn'],
  engine_retry: (p) => [`${theRole(p)} had an error and tries again`, 'warn', p.error],
  session: sessionEnded,

  // -- QA, Review and the pull request
  qa_functional: checked,
  qa_visual: (p) => {
    const failed = list(p.failed).length;
    const only = p.advisory ? ' (advice only)' : '';
    return [`QA, look of the page: ${failed ? `${count(failed, 'criterion', 'criteria')} failed` : 'every criterion passed'}${only}`, failed ? 'warn' : 'ok'];
  },
  verify_rerun: (p) => [`${checker(p)}: ${p.ac} ran out of time and runs again, now up to ${lasted(p.seconds)}`, 'warn', p.command],
  verify_timed_out: (p) => [`${checker(p)}: ${p.ac} did not end within ${lasted(p.seconds)}`, p.coder_attempt == null ? 'bad' : 'warn', p.command],
  flaky_tests: (p) => [`${count(list(p.tests).length, 'test')} failed and then passed when run again`, 'warn', list(p.tests).join(', ')],
  heavy_qa_wait: waitsForHeavyCheck,
  heavy_qa_started: (p, t) => {
    // Without a token it is known to be a short one.
    t.heavy[attemptOf(p)] = Boolean(p.token);
    return p.token ? [`a heavy check starts${p.waited_s >= 1 ? ` after a wait of ${lasted(p.waited_s)}` : ''}`, 'info', p.command] : null;
  },
  // Its exit code is that of the whole command and can hide a failure, so the line says only that it ended.
  heavy_qa_ended: (p, t) => (t.heavy[attemptOf(p)] ? [`the heavy check ended after ${lasted(p.seconds)}`, 'info', p.command] : null),
  qa_volume_close_failed: (p) => ['some files of a check could not be cleared away', 'warn', p.error],
  review: reviewed,
  review_lens: reviewed,
  review_second_opinion: (p) => [`Review, second opinion: ${p.approved ? 'approved' : 'changes asked'}`, p.approved ? 'ok' : 'bad'],
  review_tiebreak: (p) => [`Review, last opinion: ${p.approved ? 'approved' : 'changes asked'}`, p.approved ? 'ok' : 'bad'],
  review_retry: (p) => [`Review is tried again${p.alias ? ` on ${p.alias}` : ''}`, 'warn', p.error],
  // With an error it follows a call that failed; with a reason the first call is already made shorter.
  review_slimmed: (p) => [`Review ${p.error ? 'is sent again with' : 'gets'} a shorter prompt`, 'warn', p.error ?? p.reason],
  pr_opened: (p, t) => {
    t.station = 'pr';
    const number = /\/pull\/(\d+)/.exec(String(p.url))?.[1];
    return t.changeOpen ? null : [`pull request ${number ? `#${number} ` : ''}opened`, 'ok'];
  },
  pr_not_opened: (p) => ['the pull request could not be opened', 'bad', p.message],

  // -- self-repair
  triage: (p, t) => {
    if (GOES_ON.includes(String(p.action))) return ['self-repair looks at the failure', 'warn', p.reason];
    return t.blocked ? null : ['self-repair does not run it again', 'bad', p.reason];
  },
  story_requeued: requeued,
  story_reused_plan: () => ['keeps its plan', 'info'],
  suspected_harness_bug: (p) => ['self-repair suspects a fault in the harness', 'warn', p.reason],
  harness_bug_filed: (p) => [`a fault in the harness was noted as ${p.bug}`, 'info'],

  // -- a change to the open pull request
  revise_requested: (_p, t) => ((t.changeOpen = true), ['a change to the open pull request is asked for', 'move']),
  revise_started: (_p, t) => (Object.assign(t, { changeOpen: true, station: 'pr' }), null),
  revise_stop_requested: () => ['the change is being stopped', 'warn'],
  pr_revised: (_p, t) => ((t.changeOpen = false), ['the pull request was changed', 'ok']),
  revise_failed: changeFailed,
  revise_crashed: changeFailed,
  revise_refused: (p, t) => ((t.changeOpen = false), [`the change was refused${p.why ? `: ${p.why}` : ''}`, 'warn']),
  revise_cancelled: changeCancelled,

  // -- waits
  repair_backoff: (p) => [`self-repair waits ${lasted(p.seconds)}, then runs it again`, 'warn'],
  story_waiting_for_memory: (p) => [`waits for free memory: ${p.available_mib} of ${p.reserve_mib} MiB`, 'warn'],
  waiting_for_devops_slot: (p) => ['waits for a free DevOps Agent session', 'warn', p.error],
  waiting_for_story: (p) => [waitsFor(list(p.holders), 'holds the same files', 'hold the same files'), 'warn', p.reason],
  plan_overlap_hold: (p) => [`waits for ${p.holder}, which changes the same files`, 'warn', list(p.files).join(', ')],
  plan_overlap_released: (p) => [`goes on after ${lasted(p.waited_s)}`, 'info'],
  lane_wait: (p) => [`${theRole(p)} waited ${lasted(p.seconds)} for its turn on ${p.model}`, 'info'],
  outage_wait: (p) => [`waits until ${p.lane} answers again`, 'warn'],
  outage_over: (p) => [`${p.lane} answers again`, 'ok'],
  outage_wait_expired: (p, t) => waitExpired(t, `${p.lane} did not answer for ${lasted(p.seconds)}`),
  host_overloaded: () => ['waits, as the machine is too busy', 'warn'],
  host_recovered: (p) => [`the machine is free enough again after ${lasted(p.seconds)}`, 'ok'],
  host_wait_expired: (p, t) => waitExpired(t, `the machine stayed too busy for ${lasted(p.seconds)}`),
  story_waiting: waits,
  revise_waiting: waits,
  story_wait_ended: (p) => [`${p.revise == null ? 'starts' : 'the change starts'} after a wait of ${lasted(p.seconds)}`, 'info'],

  // -- the run
  run_submitted: (p) => [`run submitted, ${count(list(p.stories).length, 'story', 'stories')}`, 'info'],
  run_proposed: (p) => [`a run with ${count(list(p.stories).length, 'story', 'stories')} waits for your approval`, 'person', p.epic],
  run_decision: (p) => (p.approved ? ['the run was approved', 'ok', p.comment] : ['the run was turned down', 'warn', p.comment]),
  decomposition_started: () => ['the text is being split into stories', 'move'],
  run_paused: () => ['the run is paused', 'warn'],
  run_resumed: () => ['the run goes on', 'move'],
  run_recovered: (p) => (list(p.resuming).length ? ['the harness started again and goes on', 'move'] : null),
  run_cancel_requested: () => ['the run is being cancelled', 'warn'],
  run_cancelled: () => ['the run was cancelled', 'warn'],
};

const stationOf = (phase: unknown): Station | null => (Object.hasOwn(PHASES, String(phase)) ? PHASES[String(phase)] : null);

function phaseStarts(p: Payload, t: Track): Said {
  const station = stationOf(p.phase);
  const { station: last, phase } = t;
  Object.assign(t, { station, phase: p.phase, blocked: false });
  if (!station) return [`moves to ${p.phase}`, 'move'];
  if (last === 'pr') return [`goes back to ${theStation(station)} to change the open pull request`, 'move'];
  if (last === station && phase !== p.phase) return ['QA looks at the page', 'move'];
  if (last === station) return [`starts again at ${STATION_NAMES[station]}`, 'move'];
  const order = Object.keys(STATION_NAMES);
  if (last && order.indexOf(station) < order.indexOf(last)) return [`${STATION_NAMES[last]} sends it back to ${theStation(station)}`, 'bad'];
  return [`moves to ${STATION_NAMES[station]}`, 'move'];
}

function phaseEnds(p: Payload, t: Track, isFinal: () => boolean): Said {
  const station = p.phase == null ? t.station : stationOf(p.phase);
  const where = station ? STATION_NAMES[station] : String(p.phase ?? 'its phase');
  switch (p.next_state) {
    case 'pr_open':
      t.station = 'pr';
      return ['moves to Pull request', 'move'];
    case 'awaiting_plan_approval':
      return ['waits for you to approve the plan', 'person'];
    case 'failed':
      return [`failed in ${where}`, 'bad', p.reason];
    case 'cancelled':
      return [`cancelled in ${where}`, 'warn', p.reason];
    case 'blocked': {
      t.blocked = true;
      const who = station ? theStation(station) : where;
      return isFinal() ? [`waits for your answer: ${who} is blocked`, 'person', p.reason] : [`${who} is blocked, self-repair looks at it`, 'warn', p.reason];
    }
    default:
      return null; // The start of the next phase says it.
  }
}

/** Self-repair has looked at a stop when one of these follows it. A wait of it that ends in vain has a line of its own. */
const LOOKED = ['triage', 'suspected_harness_bug', 'review_not_an_outage', ...GOES_ON];

interface Event {
  frame: HarnessFrame;
  name: string;
  story: string | null;
  at: number;
  p: Payload;
}

/** Whether a story that stopped at the event waits for the user, and self-repair does not run it again. */
function staysBlocked(event: Event, events: Event[], now: number): boolean {
  const later = events.slice(events.indexOf(event) + 1);
  const next = later.find((e) => e.name === 'terminal' || (e.story === event.story && LOOKED.includes(e.name)));
  if (!next) return now - event.at > REPAIR_LOOKS_MS;
  return !GOES_ON.includes(next.name === 'triage' ? String(next.p.action) : next.name);
}

/** Stands in a text where a field of the event is missing or of a wrong type. */
const ODD = /\b(?:undefined|NaN|null)\b|\[object \w+\]/;
/** The texts of a payload, also those in its lists. */
const textsIn = (value: unknown): string => (typeof value === 'string' ? value : value && typeof value === 'object' ? Object.values(value).map(textsIn).join(' ') : '');
/** Is there such a word in the text, and none in the texts of the event itself? */
const isOdd = (text: unknown, p: Payload) => (String(text ?? '').match(new RegExp(ODD, 'g')) ?? []).some((word) => !textsIn(p).includes(word));

function wordsOf(name: string): string {
  const words = name.replace(/^kit\./, '').replace(/[._-]+/g, ' ').trim();
  return words && !ODD.test(words) ? words : 'an event without a name';
}

function say(event: Event, t: Track, events: Event[], now: number): Said {
  const { name, p } = event;
  if (name === 'kit.phase.start') return phaseStarts(p, t);
  if (name === 'kit.phase.end') return phaseEnds(p, t, () => staysBlocked(event, events, now));
  if (name === 'suite_base_check_started') t.onBase = true;
  if (Object.hasOwn(SENTENCES, name)) return SENTENCES[name](p, t);
  return NO_LINE.has(name) || name.startsWith('tsc_') ? null : [wordsOf(name), 'info'];
}

const oneLine = (text: unknown) => cleanText(typeof text === 'string' ? text : text == null ? '' : String(text)).replace(/\s+/g, ' ').trim();

/** The first three stories and how many more. */
function several(stories: string[]): string {
  const more = stories.length > 3 ? ` and ${stories.length - 3} more` : '';
  return stories.length ? stories.slice(0, 3).join(', ') + more : 'the run';
}

/**
 * The lines of one run, in the order of its events. `now` is the present time: a question is one only
 * when self-repair had time to look at the stop, so a line of the last half minute can still change.
 */
export function logLines({ run, frames }: { run: HarnessRun; frames: HarnessFrame[] }, now: number): LogLine[] {
  const events = frames.flatMap((frame): Event[] => {
    // The frame `terminal` comes again with every answer; the event kit.run.terminal stands for it.
    if (frame.event !== 'feature_bus' || !frame.data?.event_type) return [];
    const p = frame.data.payload ?? {};
    const name = String(frame.data.event_type).replace(/^kit\.(?:story|run)\.(?=.)/, '');
    return [{ frame, name, story: p.story_id ?? frame.data.correlation_id ?? null, at: Date.parse(frame.data.timestamp ?? frame.timestamp), p }];
  });
  const tracks = new Map<string | null, Track>();
  const track = (story: string | null): Track => {
    const known = tracks.get(story);
    if (known) return known;
    const t: Track = { station: null, started: false, answered: false, phase: '', changeOpen: false, setup: {}, onBase: false, heavy: {}, blocked: false };
    tracks.set(story, t);
    return t;
  };
  return events.flatMap((event) => {
    const { frame, name, story, at, p } = event;
    let who = story ?? several(run.stories.map((s) => s.story_id));
    let said: Said;
    if (name === 'terminal') {
      const open = [...tracks].flatMap(([id, t]) => (id && typeof id === 'string' && t.blocked ? [id] : []));
      if (p.status === 'cancelled') said = ['the run was cancelled', 'warn'];
      else said = open.length ? [`the run ends, the question${open.length > 1 ? 's stay' : ' stays'} open`, 'move'] : null;
      if (open.length && p.status !== 'cancelled') who = several(open);
    } else {
      said = say(event, track(story), events, now);
      if (name === 'run_recovered' && said) who = several(list(p.resuming).filter((id) => typeof id === 'string'));
    }
    if (!said) return [];
    // An event in a shape that no one knows gets the words of its name, like one that no one knows.
    const [text, tone, detail] = isOdd(said[0], p) ? [wordsOf(name), 'info' as const] : said;
    return [{ event_id: frame.event_id, run_id: run.run_id, story_id: story, who: oneLine(who), at, text: oneLine(text), tone, detail: isOdd(detail, p) ? '' : oneLine(detail) }];
  });
}
