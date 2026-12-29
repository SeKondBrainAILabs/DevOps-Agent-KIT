/**
 * What the FeatureBus drawer says (KC-S2.1.22): the events of the harness as cards, who is connected, and whether
 * Kora HAI is asked now. All texts of an event are cleaned here (harness-clean), and an event in any shape gives a card.
 * It also says which events a filter and a story have (KC-S2.1.23).
 */

import { cleanPayload, cleanText, TEXT_CHARS } from './harness-clean';
import { count, durationText } from './harness-headline';
import type { HarnessFrame } from './harness-types';

/** One event of a run. The key is its place among the events of the run, which only grow in number. */
export interface BusEvent {
  key: string;
  run_id: string;
  at: number;
  type: string;
  story: unknown;
  frame: HarnessFrame;
}

export const fieldsOf = (value: unknown): Record<string, any> => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/**
 * The events of a run in the order of its journal. The frame `terminal` is none: kit.run.terminal stands for it.
 * One without a time that makes sense belongs to no day and is left out.
 */
export function busEvents(run_id: string, frames: HarnessFrame[]): BusEvent[] {
  return frames.filter((frame) => frame?.event === 'feature_bus').map((frame, i) => {
    const data = fieldsOf(frame.data);
    const time = data.timestamp ?? frame.timestamp;
    return {
      key: `${run_id} ${i}`,
      run_id,
      at: typeof time === 'string' ? Date.parse(time) : NaN,
      type: typeof data.event_type === 'string' ? data.event_type : '',
      story: fieldsOf(data.payload).story_id ?? data.correlation_id ?? null,
      frame,
    };
  }).filter(({ at }) => !Number.isNaN(at));
}

// -- what is shown --------------------------------------------------------------------------------

/**
 * Beside the phases: the types by which a story changes its place or its state in the Overview or is skipped, and those by
 * which a run is submitted, proposed, decided, paused, resumed, reopened or ended.
 */
const STEPS = [
  'run_(submitted|proposed|decision|cancelled|paused|resumed|reopened)', 'terminal', 'story_(started|requeued|skipped|crashed)',
  'triage', 'waiting_for_story', 'outage_wait', '(outage|host)_wait_expired', 'suspected_harness_bug', 'review_not_an_outage',
  'plan_gate', 'plan_decision', '(answer_|review_)?resumed', 'answered', 'pr_(opened|revised)', 'revise_(requested|started|failed|refused|cancelled|crashed)',
];

/**
 * The filters over the list: the word on the button, the word for one of its events, and the types that it shows. A type
 * goes by its name alone, so one that nobody knows yet is found under All, and under HAI, Kemory or Steps too when its
 * name says so. A wait for the memory of the machine is no event of Kemory.
 */
export const BUS_FILTERS: readonly [name: string, one: string, types: RegExp][] = [
  ['All', 'event', /^/],
  ['HAI', 'HAI event', /\.hai[._]|\.reuse_check/],
  ['Kemory', 'Kemory event', /kemory|blackboard|\.memory_(?!wait)/],
  ['Steps', 'step', new RegExp(`^kit\\.phase\\.|\\.(${STEPS.join('|')})$`)],
];

/** The stories that these events name, in the order of their ids. */
export function storiesIn(events: BusEvent[]): string[] {
  const ids = new Set(events.flatMap(({ story }) => (typeof story === 'string' && story ? [story] : [])));
  return [...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** All events of one story, and those of a whole run in which no other story has an event. */
export function eventsOf(events: BusEvent[], story: string): BusEvent[] {
  const [mine, shared] = [new Set<string>(), new Set<string>()];
  for (const event of events) if (event.story !== null) (event.story === story ? mine : shared).add(event.run_id);
  return events.filter((event) => event.story === story || (event.story === null && mine.has(event.run_id) && !shared.has(event.run_id)));
}

/**
 * Who is really connected. No harness reports a state of the bus yet, so what is known of the two sides of HAI is how
 * the harness is built: it calls HAI directly, and no event of any run so far came from HAI.
 */
export const busLines = (status: string): [who: string, how: string, answers: boolean][] => [
  ['Harness to KIT', status === 'ready' ? 'KIT fetches the events' : status === 'loading' ? 'no answer yet' : 'no answer', status === 'ready'],
  ['Harness to HAI', 'direct calls, not over a bus', false],
  ['HAI to KIT', 'HAI sends no events to KIT yet', false],
];

// -- the sentence about HAI -----------------------------------------------------------------------

export interface HaiCalls {
  /** The calls without an answer, the longest first. `again`: the harness stopped in the middle of it. */
  open: { run_id: string; story: string; at: number; again: boolean }[];
  /** The last answer, or the last call that got none. */
  last: { story: string; at: number; failed: boolean } | null;
  /** The harness records also the start of a call; null when no call says it. */
  starts: boolean | null;
}

export const storyText = (story: unknown) => (typeof story === 'string' && story ? cleanText(story) : 'a story without a name');

/**
 * The calls to HAI in these events, which come in the order of time. A start is over with its answer, with the next move
 * or the next try of its story, and with the end of its run: that is the harness's own rule (its _start_hai_call).
 */
export function haiCalls(events: BusEvent[]): HaiCalls {
  const open = new Map<string, HaiCalls['open'][number]>();
  let last: HaiCalls['last'] = null;
  let starts: HaiCalls['starts'] = null;
  for (const { type, run_id, story: id, at, frame } of events) {
    const story = storyText(id);
    const key = `${run_id}/${story}`;
    if (type === 'kit.hai.search_started') {
      starts = true;
      open.set(key, { run_id, story, at, again: false });
    } else if (/\.reuse_check(_failed)?$/.test(type)) {
      starts = 'call' in fieldsOf(frame.data.payload);
      last = { story, at, failed: type.endsWith('_failed') };
      open.delete(key);
    } else if (/^kit\.phase\.|\.story_requeued$/.test(type)) {
      open.delete(key);
    } else if (/^kit\.run\.(terminal|run_cancelled|run_recovered)$/.test(type)) {
      for (const [other, call] of open) {
        if (!other.startsWith(`${run_id}/`)) continue;
        if (type.endsWith('recovered')) call.again = true;
        else open.delete(other);
      }
    }
  }
  return { open: [...open.values()], last, starts };
}

/**
 * One sentence about HAI. `now` is null while the harness does not answer: then nothing is said of the present.
 * Every event since `since` is here; null when some can be missing, and then nothing is said of all.
 * Of the runs in `behind` later events can be missing: a call that is open there can have its answer by now.
 */
export function haiText(
  { open, last, starts }: HaiCalls, now: number | null, clock: (at: number) => string, since: number | null, behind: ReadonlySet<string>,
): [main: string, rest: string] {
  const answer = last && (last.failed ? 'call got no answer' : 'answer came');
  const running = open.filter(({ run_id, again }) => !again && !behind.has(run_id));
  if (now === null || (open.length && !running.length && !open[0].again)) {
    if (open.length) return ['Not known now.', `When last seen, ${open[0].story} had asked HAI and had no answer yet.`];
    return ['Not known now.', last ? `The last known ${answer} at ${clock(last.at)}, for ${last.story}.` : 'No answer of HAI is known.'];
  }
  if (running.length) {
    const more = running.length > 1 ? ` and ${count(running.length - 1, 'more story', 'more stories')}` : '';
    return ['HAI is asked now', `by ${running[0].story}${more}, for ${durationText(now - running[0].at)}.`];
  }
  if (open.length) return ['Not known now.', `The harness stopped while ${open[0].story} asked HAI, and asks again when the story goes on.`];
  const main = starts ? `No call to HAI is ${since === null ? 'known' : 'running'}.` : starts === null ? '' : 'The harness does not record the start of a call.';
  if (last) return [main, `The last ${since !== null && last.at >= since ? '' : 'known '}${answer} ${durationText(now - last.at)} ago, for ${last.story}.`];
  return [main, since !== null ? 'No answer of HAI came today.' : 'No answer of HAI is known.'];
}

// -- a card ---------------------------------------------------------------------------------------

/** So many entries of a list are named. */
const ENTRIES = 5;

/** A cleaned value in words. A list names its first entries; those that hold several values are parted by semicolons. */
function wordsOf(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value !== 'object') return String(value);
  const isList = Array.isArray(value);
  const parts = isList ? value.map(wordsOf) : Object.entries(value).map(([key, one]) => `${key}: ${one && typeof one === 'object' ? `(${wordsOf(one)})` : wordsOf(one)}`);
  if (!parts.length) return 'none';
  const more = parts.length - ENTRIES;
  return parts.slice(0, ENTRIES).join(isList && value.some((one) => one && typeof one === 'object') ? '; ' : ', ') + (more > 0 ? ` and ${more} more` : '');
}
const short = (text: string) => (text.length > TEXT_CHARS ? `${text.slice(0, TEXT_CHARS - 1)}\u2026` : text);

/** What HAI found, the best first. */
export interface BusAnswer {
  text: string;
  finds: [kind: string, name: string, fit: string][];
}

export interface BusCard {
  type: string;
  from: string;
  /** Whom it went to, '' when it is only written down. */
  to: string;
  /** null for an event of the run itself. */
  story: string | null;
  failed: boolean;
  /** The payload without the story; none when there is an answer. */
  values: [name: string, value: string][];
  /** For an answer of HAI with a list of what it found. */
  answer: BusAnswer | null;
}

function sidesOf(type: string, source: string, payload: Record<string, any>): [from: string, to: string] {
  if (type.endsWith('.reuse_check')) return ['Kora HAI', source];
  if (type.endsWith('.kemory_recalled')) return ['Kemory', source];
  // A call without an answer went only one way.
  if (/^kit\.hai\.search_started$|\.reuse_check_failed$/.test(type)) return [source, 'Kora HAI'];
  // A note without an id was not saved.
  if (/\.kemory_(written|\w+_failed)$/.test(type) || (type.endsWith('.blackboard_note') && payload.memory_id)) return [source, 'Kemory'];
  return [source, ''];
}

function hasFailed(type: string, p: Record<string, any>): boolean {
  return (
    /_(failed|crashed|rejected)$/.test(type) || p.next_state === 'failed' || p.status === 'failed' || p.ok === false ||
    (Array.isArray(p.failed) && p.failed.length > 0) || (typeof p.error === 'string' && p.error !== '') ||
    (type.endsWith('.workspace_setup') && Boolean(p.exit_code))
  );
}

/**
 * The payload cleaned, and its values in words without the story. A list that holds {"toString": 1} cannot be made a
 * text, nor can one with thousands of lists in each other: the card then says so.
 */
function readPayload(payload: unknown): [known: Record<string, any>, values: BusCard['values']] {
  try {
    const clean = cleanPayload(payload);
    const known = fieldsOf(clean);
    const { story_id: _, ...rest } = known;
    const values = clean === known ? rest : clean === null || clean === undefined ? {} : { payload: clean };
    return [known, Object.entries(values).map(([name, value]) => [name.replace(/_/g, ' '), short(wordsOf(value))])];
  } catch {
    return [{}, [['payload', 'not readable']]];
  }
}

const DAY_S = 24 * 60 * 60;
const fitOf = ({ confidence: fit }: Record<string, any>) => (typeof fit === 'number' && fit >= 0 && fit <= 1 ? fit : -1);
/** HAI repairs a skill under a new name each time; of all repairs the last one is enough. */
const nameText = (name: unknown) => (typeof name === 'string' && name.trim() ? name.replace(/(?:_repair_[\da-f]+)*_repair_([\da-f]+)$/, ' (repair $1)') : 'without a name');

/**
 * The answer of HAI in a cleaned payload. A fit goes from 0 to 1, and any other value says nothing. Of the search before
 * planning the harness keeps only the finds that are active, and names the others in `inactive`.
 */
function answerOf({ candidates, inactive, seconds }: Record<string, any>): BusAnswer | null {
  if (!Array.isArray(candidates)) return null;
  const found = candidates.map(fieldsOf).sort((a, b) => fitOf(b) - fitOf(a));
  const best = found.length ? fitOf(found[0]) : -1;
  const text = [
    !found.length && !(Array.isArray(inactive) && inactive.length) ? 'HAI found nothing.' : found.some((one) => one.reusable === true) ? 'HAI found something to reuse.' : 'HAI found nothing to reuse.',
    best >= 0 && `The best fit is ${best.toFixed(2)} of 1.`,
    typeof seconds === 'number' && seconds >= 0 && seconds < DAY_S && `The answer took ${durationText(seconds * 1000)}.`,
  ];
  return {
    text: text.filter(Boolean).join(' '),
    finds: found.map((one) => [
      typeof one.artifact_type === 'string' ? one.artifact_type : '',
      `${nameText(one.name)}${one.reusable === true ? ', can be reused' : ''}`,
      fitOf(one) >= 0 ? fitOf(one).toFixed(2) : 'not known',
    ]),
  };
}

/** What stands on the card of an event. */
export function busCard({ type, story, frame }: BusEvent): BusCard {
  const { payload, source_agent_id: source } = fieldsOf(frame.data);
  const [known, values] = readPayload(payload);
  const answer = type.endsWith('.reuse_check') ? answerOf(known) : null;
  const [from, to] = sidesOf(type, typeof source === 'string' && source ? cleanText(source) : 'an unnamed sender', known);
  return {
    type: cleanText(type) || 'an event without a name',
    from,
    to,
    story: story === null ? null : storyText(story),
    failed: hasFailed(type, fieldsOf(payload)),
    values: answer ? [] : values,
    answer,
  };
}
