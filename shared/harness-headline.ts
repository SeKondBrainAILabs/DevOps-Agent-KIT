/**
 * The headline of the Overview (KC-S2.1.11): one sentence that says what the harness does now, and a
 * second line with the places, the results of the day, the late stories and the oldest question.
 * headlineAt makes both from the states of overviewAt, so they cannot disagree with the graph.
 *
 * All times are ms, as in harness-overview. A day is a day of the local clock.
 */

import { STATION_NAMES } from './harness-overview';
import type { OverviewStory, Station, StoryKind } from './harness-overview';

/** How long stories stay at a station, from the runs of the last days. */
export interface UsualTime {
  /** The middle time. */
  usual: number;
  /** 9 in 10 stays are not longer than this. */
  nineInTen: number;
  /** From here on a story is late; without it after `nineInTen`. */
  lateAfter?: number;
  /** The same for the longest time that a story is there without a new line in the log. */
  silence?: UsualTime;
}
export type UsualTimes = Partial<Record<Station, UsualTime>>;
/** The usual times that hold for a story, such as those of its repository. */
export type UsualOf = (story: OverviewStory) => UsualTimes;

export interface HeadlineInput {
  /** What overviewAt gave: with `lastSeen`, for that time. */
  stories: OverviewStory[];
  now: number;
  /** Only while the harness does not answer: when it last did. The headline then speaks of that time. */
  lastSeen?: number | null;
  /** Without the times of a station no story there is late. */
  usual?: UsualTimes | UsualOf;
  /** `scheduling.open_stories` of harness_cluster_status; left out when the harness does not report it. */
  places?: { used: number; limit: number } | null;
  /** The runs that are being split into stories: they have no story yet. */
  splitting?: number;
  /** Not every run of the day was read, so the results of the day are "at least" so many. */
  partial?: boolean;
  /** Not every question is known yet: then the headline does not say that nothing needs the user. */
  unsure?: boolean;
}

export interface HeadlinePart {
  text: string;
  /** bad: there are failed stories. late: stories that take longer than usual. */
  tone: 'plain' | 'bad' | 'late';
}

export interface Headline {
  /** Such as "1 story needs you", which stands first and in solid amber; '' when nothing needs the user. */
  needsYou: string;
  /** The sentence after it: `main` is its weighty start, `rest` goes on directly after it. */
  main: string;
  rest: string;
  /** The second line. The texts hold their own separators: put together they are the line. */
  second: HeadlinePart[];
}

const DAY_MS = 24 * 60 * 60_000;
const OLD_QUESTION_MS = 14 * DAY_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A length of time for a narrow place: "46 s", "4.9 min", "22 min", "1 h 9 min", "3 days". */
export function durationText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 600 && seconds % 60 >= 6) return `${(Math.floor(seconds / 6) / 10).toFixed(1)} min`;
  if (minutes < 60) return `${minutes} min`;
  if (ms < 2 * DAY_MS) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(ms / DAY_MS)} days`;
}

/** The day of a time, such as "5 Nov". */
export function dayText(time: number): string {
  const day = new Date(time);
  return `${day.getDate()} ${MONTHS[day.getMonth()]}`;
}

/** When the story asked. Without its events only the start of its run is known. */
function askedAt(story: OverviewStory): number | null {
  return story.since ?? story.startedAt;
}

/** A question that has waited 14 days. It still needs the user, but it is not counted in "N need you". */
export function isOldQuestion(story: OverviewStory, now: number): boolean {
  return story.ask === 'answer' && now - (askedAt(story) ?? now) >= OLD_QUESTION_MS;
}

/** The usual time of the story at its station, if there is one. */
export function usualAt(story: OverviewStory, usual: UsualTimes | UsualOf = {}): UsualTime | undefined {
  const times = typeof usual === 'function' ? usual(story) : usual;
  return story.station ? times[story.station] : undefined;
}

/** At work at its station for much longer than usual. */
export function isLate(story: OverviewStory, now: number, usual?: UsualTimes | UsualOf): boolean {
  const time = usualAt(story, usual);
  return story.kind === 'work' && story.since !== null && time !== undefined && now - story.since > (time.lateAfter ?? time.nineInTen);
}

export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Has the story come to a result? One that never began has none: nobody approved it, or its run was cancelled or ended without it. */
export function hasEnded({ kind, visits }: OverviewStory): boolean {
  return kind === 'done' || kind === 'failed' || (kind === 'cancelled' && visits.length > 0);
}

/** Such as "2 runs are being split into stories", and nothing when there is none. */
export function splitText(runs: number, lastSeen: number | null): string {
  const being = runs === 1 ? (lastSeen === null ? 'is' : 'was') : lastSeen === null ? 'are' : 'were';
  return runs ? `${count(runs, 'run')} ${being} being split into stories` : '';
}

/** The sentence of the headline: its weighty start and what goes on after it. */
function sentence(input: HeadlineInput, old: OverviewStory[], ended: OverviewStory[]): Omit<Headline, 'second'> {
  const { stories, now, lastSeen = null, usual, splitting = 0, unsure } = input;
  const at = lastSeen ?? now;
  // Of a harness that does not answer only the past is known.
  const say = (present: string, past: string) => (lastSeen === null ? present : past);
  const lasting = (since: number | null) => (since === null ? '' : ` for ${durationText(at - since)}`);
  const of = (kind: StoryKind) => stories.filter((s) => s.kind === kind && !old.includes(s));
  const [work, waiting, paused, unknown, asking] = (['work', 'waiting', 'paused', 'unknown', 'needs_you'] as const).map(of);

  // A held run is approved as a whole, however many stories it has.
  const held = new Set(asking.filter((s) => s.ask === 'run').map((s) => s.run_id)).size;
  const alone = asking.filter((s) => s.ask !== 'run').length;
  const who = [alone && count(alone, 'story', 'stories'), held && count(held, 'run')].filter(Boolean).join(' and ');
  const needsYou = who && `${who} ${say(alone + held === 1 ? 'needs' : 'need', 'needed')} you`;

  const stillNeed = say(old.length === 1 ? 'needs' : 'need', 'needed');
  const questions = old.length ? `${count(old.length, 'old question')} still ${stillNeed} you` : '';
  const splits = splitText(splitting, lastSeen);
  const idle = say('Nothing is at work', 'Nothing was at work');
  const calm = questions || (unsure ? '' : say('nothing needs you', 'nothing needed you'));
  const both = (first: string) => (calm ? `${first}, ${calm}` : first);

  const going = work.length + waiting.length + paused.length + unknown.length;
  let main: string;
  let clause = '';
  let then: string[];
  if (going === 1 && !who && work.length) {
    const [{ story_id, station, since }] = work;
    const middle = usualAt(work[0], usual)?.usual;
    const where = station ? ` ${say('is in', 'in')} ${STATION_NAMES[station]}` : '';
    main = `1 story ${say('at work', 'was at work')}: ${story_id}${where}${lasting(since)}`;
    if (middle) clause = `, usual ${durationText(middle)}`;
    then = [both(say('Nothing waits', 'Nothing waited')), splits];
  } else if (going === 1 && !who && waiting.length) {
    main = `1 story ${say('waits', 'waited')}: ${waiting[0].story_id}${lasting(waiting[0].since)}`;
    then = [both(idle), splits];
  } else if (going || who) {
    const were = work.length === 1 ? 'was at work' : 'were at work';
    main = work.length ? `${count(work.length, 'story', 'stories')} ${say('at work', were)}` : idle;
    if (going) clause = `, ${waiting.length || 'none'} ${say('waiting', 'waited')}`;
    if (paused.length) clause += `, ${paused.length} paused`;
    if (unknown.length) clause += `, ${unknown.length} in an unknown state`;
    then = [who ? questions : calm.charAt(0).toUpperCase() + calm.slice(1), splits];
  } else if (splits) {
    main = splits;
    then = [questions];
  } else {
    const last = Math.max(...ended.map((s) => s.since ?? -Infinity));
    main = say('Nothing is running', 'Nothing was running when last seen');
    then = [
      Number.isFinite(last) ? `The last story ended ${durationText(at - last)} ${say('ago', 'before that')}` : '',
      questions,
    ];
  }
  return { needsYou, main, rest: `${clause}.${then.filter(Boolean).map((s) => ` ${s}.`).join('')}` };
}

function secondLine(input: HeadlineInput, old: OverviewStory[], ended: OverviewStory[]): HeadlinePart[] {
  const { stories, now, lastSeen = null, usual, places, partial } = input;
  const at = lastSeen ?? now;
  const say = (present: string, past: string) => (lastSeen === null ? present : past);
  const midnight = new Date(at).setHours(0, 0, 0, 0);
  const thatDay = (when: number | null) => when !== null && when >= midnight;
  const day = midnight === new Date(now).setHours(0, 0, 0, 0) ? 'today' : `on ${dayText(at)}`;
  const opened = stories.filter((s) => thatDay(s.prOpenedAt)).length;
  const [failed, cancelled] = ['failed', 'cancelled'].map((kind) => ended.filter((s) => s.kind === kind && thatDay(s.since)).length);
  const inUse = places ? `${places.used} of ${places.limit} places ${say('in use', 'were in use')} · ` : '';
  const parts: HeadlinePart[] = [
    { text: `${inUse}${day}${partial ? ' at least' : ''}: ${count(opened, 'pull request')} opened, `, tone: 'plain' },
    { text: `${failed} failed`, tone: failed ? 'bad' : 'plain' },
    { text: `, ${cancelled} cancelled`, tone: 'plain' },
  ];
  const late = stories.filter((s) => isLate(s, at, usual));
  if (late.length) {
    const who = late.length === 1 ? `${late[0].story_id} ${say('takes', 'took')}` : `${late.length} stories ${say('take', 'took')}`;
    parts.push({ text: ' · ', tone: 'plain' }, { text: `${who} longer than usual`, tone: 'late' });
  }
  if (old.length) {
    const oldest = Math.min(...old.map((s) => askedAt(s) ?? at));
    parts.push({ text: ` · oldest question from ${dayText(oldest)}`, tone: 'plain' });
  }
  return parts;
}

/**
 * The headline for the stories as they are at `now`. With `lastSeen` it is the headline of that time, in
 * the past tense throughout. Before the first answer of the harness there is nothing to say: do not call
 * it then, as no stories read as "Nothing is running". Nothing in the input is changed.
 */
export function headlineAt(input: HeadlineInput): Headline {
  const { stories } = input;
  const old = stories.filter((s) => isOldQuestion(s, input.lastSeen ?? input.now));
  const ended = stories.filter(hasEnded);
  return { ...sentence(input, old, ended), second: secondLine(input, old, ended) };
}
