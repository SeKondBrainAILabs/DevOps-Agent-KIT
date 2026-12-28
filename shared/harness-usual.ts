/**
 * Usual times (KC-S2.1.18): how long stories stay at each station, from the newest finished runs of the
 * same repository. Set up takes eleven minutes in one repository and twelve seconds in another, so no
 * repository borrows the times of others.
 */

import type { UsualTime, UsualTimes } from './harness-headline';
import { logLines } from './harness-log';
import { overviewAt, type Station } from './harness-overview';
import type { HarnessFrame, HarnessRunSummary } from './harness-types';

/** One stay at a station that ended with a step on, or back to an earlier station. */
export interface Stay {
  station: Station;
  ms: number;
  /** The longest time in it without a new line in the log. */
  quiet?: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** That gives about 20 stays or more for most stations. More runs would reach back to other models and shorter test suites. */
const NEWEST = 20;
const NOT_OLDER = 14 * DAY;
/** With fewer stays than this a station has no usual time. */
const LEAST = 5;
/**
 * A stay with one of these was not all work: the harness was away, or the story waited for another one, for
 * a place, for a model that others used, or for its turn to run all tests.
 */
const HELD = [
  'kit.run.run_recovered', 'kit.story.resumed', 'kit.story.plan_overlap_hold', 'kit.story.waiting_for_devops_slot',
  'kit.story.lane_wait', 'kit.story.heavy_qa_wait',
];

/** The finished runs that say how long a story of `repo` stays, from a list with the newest first. */
export function runsToMeasure(list: HarnessRunSummary[], repo: string, now: number): string[] {
  return list
    .filter(({ status, repos, created_at }) =>
      (status === 'done' || status === 'failed') && repos?.length === 1 && repos[0] === repo && now - Date.parse(created_at) < NOT_OLDER)
    .slice(0, NEWEST)
    .map((run) => run.run_id);
}

/**
 * The stays of a run that were work from their start to their end. A stay that a failure, a cancel or a
 * question ended is none, nor is one in which the harness was away or the run was paused, nor any at the
 * Plan gate, where the story waits for a person.
 */
export function staysIn(frames: HarnessFrame[]): Stay[] {
  const events = frames.filter((frame) => frame.event === 'feature_bus').map(({ data }) => ({
    type: data.event_type ?? '', at: Date.parse(data.timestamp ?? ''), story: data.payload?.story_id ?? null,
  }));
  const ids = new Set(events.flatMap(({ story }) => (story === null ? [] : [String(story)])));
  // Only the events say how long a stay was, so no answer of harness_get_run is needed.
  const stories = [...ids].map((story_id) => ({ story_id, title: '', state: '' }));
  const none = { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
  const run = { run_id: '', status: 'running', created_at: '', stories, role_totals: {}, totals: none };
  const pauses = events.flatMap(({ type, at }, i) => {
    if (type !== 'kit.run.run_paused') return [];
    const end = events.slice(i).find((e) => e.type === 'kit.run.run_resumed' || e.type === 'kit.run.run_recovered');
    return [[at, end?.at ?? Infinity]];
  });
  const lines = logLines({ run, frames }, Infinity);
  const quietIn = (story: string, from: number, to: number) => {
    let [quiet, last] = [0, from];
    for (const at of [...lines.filter((line) => (line.story_id ?? story) === story && line.at < to).map((line) => line.at), to]) {
      quiet = Math.max(quiet, at - last);
      last = Math.max(last, at);
    }
    return quiet;
  };
  return overviewAt({ runs: [{ run, frames, readAt: -1 }] }, Infinity).flatMap(({ story_id, visits }) =>
    visits.flatMap(({ station, from, to, mark }) => {
      if (!station || station === 'gate' || to === null || (mark !== 'tick' && mark !== 'back')) return [];
      const held = events.some(({ type, at, story }) => HELD.includes(type) && (story ?? story_id) === story_id && at >= from && at <= to);
      return held || pauses.some(([start, end]) => start <= to && end >= from) ? [] : [{ station, ms: to - from, quiet: quietIn(story_id, from, to) }];
    }));
}

function timesOf(all: number[]): UsualTime | undefined {
  if (all.length < LEAST) return undefined;
  const sorted = [...all].sort((a, b) => a - b);
  const upTo = (share: number) => sorted[Math.ceil(sorted.length * share) - 1];
  return { usual: upTo(0.5), nineInTen: upTo(0.9), lateAfter: Math.max(2 * upTo(0.9), 2 * MINUTE) };
}

/**
 * The usual times at the stations with enough stays. Late is a story that has stayed twice as long as 9 in
 * 10 did, and never before two minutes. Late from the 9 in 10 time on would have been said of more than
 * half of the stories that went well, as each of them makes about eight stays. It is the same with a silence.
 */
export function usualTimes(stays: Stay[]): UsualTimes {
  const times: UsualTimes = {};
  for (const station of new Set(stays.map((stay) => stay.station))) {
    const here = stays.filter((stay) => stay.station === station);
    const time = timesOf(here.map(({ ms }) => ms));
    if (time) times[station] = { ...time, silence: timesOf(here.flatMap(({ quiet }) => quiet ?? [])) };
  }
  return times;
}
