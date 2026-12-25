/**
 * What the commands of one story print (KC-S2.1.17), read through window.api.harness.storyOutput while the
 * terminal shows that story. It starts with the last 64 kB, goes on behind the cursor every 1.5 s, and reads
 * what is older when it is asked to.
 *
 * It asks as long as the harness says that more can come. Else it asks a story at work again every 15 s, as the
 * harness can start to keep its output, and rests for one that is not at work: that is then read to its end. It
 * rests as well while the window is hidden or the harness is known not to answer, and for good when the harness
 * is one without output.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_OUTPUT, withItems, type StoryOutput } from '../../shared/harness-output';
import { HARNESS_ERRORS, type HarnessOutputItem, type HarnessOutputPage, type HarnessOutputQuery } from '../../shared/harness-types';
import { loop } from './useHarnessLive';

/** Bytes of an answer. */
const PAGE = 65_536;
const POLL_MS = 1_500;
/** For a story at work without output, and the longest wait after calls that failed. */
const SLOW_MS = 15_000;
/** The longest time that a timer takes, 25 days: until something else starts the next call. */
const REST_MS = 2 ** 31 - 1;

export interface ReadOutput {
  /** Whether the harness has any: old is one from before the output, and none one that has kept nothing. */
  state: 'unread' | 'old' | 'none' | 'some';
  output: StoryOutput;
  /** There is more before its first line. */
  older: boolean;
}

/** The end of the last call: only one runs at a time, also when the user goes from story to story, or closes the terminal and opens it. */
let last: Promise<unknown> = Promise.resolve();

const NOTHING: ReadOutput = { state: 'unread', output: NO_OUTPUT, older: false };
/** Also an app whose bridge does not have the call yet has no output to show. */
const isOld = (old: Set<string>, run: string, story: string) => old.has(`${run}/${story}`) || typeof window.api?.harness?.storyOutput !== 'function';

function reader(run: string, story: string, old: Set<string>, known: { current: { atWork: boolean; offline: boolean } }, show: (read: ReadOutput) => void) {
  let read = NOTHING;
  /** The two ends of what is read, as cursors of the harness: each stands behind a line. to is -1 before the start. */
  let [from, to] = [0, -1];
  let [stopped, wantsOlder] = [false, false];
  /** The wait after a call that was answered, and after one that failed. */
  let [rest, failed] = [0, POLL_MS];

  const mayNot = () => stopped || document.hidden || known.current.offline || isOld(old, run, story);

  const tell = (part: Partial<ReadOutput>) => {
    read = { ...read, ...part };
    show(read);
  };

  /** One answer, or an error with the code of the bridge. */
  const ask = (query: HarnessOutputQuery): Promise<HarnessOutputPage> => {
    const mine = last.then(async () => {
      if (mayNot()) throw new Error('not now');
      const { success, data, error } = await window.api.harness.storyOutput(run, story, query);
      if (stopped || !success || !data) throw error;
      return data;
    });
    last = mine.catch(() => undefined);
    return mine;
  };

  const take = ({ items, more, live }: HarnessOutputPage) => {
    rest = more ? 0 : live ? POLL_MS : known.current.atWork ? SLOW_MS : REST_MS;
    const state = live || to > 0 ? 'some' : 'none';
    if (items.length || state !== read.state) tell({ state, output: withItems(read.output, items), older: from > 0 });
  };

  /** The harness has less than was read, so it began again at the start: this is another output. */
  const anew = () => {
    [from, to, rest, wantsOlder] = [0, -1, 0, false];
    tell({ output: { ...NO_OUTPUT, next: read.output.next }, older: false });
  };

  const readOn = async () => {
    if (to < 0) {
      // One line, for the cursor behind it: from there all is read, and from there it goes back to what is older.
      const first = await ask({ tail: PAGE, limit: 1 });
      const at = Number(first.cursor);
      from = to = at > PAGE ? at : 0;
      if (at === 0) return take(first);
    }
    const page = await ask({ after: String(to), limit: PAGE });
    if (Number(page.cursor) < to) return anew();
    to = Number(page.cursor);
    return take(page);
  };

  /** About 64 kB more before the first line. The harness knows no way back, so a place is looked for from the end. */
  const readBefore = async () => {
    let start = from;
    // It lies too far on when the output has grown since the last answer, or when one line is as long as that.
    for (let back = PAGE; start >= from; back *= 4) {
      start = back < from ? Number((await ask({ tail: to - from + back, limit: 1 })).cursor) : 0;
    }
    const items: HarnessOutputItem[] = [];
    for (let at = start; at < from; ) {
      const page = await ask({ after: String(at), limit: Math.min(PAGE, from - at) });
      if (Number(page.cursor) <= at || Number(page.cursor) > from) return anew();
      at = Number(page.cursor);
      items.push(...page.items);
    }
    [from, wantsOlder] = [start, false];
    tell({ output: withItems(read.output, items, true), older: from > 0 });
  };

  const calls = loop(async () => {
    if (mayNot()) return REST_MS;
    try {
      await (wantsOlder && from > 0 ? readBefore() : readOn());
      failed = POLL_MS;
      return rest;
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      if (code === HARNESS_ERRORS.NOT_SUPPORTED) {
        old.add(`${run}/${story}`);
        tell({ state: 'old' });
        return REST_MS;
      }
      if (code === HARNESS_ERRORS.UNKNOWN_STORY) {
        tell({ state: 'none' });
        return known.current.atWork ? SLOW_MS : REST_MS;
      }
      failed = Math.min(failed * 2, SLOW_MS);
      return failed;
    }
  });
  return {
    now: calls.now,
    // Once: when that fails, it is tried again after the wait, however often the pane is drawn in between.
    readOlder: () => {
      if (wantsOlder) return;
      wantsOlder = true;
      calls.now();
    },
    stop: () => {
      stopped = true;
      calls.stop();
    },
  };
}

/**
 * The output of one story. `offline` is whether the harness is known not to answer: it is asked at once when it does
 * again. `old` holds the stories of which it said that it is an older one, as long as the terminal is open.
 */
export function useStoryOutput(run: string, story: string, atWork: boolean, offline: boolean, old: Set<string>): ReadOutput & { readOlder: () => void } {
  const [read, setRead] = useState<ReadOutput>(() => (isOld(old, run, story) ? { ...NOTHING, state: 'old' } : NOTHING));
  const mine = useRef<ReturnType<typeof reader> | null>(null);
  const known = useRef({ atWork, offline });
  known.current = { atWork, offline };
  useEffect(() => {
    const { now, readOlder, stop } = reader(run, story, old, known, setRead);
    mine.current = { now, readOlder, stop };
    document.addEventListener('visibilitychange', now);
    return () => {
      document.removeEventListener('visibilitychange', now);
      stop();
    };
  }, [run, story]);
  useEffect(() => mine.current!.now(), [run, story, atWork, offline]);
  const readOlder = useCallback(() => mine.current?.readOlder(), []);
  return { ...read, readOlder };
}
