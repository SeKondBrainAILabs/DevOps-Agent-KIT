/**
 * The events of finished runs (KC-S2.1.18), read through window.api.harness.events. For the usual times they
 * are read once here and kept, also while the Overview is closed. Runs that are still going, and
 * the newest finished ones that may get a change, are followed by useHarnessLive.
 *
 * useOpenQuestions reads the runs with a question by itself, with useReads and inTurn (KC-S2.1.19), under the same
 * limits. It does not take the events that are kept here, as they can be older than the last answer of the user.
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

function call(id: string, as: string): Promise<HarnessFrame[] | undefined> {
  const mine = window.api.harness.events(id).then(({ data }) => data?.frames).finally(() => calling.delete(as));
  calling.set(as, mine);
  return mine;
}

/** What a call brings, null when it brings nothing, undefined when `may` says no as its turn comes. */
export function inTurn<A>(may: () => boolean, ask: () => Promise<A | undefined>): Promise<A | null | undefined> {
  const lane = turn++ % AT_ONCE;
  const mine = lanes[lane].then(async () => (may() ? ((await ask()) ?? null) : undefined)).catch(() => null);
  lanes[lane] = mine;
  return mine;
}

/** Whether the events go up to the time that the list of runs gives for the last one; without such a time they do. */
export function reach(frames: HarnessFrame[], until: unknown): boolean {
  const end = typeof until === 'string' ? Date.parse(until) : NaN;
  return Number.isNaN(end) || frames.some((frame) => typeof frame?.timestamp === 'string' && Date.parse(frame.timestamp) >= end);
}

/**
 * What `take` makes of the events of each run, null for a run that cannot be read. After the id and a space can stand
 * the time of the run's last event: then the events are read again when those that are kept end before it. Or there stands
 * `going`: more events of this run will come, so these are not kept, as the usual times need all events of a run. With
 * `aside` at the end they are not kept either: so many runs are read for one story that they would push out the others.
 */
export function useRunEvents<T>(ids: string[], ready: boolean, take: (frames: HarnessFrame[]) => T): ReadonlyMap<string, T | null> {
  return useReads(ids, ready, async (key, may) => {
    const [id, until] = key.split(' ');
    const frames = await inTurn(may, async () => {
      const going = until === 'going';
      const before = going ? undefined : kept.get(id);
      const as = going ? key : id;
      const mine = before && reach(before, until) ? before : await (calling.get(as) ?? call(id, as));
      if (mine && !going && !key.endsWith(' aside')) keep(id, mine);
      return mine;
    });
    return frames && take(frames);
  });
}

/** When something may be asked for that was tried before: some time after its first try, or never again. */
export function againAt({ value, tries, at }: { value: unknown; tries: number; at: number }): number {
  return value === null && tries < TRIES ? at + AGAIN_MS : Infinity;
}

type Read<T> = (id: string, may: () => boolean) => Promise<T | null | undefined>;

/**
 * What `read` gives for each of `ids`, null for one that cannot be read. The map changes only once
 * all of `ids` were tried, so the screen is not drawn again for each run. No call starts while `ready` is
 * false or the window is hidden; it goes on from there afterwards.
 */
export function useReads<T>(ids: string[], ready: boolean, read: Read<T>): ReadonlyMap<string, T | null> {
  const [all, setAll] = useState<ReadonlyMap<string, T | null>>(new Map());
  const got = useRef(new Map<string, { value: T | null; tries: number; at: number }>()).current;
  useEffect(() => {
    let stopped = false;
    const may = () => !stopped && ready && !document.hidden;
    const dueAt = (id: string) => (got.has(id) ? againAt(got.get(id)!) : 0);
    const isDue = (id: string) => dueAt(id) <= Date.now();
    const calls = loop(async () => {
      if (!may()) return REST_MS;
      await Promise.all(ids.filter(isDue).map(async (id) => {
        // No one can read an answer that throws: the run is left out like one without an answer.
        const value = await read(id, () => may() && isDue(id)).catch(() => null);
        // Not tried, or a call that began before `ids` or `ready` changed has said it already.
        if (value === undefined || !isDue(id)) return;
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
