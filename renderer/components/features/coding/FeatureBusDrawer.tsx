/**
 * FeatureBusDrawer (KC-S2.1.22): every event of today from the journals of the harness, the newest first, over the
 * column beside the graph. It says who is really connected and whether Kora HAI is asked now. It is there only while it is open.
 * Filters choose among the events, and with a story chosen it shows all that is known of that story (KC-S2.1.23). Both
 * choices are gone when it is closed. The parts that the Kemory drawer has too are exported (KC-S2.1.24).
 */

import React, { forwardRef, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BUS_FILTERS, busCard, busLines, eventsOf, haiCalls, haiText, storiesIn, storyText, type BusEvent, type HaiCalls,
} from '../../../../shared/harness-bus';
import { cleanText } from '../../../../shared/harness-clean';
import { count, dayText } from '../../../../shared/harness-headline';
import { midnightOf } from '../../../../shared/harness-today';
import { useBusEvents, type BusReach } from '../../../hooks/useBusEvents';
import type { HarnessLive } from '../../../hooks/useHarnessLive';
import { useTick } from './FlowGraph';
import { clock } from './OverviewList';
import { AT_END } from './TerminalPane';

/** So many cards are drawn, and so many values, or finds of HAI, stand on one until the user asks for all. */
const MOST = 70;
const VALUES = 5;

/** The story of an event, null for the whole run. */
export function Whose({ run, story }: { run: string; story: string | null }): React.ReactElement {
  return <small title={`Run ${run}`}>{story ?? `whole run …${run.slice(-6)}`}</small>;
}

/** `dated`: the day stands beside the time. */
function Card({ event, dated }: { event: BusEvent; dated: boolean }): React.ReactElement {
  const [all, setAll] = useState(false);
  // An event never changes.
  const { type, from, to, story, failed, values, answer } = useMemo(() => busCard(event), [event.frame]);
  const run = cleanText(event.run_id);
  const most = all ? Infinity : VALUES;
  const more = (answer?.finds ?? values).length - VALUES;
  return (
    <li className={failed ? 'bad' : ''}>
      <p>
        <b>{type}</b>
        {failed && <em>failed</em>}
        <time title={dayText(event.at)}>{dated && `${dayText(event.at)}, `}{new Date(event.at).toTimeString().slice(0, 8)}</time>
      </p>
      <p className="ov-way">
        <span>{from}</span>
        {to && <>{' '}<i aria-hidden="true">→</i><span className="sr-only">to</span> <span>{to}</span></>}
        <Whose run={run} story={story} />
      </p>
      {values.length > 0 && (
        <dl>
          {values.slice(0, most).map(([name, value], i) => <div key={i}><dt>{name}</dt> <dd>{value}</dd></div>)}
        </dl>
      )}
      {answer && <div className="ov-answer">{answer.text}</div>}
      {answer && answer.finds.length > 0 && (
        <table>
          <thead>
            <tr>{['Kind', 'Name', 'Fit'].map((name) => <th key={name} scope="col"><span className="sr-only">{name}</span></th>)}</tr>
          </thead>
          <tbody>
            {answer.finds.slice(0, most).map((find, i) => <tr key={i}>{find.map((value, n) => <td key={n}>{value}</td>)}</tr>)}
          </tbody>
        </table>
      )}
      {more > 0 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'less' : `${more} more`}</button>}
    </li>
  );
}

/**
 * The list of a drawer, the newest first, where `one` is the word for an entry. At the top the newest are in view; once
 * the user scrolls down nothing moves until he is back.
 */
export function Cards<T extends { key: string; at: number }>({ events, empty, one, draw }: {
  events: T[]; empty: string; one: string; draw: (event: T) => React.ReactElement;
}): React.ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<T[] | null>(null);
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
        aria-label={`${one[0].toUpperCase()}${one.slice(1)}s, the newest first`}
        tabIndex={0}
        onScroll={() => {
          const down = box.current!.scrollTop >= AT_END;
          if (down !== Boolean(held)) setHeld(down ? events : null);
        }}
        data-testid="bus-events"
      >
        <ul>{shown.slice(0, MOST).map(draw)}</ul>
        {older > 0 && <p className="ov-note">{count(older, `older ${one}`)} not shown</p>}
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

/** The filters of a drawer, by their names. */
export function Filters({ names, chosen, label, onChoose }: { names: string[]; chosen: string; label: string; onChoose: (at: number) => void }): React.ReactElement {
  return (
    <div role="group" aria-label={label}>
      {names.map((name, i) => (
        <button key={name} type="button" className="ov-tool" aria-pressed={name === chosen} onClick={() => onChoose(i)}>{name}</button>
      ))}
    </div>
  );
}

export interface DrawerProps {
  live: HarnessLive;
  /** The time of the state on screen. */
  at: number;
  onClose: () => void;
}

interface FrameProps extends DrawerProps {
  name: string;
  /** What was counted, of the story or, when that is null, of today, and how much of that is here. */
  numbers: string;
  story: string | null;
  reach: BusReach;
  testid: string;
  children: React.ReactNode;
}

/** What every drawer has: its place, its name, Close, and the line with its numbers, which says how far they are true. */
export const Drawer = forwardRef<HTMLElement, FrameProps>(function Drawer({ live, at, onClose, name, numbers, story, reach, testid, children }, ref) {
  const { reading, failed: lost, partial } = reach;
  const offline = live.status === 'offline';
  // While the harness is away nothing else draws this again, and at midnight today becomes a date.
  useTick(5_000, !offline);
  const waits = live.status === 'loading' || reading > 0;
  const day = midnightOf(at) === midnightOf(Date.now()) ? 'today' : `on ${dayText(at)}`;
  let title = `Reading the events of ${story === null ? 'today' : storyText(story)}…`;
  if (offline || !waits) {
    title = `${waits || lost || partial ? 'At least ' : ''}${numbers} ${story === null ? day : `of ${storyText(story)}`}`;
    if (offline) title += ` until ${clock(at)}${story === null || day === 'today' ? '' : ` ${day}`}`;
    if (partial && story === null) title += ', in the runs of the last 7 days';
    const notes = [
      partial && story !== null && 'Not all runs older than 7 days are read.',
      lost ? `${count(lost, 'run')} cannot be read in full.` : waits && 'Not every run was read.',
    ].filter(Boolean);
    if (notes.length) title += `. ${notes.join(' ')}`;
  }
  return (
    <section ref={ref} className="ov-box ov-bus" aria-label={name} tabIndex={-1} data-testid={testid}>
      <div className="ov-tabs">
        <h2>{name}</h2>
        <button type="button" className="kb-btn-sm" onClick={onClose}>Close</button>
      </div>
      <p className="ov-count" data-testid="bus-count">{title}</p>
      {children}
    </section>
  );
});

export const FeatureBusDrawer = forwardRef<HTMLElement, DrawerProps>(function FeatureBusDrawer({ live, at, onClose }, ref) {
  const [filter, setFilter] = useState(BUS_FILTERS[0]);
  /** The id as the events have it, null for all stories. */
  const [story, setStory] = useState<string | null>(null);
  const { events, today, asked, behind } = useBusEvents(live, at, story !== null);
  const offline = live.status === 'offline';
  const midnight = midnightOf(at);
  const [name, one, types] = filter;
  const shown = useMemo(
    () => (story === null ? events.filter((event) => event.at >= midnight) : eventsOf(events, story)).filter(({ type }) => types.test(type)).reverse(),
    [events, midnight, story, types],
  );
  // What is here stays here until the drawer is closed, so the chosen story is always among them.
  const stories = useMemo(() => storiesIn(events), [events]);
  const calls = useMemo(() => haiCalls(events), [events]);

  const waits = live.status === 'loading' || asked.reading > 0;
  /** The sentence about HAI is about all stories, so the runs of one story say nothing for it. */
  const isWhole = live.status !== 'loading' && !today.reading && !today.failed && !today.partial;
  return (
    <Drawer ref={ref} live={live} at={at} onClose={onClose} name="FeatureBus" numbers={count(shown.length, one)} story={story} reach={asked} testid="feature-bus">
      <dl className="ov-ends">
        {busLines(live.status).map(([who, how, answers]) => <div key={who} className={answers ? 'ok' : ''}><dt>{who}</dt> <dd>{how}</dd></div>)}
      </dl>
      <AboutHai calls={calls} lastSeen={offline ? live.lastSeen : null} since={isWhole ? midnight : null} behind={behind} />
      <div className="ov-pick">
        <Filters names={BUS_FILTERS.map(([each]) => each)} chosen={name} label="Which events" onChoose={(i) => setFilter(BUS_FILTERS[i])} />
        <select
          aria-label="Which story"
          className={story === null ? '' : 'on'}
          value={story === null ? '' : stories.indexOf(story)}
          onChange={({ target }) => setStory(target.value ? stories[Number(target.value)] : null)}
          data-testid="bus-story"
        >
          <option value="">all stories</option>
          {stories.map((id, i) => <option key={id} value={i}>{storyText(id)}</option>)}
        </select>
      </div>
      {/* With another choice it begins at the top again. */}
      <Cards
        key={`${name} ${story ?? ''}`}
        events={shown}
        empty={waits ? 'Not read yet.' : `No ${one} here.`}
        one="event"
        draw={(event) => <Card key={event.key} event={event} dated={story !== null} />}
      />
    </Drawer>
  );
});
