/**
 * The events for the FeatureBus drawer (KC-S2.1.22): those that the Overview holds already, and of the other runs that
 * count for today those that are read here: each once, and again when the list names a later last event or when it could
 * not be read.
 */

import { useMemo, useRef } from 'react';
import { busEvents, type BusEvent } from '../../shared/harness-bus';
import { runsOfToday } from '../../shared/harness-today';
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

/** `at` is the time of the state on screen. */
export function useBusEvents({ status, list, runs }: HarnessLive, at: number): {
  /** Of all runs that are here, in the order of time. Two of the same moment stand as in the live log: the older run first, and each run in its own order. */
  events: BusEvent[];
  /** So many runs are not read yet. */
  reading: number;
  /** So many runs cannot be read, or not up to the last event that the list names. */
  failed: number;
  /** The runs of which later events can be missing here. */
  behind: ReadonlySet<string>;
  /** There can be other runs with an event today. */
  partial: boolean;
} {
  /** The events of each run that was here since the drawer was opened, so that one that the Overview leaves is not asked for. */
  const here = useRef(new Map<string, HarnessFrame[]>()).current;
  const today = runsOfToday(list, at);
  const followed = useMemo(() => new Set(runs.flatMap(({ run, frames }) => (isId(run.run_id) && frames.length ? [here.set(run.run_id, frames) && run.run_id] : []))), [runs]);
  const named = today.runs.filter(({ run_id }) => isId(run_id));
  const lacks = ({ run_id: id, last_event_at: last }: HarnessRunSummary) => !(here.has(id) && reach(here.get(id)!, last));
  const missing = named.filter((run) => !followed.has(run.run_id) && lacks(run));
  // One that is still going gets new events all the time and is followed, so it is not asked for again for each of them.
  const keys = missing.map(({ run_id, status, last_event_at: last }) => (isUnfinishedRun(status) ? `${run_id} going` : typeof last === 'string' ? `${run_id} ${last}` : run_id));
  const read = useRunEvents(keys, status === 'ready', readable);
  const events = useMemo(() => {
    for (const [key, frames] of read) {
      const [id] = key.split(' ');
      // Of a run that is followed by now the Overview holds more.
      if (frames && !followed.has(id)) here.set(id, frames);
    }
    // The id of a run begins with the time of its start.
    return [...here].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([id, frames]) => busEvents(id, frames)).sort((a, b) => a.at - b.at);
  }, [runs, read]);
  const tried = missing.filter((_, i) => read.has(keys[i]));

  // Since when a followed run is behind the list. Not by `at`, which stands still while the clock of the harness is ahead.
  const now = Date.now();
  const since = useRef(new Map<string, number>());
  // While the harness is away nothing comes any more, and when it is back the time begins again.
  since.current = new Map(named.filter((run) => followed.has(run.run_id) && lacks(run)).map(({ run_id: id }) => [id, status === 'ready' ? since.current.get(id) || now : 0]));
  const late = [...since.current].filter(([, from]) => now - from >= LATE_MS);
  // As the drawer opens and when the harness is back such a run is being read; later a number that is seconds old may stand.
  const settled = useRef(false);
  settled.current = status === 'ready' && (settled.current || late.length === since.current.size);
  const open = settled.current ? late : [...since.current];
  return {
    events,
    reading: missing.length - tried.length + open.length - late.length,
    failed: today.runs.length - named.length + tried.filter(lacks).length + late.length,
    behind: new Set([...missing.filter(lacks).map(({ run_id }) => run_id), ...open.map(([id]) => id)]),
    partial: today.partial,
  };
}
