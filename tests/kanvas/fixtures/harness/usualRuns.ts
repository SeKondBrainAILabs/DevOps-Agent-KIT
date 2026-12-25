/**
 * Runs as KIT Harness sends them (its src/kit_harness/featurebus.py and runs.py): the entry in the list, the reply and
 * the frames of the events. The order of the events is that of run 20261224T181728-50c6bc, a story whose card gave the
 * code; only the events that say where a story is are here. The lengths of the stays are given by the test.
 */
import type { HarnessFrame, HarnessRun, HarnessRunSummary } from '../../../../shared/harness-types';

export const KIT = 'SeKondBrainAILabs/kit_coding_harness';
export const DAK = 'SeKondBrainAILabs/DevOps-Agent-KIT';
export const MINUTE = 60_000;

export type Event = [at: number, type: string, story: string | null, payload?: Record<string, unknown>];
export type Stays = [state: string, ms: number][];
const PHASES: Record<string, string> = {
  refining: 'REFINE', planning: 'PLAN', test_writing: 'TEST_WRITE', coding: 'CODE', qa_functional: 'QA_FUNC', reviewing: 'REVIEW',
};
/** The usual way of a story, in minutes. */
export const WAY: Stays = [
  ['preparing', 0.2], ['refining', 4], ['planning', 2], ['test_writing', 3], ['qa_functional', 17], ['reviewing', 4.5], ['pr_open', 0.1],
].map(([state, minutes]) => [state as string, Number(minutes) * MINUTE]);

export function framesOf(run_id: string, events: Event[]): HarnessFrame[] {
  const frames: HarnessFrame[] = events.map(([at, event_type, story, payload], i) => {
    const event_id = `${run_id}/${i}`;
    const timestamp = new Date(at).toISOString().replace('Z', '000+00:00');
    const envelope = { schema_version: '1.0', event_id, event_type, timestamp, source_agent_id: 'kit.harness' };
    const data = { ...envelope, payload: { ...payload, ...(story ? { story_id: story } : {}) }, correlation_id: story, run_id };
    return { schema_version: '1.0', event: 'feature_bus', event_id, timestamp, data };
  });
  const end = frames.filter((frame) => frame.data.event_type === 'kit.run.terminal').pop();
  if (end) frames.push({ ...end, event: 'terminal', event_id: `${run_id}/terminal`, data: { run_id, status: end.data.payload!.status } });
  return frames;
}

/** The events of a story that begins at `start`. It is still at its last station when `ends` is left out. */
export function eventsOf(story: string, stays: Stays, start: number, ends?: 'done'): Event[] {
  const events: Event[] = [[start, 'kit.run.run_submitted', null, { stories: [story] }], [start, 'kit.story.story_started', story, { running: 1 }]];
  let at = start;
  stays.forEach(([state, ms], i) => {
    if (PHASES[state]) events.push([at, 'kit.phase.start', story, { phase: PHASES[state], status: 'start' }]);
    const next = stays[i + 1]?.[0];
    if (!next && !ends) return;
    at += ms;
    if (PHASES[state]) events.push([at, 'kit.phase.end', story, { phase: PHASES[state], status: 'end', next_state: next ?? 'done' }]);
    if (state === 'pr_open') events.push([at, 'kit.story.pr_opened', story, { url: 'https://git.example/pull/12' }]);
  });
  if (ends) events.push([at, 'kit.run.terminal', null, { status: ends }], [at + 600, 'kit.run.kemory_written', null, {}]);
  return events;
}

export interface Served {
  entry: HarnessRunSummary;
  reply: HarnessRun;
  frames: HarnessFrame[];
}

let made = 0;
/** One run of one story: finished, or with the story at the last station of `stays` since `since`. */
export function runOf(repo: string, stays: Stays, { ended = 0, since = 0, story = '' }): Served {
  made += 1;
  const id = `20261224T090000-${made.toString(16).padStart(6, '0')}`;
  const name = story || `KC-S1.9.${made}`;
  const all = stays.reduce((sum, [, ms]) => sum + ms, 0);
  const start = ended ? ended - all : since - all + stays[stays.length - 1][1];
  const [status, state] = ended ? ['done', 'done'] : ['running', stays[stays.length - 1][0]];
  const head = { run_id: id, status, created_at: new Date(start).toISOString().replace('Z', '000+00:00'), repos: [repo] };
  const none = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  return {
    entry: { ...head, stories: { [state]: 1 } },
    reply: { ...head, stories: [{ story_id: name, title: `Title of ${name}`, repo, state, reason: '' }], role_totals: {}, totals: none },
    frames: framesOf(id, eventsOf(name, stays, start, ended ? 'done' : undefined)),
  };
}
