/**
 * FeatureBusDrawer (KC-S2.1.22): every event of today from the journals of the harness, the newest first, over the
 * column beside the graph. It says who is really connected and whether Kora HAI is asked now. It is there only while it is open.
 */

import React, { forwardRef, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { busCard, busLines, haiCalls, haiText, type BusEvent, type HaiCalls } from '../../../../shared/harness-bus';
import { cleanText } from '../../../../shared/harness-clean';
import { count, dayText } from '../../../../shared/harness-headline';
import { midnightOf } from '../../../../shared/harness-today';
import { useBusEvents } from '../../../hooks/useBusEvents';
import type { HarnessLive } from '../../../hooks/useHarnessLive';
import { useTick } from './FlowGraph';
import { clock } from './OverviewList';
import { AT_END } from './TerminalPane';

/** So many cards are drawn, and so many values stand on one until the user asks for all. */
const MOST = 70;
const VALUES = 5;

function Card({ event }: { event: BusEvent }): React.ReactElement {
  const [all, setAll] = useState(false);
  // An event never changes.
  const { type, from, to, story, failed, values } = useMemo(() => busCard(event), [event.frame]);
  const run = cleanText(event.run_id);
  const more = values.length - VALUES;
  return (
    <li className={failed ? 'bad' : ''}>
      <p>
        <b>{type}</b>
        {failed && <em>failed</em>}
        <time title={dayText(event.at)}>{new Date(event.at).toTimeString().slice(0, 8)}</time>
      </p>
      <p className="ov-way">
        <span>{from}</span>
        {to && <>{' '}<i aria-hidden="true">→</i><span className="sr-only">to</span> <span>{to}</span></>}
        <small title={`Run ${run}`}>{story ?? `whole run …${run.slice(-6)}`}</small>
      </p>
      {values.length > 0 && (
        <dl>
          {(all ? values : values.slice(0, VALUES)).map(([name, value], i) => <div key={i}><dt>{name}</dt> <dd>{value}</dd></div>)}
        </dl>
      )}
      {more > 0 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'less' : `${more} more`}</button>}
    </li>
  );
}

/** The cards. At the top the newest are in view; once the user scrolls down nothing moves until he is back. */
function Cards({ events, empty }: { events: BusEvent[]; empty: string }): React.ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<BusEvent[] | null>(null);
  const shown = held ?? events;
  const seen = useMemo(() => new Set(held?.map(({ key }) => key)), [held]);
  /** Older events that come later, as those of a run that is read only now, are not new. */
  const fresh = held ? events.filter(({ key, at }) => !seen.has(key) && at >= (held[0]?.at ?? 0)).length : 0;
  useLayoutEffect(() => {
    if (!held) box.current!.scrollTop = 0;
  }, [held]);
  const older = shown.length - MOST;
  return (
    <>
      {held && (
        <button
          type="button"
          className="kb-btn-sm"
          onClick={() => {
            setHeld(null);
            // The button is gone then, and the focus must not be.
            box.current!.focus();
          }}
        >
          Go to the newest{fresh > 0 && `, ${fresh} new`}
        </button>
      )}
      <div
        ref={box}
        className="ov-events selectable"
        role="group"
        aria-label="Events, the newest first"
        tabIndex={0}
        onScroll={() => {
          const down = box.current!.scrollTop >= AT_END;
          if (down !== Boolean(held)) setHeld(down ? events : null);
        }}
        data-testid="bus-events"
      >
        <ul>
          {shown.slice(0, MOST).map((event) => <Card key={event.key} event={event} />)}
        </ul>
        {older > 0 && <p className="ov-note">{count(older, 'older event')} not shown</p>}
        {shown.length === 0 && <p className="ov-note">{empty}</p>}
      </div>
    </>
  );
}

/** It counts by itself, so no card is drawn again for it. */
function AboutHai({ calls, lastSeen, since, behind }: { calls: HaiCalls; lastSeen: number | null; since: number | null; behind: ReadonlySet<string> }): React.ReactElement {
  useTick(1000, lastSeen !== null);
  /** While the harness is away: a time of another day than the state on screen has its day. */
  const when = (time: number) => (lastSeen !== null && midnightOf(time) !== midnightOf(lastSeen) ? `${clock(time)} on ${dayText(time)}` : clock(time));
  const [main, rest] = haiText(calls, lastSeen === null ? Date.now() : null, when, since, behind);
  return <p className="ov-hai" data-testid="bus-hai">{main && <b>{main}</b>} {rest}</p>;
}

interface FeatureBusDrawerProps {
  live: HarnessLive;
  /** The time of the state on screen. */
  at: number;
  onClose: () => void;
}

export const FeatureBusDrawer = forwardRef<HTMLElement, FeatureBusDrawerProps>(function FeatureBusDrawer({ live, at, onClose }, ref) {
  const { events, reading, failed: lost, behind, partial } = useBusEvents(live, at);
  const offline = live.status === 'offline';
  // While the harness is away nothing else draws this again, and at midnight today becomes a date.
  useTick(5_000, !offline);
  const midnight = midnightOf(at);
  const today = useMemo(() => events.filter((event) => event.at >= midnight).reverse(), [events, midnight]);
  const calls = useMemo(() => haiCalls(events), [events]);

  const waits = live.status === 'loading' || reading > 0;
  const day = midnight === midnightOf(Date.now()) ? 'today' : `on ${dayText(at)}`;
  let title = 'Reading the events of today…';
  if (offline || !waits) {
    title = `${waits || lost || partial ? 'At least ' : ''}${count(today.length, 'event')} ${day}`;
    if (offline) title += ` until ${clock(at)}`;
    if (partial) title += ', in the runs of the last 7 days';
    if (lost) title += `. ${count(lost, 'run')} cannot be read in full.`;
    else if (waits) title += '. Not every run was read.';
  }
  const isWhole = !waits && !lost && !partial;
  return (
    <section ref={ref} className="ov-box ov-bus" aria-label="FeatureBus" tabIndex={-1} data-testid="feature-bus">
      <div className="ov-tabs">
        <h2>FeatureBus</h2>
        <button type="button" className="kb-btn-sm" onClick={onClose}>Close</button>
      </div>
      <p className="ov-count" data-testid="bus-count">{title}</p>
      <dl className="ov-ends">
        {busLines(live.status).map(([who, how, answers]) => <div key={who} className={answers ? 'ok' : ''}><dt>{who}</dt> <dd>{how}</dd></div>)}
      </dl>
      <AboutHai calls={calls} lastSeen={offline ? live.lastSeen : null} since={isWhole ? midnight : null} behind={behind} />
      <Cards events={today} empty={waits ? 'Not read yet.' : 'No event here.'} />
    </section>
  );
});
