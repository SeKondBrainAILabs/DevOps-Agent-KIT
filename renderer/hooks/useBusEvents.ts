/**
 * The events for the FeatureBus drawer (KC-S2.1.22): those that the Overview holds already, and of the other runs that
 * count for today those that are read here: each once, and again when the list names a later last event or when it could
 * not be read. For the events of one story the runs of the last seven days are read in the same way (KC-S2.1.23).
 */

import { useMemo, useRef } from 'react';
import { busEvents, type BusEvent } from '../../shared/harness-bus';
import { runsOfToday, runsOfWeek } from '../../shared/harness-today';
import { isUnfinishedRun, type HarnessFrame, type HarnessRunSummary } from '../../shared/harness-types';
import type { HarnessLive } from './useHarnessLive';
import { reach, useRunEvents } from './useRunEvents';

function readable(frames: HarnessFrame[]): HarnessFrame[] {
  if (!Array.isArray(frames)) throw new TypeError('no list of events');
  return frames;
}
/** The Overview has an event of a run that it follows a moment after the list names it. When it takes longer than this, that is said. */
const LATE_MS = 15_000;
/** A run without such an id cannot be asked for. */
const isId = (id: unknown) => typeof id === 'string' && id !== '';

/** How much of some runs is here. */
export interface BusReach {
  /** So many runs are not read yet. */
  reading: number;
  /** So many runs cannot be read, or not up to the last event that the list names. */
  failed: number;
  /** There can be other runs with such an event. */
  partial: boolean;
}

/** `at` is the time of the state on screen. `week`: one story is chosen, and its other runs are read too. */
export function useBusEvents({ status, list, runs }: HarnessLive, at: number, week: boolean): {
  /** Of all runs that are here, in the order of time. Two of the same moment stand as in the live log: the older run first, and each run in its own order. */
  events: BusEvent[];
  /** Of the runs of today. */
  today: BusReach;
  /** Of the runs that can have the chosen story, else of those of today. */
  asked: BusReach;
  /** The runs of which later events can be missing here. */
  behind: ReadonlySet<string>;
} {
  /** The events of each run that was here since the drawer was opened, so that one that the Overview leaves is not asked for. */
  const here = useRef(new Map<string, HarnessFrame[]>()).current;
  const today = runsOfToday(list, at);
  const asked = week ? runsOfWeek(list, at) : { runs: today.runs, older: [] };
  const ofToday = new Set(today.runs);
  const followed = useMemo(() => new Set(runs.flatMap(({ run, frames }) => (isId(run.run_id) && frames.length ? [here.set(run.run_id, frames) && run.run_id] : []))), [runs]);
  const named = asked.runs.filter(({ run_id }) => isId(run_id));
  const lacks = ({ run_id: id, last_event_at: last }: HarnessRunSummary) => !(here.has(id) && reach(here.get(id)!, last));
  const keyOf = (run: HarnessRunSummary) => {
    const { run_id, status, last_event_at: last } = run;
    // One that is still going gets new events all the time and is followed, so it is not asked for again for each of them.
    if (isUnfinishedRun(status)) return `${run_id} going`;
    const key = typeof last === 'string' ? `${run_id} ${last}` : run_id;
    return ofToday.has(run) ? key : `${key} aside`;
  };
  const read = useRunEvents(named.filter((run) => !followed.has(run.run_id) && lacks(run)).map(keyOf), status === 'ready', readable);
  const events = useMemo(() => {
    for (const [key, frames] of read) {
      const [id] = key.split(' ');
      // Of a run that is followed by now the Overview holds more.
      if (frames && !followed.has(id)) here.set(id, frames);
    }
    // The id of a run begins with the time of its start.
    return [...here].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([id, frames]) => busEvents(id, frames)).sort((a, b) => a.at - b.at);
  }, [runs, read]);

  // Since when a followed run is behind the list. Not by `at`, which stands still while the clock of the harness is ahead.
  const now = Date.now();
  const since = useRef(new Map<string, number>());
  // While the harness is away nothing comes any more, and when it is back the time begins again.
  since.current = new Map(named.filter((run) => followed.has(run.run_id) && lacks(run)).map(({ run_id: id }) => [id, status === 'ready' ? since.current.get(id) || now : 0]));
  const isLate = (id: string) => since.current.has(id) && now - since.current.get(id)! >= LATE_MS;
  // As the drawer opens and when the harness is back such a run is being read; later a number that is seconds old may stand.
  const settled = useRef(false);
  settled.current = status === 'ready' && (settled.current || [...since.current.keys()].every(isLate));
  const stateOf = (run: HarnessRunSummary): 'here' | 'reading' | 'failed' => {
    if (!isId(run.run_id)) return 'failed';
    if (!lacks(run)) return 'here';
    if (!followed.has(run.run_id)) return read.has(keyOf(run)) ? 'failed' : 'reading';
    return isLate(run.run_id) ? 'failed' : settled.current ? 'here' : 'reading';
  };
  const reachOf = (mine: HarnessRunSummary[], partial: boolean): BusReach => {
    const states = mine.map(stateOf);
    return { reading: states.filter((state) => state === 'reading').length, failed: states.filter((state) => state === 'failed').length, partial };
  };
  return {
    events,
    today: reachOf(today.runs, today.partial),
    // The Overview can follow an older run, and then its events are here.
    asked: reachOf(asked.runs, week ? asked.older.some(lacks) : today.partial),
    behind: new Set(named.filter((run) => stateOf(run) !== 'here').map(({ run_id }) => run_id)),
  };
}
