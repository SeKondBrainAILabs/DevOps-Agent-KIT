/**
 * What the Kemory drawer says (KC-S2.1.24): what was looked up and what of it was used, the notes that the roles write
 * for each other, the summaries of the runs, and what went wrong. The texts of a payload are cleaned here
 * (harness-clean), and a broken payload gives a row too.
 */

import { fieldsOf, storiesIn, storyText, type BusEvent } from './harness-bus';
import { cleanText } from './harness-clean';
import { count, dayText } from './harness-headline';
import { roleName } from './harness-log';

/** One row of the drawer: an event, or a plain approval that came several times. */
export interface KemoryRow {
  /** That of its first event. */
  key: string;
  /** The time of its last event. */
  at: number;
  kind: 'lookup' | 'note' | 'summary' | 'failure';
  event: BusEvent;
  times: number;
  /** For a lookup: the ids that the Refiner named after it. */
  used: Set<unknown>;
  /** For a summary: the stories of its run. */
  stories: string[];
}

const KINDS: readonly [types: RegExp, kind: KemoryRow['kind']][] = [
  [/\.kemory_recalled$/, 'lookup'],
  [/\.blackboard_note$/, 'note'],
  [/\.kemory_written$/, 'summary'],
  [/\.kemory_(\w+_failed|tag_dropped)$|\.memory_citation_unknown$/, 'failure'],
];

/** The filters over the list: the word on the button, the kind that it shows, and the word for one of its rows. */
export const KEMORY_FILTERS: readonly [name: string, kind: KemoryRow['kind'] | null, one: string][] = [
  ['All', null, 'lookup, note, summary or failure'],
  ['Looked up', 'lookup', 'lookup'],
  ['Notes', 'note', 'note'],
  ['Summaries', 'summary', 'summary'],
  ['Failures', 'failure', 'failure'],
];

/** The two texts of the harness that say only that all is well. */
const PLAIN = /^(Review approved the change|Functional QA round \d+ passed)\.$/;

const payloadOf = ({ frame }: BusEvent) => fieldsOf(fieldsOf(frame.data).payload);
/** The ids that an event names, each once. */
const idsOf = (event: BusEvent): unknown[] => {
  const { ids } = payloadOf(event);
  return Array.isArray(ids) ? [...new Set(ids)] : [];
};

/**
 * The rows for these events since `since`, in the order of time. A memory is used when the Refiner names it in the same
 * story and run after the lookup and before the next one there: the harness holds its answer against the last lookup.
 */
export function kemoryRows(events: BusEvent[], since: number): KemoryRow[] {
  const rows: KemoryRow[] = [];
  /** Of each story in each run the last row, and the last lookup. */
  const [last, looked] = [new Map<string, KemoryRow>(), new Map<string, KemoryRow>()];
  for (const event of events) {
    const { key, at, type, run_id, story } = event;
    if (at < since) continue;
    const own = `${run_id} ${typeof story === 'string' ? story : ''}`;
    if (type.endsWith('.memory_cited')) idsOf(event).forEach((id) => looked.get(own)?.used.add(id));
    const kind = KINDS.find(([types]) => types.test(type))?.[1];
    if (!kind) continue;
    const { text } = payloadOf(event);
    const before = last.get(own);
    if (kind === 'note' && before?.kind === 'note' && typeof text === 'string' && PLAIN.test(text) && payloadOf(before.event).text === text) {
      Object.assign(before, { at, times: before.times + 1 });
      continue;
    }
    const stories = kind === 'summary' ? storiesIn(events.filter((other) => other.run_id === run_id)) : [];
    const row: KemoryRow = { key, at, kind, event, times: 1, used: new Set(), stories };
    rows.push(row);
    last.set(own, row);
    if (kind === 'lookup') looked.set(own, row);
  }
  return rows.sort((a, b) => a.at - b.at);
}

const isWrongId = ({ event }: KemoryRow) => event.type.endsWith('.memory_citation_unknown');

/** The numbers of these rows. Each lookup counts all that it found, also what another one found too, and each note counts. */
export function kemoryNumbers(rows: KemoryRow[]): string {
  const sum = (kind: KemoryRow['kind'], of: (row: KemoryRow) => number) => rows.reduce((all, row) => (row.kind === kind ? all + of(row) : all), 0);
  const wrong = sum('failure', (row) => (isWrongId(row) ? idsOf(row.event).length || 1 : 0));
  return [
    count(sum('lookup', () => 1), 'lookup'),
    `${count(sum('lookup', ({ event }) => idsOf(event).length), 'memory', 'memories')} found`,
    `${sum('lookup', ({ event, used }) => idsOf(event).filter((id) => used.has(id)).length)} used`,
    count(sum('note', ({ times }) => times), 'note'),
    count(sum('failure', (row) => (isWrongId(row) ? 0 : 1)), 'failure'),
    ...(wrong ? [count(wrong, 'wrong memory id')] : []),
  ].join(', ');
}

// -- a row ----------------------------------------------------------------------------------------

/** A memory that a lookup found. */
export interface KemoryFound {
  /** As the harness has it. */
  id: unknown;
  /** The title, or the id when none is known. */
  name: string;
  /** The date and the relevance, as far as they are known. */
  about: string;
  /** Nothing but its id is known. */
  bare: boolean;
}

export interface KemoryCard {
  name: string;
  /** Whom it was for, or who wrote or named it. */
  who: string;
  /** The question, the note, the stories or the reason. It can be long. */
  text: string;
  /** Null when a lookup does not say it. */
  found: KemoryFound[] | null;
}

/** So much of a text is read here. */
const LONGEST = 8 * 1024;
const textOf = (value: unknown) => (typeof value === 'string' ? cleanText(value, LONGEST).trim() : '');
const wordsOf = (value: unknown) => textOf(value).replace(/[-_]/g, ' ');
/** The first part of an id is enough to tell two memories apart, but not a wrong id from the right one. */
const idText = (id: unknown) => textOf(id).replace(/^([\da-f]{8})(-[\da-f]{4}){3}-[\da-f]{12}$/i, '$1') || 'without an id';

/** What a lookup found. A harness from before KC-S1.3.215 records only the ids. */
function foundIn(event: BusEvent): KemoryFound[] | null {
  const { ids, memories } = payloadOf(event);
  if (!Array.isArray(ids)) return null;
  const known = new Map((Array.isArray(memories) ? memories : []).map((one) => [fieldsOf(one).id, fieldsOf(one)]));
  return idsOf(event).map((id) => {
    const { title, date, score } = known.get(id) ?? {};
    const day = typeof date === 'string' && /^\d{4}-\d\d-\d\d/.test(date) ? Date.parse(date) : NaN;
    const about = [
      !Number.isNaN(day) && dayText(day),
      typeof score === 'number' && score >= 0 && score <= 1 && `relevance ${score.toFixed(2)}`,
    ].filter(Boolean).join(', ');
    return { id, name: textOf(title) || idText(id), about, bare: !textOf(title) && !about };
  });
}

/** The kinds of a note in words. */
const NOTES = new Map<unknown, string>([
  ['handoff', 'handover'], ['decision', 'decision'], ['interface-change', 'what it will touch'], ['blocker', 'blocked'], ['finding', 'finding'],
]);
const FAILURES = new Map([
  ['kemory_recall_failed', 'A lookup failed'],
  ['kemory_blackboard_failed read', 'Reading the notes failed'],
  ['kemory_blackboard_failed write', 'Saving a note failed'],
  ['kemory_write_failed', 'Saving a run summary failed'],
  ['kemory_share_failed', 'Sharing a run summary failed'],
  ['kemory_tag_dropped', 'Kemory refused the tag of a note'],
]);

/** What stands on a row. */
export function kemoryCard({ kind, event, stories }: KemoryRow): KemoryCard {
  const { query, kind: what, role, text, error, op } = payloadOf(event);
  if (kind === 'lookup') {
    // The question is the repository, be it a name or a path, the id of the story and its title, which can begin with the id.
    const id = `${storyText(event.story)} `;
    let asked = textOf(query);
    asked = asked.slice(asked.indexOf(` ${id}`) + 1);
    while (asked.startsWith(id)) asked = asked.slice(id.length);
    return { name: 'Looked up', who: 'Refiner and Planner', text: asked && `\u201c${asked}\u201d`, found: foundIn(event) };
  }
  if (kind === 'summary') return { name: 'Run summary saved', who: '', text: stories.map(storyText).join(', '), found: [] };
  if (kind === 'note') {
    return { name: `Note, ${NOTES.get(what) || wordsOf(what) || 'of no kind'}`, who: textOf(role) ? textOf(roleName(role)) : 'a role without a name', text: textOf(text) || 'It has no text.', found: [] };
  }
  const type = event.type.slice(event.type.lastIndexOf('.') + 1);
  if (type === 'memory_citation_unknown') {
    return { name: 'Wrong memory id', who: 'Refiner', text: `The lookup had not found what was named: ${idsOf(event).map((id) => textOf(id) || 'without an id').join(', ') || 'without an id'}.`, found: [] };
  }
  return { name: FAILURES.get(type) ?? FAILURES.get(`${type} ${textOf(op)}`) ?? wordsOf(type), who: '', text: textOf(error) || 'No reason is recorded.', found: [] };
}
