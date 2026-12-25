/**
 * The events of finished runs (KC-S2.1.18), read through window.api.harness.events. This is the one place
 * that reads them once and keeps them, also while the Overview is closed. Runs that are still going, and
 * the newest finished ones that may get a change, are followed by useHarnessLive.
 */

import { useEffect, useRef, useState } from 'react';
import type { HarnessFrame } from '../../shared/harness-types';
import { loop } from './useHarnessLive';

/** So many calls run at a time, for all who use this hook together. */
const AT_ONCE = 4;
/** So many events are kept, of the runs that were asked for last. The newest 20 runs of a repository have 1,200 to 1,900. */
const MOST_EVENTS = 5_000;
/** A run that cannot be read is asked for once more, not before this time has passed, and then left out. */
const AGAIN_MS = 60_000;
const TRIES = 2;
/** The longest time that a timer takes, 25 days: until something else starts the next calls. */
const REST_MS = 2 ** 31 - 1;

const kept = new Map<string, HarnessFrame[]>();
/** The calls that run now, so that two users of this hook share one. */
const calling = new Map<string, Promise<HarnessFrame[] | undefined>>();
const lanes: Promise<unknown>[] = Array(AT_ONCE).fill(Promise.resolve());
let turn = 0;

function keep(id: string, frames: HarnessFrame[]): void {
  kept.delete(id);
  kept.set(id, frames);
  let events = [...kept.values()].reduce((sum, run) => sum + run.length, 0);
  for (const [oldest, run] of kept) {
    if (events <= MOST_EVENTS) return;
    kept.delete(oldest);
    events -= run.length;
  }
}

function call(id: string): Promise<HarnessFrame[] | undefined> {
  const mine = window.api.harness.events(id).then(({ data }) => data?.frames).finally(() => calling.delete(id));
  calling.set(id, mine);
  return mine;
}

/** The events of a run, null when they cannot be read, undefined when `may` says no as its turn comes. */
function read(id: string, may: () => boolean): Promise<HarnessFrame[] | null | undefined> {
  const lane = turn++ % AT_ONCE;
  const mine = lanes[lane].then(async () => {
    if (!may()) return undefined;
    const frames = kept.get(id) ?? (await (calling.get(id) ?? call(id)));
    if (frames) keep(id, frames);
    return frames ?? null;
  }).catch(() => null);
  lanes[lane] = mine;
  return mine;
}

/**
 * What `take` makes of the events of each run, null for a run that cannot be read. The map changes only once
 * all of `ids` were tried, so the screen is not drawn again for each run. No call starts while `ready` is
 * false or the window is hidden; it goes on from there afterwards.
 */
export function useRunEvents<T>(ids: string[], ready: boolean, take: (frames: HarnessFrame[]) => T): ReadonlyMap<string, T | null> {
  const [all, setAll] = useState<ReadonlyMap<string, T | null>>(new Map());
  const got = useRef(new Map<string, { value: T | null; tries: number; at: number }>()).current;
  useEffect(() => {
    let stopped = false;
    const may = () => !stopped && ready && !document.hidden;
    /** When a run may be asked for: at once, some time after its first try, or never again. */
    const dueAt = (id: string) => {
      const last = got.get(id);
      if (!last) return 0;
      return last.value === null && last.tries < TRIES ? last.at + AGAIN_MS : Infinity;
    };
    const isDue = (id: string) => dueAt(id) <= Date.now();
    const calls = loop(async () => {
      if (!may()) return REST_MS;
      await Promise.all(ids.filter(isDue).map(async (id) => {
        const frames = await read(id, () => may() && isDue(id));
        // Not tried, or a call that began before `ids` or `ready` changed has said it already.
        if (frames === undefined || !isDue(id)) return;
        let value: T | null = null;
        try {
          value = frames && take(frames);
        } catch {
          // No one can read this answer: the run is left out like one without an answer.
        }
        got.set(id, { value, tries: (got.get(id)?.tries ?? 0) + 1, at: Date.now() });
      }));
      if (!stopped && ids.every((id) => got.has(id))) {
        const next = new Map(ids.map((id) => [id, got.get(id)!.value]));
        setAll((old) => (old.size === next.size && ids.every((id) => old.get(id) === next.get(id)) ? old : next));
      }
      return Math.min(REST_MS, Math.max(0, Math.min(...ids.map(dueAt)) - Date.now()));
    });
    calls.now();
    document.addEventListener('visibilitychange', calls.now);
    return () => {
      stopped = true;
      calls.stop();
      document.removeEventListener('visibilitychange', calls.now);
    };
  }, [ids.join(' '), ready]);
  return all;
}
