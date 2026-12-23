/**
 * Hooks for the Kanvas Coding tab (KC-S2.1.x): KIT Harness runs, a run's live
 * event stream and cluster health, all polled through window.api.harness.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HARNESS_ERRORS,
  isUnfinishedRun,
  lastCursor,
  mergeFrames,
  runsToShow,
  type HarnessClusterStatus,
  type HarnessFrame,
  type HarnessRun,
} from '../../shared/harness-types';

export type HarnessLoadState = 'loading' | 'ready' | 'offline' | 'unconfigured' | 'unauthorized';

export function loadStateFor(code: string | undefined): HarnessLoadState {
  if (code === HARNESS_ERRORS.NOT_CONFIGURED) return 'unconfigured';
  if (code === HARNESS_ERRORS.UNAUTHORIZED) return 'unauthorized';
  return 'offline';
}

function harnessApi() {
  return (window as any).api?.harness as Window['api']['harness'] | undefined;
}

/**
 * The newest runs and every unfinished one, with their stories, newest first. Polled every
 * pollMs, but never while a load is still going. A finished run is read once, and again only
 * when its list entry changes or on refresh. Keeps the last good runs while offline.
 */
export function useHarnessRuns(pollMs = 5000, maxRuns = 20) {
  const [state, setState] = useState<{ status: HarnessLoadState; error?: string; runs: HarnessRun[] }>({
    status: 'loading',
    runs: [],
  });
  const alive = useRef(true);
  // The load still going, if any. A refresh takes its place, and what the older one reads is dropped.
  const open = useRef<symbol | null>(null);
  // Finished runs already read, each with the list entry it was read for.
  const finished = useRef(new Map<string, { entry: string; run: HarnessRun }>());

  const load = useCallback(async (rereadFinished: boolean) => {
    const api = harnessApi();
    if (!api) {
      setState({ status: 'unconfigured', error: 'KIT Harness client is not available', runs: [] });
      return;
    }
    const mine = Symbol('load');
    open.current = mine;
    const dropped = () => !alive.current || open.current !== mine;
    try {
      const list = await api.listRuns();
      if (dropped()) return;
      if (!list.success) {
        const error = list.error?.message;
        setState((s) => ({ status: loadStateFor(list.error?.code), error, runs: s.runs }));
        return;
      }
      const details = await Promise.all(
        runsToShow(list.data ?? [], maxRuns).map(async (summary) => {
          const entry = JSON.stringify(summary);
          const known = finished.current.get(summary.run_id);
          if (known?.entry === entry && !rereadFinished) return { summary, entry, run: known.run };
          const res = await api.getRun(summary.run_id);
          return { summary, entry, run: res.success ? res.data : undefined };
        }),
      );
      if (dropped()) return;
      const runs: HarnessRun[] = [];
      finished.current.clear();
      for (const { summary, entry, run } of details) {
        if (!run) continue;
        runs.push(run);
        if (!isUnfinishedRun(summary.status)) finished.current.set(summary.run_id, { entry, run });
      }
      setState({ status: 'ready', runs });
    } finally {
      if (open.current === mine) open.current = null;
    }
  }, [maxRuns]);

  const refresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    alive.current = true;
    void load(false);
    const timer = setInterval(() => {
      if (!open.current) void load(false);
    }, pollMs);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [load, pollMs]);

  return { ...state, refresh };
}

/**
 * A run's events, in order, from GET /runs/<id>/events. Each poll passes the
 * last cursor; a failed poll backs off and retries (reconnect), and frames
 * already seen are dropped, so a replay after a reconnect never duplicates.
 */
export function useHarnessRunEvents(
  runId: string | null,
  { pollMs = 1500, maxBackoffMs = 15000 }: { pollMs?: number; maxBackoffMs?: number } = {},
) {
  const [frames, setFrames] = useState<HarnessFrame[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const framesRef = useRef<HarnessFrame[]>([]);
  const cursorRef = useRef<string | null>(null);

  useEffect(() => {
    framesRef.current = [];
    cursorRef.current = null;
    setFrames([]);
    setFinished(false);
    setConnected(false);
    setError(null);
    if (!runId) return undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = pollMs;

    const poll = async () => {
      const api = harnessApi();
      const res = api ? await api.events(runId, cursorRef.current) : null;
      if (stopped) return;
      let done = false;
      if (res?.success && res.data) {
        const merged = mergeFrames(framesRef.current, res.data.frames);
        framesRef.current = merged;
        cursorRef.current = res.data.cursor ?? lastCursor(merged);
        setFrames(merged);
        setConnected(true);
        setError(null);
        done = merged.some((f) => f.event === 'terminal');
        setFinished(done);
        delay = pollMs;
      } else {
        setConnected(false);
        setError(res?.error?.message ?? 'KIT Harness client is not available');
        delay = Math.min(delay * 2, maxBackoffMs);
      }
      // A finished run has nothing more to say; keep checking slowly in case it is resumed.
      timer = setTimeout(poll, done ? Math.max(pollMs * 10, 10000) : delay);
    };

    void poll();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, pollMs, maxBackoffMs]);

  return { frames, connected, error, finished };
}

/** harness_cluster_status, polled slowly for the lanes header. */
export function useClusterStatus(pollMs = 30000) {
  const [state, setState] = useState<{ status: HarnessLoadState; data: HarnessClusterStatus | null; error?: string }>({
    status: 'loading',
    data: null,
  });

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const api = harnessApi();
      if (!api) {
        setState({ status: 'unconfigured', data: null });
        return;
      }
      const res = await api.clusterStatus();
      if (!alive) return;
      if (res.success) setState({ status: 'ready', data: res.data ?? null });
      else setState({ status: loadStateFor(res.error?.code), data: null, error: res.error?.message });
    };
    void load();
    const timer = setInterval(() => void load(), pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pollMs]);

  return state;
}
