/**
 * Open questions of finished runs (KC-S2.1.19). A story that asks the user something ends its run when nothing
 * else is left to do there, so its question stands in a run that is done. These rules say which of them are
 * still open. One that nobody answered for 14 days is not: in December 2026 two of the three such stories were merged long ago.
 */

import { isOldQuestion } from './harness-headline';
import { overviewAt, type OverviewRun, type OverviewStory } from './harness-overview';
import { isUnfinishedRun, type HarnessRunSummary } from './harness-types';

const DAY = 24 * 60 * 60_000;
/** Older runs are not read. A question is open for 14 days, and it came at most two days after the start of its run. */
const NOT_OLDER = 16 * DAY;

/** The finished runs of the list that can have an open question. */
export function runsToAsk(list: HarnessRunSummary[], now: number): HarnessRunSummary[] {
  return list.filter(({ status, stories, created_at }) =>
    !isUnfinishedRun(status) && status !== 'cancelled' && stories?.blocked > 0 && now - Date.parse(created_at) < NOT_OLDER);
}

/** The questions of a run that are not older than 14 days. */
export function questionsIn(run: OverviewRun, now: number): OverviewStory[] {
  return overviewAt({ runs: [run] }, now).filter((story) => story.ask === 'answer' && !isOldQuestion(story, now));
}

/**
 * The runs in which the story can have been submitted again, the first one first: with it the question is over.
 * This is the harness's own rule, by which a cancelled run does not count. A repository can stand in the list as
 * owner/name or as a path. Any answer must do here, as this runs while the page is drawn.
 */
export function laterRuns(list: HarnessRunSummary[], { run_id, repo }: OverviewStory): HarnessRunSummary[] {
  const name = (path: string) => String(path).replace(/\/+$/, '').split('/').pop();
  return list
    .filter((run) =>
      run.run_id > run_id && run.status !== 'cancelled' &&
      (!repo || !Array.isArray(run.repos) || run.repos.some((other) => name(other) === name(repo))))
    .sort((a, b) => (a.run_id < b.run_id ? -1 : 1));
}

/** The stories of each run that was read, by its id. */
type StoriesOf = ReadonlyMap<string, string[]>;

/**
 * The later runs that can still hold the story of a question, null when one that was read has it: then the question is
 * over. A run that is over and was not read can hold it; one that still goes is read soon by useHarnessLive.
 */
function unreadAfter(story: OverviewStory, list: HarnessRunSummary[], storiesOf: StoriesOf): HarnessRunSummary[] | null {
  const later = laterRuns(list, story);
  if (later.some(({ run_id }) => storiesOf.get(run_id)?.includes(story.story_id))) return null;
  return later.filter(({ run_id, status }) => !storiesOf.has(run_id) && !isUnfinishedRun(status));
}

/** The runs to read before it is known which questions of the run are open. */
export function runsToCheck(run: OverviewRun, list: HarnessRunSummary[], storiesOf: StoriesOf, now: number): HarnessRunSummary[] {
  return questionsIn(run, now).flatMap((story) => unreadAfter(story, list, storiesOf) ?? []);
}

/** The same run with those of its stories only that have an open question, as far as that is known. */
export function withOpenOnly<T extends OverviewRun>(run: T, list: HarnessRunSummary[], storiesOf: StoriesOf, now: number): T {
  const open = questionsIn(run, now)
    .filter((story) => unreadAfter(story, list, storiesOf)?.length === 0)
    .map((story) => story.story_id);
  return { ...run, run: { ...run.run, stories: run.run.stories.filter(({ story_id }) => open.includes(story_id)) } };
}

/**
 * The open questions that a newer harness names in the list itself. `read` is their run as it was read before, if it was: what its
 * events say of them stays. Else it is one run for each, as no station is known.
 */
export function askedInList({ blocked = [], ...entry }: HarnessRunSummary, now: number, read?: OverviewRun): OverviewRun[] {
  const totals = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  const named = blocked.filter((one) => typeof one?.id === 'string' && !one.later_run).map(({ id, since }): OverviewRun => ({
    // Without its events a question is as old as its run.
    run: { ...entry, created_at: since ?? entry.created_at, stories: [{ story_id: id, title: '', state: 'blocked' }], role_totals: {}, totals },
    frames: [],
    readAt: Infinity,
  })).filter((run) => questionsIn(run, now).length > 0);
  const ids = named.map(({ run }) => run.stories[0].story_id);
  const known = read?.frames.length ? questionsIn(read, now).map(({ story_id }) => story_id) : [];
  // A question that came after the last event that was read is another one.
  const last = Date.parse(read?.frames[read.frames.length - 1]?.timestamp ?? '');
  if (!read || !ids.length || ids.some((id) => !known.includes(id)) || named.some(({ run }) => Date.parse(run.created_at) > last)) return named;
  return [{ ...read, run: { ...read.run, stories: read.run.stories.filter(({ story_id }) => ids.includes(story_id)) } }];
}
