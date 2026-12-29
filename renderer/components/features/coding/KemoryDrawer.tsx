/**
 * KemoryDrawer (KC-S2.1.24): what the harness looked up in Kemory today and what of it was used, the notes that the roles
 * wrote for each other, the summaries of the runs, and what went wrong. It has the place, the reading, the list and the
 * rules of the FeatureBus drawer, and it is there only while it is open.
 */

import React, { forwardRef, useMemo, useState } from 'react';
import { storyText } from '../../../../shared/harness-bus';
import { cleanText, TEXT_CHARS } from '../../../../shared/harness-clean';
import { count, dayText } from '../../../../shared/harness-headline';
import { KEMORY_FILTERS, kemoryCard, kemoryNumbers, kemoryRows, type KemoryRow } from '../../../../shared/harness-kemory';
import { midnightOf } from '../../../../shared/harness-today';
import { useBusEvents } from '../../../hooks/useBusEvents';
import { Cards, Drawer, Filters, Whose, type DrawerProps } from './FeatureBusDrawer';

/** So many memories stand on a row until the user asks for all. */
const MEMORIES = 5;

/** `behind`: later events of its run can be missing, so what no one named here can be used. */
function Row({ row, behind }: { row: KemoryRow; behind: boolean }): React.ReactElement {
  const { kind, event, at, times, used } = row;
  const [all, setAll] = useState(false);
  const { name, who, text, found: known } = kemoryCard(row);
  const found = known ?? [];
  const named = found.filter(({ id }) => used.has(id)).length;
  const bare = found.filter((one) => one.bare).length;
  const more = found.length - MEMORIES;
  const long = text.length > TEXT_CHARS;
  return (
    <li className={`ov-kemory${kind === 'failure' ? ' bad' : ''}`}>
      <p>
        <b>{name}</b>
        {kind === 'lookup' && <span>{known ? `${found.length} found${behind ? '' : `, ${named} used`}` : 'What it found is not recorded'}</span>}
        {times > 1 && <span>{times} times</span>}
        <time title={dayText(at)}>{new Date(at).toTimeString().slice(0, 8)}</time>
      </p>
      <p className="ov-way">
        {who && <span>{who}</span>}
        <Whose run={cleanText(event.run_id)} story={event.story === null ? null : storyText(event.story)} />
      </p>
      {text && <div className="ov-answer">{long && !all ? `${text.slice(0, TEXT_CHARS - 1)}…` : text}</div>}
      {found.length > 0 && (
        <table>
          <thead>
            <tr>{['Memory', 'Used'].map((head) => <th key={head} scope="col"><span className="sr-only">{head}</span></th>)}</tr>
          </thead>
          <tbody>
            {found.slice(0, all ? Infinity : MEMORIES).map((one, i) => (
              <tr key={i}>
                <td>{one.name}{one.about && <><br /><small>{one.about}</small></>}</td>
                {used.has(one.id) ? <td className="used">used</td> : <td>{behind ? 'not known' : 'not used'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {bare > 0 && <div className="ov-answer">{bare < found.length ? `Of ${count(bare, 'memory', 'memories')} only the id is` : 'Only the ids are'} recorded, without title, date and relevance.</div>}
      {(more > 0 || long) && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'less' : more > 0 ? `${more} more` : 'all of it'}</button>}
    </li>
  );
}

export const KemoryDrawer = forwardRef<HTMLElement, DrawerProps>(function KemoryDrawer({ live, at, onClose }, ref) {
  const [[name, kind, one], setFilter] = useState(KEMORY_FILTERS[0]);
  const { events, today, behind } = useBusEvents(live, at, false);
  const midnight = midnightOf(at);
  const rows = useMemo(() => kemoryRows(events, midnight), [events, midnight]);
  /** Also while the list is held still a row says what is known by now. */
  const latest = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
  const shown = useMemo(() => rows.filter((row) => !kind || row.kind === kind).reverse(), [rows, kind]);
  const waits = live.status === 'loading' || today.reading > 0;
  return (
    <Drawer ref={ref} live={live} at={at} onClose={onClose} name="Kemory" numbers={kemoryNumbers(rows)} story={null} reach={today} testid="kemory">
      <p className="ov-hai" data-testid="kemory-about">
        <b>Found is not used:</b> used is what the Refiner named. What a model itself asks Kemory is not recorded.
      </p>
      <div className="ov-pick ov-kemory">
        <Filters names={KEMORY_FILTERS.map(([each]) => each)} chosen={name} label="Which records" onChoose={(i) => setFilter(KEMORY_FILTERS[i])} />
      </div>
      {/* With another filter it begins at the top again. */}
      <Cards
        key={name}
        events={shown}
        empty={waits ? 'Not read yet.' : `No ${one} here.`}
        one="record"
        draw={(row) => <Row key={row.key} row={latest.get(row.key) ?? row} behind={behind.has(row.event.run_id)} />}
      />
    </Drawer>
  );
});
