/**
 * The Overview of the Coding tab follows every live run of KIT Harness (KC-S2.1.12). Everything is
 * polled through window.api.harness, and each kind of call waits for its last answer: two calls of
 * one kind for one run never overlap. With nothing new nothing is drawn again.
 *
 * A run is live while the harness lists it as unfinished, and while a change to an open pull request
 * is open in a finished one. In a minute a live run costs up to 40 calls for its events, and 6 for
 * its reply plus one for each poll that brought events. The list costs 12, the state of the harness
 * 2, and all finished runs together 10, once each of them is read. A change that a restart cut off
 * costs one more, for the ten newest such runs. A run that ends is read three or four times more in
 * the next two minutes.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { overviewAt, type OverviewInput, type OverviewRun } from '../../shared/harness-overview';
import {
  HARNESS_ERRORS,
  isUnfinishedRun,
  lastCursor,
  mergeFrames,
  runsToShow,
  type HarnessClusterStatus,
  type HarnessFrame,
  type HarnessRun,
  type HarnessRunSummary,
} from '../../shared/harness-types';
import { loadStateFor, type HarnessLoadState } from './useHarness';

/** A run as overviewAt takes it. */
export interface LiveRun extends OverviewRun {
  /** Its events are still polled. */
  live: boolean;
}

export interface HarnessLive {
  /**
   * loading: until the list came, and each live run and each finished one with a story at work was
   * asked for once; cancelled ones do not count. offline: two list calls in a row failed and no
   * other call was answered in between. The runs and the list are then the last known ones.
   */
  status: HarnessLoadState;
  error?: string;
  /** When the harness last answered any call; null while it answers, and when it never did. */
  lastSeen: number | null;
  /** All runs of the harness, newest first. */
  list: HarnessRunSummary[];
  /** Newest first: the live runs, those that ended last, and the newest finished ones. */
  runs: LiveRun[];
  /** The last answer of harness_cluster_status; null when that call failed. */
  cluster: HarnessClusterStatus | null;
  /** The `engines` of the last answer that had them, for overviewAt. */
  engines: OverviewInput['engines'];
}

const LIST_MS = 5_000;
const EVENTS_MS = 1_500;
const REPLY_MS = 10_000;
const CLUSTER_MS = 30_000;
/** How often a finished run is read again that may get a change to its pull request. */
const FINISHED_MS = 60_000;
/**
 * The harness saves its summary to Kemory after the end of a run, and then writes one more event:
 * mostly 1 or 2 s later, and up to 39 s in the runs so far. So a finished run is read again after
 * SOON_MS, and then after LATE_MS, until it had nothing new for LATE_MS.
 */
const SOON_MS = 10_000;
const LATE_MS = 60_000;
/** The longest wait of a live run whose calls fail. */
const MAX_WAIT_MS = 15_000;
/** So many finished runs are read, are read again, stay after their end, and are watched for a resume. */
const NEWEST = 10;

const NOTHING: HarnessLive = { status: 'loading', lastSeen: null, list: [], runs: [], cluster: null, engines: null };

type Api = Window['api']['harness'];
type Answer<T> = { success: boolean; data?: T; error?: { code: string; message: string } };

interface Loop {
  /** Run the task now, or once more right after the one that is running. */
  now: () => void;
  stop: () => void;
}

/** The changes to the pull requests of a run: one is open, or else one was cut off by a restart. */
type Change = 'open' | 'interrupted' | null;

/** One run that is or was read. */
interface Followed {
  id: string;
  entry: HarnessRunSummary;
  live: { events: Loop; reply: Loop } | null;
  reply: HarnessRun | null;
  readAt: number;
  frames: HarnessFrame[];
  cursor: string | null;
  /** Both calls were tried, so the reply is not shown before its events. */
  tried: { events: boolean; reply: boolean };
  view: LiveRun | null;
  /** What changeIn found in `of`. Kept, as most polls bring nothing new. */
  change: { of: LiveRun; state: Change } | null;
  /** For a finished run: it has to be read, and from when on. */
  unread: boolean;
  dueAt: number;
  misses: number;
  looking: boolean;
  /** When it was live last. */
  endedAt: number | null;
  /** When it ended or had its last event, whichever came later. */
  newsAt: number;
}

/**
 * Run a task again and again. It gives the wait until the next one, which starts only after its end.
 * A task that throws, as on an answer that no one can read, is tried again after the longest wait.
 */
export function loop(task: () => Promise<number>): Loop {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let [busy, again, stopped] = [false, false, false];
  const run = async () => {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    clearTimeout(timer);
    busy = true;
    const wait = await task().catch(() => MAX_WAIT_MS);
    busy = false;
    if (stopped) return;
    timer = setTimeout(run, again ? 0 : wait);
    again = false;
  };
  return {
    now: () => void run(),
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Does the list count a story of the run at a station? In a finished run that can be a change at
 * work. In a cancelled one it is only a story that has not stopped yet, so that does not count.
 */
function hasStoryAtWork(entry: HarnessRunSummary): boolean {
  if (entry.status === 'cancelled') return false;
  const resting = ['queued', 'done', 'blocked', 'failed', 'cancelled'];
  return Object.entries(entry.stories ?? {}).some(([state, n]) => n > 0 && !resting.includes(state));
}

/** Follow the harness until stop(). `show` gets the whole state each time something in it changed. */
function followHarness(show: (live: HarnessLive) => void): { refresh: () => void; stop: () => void } {
  const followed = new Map<string, Followed>();
  /** For each kind and run, when its last call has ended. */
  const last = new Map<string, Promise<unknown>>();
  /** The finished runs that are read again and again, as a change may be waiting in them. */
  let watched = new Set<string>();
  let state = NOTHING;
  let [stopped, news, reading, listed, opened] = [false, false, false, false, false];
  let misses = 0;
  let answeredAt: number | null = null;

  const set = (part: Partial<HarnessLive>) => {
    state = { ...state, ...part };
    news = true;
  };

  /** Show what is new, if anything is. */
  const tell = () => {
    if (stopped) return;
    if (listed && !opened) {
      const first = [...followed.values()].filter((run) => run.live || hasStoryAtWork(run.entry));
      opened = first.every((run) => run.tried.events && run.tried.reply);
      if (opened && state.status === 'loading') set({ status: 'ready' });
    }
    if (!news) return;
    news = false;
    const runs = state.list.flatMap(({ run_id }) => followed.get(run_id)?.view ?? []);
    if (runs.length !== state.runs.length || runs.some((run, i) => run !== state.runs[i])) state = { ...state, runs };
    show(state);
  };

  /** One call, and none after stop(). It never throws, and any answer says that the harness is there. */
  const ask = async <T,>(call: (api: Api) => Promise<Answer<T>>): Promise<Answer<T>> => {
    const api: Api | undefined = window.api?.harness;
    if (stopped) return { success: false };
    if (!api) {
      return { success: false, error: { code: HARNESS_ERRORS.NOT_CONFIGURED, message: 'KIT Harness client is not available' } };
    }
    let answer: Answer<T>;
    try {
      answer = await call(api);
    } catch (err) {
      answer = { success: false, error: { code: HARNESS_ERRORS.OFFLINE, message: String(err) } };
    }
    if (stopped || !answer.success) return answer;
    misses = 0;
    answeredAt = Date.now();
    if (state.lastSeen !== null || state.error !== undefined) {
      set({ status: opened ? 'ready' : 'loading', error: undefined, lastSeen: null });
    }
    return answer;
  };

  /** A call that waits for the last one of its kind for the run, also when the run ended or was left out in between. */
  const inTurn = <T,>(kind: string, id: string, call: () => Promise<T>): Promise<T> => {
    const mine = (last.get(kind + id) ?? Promise.resolve()).then(call);
    last.set(kind + id, mine.then(() => undefined)); // the answer itself is not kept
    return mine;
  };

  /** Make the run's view anew, once both of its calls were tried. */
  const look = (run: Followed) => {
    if (!run.reply || !run.tried.events || !run.tried.reply) return;
    run.view = { run: run.reply, frames: run.frames, readAt: run.readAt, live: run.live !== null };
    news = true;
  };

  const lastEvent = (run: Followed) => run.frames.filter((f) => f.event === 'feature_bus').pop();

  /** The run's events after its cursor. Gives how many were new, or null when the call failed. */
  const readEvents = async (run: Followed): Promise<number | null> => {
    const { data } = await inTurn('events ', run.id, () => ask((api) => api.events(run.id, run.cursor)));
    const first = !run.tried.events;
    run.tried.events = true;
    const before = run.frames.length;
    if (data?.frames) {
      if (data.frames.length) {
        const merged = mergeFrames(run.frames, data.frames);
        if (merged.length > before) run.frames = merged;
      }
      run.cursor = data.cursor ?? lastCursor(run.frames);
    }
    if (run.frames.length > before) {
      // Not later than now, whatever the clock of the harness says.
      run.newsAt = Math.max(run.newsAt, Math.min(Date.parse(lastEvent(run)?.timestamp ?? '') || 0, Date.now()));
    }
    if (first || run.frames.length > before) look(run);
    return data?.frames ? run.frames.length - before : null;
  };

  /** The run's reply. Gives if it says something new, or null when the call failed. */
  const readReply = async (run: Followed): Promise<boolean | null> => {
    let sentAt = 0;
    const { success, data } = await inTurn('reply ', run.id, () => {
      // It is younger than every event that is here, also when the clock of the harness is ahead.
      sentAt = Math.max(Date.now(), Date.parse(lastEvent(run)?.timestamp ?? '') || 0);
      return ask((api) => api.getRun(run.id));
    });
    const first = !run.tried.reply;
    run.tried.reply = true;
    if (!success || !data) return null;
    const changed = !same(data, run.reply);
    const event = lastEvent(run);
    // The same words count anew once they are younger than the last event: overviewAt goes by that.
    const younger = event !== undefined && Date.parse(event.timestamp) > run.readAt;
    if (changed) run.reply = data;
    if (changed || younger) run.readAt = sentAt;
    if (first || changed || younger) look(run);
    return changed;
  };

  const changeIn = (run: Followed): Change => {
    if (!run.view) return null;
    if (run.change?.of !== run.view) {
      let states: unknown[] = [];
      try {
        states = overviewAt({ runs: [run.view] }, Infinity).map(({ change }) => change?.state);
      } catch {
        // No one can read this answer, so it names no change. The other runs go on.
      }
      const open = states.includes('waiting') || states.includes('work');
      run.change = { of: run.view, state: open ? 'open' : states.includes('interrupted') ? 'interrupted' : null };
    }
    return run.change.state;
  };

  const isLive = (run: Followed): boolean => isUnfinishedRun(run.entry.status) || changeIn(run) === 'open';

  const start = (run: Followed) => {
    let wait = EVENTS_MS;
    const events = loop(async () => {
      const fresh = await readEvents(run);
      if (stopped) return 0;
      wait = fresh === null ? Math.min(wait * 2, MAX_WAIT_MS) : EVENTS_MS;
      if (!isLive(run)) end(run);
      else if (fresh) reply.now();
      tell();
      return wait;
    });
    const reply = loop(async () => {
      const answered = (await readReply(run)) !== null;
      tell();
      return answered ? REPLY_MS : MAX_WAIT_MS;
    });
    run.live = { events, reply };
    look(run);
    events.now();
    reply.now();
  };

  const halt = (run: Followed) => {
    run.live?.events.stop();
    run.live?.reply.stop();
    run.live = null;
  };

  /** Its last events may come after the last poll, so it is read again as a finished run. */
  const end = (run: Followed) => {
    halt(run);
    run.endedAt = Date.now();
    run.newsAt = run.endedAt;
    run.unread = true;
    run.dueAt = 0;
    look(run);
    void readFinished();
  };

  /** Read a finished run: all of it when its entry in the list is new, else only if its reply changed. */
  const readOnce = async (run: Followed) => {
    const { entry } = run;
    run.looking = true;
    let answered = true;
    if (!run.unread) {
      const changed = await readReply(run);
      answered = changed !== null;
      if (changed) run.unread = true;
    }
    if (run.unread) {
      const events = await readEvents(run);
      // The reply comes second, so it is younger than the events.
      const reply = await readReply(run);
      answered = events !== null && reply !== null;
    }
    run.looking = false;
    // The list may have left the run out and named it again: then this record is not the one that counts.
    if (stopped || followed.get(run.id) !== run) return;
    run.misses = answered ? 0 : run.misses + 1;
    const quiet = Date.now() - run.newsAt;
    let wait = FINISHED_MS;
    if (!answered) wait = Math.min(LIST_MS * 2 ** (run.misses - 1), FINISHED_MS);
    else if (quiet < LATE_MS) wait = quiet < SOON_MS ? SOON_MS : LATE_MS;
    else run.unread = false;
    run.dueAt = Date.now() + wait;
    if (!same(run.entry, entry)) {
      run.unread = true;
      run.dueAt = 0;
    }
    if (isLive(run)) start(run);
  };

  /** Read the finished runs that are due, one after another. */
  const readFinished = async () => {
    if (reading) return;
    reading = true;
    try {
      while (!stopped) {
        const due = [...followed.values()].filter(
          (run) => !run.live && run.dueAt <= Date.now() && (run.unread || watched.has(run.id)),
        );
        if (!due.length) break;
        await readOnce(due.find((run) => hasStoryAtWork(run.entry)) ?? due[0]);
        tell();
      }
    } finally {
      reading = false;
    }
  };

  const takeList = (answer: HarnessRunSummary[]) => {
    const list = runsToShow(answer, answer.length);
    if (!listed || !same(list, state.list)) set({ list });
    listed = true;
    const finished = list.filter((entry) => !isUnfinishedRun(entry.status));
    const changeable = finished.filter((e) => e.status !== 'cancelled' && (e.stories?.done > 0 || hasStoryAtWork(e)));
    // Its entry in the list stays the same when the user resumes the change: only the reply says it.
    const cutOff = changeable.filter((e) => {
      const run = followed.get(e.run_id);
      return run && changeIn(run) === 'interrupted';
    });
    const ended = [...followed.values()].filter((run) => run.endedAt !== null).sort((a, b) => b.endedAt! - a.endedAt!);
    const ids = (entries: HarnessRunSummary[]) => entries.map((entry) => entry.run_id);
    watched = new Set([...ids(changeable.slice(0, NEWEST)), ...ids(cutOff.slice(0, NEWEST))]);
    const wanted = new Set([
      ...ids(list.filter((entry) => isUnfinishedRun(entry.status))),
      ...ids(finished.slice(0, NEWEST)),
      ...ids(changeable.filter(hasStoryAtWork)),
      ...watched,
      ...ended.slice(0, NEWEST).map((run) => run.id),
      ...[...followed.values()].filter((run) => run.live).map((run) => run.id),
    ]);
    const listedIds = new Set(ids(list));
    for (const run of followed.values()) {
      if (wanted.has(run.id) && listedIds.has(run.id)) continue;
      halt(run);
      followed.delete(run.id);
      news = true;
    }
    for (const entry of list) {
      if (!wanted.has(entry.run_id)) continue;
      const run = followed.get(entry.run_id) ?? {
        id: entry.run_id, entry, live: null, reply: null, readAt: 0, frames: [], cursor: null,
        tried: { events: false, reply: false }, view: null, change: null,
        unread: true, dueAt: 0, misses: 0, looking: false, endedAt: null, newsAt: 0,
      };
      followed.set(run.id, run);
      if (!same(run.entry, entry)) {
        run.entry = entry;
        run.unread = true;
        run.dueAt = 0;
      }
      if (isUnfinishedRun(entry.status) && !run.live && !run.looking) start(run);
    }
    void readFinished();
  };

  const list = loop(async () => {
    const { success, data, error } = await ask((api) => api.listRuns());
    if (stopped) return 0;
    if (success) {
      takeList(data ?? []);
    } else {
      misses += 1;
      const status = loadStateFor(error?.code);
      const message = error?.message ?? 'KIT Harness did not answer';
      // What only the settings can mend is said at once.
      if ((status !== 'offline' || misses >= 2) && (state.status !== status || state.error !== message)) {
        set({ status, error: message, lastSeen: answeredAt });
      }
    }
    tell();
    return LIST_MS;
  });

  const cluster = loop(async () => {
    const { success, data } = await ask((api) => api.clusterStatus());
    const next = (success && data) || null;
    if (!stopped && !same(next, state.cluster)) {
      const { engines } = (next ?? {}) as { engines?: OverviewInput['engines'] };
      set({ cluster: next, engines: engines ?? state.engines });
    }
    tell();
    return CLUSTER_MS;
  });

  list.now();
  cluster.now();

  return {
    refresh: () => {
      for (const run of followed.values()) {
        run.live?.events.now();
        run.live?.reply.now();
        if (!run.live) run.dueAt = 0;
      }
      list.now();
      cluster.now();
    },
    stop: () => {
      stopped = true;
      list.stop();
      cluster.stop();
      followed.forEach(halt);
    },
  };
}

/**
 * All live runs with their events, the newest finished ones, the list and the state of the harness.
 * Use it once per screen and pass it on: each use polls for itself. refresh() asks for everything
 * now, such as after an approval or on Retry.
 */
export function useHarnessLive(): HarnessLive & { refresh: () => void } {
  const [live, setLive] = useState(NOTHING);
  const follower = useRef<ReturnType<typeof followHarness> | null>(null);
  useEffect(() => {
    const mine = followHarness(setLive);
    follower.current = mine;
    return () => mine.stop();
  }, []);
  const refresh = useCallback(() => follower.current?.refresh(), []);
  return { ...live, refresh };
}
