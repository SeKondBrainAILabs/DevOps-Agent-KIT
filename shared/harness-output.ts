/**
 * What the terminal of the Coding tab says of one story (KC-S2.1.15): the lines of its journal, in the words of
 * harness-log, and what its commands printed, as far as the harness keeps that (KC-S2.1.17). Each line stands in
 * the visit in which it was written.
 *
 * Everything is pure. The journal is cleaned here (harness-clean); an output was cleaned by the harness before it
 * was kept. All times are ms since 1970, as Date.now() gives them.
 */

import { cleanText } from './harness-clean';
import { durationText } from './harness-headline';
import type { HeadlineInput } from './harness-headline';
import { logLines } from './harness-log';
import type { LogLine, LogTone } from './harness-log';
import { STATION_NAMES } from './harness-overview';
import type { OverviewRun, OverviewStory, OverviewVisit, Station } from './harness-overview';
import type { HarnessOutputItem } from './harness-types';

/** What stands above the lines of the journal when there is no output beside them: first for a harness that has none. */
export const JOURNAL_ONLY =
  'The harness does not send output yet. These are the lines of its journal. The output of a check or a session is not visible while it runs.';
export const NOTHING_KEPT = 'The harness has kept no output of this story: these are the lines of its journal.';
export const NONE_HERE = 'There is no output of this visit: these are the lines of the journal.';
export const NOT_READ = 'The output of this story has not been read: these are the lines of its journal.';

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
export const nameAt = (visit: OverviewVisit) => (visit.station ? STATION_NAMES[visit.station] : cleanText(visit.rawState ?? 'unknown state'));

/** How a visit ended, or that the story is still there. */
export function markOf(story: OverviewStory, visit: OverviewVisit): VisitMark {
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

// -- what the commands print (KC-S2.1.17) --------------------------------------------------------

/** A line of the terminal: one of the journal, or `out` for what a command printed and `own` for what the harness says of it. */
export interface TerminalLine {
  key: string;
  at: number;
  tone: LogTone | 'out' | 'own';
  /** Stands before the text: the sign of a command, who says it, and which parallel attempt it is of. */
  lead?: string;
  text: string;
  detail?: string;
}

interface OutputLine extends TerminalLine {
  /** Counts up through the output. Lines that are read later and are older go on below the first one. */
  place: number;
  command: string;
}

export interface OutputCommand {
  /** When it began; without its first line, the time of the first one that is read. */
  at: number;
  /** Absent as long as its first line is not read. */
  text?: string;
  /** Of a check of QA: its number, how many there are, and its criterion or gate. */
  n?: number;
  of?: number;
  ac?: string;
  /** Of a parallel attempt of the Coder. */
  attempt?: number;
  /** Absent as long as no end is read. */
  end?: { exit: number | null; seconds: number };
}

/** What is read of a story's output, in the order in which the harness kept it. */
export interface StoryOutput {
  lines: readonly OutputLine[];
  /** By their id, those that began first at the start. */
  commands: ReadonlyMap<string, OutputCommand>;
  /** The place of the next line. */
  next: number;
}
export const NO_OUTPUT: StoryOutput = { lines: [], commands: new Map(), next: 0 };

/** Colours, titles, links and moves of the cursor, as programs write them for a terminal. One that was cut goes on to the end of its line. */
const SEQUENCES = /\x1b(?:\[[0-?]*[ -/]*[@-~]?|[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]*[0-~])|\x9b[0-?]*[ -/]*[@-~]?/g;
/** All other signs that act and do not show, also those that turn the direction of a text. A tab stays. */
const SIGNS = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** The lines of a text as plain text. Of a line that was written over again and again, only the last state stays. */
export function plainLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  return lines.map((line) => {
    const written = line.replace(SEQUENCES, '').replace(/\r+$/, '');
    return written.slice(written.lastIndexOf('\r') + 1).replace(SIGNS, '');
  });
}

function endOf({ n, end }: OutputCommand): [LogTone, string] {
  const { exit, seconds } = end!;
  const after = ` after ${durationText(seconds * 1000)}`;
  if (exit === null) return ['warn', `ended without an exit code${after}`];
  // Not each command has to come through: the new tests of a story have to fail before its code is there.
  return [exit === 0 ? 'ok' : n === undefined ? 'warn' : 'bad', `exit code ${exit}${after}`];
}

/** The output with the next items of the harness, or with those before its first line. */
export function withItems(output: StoryOutput, items: readonly HarnessOutputItem[], before = false): StoryOutput {
  const lines: OutputLine[] = [];
  const commands = new Map<string, OutputCommand>();
  let at = output.lines[output.lines.length - 1]?.at ?? 0;
  for (const { k, t, id = '', text = '', n, of, ac, coder_attempt: attempt, exit = null, seconds = 0 } of items) {
    at = Date.parse(t ?? '') || at;
    const command = commands.get(id) ?? { at, n, of, ac, attempt };
    commands.set(id, command);
    const whose = attempt === undefined ? '' : `attempt ${attempt}`;
    const say = (tone: TerminalLine['tone'], said: string, lead = whose && `${whose} |`) =>
      lines.push({ key: '', place: 0, command: id, at, tone, lead, text: said });
    if (k === 'command') {
      command.text = plainLines(text).join('\n');
      say('move', command.text, `${[whose, ac].filter(Boolean).join(', ')} $`.trim());
    } else if (k === 'command_end') {
      command.end = { exit, seconds };
      say(...endOf(command));
    } else if (k === 'harness' || k === 'cut') {
      say('own', plainLines(text).join(' '), `${whose && `${whose} | `}harness:`);
    } else if (text) {
      for (const line of plainLines(text)) say('out', line);
    }
  }
  const first = before ? (output.lines[0]?.place ?? output.next) - lines.length : output.next;
  lines.forEach((line, i) => Object.assign(line, { place: first + i, key: `#${first + i}` }));
  const read = { lines, commands };
  const [one, two] = before ? [read, output] : [output, read];
  const all = new Map(one.commands);
  // A command whose lines came in two answers is one command, which began in the first of them.
  two.commands.forEach((command, id) => all.set(id, { ...all.get(id), ...command, at: all.get(id)?.at ?? command.at }));
  return { lines: [...one.lines, ...two.lines], commands: all, next: before ? output.next : first + lines.length };
}

/**
 * The commands that began in one visit, and all their lines. The time decides and not the state that an item
 * names: a parallel attempt runs its checks while the story is still at the Coder.
 */
export function outputIn(output: StoryOutput, visits: readonly JournalVisit[], index: number): { lines: OutputLine[]; commands: OutputCommand[] } {
  const ids = new Set<string>();
  const commands: OutputCommand[] = [];
  output.commands.forEach((command, id) => {
    let i = Math.max(0, visits.length - 1);
    while (i > 0 && visits[i].from > command.at) i -= 1;
    if (i !== index) return;
    ids.add(id);
    commands.push(command);
  });
  return { lines: output.lines.filter(({ command }) => ids.has(command)), commands };
}

/** Both in one order by time. At the same time the output is first, as the journal says what came of it. */
export function inOrder(journal: readonly LogLine[], output: readonly TerminalLine[]): TerminalLine[] {
  const lines: TerminalLine[] = [];
  let i = 0;
  for (const { event_id: key, at, tone, text, detail } of journal) {
    while (i < output.length && output[i].at <= at) lines.push(output[i++]);
    lines.push({ key, at, tone, text, detail });
  }
  while (i < output.length) lines.push(output[i++]);
  return lines;
}

/**
 * The checks of QA among these commands, and those of each parallel attempt for itself. A check is its first
 * command, or the second run of it: the harness makes one when the first ran out of time (exit code 124), and when
 * it was stopped during the first.
 * What else the harness runs under its number looks into a failure. When the numbers start again, QA did.
 */
export function checksOf(commands: readonly OutputCommand[]): OutputCommand[][] {
  const groups = new Map<number | undefined, OutputCommand[]>();
  for (const command of commands) {
    if (command.n === undefined) continue;
    const checks = groups.get(command.attempt) ?? [];
    const last = checks[checks.length - 1];
    if (!last || command.n > last.n!) checks.push(command);
    else if (command.n < last.n!) checks.splice(0, checks.length, command);
    else if ((last.end?.exit ?? 124) === 124 && command.text === last.text) checks[checks.length - 1] = command;
    groups.set(command.attempt, checks);
  }
  return [...groups.values()];
}
