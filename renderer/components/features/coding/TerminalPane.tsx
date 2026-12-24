/**
 * TerminalPane (KC-S2.1.15): what KIT Harness does with one story, line by line, in the box under the graph.
 * The harness sends no output yet, so these are the lines of its journal, and the pane says so. Nobody can
 * type here. Without room for both, the path of the story takes the place of the graph.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { count, durationText, type HeadlineInput } from '../../../../shared/harness-headline';
import type { LogLine } from '../../../../shared/harness-log';
import { STATION_NAMES, type OverviewRun, type OverviewStory } from '../../../../shared/harness-overview';
import { JOURNAL_ONLY, MARKS, journalOf, notStartedText, stateText, waitsForStart, wordOf, type JournalVisit } from '../../../../shared/harness-output';
import { asShown, useTick } from './FlowGraph';
import { hasRoomForBoth } from './flowLayout';
import { Lasted, PathStrip } from './PathStrip';

/** Nearer to the end than this is at the end. */
const AT_END = 24;

interface TerminalPaneProps {
  /** All stories, and those that are in the graph, in its order. */
  stories: OverviewStory[];
  shown: OverviewStory[];
  runs: OverviewRun[];
  /** The time of that state. */
  at: number;
  /** Set while the harness does not answer: no line comes in and nothing counts then. */
  lastSeen: number | null;
  loading: boolean;
  places: HeadlineInput['places'];
  /** The key of the story on screen. The pane sets it at the start and when that entry is gone, else the user does. */
  chosen: string | null;
  onChoose: (key: string) => void;
  /** The graph has room beside the terminal; the pane measures it. */
  room: boolean;
  onRoom: (room: boolean) => void;
  larger: boolean;
  onLarger: (larger: boolean) => void;
}

/** A fault while a story is drawn stays here: the row of stories, the graph and the headline go on. */
class Guard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <p className="ov-fault" role="alert">This story cannot be shown here. Everything else goes on.</p>;
  }
}

export function TerminalPane(props: TerminalPaneProps): React.ReactElement {
  const mark = useRef<HTMLDivElement>(null);
  const { onRoom } = props;
  useLayoutEffect(() => {
    const stage = mark.current!.parentElement!;
    const measure = () => onRoom(hasRoomForBoth(stage.clientHeight));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(stage);
    return () => watch.disconnect();
  }, [onRoom]);
  return (
    <div ref={mark} className="contents">
      <Pane {...props} />
    </div>
  );
}

/** What stands on the button of a story: its station, or why it is at none. */
function whereabouts({ kind, station, visits }: OverviewStory, offline: boolean): string {
  if (kind === 'needs_you') return offline ? 'needed you' : 'needs you';
  if (kind === 'waiting') return offline ? 'waited' : 'waits';
  if (kind === 'work' && station) return STATION_NAMES[station];
  return kind === 'cancelled' ? (visits.length ? 'stopped' : 'not started') : kind === 'unknown' ? 'unknown state' : kind;
}

function Pane({ stories, shown, runs, at, lastSeen, loading, places, chosen, onChoose, room, larger, onLarger }: TerminalPaneProps): React.ReactElement {
  const active = shown.filter(({ kind }) => kind === 'needs_you' || kind === 'work');
  const story = useMemo(() => {
    const newest = [...stories].filter(({ visits }) => visits.length).sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
    // A blocked story that is submitted again is there with its new run only. The newest run comes first.
    const again = stories.find(({ story_id }) => chosen?.endsWith(`/${story_id}`));
    const found = stories.find(({ key }) => key === chosen) ?? again ?? active[0] ?? newest[0] ?? stories[0];
    return found && asShown(found);
  }, [stories, shown, chosen]);
  // The story of the start stays as well, also when it ends or another one has more to say.
  useEffect(() => {
    if (story && story.key !== chosen) onChoose(story.key);
  });

  const run = story && runs.find((entry) => entry.run.run_id === story.run_id);
  const buttons = story && !active.some(({ key }) => key === story.key) ? [story, ...active] : active;
  return (
    <>
      {(larger || !room) && story && <Guard key={story.key}><PathStrip story={story} lastSeen={lastSeen} /></Guard>}
      <section className="ov-box" aria-label="Terminal" data-testid="terminal">
        <div className="ov-tabs">
          <h2>Terminal</h2>
          <Row label="Stories" at={story?.key}>
            {buttons.map((one) => {
              const twice = buttons.some((other) => other !== one && other.story_id === one.story_id) && one.startedAt;
              return (
                <button key={one.key} type="button" aria-pressed={one.key === story!.key} title={one.title} onClick={() => onChoose(one.key)}>
                  <b>{one.story_id}</b> {twice ? `from ${clock(twice).slice(0, 5)} ` : ''}{whereabouts(one, lastSeen !== null)}
                </button>
              );
            })}
          </Row>
          {room && <button type="button" className="kb-btn-sm" onClick={() => onLarger(!larger)}>{larger ? 'Smaller' : 'Larger'}</button>}
        </div>
        <p role="status" className="sr-only">{story && `The terminal shows ${story.story_id}`}</p>
        {story && run ? (
          <Guard key={story.key}><Output story={story} run={run} at={at} lastSeen={lastSeen} places={places} /></Guard>
        ) : (
          <div className="ov-tty"><p className="ov-line move"><time /><span>{loading ? 'Connecting to KIT Harness…' : 'There is no story to show yet.'}</span></p></div>
        )}
      </section>
    </>
  );
}

/** A row of buttons that scrolls sideways, with the pressed one in view. */
function Row({ label, at, children }: { label: string; at: unknown; children: React.ReactNode }): React.ReactElement {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = row.current!;
    const pressed = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pressed) return;
    const [left, right] = [pressed.offsetLeft - 40, pressed.offsetLeft + pressed.offsetWidth + 40 - el.clientWidth];
    if (el.scrollLeft < right) el.scrollLeft = right;
    if (el.scrollLeft > left) el.scrollLeft = left;
  }, [at]);
  return <div ref={row} role="group" aria-label={label} className="ov-row">{children}</div>;
}

const clock = (time: number) => new Date(time).toTimeString().slice(0, 8);

/** What the user looks at instead of the newest line: an older visit, or the lines there were when the pane was held. */
interface Held {
  by: 'visit' | 'scroll' | 'button';
  visit: number;
  /** The lines of that visit, and those of the story in all, at that time. */
  lines: number;
  all: number;
}

function Output({ story, run, at, lastSeen, places }: {
  story: OverviewStory;
  run: OverviewRun;
  at: number;
  lastSeen: number | null;
  places: HeadlineInput['places'];
}): React.ReactElement {
  const { visits, lines } = journalOf(story, run, at);
  const [held, setHeld] = useState<Held | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const offline = lastSeen !== null;
  const working = story.kind === 'work' && !offline;
  const last = visits.length - 1;
  const index = Math.min(held?.visit ?? last, last);
  const visit: JournalVisit | undefined = visits[index];
  const older = held?.by === 'visit';
  const drawn = !visit ? lines : held && !older ? visit.lines.slice(0, held.lines) : visit.lines;

  // No list of dependencies: while the pane follows, the newest line is in view after everything that is drawn.
  useLayoutEffect(() => {
    if (!held) log.current!.scrollTop = log.current!.scrollHeight;
  });
  useLayoutEffect(() => {
    if (older) log.current!.scrollTop = 0;
  }, [older, index]);

  const hold = (by: 'scroll' | 'button') => setHeld({ by, visit: index, lines: visit!.lines.length, all: lines.length });
  const follow = () => {
    setHeld(null);
    // Its button is gone then, and the focus must not be.
    if (!working) log.current!.focus();
  };
  const scrolled = () => {
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    const end = scrollHeight - scrollTop - clientHeight < AT_END;
    if (!end && !held && visit) hold('scroll');
    else if (end && held?.by === 'scroll') setHeld(null);
  };

  const fresh = held ? lines.length - held.all : 0;
  let said: React.ReactNode;
  if (offline) said = 'Stopped: no line can come in while the harness does not answer.';
  else if (!visit && story.kind === 'cancelled') said = 'This story did not start.';
  else if (waitsForStart(story)) said = `Waits for the start of ${story.story_id}.`;
  else if (visit && older) said = `${visit.name} has ended.`;
  else if (!working) said = <>{stateText(story)}{fresh > 0 && ` ${count(fresh, 'new line')}.`}</>;
  else if (held) said = <><b>Paused</b>{fresh > 0 && `, ${count(fresh, 'new line')}`}. The story goes on.</>;
  else said = <><i className="ov-live" />Follows {story.story_id}.{lines.length > 0 && <> Last line <Ago time={lines[lines.length - 1].at} /> ago</>}</>;

  return (
    <>
      {visits.length > 0 && (
        <Row label={`Stations of ${story.story_id}`} at={`${index} ${visits.length}`}>
          {visits.map((one, i) => {
            const [[sign], word] = [MARKS[one.mark], wordOf(MARKS[one.mark], lastSeen)];
            return (
              <button
                key={i}
                type="button"
                className={one.mark}
                aria-pressed={i === index}
                title={word}
                onClick={() => setHeld(i === last ? null : { by: 'visit', visit: i, lines: 0, all: 0 })}
              >
                {one.mark === 'now' && !offline && <i className="ov-live" />}
                {sign && <i aria-hidden="true">{sign}</i>}
                {one.name}<span className="sr-only">, {word}</span> <Lasted ms={one.to === null ? 0 : one.to - one.from} since={one.to === null ? one.from : null} lastSeen={lastSeen} />
              </button>
            );
          })}
        </Row>
      )}
      <div
        ref={log}
        className="ov-tty selectable"
        role="log"
        aria-live="off"
        aria-label={`Journal of ${story.story_id}${visit ? `, ${visit.name}` : ''}`}
        tabIndex={0}
        onScroll={scrolled}
        data-testid="terminal-log"
      >
        {visit ? <Line tone="note" text={JOURNAL_ONLY} /> : <NotStarted story={story} lastSeen={lastSeen} places={places} />}
        {drawn.map((line) => <Line key={line.event_id} {...line} />)}
        {working && !held && <p className="ov-line" aria-hidden="true"><time /><span className="ov-cursor" /></p>}
      </div>
      <div className="ov-foot">
        {held ? (
          <button type="button" className="kb-btn-sm" onClick={follow}>Go to the newest</button>
        ) : (
          working && visit && <button type="button" className="kb-btn-sm" onClick={() => hold('button')}>Pause</button>
        )}
        <p data-testid="terminal-foot">{said}</p>
        <span>From the journal</span>
      </div>
    </>
  );
}

function Line({ at, tone, text, detail }: { at?: number; tone: LogLine['tone'] | 'note'; text: string; detail?: string }): React.ReactElement {
  return (
    <p className={`ov-line ${tone}`}>
      <time>{at !== undefined && clock(at)}</time>
      <span>{text}{detail && <small>{detail}</small>}</span>
    </p>
  );
}

function NotStarted({ story, lastSeen, places }: { story: OverviewStory; lastSeen: number | null; places: HeadlineInput['places'] }): React.ReactElement {
  const [state, more] = notStartedText(story, Date.now(), lastSeen, places);
  return <><Line tone="note" text={state} />{more && <Line tone="info" text={more} />}</>;
}

function Ago({ time }: { time: number }): React.ReactElement {
  useTick(1000);
  return <>{durationText(Date.now() - time)}</>;
}
