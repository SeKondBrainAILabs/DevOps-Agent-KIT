/**
 * The runs that count for today (KC-S2.1.22). A run counts when it has an event since local midnight, however old
 * it is. The list says it with `last_event_at`; a harness from before KC-S1.3.212 does not send it.
 */

import { isUnfinishedRun, type HarnessRunSummary } from './harness-types';

const WEEK_MS = 7 * 24 * 60 * 60_000;

/** The start of the local day of a time. */
export const midnightOf = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/**
 * The runs of the list with an event since midnight. When it does not say so of each run, those of the last seven
 * days and those that are not finished stand for them, and `partial` says that there can be more.
 */
export function runsOfToday(list: HarnessRunSummary[], now: number): { runs: HarnessRunSummary[]; partial: boolean } {
  const midnight = midnightOf(now);
  let partial = false;
  const runs = list.filter(({ last_event_at: last, status, created_at }) => {
    if (last === null) return false; // It has no event at all.
    const at = typeof last === 'string' ? Date.parse(last) : NaN;
    if (!Number.isNaN(at)) return at >= midnight;
    partial = true;
    return isUnfinishedRun(status) || Date.parse(created_at) >= midnight - WEEK_MS;
  });
  return { runs, partial };
}
