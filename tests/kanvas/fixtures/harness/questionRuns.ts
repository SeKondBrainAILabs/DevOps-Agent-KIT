/**
 * Runs of November 2026 as KIT Harness lists and answers them at noon of the 26th: the ten newest finished ones, those
 * with a blocked story, those that have the same story again, and three without such a story (219dd6, b87456 with a
 * failed one, and 44f0d5, which was cancelled). The others are left out. Of the events only those are here that say
 * where a blocked story is, with their times; a local path stands in another folder.
 */
import type { HarnessRun, HarnessRunSummary } from '../../../../shared/harness-types';
import { DAK, framesOf, KIT, type Event, type Served } from './usualRuns';

export const NOON = Date.parse('2026-11-26T12:00:00Z');
const OS = 'SeKondBrainAILabs/cognition_os';
const CORE = '/work/Core_Ai_Backend/Core_Ai_Backend';

/** Each story with the state it ended in, and its repository when that is not the first one. */
const RUNS: [run_id: string, status: string, repos: string[], stories: string][] = [
  ['20261126T083221-138d37', 'done', [KIT], 'KC-S1.3.125 done'],
  ['20261126T045450-320670', 'done', [KIT], 'KC-S1.3.124 done'],
  ['20261126T031602-ab5110', 'done', [KIT], 'KC-S1.3.123 done'],
  ['20261126T014646-653d0d', 'done', [KIT], 'KC-S1.3.122 done'],
  ['20261126T000255-d03ed5', 'done', [KIT], 'KC-S1.3.121 done'],
  ['20261125T200233-bbd8dc', 'done', [KIT], 'KC-S1.3.120 done'],
  ['20261125T175748-1c1f09', 'done', [KIT], 'KC-S1.3.119 done'],
  ['20261125T163002-6c4179', 'done', [KIT], 'KC-S1.3.117 done'],
  ['20261125T144243-88d055', 'done', [KIT], 'KC-S1.3.116 done'],
  ['20261125T123903-ca3e88', 'done', [KIT], 'KC-S1.3.115 done'],
  ['20261125T070830-219dd6', 'done', [KIT], 'KC-S1.3.118 done'],
  ['20261123T215336-9cac64', 'done', [DAK, OS],
    'KC-S1.2.2.1 done, KC-S1.2.2.2 done, KC-S1.2.2.3 done, KC-S1.2.2.4 done, KC-S1.2.2.5 done, KC-S1.2.2.7 blocked 1, KC-S1.2.2.8 done 1'],
  ['20261123T140844-1569e0', 'done', [KIT], 'KC-S1.3.101 done'],
  ['20261123T123007-88e729', 'done', [KIT], 'KC-S1.3.101 blocked'],
  ['20261121T184914-22ad9f', 'done', [KIT], 'KC-S1.3.84 done'],
  ['20261121T135725-44f0d5', 'cancelled', [KIT], 'KC-S1.3.94 cancelled'],
  ['20261121T130244-b87456', 'done', [KIT], 'KC-S1.3.93 failed'],
  ['20261121T113504-a4e327', 'done', [KIT], 'KC-S1.3.84 blocked'],
  ['20261119T060908-bffe96', 'done', [DAK], 'KC-S1.2.2.2 done, KC-S1.2.2.3 blocked, KC-S1.2.2.4 failed, KC-S1.2.2.5 failed'],
  ['20261113T120232-7eb725', 'done', [CORE, KIT], 'KC-S1.14.2 failed, KC-S1.14.3 failed, KC-S1.14.5 queued 1'],
  ['20261112T175138-024ff1', 'done', [CORE, KIT], 'KC-S1.14.2 blocked, KC-S1.14.3 blocked, KC-S1.14.5 queued 1'],
  ['20261110T202148-41acbe', 'done', ['/work/SA-Piggy-Bank/SA-Piggy-Bank'], 'KC-B9.1.1 blocked'],
];

const TWICE = 'reviewer blocks code that passed QA';
const VENV = 'setup failed: uv venv --allow-existing -p 3.14 /venv exited 126';
/** The way of a blocked story: the day of November and the time, and the state it came to or what the harness wrote then. */
const WAYS: Record<string, [way: string, reason: string, question: string]> = {
  'KC-S1.2.2.7': [
    `24T03:21:09 started, 24T03:21:42 refining, 24T03:23:34 planning, 24T03:27:07 test_writing, 24T03:46:20 qa_functional, 24T03:46:55 reviewing,
     24T03:53:15 coding, 24T05:46:03 qa_functional, 24T05:46:47 reviewing, 24T05:54:27 coding, 24T06:30:22 qa_functional, 24T06:31:01 reviewing,
     24T06:33:40 coding, 24T06:57:21 qa_functional, 24T06:57:48 reviewing, 24T07:15:44 blocked, 24T07:16:06 answered, 24T07:18:54 started,
     24T07:18:54 resumed, 24T07:18:54 coding, 24T07:34:06 qa_functional, 24T07:34:41 reviewing, 24T07:37:26 blocked, 24T08:10:17 end`,
    TWICE, 'QA passed, but the Reviewer still blocks after 5 review rejections: tests/test_registry_completeness.py'],
  'KC-S1.3.101': ['23T12:30:07 started, 23T13:47:23 coding, 23T14:00:53 qa_functional, 23T14:04:00 blocked, 23T14:04:00 end',
    'too many test disputes', 'The Coder has disputed the tests 3 times'],
  'KC-S1.3.84': ['21T11:35:04 started, 21T12:39:44 qa_functional, 21T12:42:43 reviewing, 21T12:57:48 blocked, 21T12:57:48 end',
    TWICE, 'QA passed, but the Reviewer still blocks after 2 review rejections'],
  'KC-S1.2.2.3': ['19T07:25:23 started, 19T09:25:19 qa_functional, 19T09:26:23 reviewing, 19T09:38:42 blocked, 19T16:58:47 end',
    TWICE, 'QA passed, but the Reviewer still blocks after 3 fix rounds'],
  // A stop in Set up has no event of its own.
  'KC-S1.14.2': ['12T18:05:47 started, 12T18:05:53 triage, 12T18:05:55 end', VENV, 'Preparing the worktree failed'],
  'KC-S1.14.3': ['12T18:05:47 started, 12T18:05:53 triage, 12T18:05:55 end', VENV, 'Preparing the worktree failed'],
  'KC-B9.1.1': ['10T20:22:28 started, 10T20:30:23 refining, 10T20:32:06 blocked, 10T20:32:06 end', 'refiner raised blocking questions',
    'Which specific API endpoint or capability failed in the regression'],
};
const PHASES: Record<string, string> = {
  refining: 'REFINE', planning: 'PLAN', test_writing: 'TEST_WRITE', coding: 'CODE', qa_functional: 'QA_FUNC', reviewing: 'REVIEW',
};

/** The events of a story that goes the way of WAYS. */
function eventsOf(story: string): Event[] {
  const events: Event[] = [];
  const [way, reason] = WAYS[story];
  let phase = '';
  for (const step of way.split(/,\s*/)) {
    const [time, to] = step.split(' ');
    const at = Date.parse(`2026-11-${time}Z`);
    const triage = { action: 'none', attempts: 0, kind: 'needs-human', lane: null, reason, role: null, why: 'left for a human' };
    if (phase && (PHASES[to] || to === 'blocked')) {
      events.push([at, 'kit.phase.end', story, { phase, status: 'end', next_state: to, ...(to === 'blocked' ? { reason } : {}) }]);
      phase = '';
    }
    if (PHASES[to]) events.push([at, 'kit.phase.start', story, { phase: phase = PHASES[to], status: 'start' }]);
    else if (to === 'started') events.push([at, 'kit.story.story_started', story, { running: 1 }]);
    else if (to === 'answered') events.push([at, 'kit.story.answered', story, { answer: 'The Reviewer is right.' }]);
    else if (to === 'resumed') events.push([at, 'kit.story.answer_resumed', story, { answer: 'The Reviewer is right.', rounds: 3 }]);
    else if (to === 'end') events.push([at, 'kit.run.terminal', null, { status: 'done' }]);
    else events.push([at, 'kit.story.triage', story, triage]);
  }
  return events;
}

/** The runs in the order of the list, the newest first. */
export function novemberRuns(): Served[] {
  return RUNS.map(([run_id, status, repos, all]) => {
    const created_at = run_id.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d).*/, '$1-$2-$3T$4:$5:$6.500000+00:00');
    // The replies before 15 November have no reason.
    const stories: HarnessRun['stories'] = all.split(', ').map((text) => {
      const [story_id, state, repo = 0] = text.split(' ');
      const [, reason, question] = state === 'blocked' ? WAYS[story_id] : ['', '', ''];
      return { story_id, title: `Title of ${story_id}`, repo: repos[Number(repo)], state, questions: question ? [question] : [], ...(reason && run_id > '20261115' ? { reason } : {}) };
    });
    const counts: HarnessRunSummary['stories'] = {};
    for (const { state } of stories) counts[state] = (counts[state] ?? 0) + 1;
    const events = stories.flatMap(({ story_id, state }) => (state === 'blocked' ? eventsOf(story_id) : [])).sort((a, b) => a[0] - b[0]);
    // The end of a run is one event, however many of its stories are blocked.
    const once = events.filter(([, type], i) => type !== 'kit.run.terminal' || !events.slice(i + 1).some((e) => e[1] === type));
    const head = { run_id, status, created_at, repos };
    const totals = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
    return { entry: { ...head, stories: counts }, reply: { ...head, stories, role_totals: {}, totals }, frames: framesOf(run_id, once) };
  });
}
