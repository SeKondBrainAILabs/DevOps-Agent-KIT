/**
 * The log lines of the Coding tab (KC-S2.1.14). The payloads are those of real runs, with long texts cut;
 * the events that no run had yet are as the harness's code writes them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logLines } from '../../../shared/harness-log';
import type { LogLine } from '../../../shared/harness-log';
import type { HarnessFrame, HarnessRun } from '../../../shared/harness-types';

type Payload = Record<string, unknown>;
type Row = [type: string, payload?: Payload | null, story?: string | null, seconds?: number];

const START = Date.parse('2026-12-22T10:12:38.000Z');
const LATER = START + 3_600_000;
const STORY = 'KC-S4.1.3';

function runOf(stories: string[], runId = '20261222T101238-1be200'): HarnessRun {
  return {
    run_id: runId, status: 'running', created_at: '2026-12-22T10:12:38Z', role_totals: {},
    totals: { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 },
    stories: stories.map((story_id) => ({ story_id, title: 'A card', state: 'coding' })),
  };
}

/** The frames as harness_get_events gives them: an event of the run has no story. */
function framesOf(rows: Row[]): HarnessFrame[] {
  return rows.map(([type, payload, story = type.startsWith('run.') ? null : STORY, seconds], i) => {
    const timestamp = new Date(START + (seconds ?? i) * 1000).toISOString();
    return {
      schema_version: '1', event: 'feature_bus', event_id: `e${i}`, timestamp,
      data: {
        event_type: `kit.${type}`, timestamp, correlation_id: story,
        payload: payload === null ? undefined : { ...(story ? { story_id: story } : {}), ...payload },
      },
    };
  });
}

const read = (rows: Row[], now = LATER, stories = [STORY]) => logLines({ run: runOf(stories), frames: framesOf(rows) }, now);
const short = (line: LogLine) => `${line.tone}: ${line.text}`;
const lines = (rows: Row[], now = LATER) => read(rows, now).map(short);
/** The one line of a single event, or null. */
const line = (type: string, payload: Payload = {}) => lines([[`story.${type}`, payload]])[0] ?? null;

type Case = [type: string, payload: Payload, want: string | null];
function check(cases: Case[]): void {
  for (const [type, payload, want] of cases) expect([type, payload, line(type, payload)]).toEqual([type, payload, want]);
}

describe('harness-log', () => {
  it('tells the way of a story from station to station', () => {
    const go = (phase: string): Row => ['phase.start', { phase }];
    const end = (phase: string, next_state: string, reason?: string): Row => ['phase.end', { phase, next_state, reason }];
    expect(
      lines([
        ['story.story_started'], go('REFINE'), end('REFINE', 'planning'), go('PLAN'), end('PLAN', 'awaiting_plan_approval'),
        go('TEST_WRITE'), end('TEST_WRITE', 'coding'), go('CODE'), end('CODE', 'qa_functional'), go('QA_FUNC'), end('QA_FUNC', 'coding'),
        go('CODE'), end('CODE', 'test_writing'), go('TEST_WRITE'), go('QA_FUNC'), go('REVIEW'), end('REVIEW', 'test_writing'), go('TEST_WRITE'),
        go('CODE'), go('QA_FUNC'), end('QA_FUNC', 'planning'), go('PLAN'), end('PLAN', 'failed', 'plan still invalid after a retry'),
        ['story.story_started'], go('TEST_WRITE'), go('TEST_WRITE'), go('REVIEW'), end('REVIEW', 'pr_open'), end('CODE', 'cancelled'), go('DEPLOY'),
      ]),
    ).toEqual([
      'move: starts', 'move: moves to Refiner', 'move: moves to Planner', 'person: waits for you to approve the plan',
      'move: moves to Test writer', 'move: moves to Coder', 'move: moves to QA',
      'bad: QA sends it back to the Coder', 'bad: Coder sends it back to the Test writer', 'move: moves to QA', 'move: moves to Review',
      'bad: Review sends it back to the Test writer', 'move: moves to Coder', 'move: moves to QA', 'bad: QA sends it back to the Planner',
      'bad: failed in Planner', 'move: starts again', 'move: moves to Test writer', 'move: starts again at Test writer', 'move: moves to Review',
      'move: moves to Pull request', 'warn: cancelled in Coder', 'move: moves to DEPLOY',
    ]);
    // QA has two phases: the second one is no new start.
    expect(
      lines([go('QA_FUNC'), ['story.qa_functional', { failed: [], round: 1 }], end('QA_FUNC', 'qa_visual'), go('QA_VISUAL'), end('QA_VISUAL', 'coding'), go('CODE')]),
    ).toEqual(['move: moves to QA', 'ok: QA: every criterion passed', 'move: QA looks at the page', 'bad: QA sends it back to the Coder']);
    // A dispute that the harness raises is the word of QA.
    expect(lines([go('QA_FUNC'), ['story.test_dispute', { raised_by: 'harness' }], go('TEST_WRITE')])[2]).toBe('bad: QA sends it back to the Test writer');
    check([
      ['resumed', { from_state: 'test_writing', rounds: 0 }, 'move: goes on where it stopped'],
      ['story_skipped', { reason: "dependencies not done: ['KC-S1.14.2']" }, 'warn: does not start'],
      ['story_crashed', { error: 'DevOpsConnectionError: DevOps Agent not reachable' }, 'bad: an error in the harness stopped it'],
      ['story_superseded', { by: '20261118T002605-fb194b' }, 'info: a later run has this story now'],
    ]);
  });

  it('tells what Set up, the Refiner, HAI, Kemory and the Planner did', () => {
    const setUp = (seconds: number, exit_code = 0, coder_attempt?: number): Row =>
      ['story.workspace_setup', { command: 'uv sync -q', exit_code, seconds, ...(coder_attempt ? { coder_attempt } : {}) }];
    // One line for all its commands, and none that says "ready" before the last one.
    expect(lines([setUp(4.5), setUp(6.1), ['story.setup_held', { files: [] }], ['story.setup_held', { files: [] }]])).toEqual(['info: workspace ready in 10 s']);
    expect(lines([setUp(1.4, 0, 1), setUp(75, 0, 2), ['story.setup_held', { coder_attempt: 2 }], ['story.setup_held', { coder_attempt: 1 }]])).toEqual([
      'info: workspace of the second Coder ready in 1.2 min', 'info: workspace of the first Coder ready in 1 s',
    ]);
    expect(lines([setUp(0.2), setUp(3, 1)])).toEqual(['bad: workspace set-up failed']);
    const candidate = { artifact_type: 'skill', name: 'parse_html_links', confidence: 0.093, reusable: false };
    check([
      ['reuse_check', { candidates: [{ ...candidate, confidence: 0.101 }, candidate] }, 'info: asked HAI for a skill to reuse: nothing fits (best fit 0.10)'],
      ['reuse_check', { candidates: [] }, 'info: asked HAI for a skill to reuse: nothing fits'],
      ['reuse_check', { candidates: [candidate, { ...candidate, reusable: true }] }, 'info: asked HAI for a skill to reuse: found one'],
      ['reuse_check_failed', { error: 'capability search unreachable' }, 'warn: HAI gave no answer; the story goes on without it'],
      ['kemory_recalled', { ids: ['fff29e88', 'cd72ea47'], query: 'shop' }, 'info: Kemory gave 2 memories'],
      ['kemory_recalled', { ids: ['fff29e88'], query: 'shop' }, 'info: Kemory gave 1 memory'],
      ['kemory_recall_failed', { error: 'tools/call failed' }, 'warn: a call to Kemory failed; the story goes on'],
      ['kemory_blackboard_failed', { error: 'tools/call failed' }, 'warn: a call to Kemory failed; the story goes on'],
      ['kemory_write_failed', { error: 'Kemory returned no memory id' }, 'warn: could not write to Kemory'],
      ['readiness', { score: 70, threshold: 70 }, 'ok: card is ready: 70% (needs 70%)'],
      ['readiness', { score: 30, threshold: 70 }, 'warn: card is not ready: 30% (needs 70%)'],
      ['readiness_overridden', { score: 30, reason: 'questions settled' }, 'info: goes on all the same'],
      ['refiner_defaults', { defaults: [{ question: 'Which file?', choice: 'a.ts', why: 'it exists' }] }, 'info: the Refiner fills in 1 default'],
      ['refinement_rejected', { attempt: 1, errors: ['AC4: keep the verify'] }, 'bad: refined card refused, attempt 1: 1 error'],
      ['plan_written', { files: 8, size: 'L' }, 'ok: plan ready: size L, 8 files'],
      ['plan_rejected', { attempt: 1, errors: ['no such file', 'no read call'] }, 'bad: plan refused, attempt 1: 2 errors'],
      ['plan_gate', { decision: 'policy', size: 'M' }, 'info: plan gate passed by policy, no person needed'],
      ['plan_gate', { decision: 'auto', size: 'S' }, 'info: plan gate passed by policy, no person needed'],
      ['plan_gate', { decision: 'upstream', approved_by: 'ann' }, 'info: plan gate passed by policy, no person needed'],
      ['plan_gate', { decision: 'approved', comment: 'Fine.' }, 'ok: plan approved'],
      ['plan_gate', { decision: 'rejected', comment: 'Protect DELETE too.', rejections: 1 }, 'warn: plan sent back: Protect DELETE too.'],
    ]);
  });

  it('tells how a model session ended, and never calls a stopped one finished', () => {
    const session = { role: 'reviewer', model: 'kit-reviewer', served_model: 'gpt-oss-120b', step: 'reviewing:1:reviewer:lens=card', seconds: 172.4, tokens_in: 93820, tokens_out: 900 };
    check([
      ['session', session, 'ok: Reviewer (card lens) finished after 2.8 min on gpt-oss-120b, 93,820 tokens in'],
      ['session', { ...session, role: 'test-writer', served_model: null, step: 'test_writing:0:test-writer' }, 'ok: Test writer finished after 2.8 min on kit-reviewer, 93,820 tokens in'],
      ['session', { ...session, role: 'coder', step: 'coding:1:coder', coder_attempt: 2 }, 'ok: Second Coder finished after 2.8 min on gpt-oss-120b, 93,820 tokens in'],
      ['session', { ...session, role: 'coder', step: 'coding:1:coder', timed_out: true, error: 'stuck' }, 'warn: Coder ran out of time after 2.8 min'],
      ['session', { ...session, role: 'refiner', step: 'refining:0:refiner', error: 'no JSON' }, 'warn: Refiner gave no usable answer after 2.8 min'],
      ['session', { ...session, role: 'planner', step: 'planning:0:planner', cancelled: true, error: 'x' }, 'warn: Planner was stopped after 2.8 min'],
      ['session', { role: 'qa-visual', model: 'kit-vision', step: 'qa_visual:1:qa-visual', seconds: 0.4, tokens_in: 12 }, 'ok: QA finished after less than 1 s on kit-vision, 12 tokens in'],
    ]);
    // The session that splits a text into stories belongs to the run, and has no length.
    expect(lines([['run.session', { role: 'decomposer', model: 'kit-planner', tokens_in: 8120 }]])).toEqual(['ok: Decomposer finished on kit-planner, 8,120 tokens in']);
  });

  it('tells what happens to the tests and the code', () => {
    const paths = ['tests/core/test_a.py', 'tests/core/test_b.py'];
    check([
      ['test_writer_skipped', {}, 'info: tests come from the card'],
      ['tests_locked', { paths }, 'ok: 2 test files locked'],
      ['tests_reused', { paths }, 'info: keeps the tests of its last try'],
      ['tests_rejected', { attempt: 2, errors: ['the verify for AC6 already passes'] }, 'bad: tests refused, attempt 2'],
      ['test_dispute', { test: paths[0], reason: 'wrong' }, 'warn: a test is disputed'],
      ['test_dispute', { test: paths[0], raised_by: 'operator' }, 'warn: a test is disputed'],
      ['test_dispute', { test: paths[0], raised_by: 'harness' }, 'warn: a test is disputed'],
      ['test_dispute_refused', { reason: 'not a locked test' }, 'warn: the dispute of a test was refused'],
      ['test_dispute_resolved', { decision: 'revised', test: paths[0] }, 'info: the disputed test was changed'],
      ['test_dispute_resolved', { decision: 'revised', test: '' }, 'info: tests were added or changed'],
      ['test_dispute_resolved', { decision: 'upheld', test: paths[0] }, 'info: the dispute of a test is settled'],
      ['test_dispute_resolved', { decision: 'unspecified', test: paths[0] }, 'info: the dispute of a test is settled'],
      ['locked_test_edit_rejected', { paths: [paths[0]], round: 1 }, 'warn: 1 locked test file changed by the Coder, put back'],
      ['locked_test_tampered', { paths, round: 1, coder_attempt: 1 }, 'warn: 2 locked test files changed by the first Coder, put back'],
      ['card_code_applied', { paths }, 'ok: code comes from the card: 2 files'],
      ['card_code_not_applied', { reason: 'commit failed' }, 'warn: the code of the card could not be used'],
      ['coder_attempts_started', { attempts: [{ coder_attempt: 1 }, { coder_attempt: 2 }], round: 1 }, 'move: two Coders start side by side'],
      ['coder_attempts_started', { attempts: [{}, {}, {}], round: 1 }, 'move: 3 Coders start side by side'],
      ['coder_attempt_not_started', { coder_attempt: 2, error: 'no slot is free' }, 'warn: the second Coder could not start'],
      ['coder_attempt_kept', { coder_attempt: 2, passed: true, round: 1 }, 'ok: the work of the second Coder is kept'],
      ['coder_attempts_inconclusive', { reason: 'no attempt got as far as QA' }, 'warn: the two Coders gave no work to keep'],
      ['coder_attempts_inconclusive', { reason: 'fewer than two attempts started', started: 1 }, 'warn: one Coder goes on alone'],
      ['coder_attempts_inconclusive', { reason: 'no attempt got as far as QA', started: 2 }, 'warn: the two Coders gave no work to keep'],
      ['commit', { files: paths, hash: '9d696a7', role: 'test-writer' }, 'info: commit for the Test writer: 2 files'],
      ['commit_refused', { reason: 'Parse error in 1 file(s)', round: 1 }, 'warn: a commit was refused'],
      ['repo_state_answered', { reason: 'I need to read the files', round: 4 }, 'info: the harness answered a question of the Coder itself'],
      ['stuck_ladder', { reason: 'no diff progress for 2 rounds', rung: 'builder-large' }, 'warn: the Coder is stuck'],
      ['escalated', { alias: 'kit-builder@escalate', trigger: 'stuck_ladder' }, 'warn: the Coder goes on with kit-builder@escalate'],
      ['engine_retry', { role: 'planner', attempt: 1, error: 'UnknownError' }, 'warn: the Planner had an error and tries again'],
    ]);
  });

  it('tells the word of QA and Review, and the pull request', () => {
    const ac = 'AC6';
    check([
      ['qa_functional', { failed: [], round: 1 }, 'ok: QA: every criterion passed'],
      ['qa_functional', { failed: ['AC3', 'AC3'], round: 1 }, 'bad: QA: 1 criterion failed'],
      ['qa_functional', { failed: ['AC1', 'AC2'], round: 1 }, 'bad: QA: 2 criteria failed'],
      ['qa_functional', { failed: ['AC1', 'lint', 'suite'], round: 1 }, 'bad: QA: 3 checks failed'],
      ['qa_functional', { failed: ['AC1'], coder_attempt: 1 }, 'warn: the work of the first Coder: 1 criterion failed'],
      ['qa_functional', { failed: [], coder_attempt: 2 }, 'info: the work of the second Coder: every criterion passed'],
      ['qa_visual', { failed: ['AC1', 'AC4'], advisory: true }, 'warn: QA, look of the page: 2 criteria failed (advice only)'],
      ['qa_visual', { failed: [] }, 'ok: QA, look of the page: every criterion passed'],
      ['verify_rerun', { ac, seconds: 3600, command: 'uv run pytest -q' }, 'warn: QA: AC6 ran out of time and runs again, now up to 1 h 0 min'],
      ['verify_timed_out', { ac, seconds: 2400, command: 'uv run pytest -q' }, 'bad: QA: AC6 did not end within 40 min'],
      ['verify_rerun', { ac, seconds: 3600, coder_attempt: 1 }, 'warn: the work of the first Coder: AC6 ran out of time and runs again, now up to 1 h 0 min'],
      ['verify_timed_out', { ac, seconds: 3600, coder_attempt: 2 }, 'warn: the work of the second Coder: AC6 did not end within 1 h 0 min'],
      ['flaky_tests', { ac, tests: ['tests/engines/test_pi.py::test_a'] }, 'warn: 1 test failed and then passed when run again'],
      ['review_lens', { lens: 'card', decision: 'approve', blocking: 0 }, 'ok: Review, card lens: approved'],
      ['review_lens', { lens: 'scope', decision: 'changes', blocking: 1 }, 'bad: Review, scope lens: changes asked, 1 blocking'],
      ['review', { decision: 'approve' }, 'ok: Review: approved'],
      ['review', { decision: 'changes', blocking: 0 }, 'warn: Review: changes asked, none blocking'],
      ['review_second_opinion', { approved: false, model: 'kit-builder-large' }, 'bad: Review, second opinion: changes asked'],
      ['review_tiebreak', { approved: true, model: 'kit-builder@escalate' }, 'ok: Review, last opinion: approved'],
      ['review_retry', { alias: 'kit-builder-large', error: 'timed out' }, 'warn: Review is tried again on kit-builder-large'],
      ['review_retry', { alias: null, error: 'no decision' }, 'warn: Review is tried again'],
      ['review_slimmed', { chars: 405157, slim_chars: 172803, error: 'core answer cut off' }, 'warn: Review is sent again with a shorter prompt'],
      ['review_slimmed', { chars: 405157, slim_chars: 172803, reason: 'before the call' }, 'warn: Review gets a shorter prompt'],
      ['pr_opened', { url: 'https://github.com/shop/app/pull/429' }, 'ok: pull request #429 opened'],
      ['pr_opened', { url: '' }, 'ok: pull request opened'],
      ['pr_not_opened', { status: 'failed', message: 'unknown error' }, 'bad: the pull request could not be opened'],
    ]);
  });

  it('tells how a change to the open pull request goes', () => {
    const opened: Row = ['story.pr_opened', { url: 'https://github.com/shop/app/pull/432' }];
    const begin: Row[] = [opened, ['story.revise_requested', { number: 1, resumed: false }], ['story.revise_started', { number: 1, findings: [] }], ['phase.start', { phase: 'CODE' }]];
    const began = [
      'ok: pull request #432 opened', 'move: a change to the open pull request is asked for',
      'move: goes back to the Coder to change the open pull request',
    ];
    expect(lines([...begin, ['phase.start', { phase: 'QA_FUNC' }], opened, ['story.pr_revised', { number: 1, same_pr: true }], opened])).toEqual([
      ...began, 'move: moves to QA', 'ok: the pull request was changed', 'ok: pull request #432 opened',
    ]);
    // However it ends, it is over: a later pull request is called opened again.
    const ends: [type: string, payload: Payload, want: string, detail: string][] = [
      ['revise_failed', { state: 'blocked', reason: 'reviewer unreachable' }, 'bad: the change to the pull request failed', 'reviewer unreachable'],
      ['revise_failed', { state: 'cancelled', reason: 'cancelled by the operator' }, 'warn: the change was cancelled', 'cancelled by the operator'],
      ['revise_crashed', { error: 'KeyError' }, 'bad: the change to the pull request failed', 'KeyError'],
      ['revise_refused', { why: 'the pull request is merged' }, 'warn: the change was refused: the pull request is merged', ''],
      ['revise_cancelled', { reason: 'not started' }, 'warn: the change was cancelled', 'not started'],
    ];
    for (const [type, payload, want, detail] of ends) {
      const told = read([...begin, [`story.${type}`, { number: 1, ...payload }], opened]);
      expect([...told.map(short), told[3].detail]).toEqual([...began, want, 'ok: pull request #432 opened', detail]);
    }
    // A request of the user about a test goes on to the Test writer before any Coder began: nobody sent it back.
    const asked: Row[] = [['story.test_dispute', { test: 'tests/a.py', raised_by: 'operator' }], ['phase.end', { phase: 'CODE', next_state: 'test_writing' }], ['phase.start', { phase: 'TEST_WRITE' }]];
    expect(lines([...begin, ...asked, ['phase.start', { phase: 'CODE' }]])).toEqual([
      ...began, 'warn: a test is disputed', 'move: moves to Test writer', 'move: moves to Coder',
    ]);
    // The same way back also when the change before it ended in QA.
    expect(lines([...begin, ['phase.start', { phase: 'QA_FUNC' }], ['story.revise_failed', { state: 'failed' }], ['story.revise_started', { number: 2 }], ['phase.start', { phase: 'CODE' }]]).pop()).toBe(began[2]);
    // One that goes on after a stop of the harness has no revise_started of its own.
    expect(lines([opened, ['story.revise_requested', { number: 1, resumed: true }], ['phase.start', { phase: 'CODE' }]])).toEqual(began);
    check([
      ['revise_stop_requested', { number: 1 }, 'warn: the change is being stopped'],
    ]);
  });

  it('tells what self-repair does and what a story waits for', () => {
    check([
      ['triage', { action: 'retry', reason: 'timed out' }, 'warn: self-repair looks at the failure'],
      ['triage', { action: 'escalate', reason: 'timed out' }, 'warn: self-repair looks at the failure'],
      ['triage', { action: 'none', reason: 'plan invalid' }, 'bad: self-repair does not run it again'],
      ['triage', { action: 'file-bug', reason: 'no slot' }, 'bad: self-repair does not run it again'],
      ['story_requeued', { attempt: 1, lanes: {} }, 'warn: self-repair runs it again'],
      ['story_requeued', { attempt: 2, lanes: { coder: 'kit-builder-large', 'test-writer': 'kit-builder@escalate' } }, 'warn: self-repair runs it again, Coder on kit-builder-large, Test writer on kit-builder@escalate'],
      ['story_reused_plan', {}, 'info: keeps its plan'],
      ['suspected_harness_bug', { attempts: 3, reason: 'no green' }, 'warn: self-repair suspects a fault in the harness'],
      ['harness_bug_filed', { bug: 'KC-B9.2', run: '20261119T165847-32a2b8' }, 'info: a fault in the harness was noted as KC-B9.2'],
      ['repair_backoff', { attempt: 2, seconds: 120 }, 'warn: self-repair waits 2 min, then runs it again'],
      ['story_waiting_for_memory', { available_mib: 1703, reserve_mib: 2560 }, 'warn: waits for free memory: 1703 of 2560 MiB'],
      ['waiting_for_devops_slot', { step: 'session', error: '16 of 16 in use' }, 'warn: waits for a free DevOps Agent session'],
      ['waiting_for_story', { holders: ['KC-S1.15.4'] }, 'warn: waits for KC-S1.15.4, which holds the same files'],
      ['waiting_for_story', { holders: ['KC-S1.1', 'KC-S1.2'] }, 'warn: waits for KC-S1.1 and KC-S1.2, which hold the same files'],
      ['plan_overlap_hold', { files: ['electron/preload.ts'], holder: 'KC-S1.2.2.5' }, 'warn: waits for KC-S1.2.2.5, which changes the same files'],
      ['plan_overlap_released', { holder: 'KC-S1.2.2.5', waited_s: 120 }, 'info: goes on after 2 min'],
      ['lane_wait', { model: 'kit-builder-large', role: 'reviewer', seconds: 69.7 }, 'info: the Reviewer waited 1.1 min for its turn on kit-builder-large'],
      ['lane_wait', { model: 'kit-builder-large', role: 'coder', coder_attempt: 2, seconds: 13 }, 'info: the second Coder waited 13 s for its turn on kit-builder-large'],
      ['outage_wait', { lane: 'kit-reviewer', seconds: 3600 }, 'warn: waits until kit-reviewer answers again'],
      ['outage_over', { lane: 'kit-reviewer', seconds: 1.7 }, 'ok: kit-reviewer answers again'],
      ['outage_wait_expired', { lane: 'kit-reviewer', seconds: 3600 }, 'bad: kit-reviewer did not answer for 1 h 0 min'],
      ['host_overloaded', { seconds: 6.3, slow_s: 5 }, 'warn: waits, as the machine is too busy'],
      ['host_recovered', { seconds: 73.6 }, 'ok: the machine is free enough again after 1.2 min'],
      ['host_wait_expired', { seconds: 3600 }, 'bad: the machine stayed too busy for 1 h 0 min'],
    ]);
  });

  it('tells the waits and the checks that are newer than the spec', () => {
    const waits = (kind: string, waiting_for: Payload[], more: Payload = {}) => ({ kind, waiting_for: waiting_for.map((w) => ({ kind, ...w })), ...more });
    const heavy = (more: Payload) => ({ command: 'uv run pytest -q', waiting_for: [{ kind: 'heavy_qa', holders: [], position: 1, ...more }] });
    check([
      ['story_waiting', waits('dependency', [{ story: 'KC-S1.1', state: 'coding' }, { story: 'KC-S1.2', state: 'queued' }]), 'warn: waits for KC-S1.1 and KC-S1.2, which have to be done first'],
      ['story_waiting', waits('dependency', [{ story: 'KC-S1.1', state: 'coding' }]), 'warn: waits for KC-S1.1, which has to be done first'],
      ['story_waiting', waits('same_files', [{ story: 'KC-S1.1', files: ['a.py'], before: 'start' }]), 'warn: waits for KC-S1.1, which changes the same files'],
      ['story_waiting', waits('run_paused', [{}]), 'warn: waits, as the run is paused'],
      ['story_waiting', waits('memory', [{ available_mib: 1703, reserve_mib: 2560 }]), 'warn: waits for free memory: 1703 of 2560 MiB'],
      ['story_waiting', waits('place', [{ in: 'harness', position: 2 }]), 'warn: waits for a free place, number 2 in line'],
      ['story_waiting', waits('weather', [{}]), 'warn: waits to start'],
      ['revise_waiting', waits('place', [{ in: 'harness', position: 1 }], { number: 2 }), 'warn: the change waits for a free place, number 1 in line'],
      ['story_wait_ended', { seconds: 300.2, kinds: ['place'] }, 'info: starts after a wait of 5 min'],
      ['story_wait_ended', { seconds: 20, kinds: ['place'], revise: 2 }, 'info: the change starts after a wait of 20 s'],
      ['heavy_qa_wait', heavy({ holders: [{ story: 'KC-S1.1' }, { story: 'KC-S1.2', run_id: 'r2', revise: true }] }), 'warn: waits with a heavy check until that of KC-S1.1 and KC-S1.2 in another run is over'],
      // The two Coders of a story wait for each other: the holder is then the story itself.
      ['heavy_qa_wait', { ...heavy({ holders: [{ story: STORY }] }), coder_attempt: 2 }, 'warn: the second Coder waits with a heavy check until that of the other Coder is over'],
      ['heavy_qa_wait', { ...heavy({ holders: [{ story: 'KC-S1.1' }, { story: 'KC-S1.1' }] }), coder_attempt: 1 }, 'warn: the first Coder waits with a heavy check until that of KC-S1.1 is over'],
      ['heavy_qa_wait', heavy({ clearing_containers: true }), 'warn: waits with a heavy check until older ones are cleared away'],
      ['heavy_qa_wait', heavy({}), 'warn: waits for its turn with a heavy check'],
      ['heavy_qa_started', { command: 'uv run pytest -q', token: true, waited_s: 300 }, 'info: a heavy check starts after a wait of 5 min'],
      ['heavy_qa_started', { command: 'uv run pytest -q', token: true, waited_s: 0 }, 'info: a heavy check starts'],
      ['suite_baseline', { exit_code: 1, failed: 58 }, 'info: 58 tests already failed before the work began'],
      ['suite_baseline', { exit_code: 1, failed: 1 }, 'info: 1 test already failed before the work began'],
      ['suite_baseline', { exit_code: 0, failed: 0 }, 'info: the tests passed before the work began'],
      ['suite_baseline', { exit_code: 2, failed: 0 }, null],
      ['suite_baseline_rerun', { seconds: 3600 }, 'warn: the tests ran out of time and run again, now up to 1 h 0 min'],
      ['suite_baseline_missing', { exit_code: 124, why: 'it ran past its limit' }, 'warn: the tests did not run to their end before the work began'],
      ['suite_base_check', { files: ['a.py'], failed: ['a.py::t', 'a.py::u'], problem: '' }, 'info: 2 tests fail without the change too'],
      ['suite_base_check', { files: ['a.py'], failed: [], problem: null }, 'info: the failed tests pass without the change'],
      ['suite_base_check', { files: ['a.py'], failed: [], problem: 'no session' }, 'warn: could not check if the tests fail without the change too'],
      ['qa_volume_close_failed', { error: 'volume is in use' }, 'warn: some files of a check could not be cleared away'],
    ]);
    // A check without a token is known to be a short one, and has no line at its end either.
    const starts = (token: boolean, more: Payload = {}): Row => ['story.heavy_qa_started', { command: 'uv run pytest -q', token, waited_s: 0, ...more }];
    const ended = (seconds: number, more: Payload = {}): Row => ['story.heavy_qa_ended', { command: 'uv run pytest -q', seconds, exit_code: 1, ...more }];
    expect(lines([starts(true), ended(592), starts(false), ended(42.1)])).toEqual(['info: a heavy check starts', 'info: the heavy check ended after 9.8 min']);
    expect(lines([starts(true, { coder_attempt: 1 }), starts(false, { coder_attempt: 2 }), ended(42.1, { coder_attempt: 2 }), ended(592, { coder_attempt: 1 })])).toEqual([
      'info: a heavy check starts', 'info: the heavy check ended after 9.8 min',
    ]);
    // The workspace of the check on the base branch is not that of the story.
    const setUp: Row[] = [['story.workspace_setup', { exit_code: 0, seconds: 5 }], ['story.setup_held', { files: [] }]];
    expect(lines([['story.suite_base_check_started', { session: 's1', files: ['a.py'] }], ...setUp, ['story.suite_base_check', { files: ['a.py'], failed: ['a.py::t'] }], ...setUp])).toEqual([
      'info: 1 test fails without the change too', 'info: workspace ready in 5 s',
    ]);
  });

  it('calls a stop a question only when self-repair does not run the story again', () => {
    const stop: Row = ['phase.end', { phase: 'REFINE', next_state: 'blocked', reason: 'refiner raised blocking questions' }, STORY, 0];
    const asks = 'person: waits for your answer: the Refiner is blocked';
    const looks = 'warn: the Refiner is blocked, self-repair looks at it';
    const at = (seconds: number) => START + seconds * 1000;
    expect(lines([stop], at(30))).toEqual([looks]);
    expect(lines([stop], at(31))).toEqual([asks]);
    // The word of self-repair, once it is there; that of another story does not count.
    expect(lines([stop, ['story.triage', { action: 'none' }, STORY, 1]], at(2))).toEqual([asks]);
    expect(lines([stop, ['story.triage', { action: 'none' }, 'KC-S5.1.1', 1]], at(2))[0]).toBe(looks);
    expect(lines([stop, ['story.triage', { action: 'escalate' }, STORY, 1]])).toEqual([looks, 'warn: self-repair looks at the failure']);
    // The end of the run is a line of the stories whose question is open.
    const end: Row = ['run.terminal', { status: 'done' }, null, 2];
    const stays = 'move: the run ends, the question stays open';
    const ended = read([stop, end], at(3), [STORY, 'KC-S5.1.1'])[1];
    expect([ended.who, ended.story_id, short(ended)]).toEqual([STORY, null, stays]);
    expect(lines([stop, ['phase.end', { phase: 'QA_FUNC', next_state: 'blocked' }, 'KC-S5.1.1', 1], end])).toEqual([
      asks, 'person: waits for your answer: QA is blocked', 'move: the run ends, the questions stay open',
    ]);
    // Self-repair waited in vain, for a model or for the machine: what was a pause is a question now.
    const vain = (type: string, before: Row, first: Row): string[] =>
      lines([first, before, [`story.${type}`, { lane: 'kit-reviewer', seconds: 3600 }, STORY, 3601], ['run.terminal', { status: 'done' }, null, 3602]]).slice(-2);
    const outage: Row = ['story.outage_wait', { lane: 'kit-reviewer', seconds: 3600 }, STORY, 1];
    expect(lines([stop, outage])).toEqual([looks, 'warn: waits until kit-reviewer answers again']);
    expect(vain('outage_wait_expired', outage, stop)).toEqual(['person: waits for your answer: kit-reviewer did not answer for 1 h 0 min', stays]);
    expect(vain('host_wait_expired', ['story.triage', { action: 'retry' }, STORY, 1], stop)).toEqual(['person: waits for your answer: the machine stayed too busy for 1 h 0 min', stays]);
    const failed: Row = ['phase.end', { phase: 'CODE', next_state: 'failed' }, STORY, 0];
    expect(vain('outage_wait_expired', outage, failed)).toEqual(['warn: waits until kit-reviewer answers again', 'bad: kit-reviewer did not answer for 1 h 0 min']);
    // A word of self-repair before the stop is not about it.
    expect(lines([['story.triage', { action: 'retry' }, STORY, -9], stop])).toEqual(['warn: self-repair looks at the failure', asks]);
    expect(lines([stop, end], at(3))).toEqual([asks, stays]);
    expect(lines([stop, ['story.review_not_an_outage', { reason: 'reviewer answer cut off' }, STORY, 1]], at(2))).toEqual([asks]);
    expect(lines([stop, ['phase.start', { phase: 'REFINE' }], end])).toEqual([asks, 'move: moves to Refiner']);
    expect(lines([['story.pr_opened', { url: 'https://github.com/shop/app/pull/1' }], end])).toEqual(['ok: pull request #1 opened']);
    // Its answer closes the question, and is told once.
    expect(lines([stop, ['story.answered', { answer: 'Yes.' }], ['story.story_started'], ['story.answer_resumed', { answer: 'Yes.' }], end])).toEqual([
      asks, 'move: your answer is in, the story goes on', 'move: starts',
    ]);
    expect(line('answer_resumed', { answer: 'Yes.', rounds: 1 })).toBe('move: your answer is in, the story goes on');
  });

  it('starts an event of the run with the stories of the run', () => {
    const stories = ['KC-S1.1', 'KC-S1.2', 'KC-S1.3', 'KC-S1.4', 'KC-S1.5'];
    const rows: Row[] = [
      ['run.run_submitted', { auto_approve: true, client: 'operator', stories }],
      ['run.run_recovered', { pending: stories, status: 'awaiting_approval' }],
      ['run.run_recovered', { pending: stories, resuming: ['KC-S1.2'] }],
      ['run.run_paused'], ['run.run_resumed'], ['run.run_cancel_requested'], ['run.run_cancelled'], ['run.terminal', { status: 'cancelled' }],
    ];
    const told = read(rows, LATER, stories);
    expect(told.map((l) => [l.who, short(l)])).toEqual([
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'info: run submitted, 5 stories'],
      ['KC-S1.2', 'move: the harness started again and goes on'],
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'warn: the run is paused'],
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'move: the run goes on'],
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'warn: the run is being cancelled'],
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'warn: the run was cancelled'],
      ['KC-S1.1, KC-S1.2, KC-S1.3 and 2 more', 'warn: the run was cancelled'],
    ]);
    expect(told[0]).toEqual({
      event_id: 'e0', run_id: '20261222T101238-1be200', story_id: null, who: 'KC-S1.1, KC-S1.2, KC-S1.3 and 2 more',
      at: START, text: 'run submitted, 5 stories', tone: 'info', detail: '',
    });
    expect(read([['run.decomposition_started', { chars: 889 }]], LATER, [])[0].who).toBe('the run');
    expect(lines([['run.decomposition_started', { chars: 889 }], ['run.run_proposed', { stories: ['KC-B9.2'], epic: 'Self-repair' }], ['run.run_decision', { approved: true }], ['run.run_decision', { approved: false }]])).toEqual([
      'move: the text is being split into stories', 'person: a run with 1 story waits for your approval', 'ok: the run was approved', 'warn: the run was turned down',
    ]);
  });

  it('has no line for an internal event, and the words of its name for an unknown one', () => {
    const internal = [
      'blackboard_note', 'session_started', 'session_closed', 'session_held', 'session_attached', 'setup_held', 'revise_started', 'review_not_an_outage', 'heavy_qa_ended', 'revise_ready',
      'kemory_written', 'memory_cited', 'escalation_unavailable', 'run_finished', 'exact_tests_seeded', 'guard_criteria', 'regression_guards_added',
      'plan_regression_guards_normalized', 'card_code_kept_from_refiner', 'coder_attempt_finished', 'coder_attempt_discarded', 'scope_settled',
      'static_analysis', 'tsc_baseline', 'tsc_diagnostics_excused', 'suite_base_check_started', 'escalation_enabled', 'plan_decision', 'plan_seeded',
    ];
    expect(internal.filter((name) => line(name, { files: [], role: 'coder' }) !== null)).toEqual([]);
    check([
      ['moon_phase_checked', { files: 3 }, 'info: moon phase checked'],
      ['constructor', {}, 'info: constructor'],
      ['', {}, 'info: story'],
    ]);
    expect(lines([['hai.search_started', { query: 'shop' }], ['hai.search_ended', {}]])).toEqual(['info: asks HAI for a skill to reuse', 'info: hai search ended']);
    // The frame that comes again with every answer of an ended run.
    const [frame] = framesOf([['run.terminal', { status: 'cancelled' }]]);
    expect(logLines({ run: runOf([STORY]), frames: [{ ...frame, event: 'terminal' }] }, LATER)).toEqual([]);
  });

  it('never fails on a payload it does not expect', () => {
    const source = readFileSync(join(process.cwd(), 'shared/harness-log.ts'), 'utf8');
    const known = [...source.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name);
    expect(known.length).toBeGreaterThan(80);
    const odd: (Payload | null)[] = [
      null, {}, { failed: 'AC1', paths: {}, files: null, ids: 7, errors: 'x', lanes: null, waiting_for: [null], candidates: [null], attempts: 1 },
      { seconds: 'soon', role: null, phase: null, next_state: {}, holders: [null], reason: { a: 1 }, url: 5, score: null, stories: 2, resuming: 'x' },
    ];
    // Without a payload the story is that of the event.
    expect(read([['story.story_started', null]])[0]).toMatchObject({ story_id: STORY, who: STORY, text: 'starts' });
    for (const payload of odd) {
      const rows = [...known.map((name) => `story.${name}`), 'phase.start', 'phase.end', 'run.terminal'].map((type): Row => [type, payload]);
      const told = read(rows);
      expect(told.length).toBeGreaterThan(50);
      expect(told.filter((l) => typeof l.text !== 'string' || !l.text || typeof l.detail !== 'string')).toEqual([]);
    }
  });

  it('cleans the text and the detail of a line, and makes them one line each', () => {
    // What the sentence leaves out is in the detail.
    const details: [type: string, payload: Payload, want: string][] = [
      ['session', { role: 'coder', seconds: 9, error: 'no JSON' }, 'no JSON'],
      ['session', { role: 'coder', seconds: 9, timed_out: true, error: 'timed out after 30 min' }, 'timed out after 30 min'],
      ['qa_functional', { failed: ['AC1', 'lint'] }, 'AC1, lint'],
      ['pr_not_opened', { message: 'unknown error' }, 'unknown error'],
      ['story_skipped', { reason: 'dependencies not done' }, 'dependencies not done'],
      ['triage', { action: 'none', reason: 'plan invalid' }, 'plan invalid'],
      ['plan_rejected', { attempt: 1, errors: ['no such file', 'no read call'] }, 'no such file; no read call'],
    ];
    for (const [type, payload, want] of details) expect([type, read([[`story.${type}`, payload]])[0].detail]).toEqual([type, want]);
    const comment = "Use postgres://shop:s3cretpw@10.20.0.5/shop.\n\n  See /Users/ann/notes/plan.md";
    const [back, failed, crashed] = read([
      ['story.plan_gate', { decision: 'rejected', comment }],
      ['phase.end', { phase: 'CODE', next_state: 'failed', reason: `cannot write ${'a'.repeat(400)}` }],
      ['story.story_crashed', { error: "FileNotFoundError: PosixPath('/Volumes/Data/Repos/shop/custom-session-20261001-mde5')" }],
    ]);
    expect(back.text).toBe('plan sent back: Use [address]. See plan.md');
    expect(failed.detail).toHaveLength(300);
    expect(crashed.detail).toBe("FileNotFoundError: PosixPath('custom-session-20261001-mde5')");
    expect(read([['story.moon_phase_checked', {}, 'https://shop.example.com']])[0].who).toBe('[address]');
  });

  it('tells a real run from its start to its end', () => {
    type Recorded = { run_id: string; stories: string[]; events: [string, string | null, string, Payload?][] };
    const recorded: Recorded[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
    const run = recorded.find((r) => r.run_id === '20261124T143032-a439db')!;
    const frames = framesOf(run.events.map(([time, story, type, payload]) => [type, payload, story, (Date.parse(time) - START) / 1000]));
    const before = JSON.stringify(frames);
    const told = logLines({ run: runOf(run.stories, run.run_id), frames }, Date.parse('2026-11-25T00:00:00Z'));
    expect(JSON.stringify(frames)).toBe(before);
    expect(told.map((l) => l.at)).toEqual([...told.map((l) => l.at)].sort((a, b) => a - b));
    expect(told.filter((l) => l.who === 'KC-S1.3.108').map((l) => l.text.replace(/ finished .*/, ' finished'))).toEqual([
      'starts', 'moves to Refiner', 'Refiner finished', 'moves to Planner', 'Planner finished',
      'plan gate passed by policy, no person needed', 'moves to Test writer', 'tests come from the card', 'moves to Coder',
      'First Coder finished', 'Second Coder finished', 'the work of the first Coder: 3 criteria failed',
      'the work of the second Coder: 3 criteria failed', 'moves to QA', 'QA: 4 checks failed', 'QA sends it back to the Coder',
      'Coder finished', 'moves to QA', 'QA: 4 checks failed', 'a test is disputed', 'QA sends it back to the Test writer',
      'Test writer finished', 'moves to Coder', 'Coder finished', 'moves to QA', 'QA: every criterion passed', 'moves to Review',
      'Reviewer finished', 'Reviewer finished', 'Reviewer finished', 'Review: changes asked, 3 blocking',
      'Review sends it back to the Coder', 'Coder finished', 'waits for your answer: the Coder is blocked',
      'the run ends, the question stays open', 'your answer is in, the story goes on', 'starts again', 'moves to Coder', 'Coder finished',
      'moves to QA', 'QA: every criterion passed', 'moves to Review', 'Reviewer finished', 'Reviewer finished', 'Reviewer finished',
      'Review: approved', 'moves to Pull request', 'pull request opened',
    ]);
  });
});
