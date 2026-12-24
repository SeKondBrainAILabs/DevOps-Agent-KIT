/**
 * What the terminal of the Coding tab says of one story (KC-S2.1.15). The harness sends no output yet, so its
 * lines are those of the journal, in the words of harness-log. Each stands in the visit in which it was written.
 *
 * Everything is pure and cleaned (harness-clean). All times are ms since 1970, as Date.now() gives them.
 */

import { cleanText } from './harness-clean';
import { durationText } from './harness-headline';
import type { HeadlineInput } from './harness-headline';
import { logLines } from './harness-log';
import type { LogLine } from './harness-log';
import { STATION_NAMES } from './harness-overview';
import type { OverviewRun, OverviewStory, OverviewVisit, Station } from './harness-overview';

/** What the terminal says above the lines, as long as they are all there is. */
export const JOURNAL_ONLY =
  'The harness does not send output yet. These are the lines of its journal. The output of a check or a session is not visible while it runs.';

/** The sign of a visit and the word for it, and one for the past when the word speaks of the present. Only a visit that passed has a tick. */
export type VisitMark = 'now' | 'still' | 'you' | 'tick' | 'back' | 'cross' | 'dash' | 'open';
export type Mark = readonly [sign: string, word: string, past?: string];
export const MARKS: Record<VisitMark, Mark> = {
  now: ['', 'now', 'there when last seen'],
  still: ['', 'still there', 'there when last seen'],
  you: ['!', 'waits for you', 'waited for you'],
  tick: ['✓', 'finished'],
  back: ['←', 'sent it back'],
  cross: ['✗', 'failed'],
  dash: ['–', 'stopped'],
  open: ['–', 'did not finish'],
};
/** The word for a mark. Of a harness that does not answer only the past is known. */
export const wordOf = ([, word, past]: Mark, lastSeen: number | null) => (lastSeen === null ? word : past ?? word);

export interface JournalVisit {
  /** Such as "Coder, round 3 of the change", by the round that overviewAt gives. */
  name: string;
  mark: VisitMark;
  from: number;
  /** null while the story is there. */
  to: number | null;
  lines: LogLine[];
}

export interface Journal {
  /** One for each stay at a station, the oldest first. */
  visits: JournalVisit[];
  /** All lines of the story, also those from before its start. */
  lines: LogLine[];
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const nameAt = (visit: OverviewVisit) => (visit.station ? STATION_NAMES[visit.station] : cleanText(visit.rawState ?? 'unknown state'));

function markOf(story: OverviewStory, visit: OverviewVisit): VisitMark {
  if (visit === story.visits[story.visits.length - 1]) {
    if (story.ask) return 'you';
    if (visit.to === null) return story.kind === 'work' ? 'now' : 'still';
  }
  return visit.mark ?? 'open';
}

/** Only these events bring a story to a station. */
const ARRIVES = /^kit\.(phase\.(start|end)|story\.story_started)$/;

/**
 * The lines of a story, visit by visit. The order of the events decides where a line stands and not its time
 * alone, as the last word of a station and the first of the next one can be written in the same millisecond.
 */
export function journalOf(story: OverviewStory, { run, frames }: Pick<OverviewRun, 'run' | 'frames'>, now: number): Journal {
  // The log reads the whole run, as the end of the run tells it that a question stays open.
  const lines = logLines({ run, frames }, now).filter((line) => line.story_id === story.story_id);
  const visits = story.visits.map((visit): JournalVisit => ({
    name: [nameAt(visit), visit.round.text].filter(Boolean).join(', '),
    mark: markOf(story, visit),
    from: visit.from,
    to: visit.to,
    lines: [],
  }));
  const said = new Map(lines.map((line) => [line.event_id, line]));
  let i = 0;
  for (const { event_id, timestamp, data } of frames) {
    if ((data?.payload?.story_id ?? data?.correlation_id) !== story.story_id) continue;
    if (ARRIVES.test(data?.event_type ?? '') && visits[i + 1]?.from <= Date.parse(data?.timestamp ?? timestamp)) i += 1;
    const line = said.get(event_id);
    if (line) visits[i]?.lines.push(line);
  }
  return { visits, lines };
}

export interface PathStep {
  name: string;
  /** Of the last visit. policy: the plan went through the gate without a stop. skipped: the story is past it. null: not yet. */
  mark: VisitMark | 'policy' | 'skipped' | null;
  /** How long the story was there in all its ended visits. */
  ms: number;
  /** When the visit began that still goes on, else null. */
  since: number | null;
  /** How often the story was there in all. This is not the round. */
  times: number;
}

/** The way of a story from Set up to Pull request. */
export function pathOf(story: OverviewStory): PathStep[] {
  const stations = (Object.keys(STATION_NAMES) as Station[]).slice(1);
  const at = (station: Station) => story.visits.filter((visit) => visit.station === station);
  const here = stations.findIndex((station) => station === story.visits[story.visits.length - 1]?.station);
  return stations.map((station, i) => {
    const visits = at(station);
    const last = visits[visits.length - 1];
    const byPolicy = station === 'gate' && at('planner').length > 0 && at('tests').length > 0;
    return {
      name: STATION_NAMES[station],
      mark: last ? markOf(story, last) : byPolicy ? 'policy' : i < here ? 'skipped' : null,
      ms: visits.reduce((sum, { from, to }) => sum + (to === null ? 0 : to - from), 0),
      since: visits.find((visit) => visit.to === null)?.from ?? null,
      times: visits.length,
    };
  });
}

/** A reason of the harness as a sentence. */
function sentence(reason: string): string {
  const text = capital(cleanText(reason).trim());
  return text && !/[.!?]$/.test(text) ? `${text}.` : text;
}

/** Is this story still before its start? */
export function waitsForStart({ kind, ask, visits }: OverviewStory): boolean {
  return visits.length === 0 && (kind === 'waiting' || kind === 'paused' || ask === 'run');
}

/** For a story without a visit: what is known of it, first its state and then the rest. */
export function notStartedText(story: OverviewStory, now: number, lastSeen: number | null, places: HeadlineInput['places']): [string, string] {
  const { story_id: id, kind, since, reason } = story;
  if (kind === 'cancelled') return [`${id} did not start.`, sentence(reason)];
  if (!waitsForStart(story)) return [`No line of the journal of ${id} has come yet.`, ''];
  const waited = since === null ? '' : durationText((lastSeen ?? now) - since);
  // Of a harness that does not answer only the past is known, and a reason speaks of the present.
  if (lastSeen !== null) return [`${id} had not started when last seen.`, waited && `It had waited ${waited}.`];
  const full = places && places.used >= places.limit ? `${places.used} of ${places.limit} places are in use.` : 'The harness does not say why.';
  return [
    `${id} has not started.`,
    [waited && `It waits ${waited}.`, sentence(kind === 'paused' ? 'its run is paused' : reason) || full, 'The lines of its journal appear here as soon as it starts.']
      .filter(Boolean).join(' '),
  ];
}

const ASKS = {
  plan: 'Waits for you to approve the plan.',
  run: 'Waits for you to approve its run.',
  answer: 'Waits for your answer.',
  resume_change: 'The change to its pull request was interrupted. It waits for you to resume it.',
};

/** The last word on a story that is not at work: how it ended, or what it waits for. */
export function stateText({ kind, ask, change, reason, rawState, pr_url }: OverviewStory): string {
  const why = cleanText(reason);
  const because = why ? `: ${why}.` : '.';
  if (ask) return ASKS[ask];
  switch (kind) {
    case 'done':
      return change ? 'This story is finished: its pull request was changed.' : `This story is finished${pr_url ? ': its pull request was opened' : ''}.`;
    case 'failed':
      return `${change ? 'The change to its pull request' : 'This story'} failed${because}`;
    case 'cancelled':
      return change ? `The change to its pull request was ${change.state === 'refused' ? 'refused' : 'stopped'}${because}` : `This story was cancelled${because}`;
    case 'paused':
      return 'Its run is paused.';
    case 'waiting':
      return why === 'self-repair pause' ? 'Waits: self-repair runs it again after a pause.' : `Waits${because}`;
    default:
      return `The harness calls its state "${cleanText(rawState ?? 'unknown')}", which this app does not know.`;
  }
}
