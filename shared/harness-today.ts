/**
 * The runs that count for today (KC-S2.1.22). A run counts when it has an event since local midnight, however old
 * it is. The list says it with `last_event_at`; a harness from before KC-S1.3.212 does not send it.
 */

import { isUnfinishedRun, type HarnessRunSummary } from './harness-types';

const WEEK_MS = 7 * 24 * 60 * 60_000;

/** The start of the local day of a time. */
export const midnightOf = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** The run is of the last seven days or not finished. */
const isRecent = ({ status, created_at }: HarnessRunSummary, now: number) =>
  isUnfinishedRun(status) || (typeof created_at === 'string' && Date.parse(created_at) >= midnightOf(now) - WEEK_MS);

/**
 * The runs of the list with an event since midnight. When it does not say so of each run, those of the last seven
 * days and those that are not finished stand for them, and `partial` says that there can be more.
 */
export function runsOfToday(list: HarnessRunSummary[], now: number): { runs: HarnessRunSummary[]; partial: boolean } {
  const midnight = midnightOf(now);
  let partial = false;
  const runs = list.filter((run) => {
    const last = run.last_event_at;
    if (last === null) return false; // It has no event at all.
    const at = typeof last === 'string' ? Date.parse(last) : NaN;
    if (!Number.isNaN(at)) return at >= midnight;
    partial = true;
    return isRecent(run, now);
  });
  return { runs, partial };
}

/**
 * The runs that are read for the events of one story (KC-S2.1.23): those of the last seven days, those that are not
 * finished and those of today. The list does not name the stories of a run, so any of the `older` runs can have it too.
 */
export function runsOfWeek(list: HarnessRunSummary[], now: number): { runs: HarnessRunSummary[]; older: HarnessRunSummary[] } {
  const today = new Set(runsOfToday(list, now).runs);
  const isMine = (run: HarnessRunSummary) => today.has(run) || isRecent(run, now);
  const any = list.filter((run) => run.last_event_at !== null);
  return { runs: any.filter(isMine), older: any.filter((run) => !isMine(run)) };
}
