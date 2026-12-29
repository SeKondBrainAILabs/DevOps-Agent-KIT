/**
 * The open questions of finished runs that useHarnessLive does not follow any more (KC-S2.1.19). A run that can
 * have one is read once, and again when its counts in the list change. The runs after it are asked one after
 * another for the same story, until one has it. When a later run comes that was not read, the question waits for it.
 */

import { useMemo, useRef } from 'react';
import type { OverviewRun } from '../../shared/harness-overview';
import { askedInList, questionsIn, runsToAsk, runsToCheck, withOpenOnly } from '../../shared/harness-questions';
import type { HarnessFrame, HarnessRunSummary } from '../../shared/harness-types';
import type { HarnessLive } from './useHarnessLive';
import { againAt, inTurn, useReads } from './useRunEvents';

/** A question goes so long before it is 14 days old: the headline counts by the second, and would call it an old one until the next draw. */
const EARLIER_MS = 5_000;
/** The stories of each run that was read, by its id. Those of a finished run stay the same, so they are kept while the Overview is closed. */
const storiesOf = new Map<string, string[]>();

/** The ids of the stories; a list with one that has none is an answer that no one can read. */
function idsOf(stories: { story_id: string }[]): string[] {
  const ids = stories.map(({ story_id }) => story_id);
  if (ids.some((id) => typeof id !== 'string')) throw new TypeError('a story without an id');
  return ids;
}
const keyOf = ({ run_id, stories }: HarnessRunSummary) => `${run_id} ${JSON.stringify(stories)}`;

/** `tick` changes when the state is worked out again without news. */
export function useOpenQuestions({ status, list, runs, lastSeen }: HarnessLive, tick: number): {
  /** The runs with an open question, the newest first, each with its open stories only. */
  asked: OverviewRun[];
  /** A run that can have a question, or one after it that can have the same story, is not read yet or cannot be read. */
  unsure: boolean;
} {
  /** The runs with a blocked story as they were read last, here or by useHarnessLive. */
  const known = useRef(new Map<string, OverviewRun>()).current;
  const now = (lastSeen ?? Date.now()) + EARLIER_MS;
  /** Keep a run, unless no one can read it: it must not take the others off the screen. */
  const take = (entry: HarnessRunSummary, run: OverviewRun): true | null => {
    try {
      idsOf(run.run.stories);
      questionsIn(run, now);
    } catch {
      return null;
    }
    known.set(keyOf(entry), run);
    return true;
  };
  const entries = useMemo(() => runsToAsk(list, now), [list, lastSeen, tick]);
  const followed = useMemo(() => {
    const views = new Map(runs.map((view) => [view.run.run_id, view]));
    for (const [id, { run }] of views) {
      try {
        if (run.stories?.length) storiesOf.set(id, idsOf(run.stories));
      } catch {
        // No one can read this list, so it gives no stories.
      }
    }
    for (const entry of entries) if (views.has(entry.run_id)) take(entry, views.get(entry.run_id)!);
    return views;
  }, [runs, entries]);

  /** One call after another, so that no run is read for two questions at a time. */
  const last = useRef<Promise<unknown>>(Promise.resolve());
  /** The runs that could not be read, by keyOf, so that one with several questions before it is not tried for each of them. */
  const failed = useRef(new Map<string, { value: null; tries: number; at: number }>()).current;
  /** The events of each run that was read here, by keyOf: they are not read again when its reply comes only later. */
  const events = useRef(new Map<string, HarnessFrame[]>()).current;
  const reply = async (entry: HarnessRunSummary, may: () => boolean) => {
    const { run_id } = entry;
    const key = keyOf(entry);
    const before = failed.get(key);
    if (before && againAt(before) > Date.now()) return null;
    const run = await inTurn(may, async () => {
      const { data } = await window.api.harness.getRun(run_id);
      if (data) storiesOf.set(run_id, idsOf(data.stories));
      return data;
    });
    if (run === null) failed.set(key, { value: null, tries: (before?.tries ?? 0) + 1, at: Date.now() });
    return run;
  };
  const ask = async (entry: HarnessRunSummary, may: () => boolean): Promise<true | null | undefined> => {
    const key = keyOf(entry);
    if (!known.has(key)) {
      const frames = events.get(key) ?? (await inTurn(may, async () => (await window.api.harness.events(entry.run_id)).data?.frames));
      if (!frames) return frames;
      events.set(key, frames);
      const run = await reply(entry, may);
      if (!run) return run;
      // It comes after the events and the run is over, so it is the last word.
      if (!take(entry, { run, frames, readAt: Infinity })) {
        events.delete(key); // It can be the events that no one can read, so they are read again as well.
        return null;
      }
    }
    // Up to the first run with the story, as then there is nothing more to check.
    for (let next: HarnessRunSummary; (next = runsToCheck(known.get(key)!, list, storiesOf, now)[0]); ) {
      const run = await reply(next, may);
      if (!run) return run;
    }
    return true;
  };
  const unnamed = entries.filter((entry) => !Array.isArray(entry.blocked));
  /** The later runs that are missing before the questions of a run are known. */
  const toCheck = (entry: HarnessRunSummary) => {
    const run = known.get(keyOf(entry));
    return run ? runsToCheck(run, list, storiesOf, now) : [];
  };
  // A later run that is missing makes another key, so that the reading goes on with it.
  const toRead = new Map(unnamed.map((entry) => [[keyOf(entry), ...toCheck(entry).map(({ run_id }) => run_id)].join(' '), entry]));
  const read = useReads([...toRead.keys()], status === 'ready', (key, may) => {
    const mine = last.current.then(() => ask(toRead.get(key)!, may));
    last.current = mine.catch(() => null);
    return mine;
  });

  return useMemo(() => ({
    asked: entries.flatMap((entry): OverviewRun[] => {
      if (followed.has(entry.run_id)) return [];
      if (Array.isArray(entry.blocked)) return askedInList(entry, now, known.get(keyOf(entry)));
      const run = known.get(keyOf(entry));
      const open = run && withOpenOnly(run, list, storiesOf, now);
      return open?.run.stories.length ? [open] : [];
    }),
    unsure: unnamed.some((entry) => !known.has(keyOf(entry)) || toCheck(entry).length > 0),
  }), [entries, followed, read]);
}
