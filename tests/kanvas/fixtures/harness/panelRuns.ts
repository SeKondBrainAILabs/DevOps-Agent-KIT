/**
 * Runs of stories in every state for the panels of the Overview, in the shape that KIT Harness sends, and a harness that
 * serves them. The times of an event are minutes before START.
 */
import { DAK, framesOf, MINUTE, type Event, type Served } from './usualRuns';
import { installHarnessApi } from './mockHarness';

/** Local time, as the panels show the clock of the user. */
export const START = new Date(2026, 11, 23, 15, 0).getTime();
export type Row = [minutes: number, type: string, payload?: Record<string, unknown>];
type Ends = { status?: string; state?: string; reason?: string; questions?: string[]; more?: string[] };

let made = 0;
/** One run of the story `id`, or of it and `more` that have not begun. */
export function run(id: string, rows: Row[], { status = 'running', state = 'coding', reason = '', questions, more = [] }: Ends = {}): Served {
  made += 1;
  const run_id = `20261223T100000-${made.toString(16).padStart(6, '0')}`;
  const time = (minutes: number) => START - minutes * MINUTE;
  const created_at = new Date(time(Math.max(...rows.map(([m]) => m)))).toISOString();
  const head = { run_id, status, created_at, repos: [DAK] };
  const events = rows.map(([m, type, payload]): Event => [time(m), `kit.${type}`, type.startsWith('run.') ? null : id, payload]);
  const story = (story_id: string) => ({ story_id, title: `${story_id} Title of ${story_id}`, repo: DAK, state, reason, ...(questions ? { questions } : {}) });
  const totals = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  return {
    entry: { ...head, stories: { [state]: 1 + more.length } },
    reply: { ...head, stories: [id, ...more].map(story), role_totals: {}, totals },
    frames: framesOf(run_id, events),
  };
}

const phase = (minutes: number, name: string): Row => [minutes, 'phase.start', { phase: name }];
const left = (minutes: number, name: string, next: string, reason?: string): Row => [minutes, 'phase.end', { phase: name, next_state: next, reason }];
const over = (minutes: number, status: string): Row => [minutes, 'run.terminal', { status }];
const opened = (id: string, minutes: number): Row => [minutes, 'story.pr_opened', { url: `https://git.example/pull/${id.split('.').pop()}` }];

/** At the station of `name` since `minutes`; its run began a minute before. */
export const atWork = (id: string, name: string, minutes: number, ...then: Row[]) =>
  run(id, [[minutes + 1, 'story.story_started'], phase(minutes, name), ...then]);
export const waiting = (id: string, minutes: number, reason = '') => run(id, [[minutes, 'run.run_submitted']], { state: 'queued', reason });
export const paused = (id: string, minutes: number) => {
  const served = atWork(id, 'CODE', minutes, [1, 'run.run_paused']);
  served.entry.status = served.reply.status = 'paused';
  return served;
};
/** `minutes` in the Coder, back from QA after a first round. */
export const secondRound = (id: string, minutes: number) => run(id, [
  [minutes + 9, 'story.story_started'], phase(minutes + 8, 'CODE'), left(minutes + 4, 'CODE', 'qa_functional'), phase(minutes + 4, 'QA_FUNC'),
  [minutes, 'story.qa_functional', { failed: ['AC1', 'AC2'] }], left(minutes, 'QA_FUNC', 'coding'), phase(minutes, 'CODE'),
]);
export const unknown = (id: string, minutes: number, word: unknown = 'dreaming') =>
  run(id, [[minutes + 2, 'story.story_started'], phase(minutes + 1, 'CODE'), left(minutes, 'CODE', word as string)], { state: word as string });
export const plan = (id: string, minutes: number) => run(id, [
  [minutes + 2, 'story.story_started'], phase(minutes + 1, 'PLAN'), left(minutes, 'PLAN', 'awaiting_plan_approval'),
], { state: 'awaiting_plan_approval' });
export const held = (id: string, minutes: number, ...more: string[]) =>
  run(id, [[minutes, 'run.run_proposed', { stories: [id, ...more] }]], { status: 'awaiting_approval', state: 'queued', more });
export const question = (id: string, minutes: number, questions = ['Which way?']) => run(id, [
  [minutes + 2, 'story.story_started'], phase(minutes + 1, 'CODE'), left(minutes, 'CODE', 'blocked', 'coder is blocked'), over(minutes, 'done'),
], { status: 'done', state: 'blocked', reason: 'coder is blocked', questions });
export const done = (id: string, minutes: number, ...then: Row[]) => run(id, [
  [minutes + 5, 'story.story_started'], phase(minutes + 4, 'REVIEW'), left(minutes + 1, 'REVIEW', 'pr_open'), opened(id, minutes), over(minutes, 'done'), ...then,
], { status: 'done', state: 'done' });
export const failed = (id: string, minutes: number, reason = '') => run(id, [
  [minutes + 5, 'story.story_started'], phase(minutes + 4, 'CODE'), left(minutes, 'CODE', 'failed', reason), over(minutes, 'failed'),
], { status: 'failed', state: 'failed', reason });
export const cancelled = (id: string, minutes: number) => run(id, [
  [minutes + 5, 'story.story_started'], phase(minutes + 4, 'CODE'), left(minutes, 'CODE', 'cancelled'), over(minutes, 'cancelled'),
], { status: 'cancelled', state: 'cancelled' });
/** A proposal that nobody approved: it never began. */
export const dropped = (id: string, minutes: number) =>
  run(id, [[minutes + 5, 'run.run_proposed'], [minutes, 'run.run_cancelled']], { status: 'cancelled', state: 'cancelled' });
/** `id` failed, so `next`, which depends on it, never began. The reply says why, or only the event, as after a new start of the harness. */
export const leftBehind = (id: string, next: string, minutes: number, byReply = true): Served => {
  const served = run(id, [
    [minutes + 5, 'story.story_started'], phase(minutes + 4, 'CODE'), left(minutes, 'CODE', 'failed', 'no tests'),
    [minutes, 'story.story_skipped', { reason: `dependencies not done: ['${id}']` }], over(minutes, 'done'),
  ], { status: 'done', state: 'failed', reason: 'no tests', more: [next] });
  const { data } = served.frames.find((frame) => frame.data.event_type === 'kit.story.story_skipped')!;
  Object.assign(data, { correlation_id: next, payload: { ...data.payload, story_id: next } });
  Object.assign(served.reply.stories[1], byReply ? { state: 'blocked', reason: `waiting on ${id}` } : { state: 'queued', reason: undefined });
  served.entry.stories = { failed: 1, [byReply ? 'blocked' : 'queued']: 1 };
  return served;
};
/** The harness stopped in the middle of a change to its pull request. */
export const interrupted = (id: string, minutes: number) => {
  const served = done(id, minutes + 60, [minutes, 'story.revise_requested', { number: 1 }]);
  served.reply.stories[0].reason = 'revise interrupted by a restart: harness_revise_pr resumes it';
  return served;
};
/** A change that ended without a new state of the pull request. */
export const changeEnded = (id: string, minutes: number, how: string, payload: Record<string, unknown>) =>
  done(id, minutes + 60, [minutes + 1, 'story.revise_requested', { number: 1 }], [minutes, `story.${how}`, { number: 1, ...payload }]);

/** window.api.harness with these runs, the newest first. `down` ends every call as when the harness is away. */
export function serve(runs: Served[]) {
  const server = { runs, down: false, calls: [] as string[] };
  const find = (id: string) => server.runs.find(({ entry }) => entry.run_id === id)!;
  const answer = async (call: string, data: () => unknown) => {
    server.calls.push(call);
    if (server.down) return { success: false, error: { code: 'HARNESS_OFFLINE', message: 'KIT Harness unreachable' } };
    return { success: true, data: JSON.parse(JSON.stringify(data())) };
  };
  installHarnessApi({
    listRuns: () => answer('list', () => server.runs.map(({ entry }) => entry)),
    getRun: (id: string) => answer('reply', () => find(id).reply),
    events: (id: string, cursor?: string | null) => answer('events', () => {
      const { frames } = find(id);
      const from = frames.findIndex((f) => f.event_id === cursor) + 1;
      return { run_id: id, resumed_after: cursor ?? null, frames: frames.slice(from), cursor: frames[frames.length - 1]?.event_id ?? null };
    }),
    clusterStatus: () => answer('cluster', () => ({
      core: { ok: true }, devops_agent: { ok: true },
      engines: { planner: { model: 'kit-planner' }, coder: { model: 'kit-builder' }, reviewer: { model: 'kit-reviewer' } },
    })),
    getStory: (id: string, story: string) => answer('story', () => ({
      ...(find(id).reply.stories.find(({ story_id }) => story_id === story) ?? { story_id: story }), story: { id: story, title: story }, plan: null, evidence: null,
    })),
    storyOutput: () => answer('output', () => ({ items: [], cursor: '0', more: false, live: true })),
  });
  return server;
}
