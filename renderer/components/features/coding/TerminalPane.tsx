/**
 * TerminalPane (KC-S2.1.15): what KIT Harness does with one story, line by line, in the box under the graph:
 * the lines of its journal, and between them what its commands print, as far as the harness keeps that
 * (KC-S2.1.17). Nobody can type here, and every line is plain text. Without room for both, the path of the
 * story takes the place of the graph.
 */

import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { count, durationText, type HeadlineInput } from '../../../../shared/harness-headline';
import { STATION_NAMES, type OverviewRun, type OverviewStory } from '../../../../shared/harness-overview';
import {
  checksOf, inOrder, JOURNAL_ONLY, MARKS, journalOf, NONE_HERE, NOT_READ, NOTHING_KEPT, notStartedText, outputIn, stateText, waitsForStart, wordOf,
  type JournalVisit, type OutputCommand, type TerminalLine,
} from '../../../../shared/harness-output';
import { useStoryOutput, type ReadOutput } from '../../../hooks/useStoryOutput';
import { asShown, useTick } from './FlowGraph';
import { hasRoomForBoth } from './flowLayout';
import { Lasted, PathStrip } from './PathStrip';

/** Nearer to the end than this is at the end. */
export const AT_END = 24;
/** The most lines on the page, how many come when the user gets near to one end of them, and what is near. */
const MOST = 2000;
const MORE = 500;
const NEAR = 200;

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
  onChoose: (key: string, byUser?: boolean) => void;
  /** The graph has room beside the terminal; the pane measures it. */
  room: boolean;
  onRoom: (room: boolean) => void;
  larger: boolean;
  onLarger: (larger: boolean) => void;
  /** The list is in front of it: it asks for nothing and is not drawn anew then, and has its story and its place when it comes back. */
  hidden: boolean;
  /** The tabs of the box; null while it is hidden. */
  tabs: React.ReactNode;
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
    <div ref={mark} className={props.hidden ? undefined : 'contents'} hidden={props.hidden}>
      <KeptPane {...props} />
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

function Pane({ stories, shown, runs, at, lastSeen, loading, places, chosen, onChoose, room, larger, onLarger, hidden, tabs }: TerminalPaneProps): React.ReactElement {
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

  const old = useRef(new Set<string>());
  const run = story && runs.find((entry) => entry.run.run_id === story.run_id);
  const buttons = story && !active.some(({ key }) => key === story.key) ? [story, ...active] : active;
  return (
    <>
      {(larger || !room) && story && <Guard key={story.key}><PathStrip story={story} lastSeen={lastSeen} /></Guard>}
      <section className="ov-box" aria-label="Terminal" data-testid="terminal">
        <div className="ov-tabs">
          {tabs}
          <Row label="Stories" at={story?.key}>
            {buttons.map((one) => {
              const twice = buttons.some((other) => other !== one && other.story_id === one.story_id) && one.startedAt;
              return (
                <button key={one.key} type="button" aria-pressed={one.key === story!.key} title={one.title} onClick={() => onChoose(one.key, true)}>
                  <b>{one.story_id}</b> {twice ? `from ${clock(twice).slice(0, 5)} ` : ''}{whereabouts(one, lastSeen !== null)}
                </button>
              );
            })}
          </Row>
          {room && <button type="button" className="kb-btn-sm" onClick={() => onLarger(!larger)}>{larger ? 'Smaller' : 'Larger'}</button>}
        </div>
        <p role="status" className="sr-only">{story && `The terminal shows ${story.story_id}`}</p>
        {story && run ? (
          <Guard key={story.key}><Output story={story} run={run} at={at} lastSeen={lastSeen} places={places} old={old.current} hidden={hidden} /></Guard>
        ) : (
          <div className="ov-tty"><p className="ov-line move"><time /><span>{loading ? 'Connecting to KIT Harness…' : 'There is no story to show yet.'}</span></p></div>
        )}
      </section>
    </>
  );
}

/** Drawn once more when it is hidden, so that it stops asking, and then not before it is back. */
const KeptPane = memo(Pane, (was, is) => was.hidden && is.hidden);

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
  /** The lines of that visit in the journal, those of the story in all, and the place in the output, at that time. */
  lines: number;
  all: number;
  next: number;
}

const OLD_NOTES: Record<ReadOutput['state'], string> = { unread: NOT_READ, old: JOURNAL_ONLY, none: NOTHING_KEPT, some: NONE_HERE };

function Output({ story, run, at, lastSeen, places, old, hidden }: {
  story: OverviewStory;
  run: OverviewRun;
  at: number;
  lastSeen: number | null;
  places: HeadlineInput['places'];
  old: Set<string>;
  hidden: boolean;
}): React.ReactElement {
  const { visits, lines } = useMemo(() => journalOf(story, run, at), [story, run, at]);
  const [held, setHeld] = useState<Held | null>(null);
  /** So many lines of the visit come after those on the page. All that can: the page begins at the first line. */
  const [below, setBelow] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  const offline = lastSeen !== null;
  const working = story.kind === 'work' && !offline;
  const last = visits.length - 1;
  const index = Math.min(held?.visit ?? last, last);
  const visit: JournalVisit | undefined = visits[index];
  const older = held?.by === 'visit';
  const { state, output, older: unread, readOlder } = useStoryOutput(story.run_id, story.story_id, story.kind === 'work', offline || hidden, old);
  const mine = useMemo(() => outputIn(output, visits, index), [output, visits, index]);
  const [all, printed] = useMemo(() => {
    if (!visit) return [inOrder(lines, []), 0];
    const [said, kept] = held && !older
      ? [visit.lines.slice(0, held.lines), mine.lines.filter(({ place }) => place < held.next)]
      : [visit.lines, mine.lines];
    return [inOrder(said, kept), kept.length];
  }, [lines, visit, mine, held, older]);
  const under = Math.min(below, Math.max(0, all.length - MOST));
  const first = Math.max(0, all.length - under - MOST);
  const drawn = all.slice(first, all.length - under);
  /** What the harness has before the first line that is read can belong to this visit. */
  const missing = unread && visit !== undefined && !(output.lines[0]?.at <= visit.from);

  /** At one end of the lines on the page: go on with those behind it. */
  const reach = () => {
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    if (!clientHeight) return; // not on screen, so no end is near
    if (scrollTop < NEAR && first > 0) setBelow(under + MORE);
    else if (scrollTop < NEAR && missing) readOlder();
    else if (scrollHeight - scrollTop - clientHeight < NEAR && under > 0) setBelow(Math.max(0, under - MORE));
  };
  useLayoutEffect(() => {
    if (older) log.current!.scrollTop = 0;
  }, [older, index]);
  /** A line in the middle, and where it stood: it stays there when lines come or go above it. */
  const middle = useRef<{ line: HTMLElement; index: number; top: number; width: number } | null>(null);
  const top = (line: HTMLElement) => line.offsetTop - log.current!.offsetTop;
  const mark = () => {
    const el = log.current!;
    const index = el.childElementCount >> 1;
    const line = el.childNodes[index] as HTMLElement | undefined;
    middle.current = line ? { line, index, top: top(line), width: el.clientWidth } : null;
  };
  // No list of dependencies: while the pane follows, the newest line is in view after everything that is drawn.
  useLayoutEffect(() => {
    const el = log.current!;
    const stood = middle.current;
    if (!held) el.scrollTop = el.scrollHeight;
    else if (stood && el.contains(stood.line) && !(below === Infinity && el.scrollTop === 0)) {
      // At another width all lines wrap anew, so it stands elsewhere although none came or went above it.
      const wrapped = stood.width !== el.clientWidth && el.childNodes[stood.index] === stood.line;
      if (!wrapped) el.scrollTop += top(stood.line) - stood.top;
    }
    mark();
    // When the lines do not fill the pane nobody can scroll up for older ones, so they come by themselves.
    if (held) reach();
    else if (missing && el.clientHeight && el.scrollHeight <= el.clientHeight) readOlder();
  });

  const hold = (by: 'scroll' | 'button') => setHeld({ by, visit: index, lines: visit!.lines.length, all: lines.length, next: output.next });
  const follow = () => {
    setHeld(null);
    setBelow(0);
    // Its button is gone then, and the focus must not be.
    if (!working) log.current!.focus();
  };
  const scrolled = () => {
    mark(); // the width can be another one since the last draw
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    const end = scrollHeight - scrollTop - clientHeight < AT_END;
    if (!end && !held && visit) hold('scroll');
    else if (end && held?.by === 'scroll' && under === 0) setHeld(null);
    else if (held) {
      // The page goes on beginning at the first line only as long as the user is there.
      if (scrollTop > 0) setBelow(under);
      reach();
    }
  };

  const fresh = held ? lines.length - held.all + output.next - held.next : 0;
  const newest = Math.max(lines[lines.length - 1]?.at ?? 0, output.lines[output.lines.length - 1]?.at ?? 0);
  let note: string | null = printed ? null : OLD_NOTES[state];
  if (missing && first === 0 && offline) note = 'There are older lines. They cannot be read while the harness does not answer.';
  else if (missing && older && first === 0) note = 'Reads the older lines…';
  else if (missing || first > 0) note = 'There are older lines. Scroll up to read them.';
  let said: React.ReactNode;
  if (offline) said = 'Stopped: no line can come in while the harness does not answer.';
  else if (!visit && story.kind === 'cancelled') said = 'This story did not start.';
  else if (waitsForStart(story)) said = `Waits for the start of ${story.story_id}.`;
  else if (visit && older) said = `${visit.name} has ended.`;
  else if (!working) said = <>{stateText(story)}{fresh > 0 && ` ${count(fresh, 'new line')}.`}</>;
  else if (held) said = <><b>Paused</b>{fresh > 0 && `, ${count(fresh, 'new line')}`}. The story goes on.</>;
  else said = <><i className="ov-live" />Follows {story.story_id}.{newest > 0 && <> Last line <Ago time={newest} /> ago</>}</>;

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
                onClick={() => {
                  setHeld(i === last ? null : { by: 'visit', visit: i, lines: 0, all: 0, next: 0 });
                  setBelow(i === last ? 0 : Infinity);
                }}
              >
                {one.mark === 'now' && !offline && <i className="ov-live" />}
                {sign && <i aria-hidden="true">{sign}</i>}
                {one.name}<span className="sr-only">, {word}</span> <Lasted ms={one.to === null ? 0 : one.to - one.from} since={one.to === null ? one.from : null} lastSeen={lastSeen} />
              </button>
            );
          })}
        </Row>
      )}
      <div className="ov-output">
        <div
          ref={log}
          className="ov-tty selectable"
          role="log"
          aria-live="off"
          aria-label={`${printed ? 'Output' : 'Journal'} of ${story.story_id}${visit ? `, ${visit.name}` : ''}`}
          tabIndex={0}
          onScroll={scrolled}
          data-testid="terminal-log"
        >
          {!visit ? <NotStarted story={story} lastSeen={lastSeen} places={places} /> : note && <Line tone="note" text={note} />}
          {drawn.map(({ key, ...line }) => <Line key={key} {...line} />)}
          {working && !held && <p className="ov-line" aria-hidden="true"><time /><span className="ov-cursor" /></p>}
        </div>
        <Checks commands={mine.commands} going={story.kind === 'work' && index === last} lastSeen={lastSeen} />
      </div>
      <div className="ov-foot">
        {held ? (
          <button type="button" className="kb-btn-sm" onClick={follow}>Go to the newest</button>
        ) : (
          working && visit && <button type="button" className="kb-btn-sm" onClick={() => hold('button')}>Pause</button>
        )}
        <p data-testid="terminal-foot">{said}</p>
        <span>{printed ? 'Output and journal' : 'From the journal'}</span>
      </div>
    </>
  );
}

type LineProps = Pick<TerminalLine, 'text' | 'lead' | 'detail'> & { at?: number; tone: TerminalLine['tone'] | 'note' };
/** With thousands of lines only the new ones are drawn. */
const Line = memo(function Line({ at, tone, lead, text, detail }: LineProps): React.ReactElement {
  return (
    <p className={`ov-line ${tone}`}>
      <time>{at !== undefined && clock(at)}</time>
      <span>{lead && <b className={`ov-lead ${tone}`}>{lead} </b>}{text}{detail && <small>{detail}</small>}</span>
    </p>
  );
});

/** The checks of QA that ran and the one that runs, for each parallel attempt of its own. */
function Checks({ commands, going, lastSeen }: { commands: OutputCommand[]; going: boolean; lastSeen: number | null }): React.ReactElement | null {
  const groups = useMemo(() => checksOf(commands), [commands]);
  const box = useRef<HTMLElement>(null);
  const newest = groups.map((checks) => checks[checks.length - 1].n).join();
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest]);
  if (!groups.length) return null;
  return (
    <section ref={box} className="ov-checks" aria-label="Checks" tabIndex={0} data-testid="terminal-checks">
      {groups.map((checks) => {
        const [first, last] = [checks[0], checks[checks.length - 1]];
        return (
          <React.Fragment key={first.attempt ?? 0}>
            <h3>{first.attempt === undefined ? 'Checks' : `Attempt ${first.attempt}`}: {last.n! - (last.end ? 0 : 1)} of {last.of}</h3>
            <ul>
              {first.n! > 1 && <li><i aria-hidden="true">·</i><b>{first.n === 2 ? '1' : `1 to ${first.n! - 1}`}</b><span>ended</span></li>}
              {checks.map((check) => <Check key={check.n} check={check} runs={going} lastSeen={lastSeen} />)}
            </ul>
          </React.Fragment>
        );
      })}
    </section>
  );
}

function Check({ check: { ac, n, text, at, end }, runs, lastSeen }: { check: OutputCommand; runs: boolean; lastSeen: number | null }): React.ReactElement {
  let [sign, tone, said]: [string, string, React.ReactNode] = ['–', '', 'no end is known'];
  if (end) {
    const code = end.exit === null ? 'no exit code, ' : `exit code ${end.exit}, `;
    [sign, tone] = end.exit === 0 ? ['✓', 'tick'] : ['✗', 'cross'];
    said = <>{end.exit === 0 ? <span className="sr-only">{code}</span> : code}{durationText(end.seconds * 1000)}</>;
  } else if (runs) {
    said = <><span className="sr-only">{lastSeen === null ? 'runs, ' : 'ran when last seen, '}</span><Lasted since={at} lastSeen={lastSeen} /></>;
    sign = '';
  }
  return (
    <li className={tone} title={text}>
      {sign || lastSeen !== null ? <i aria-hidden="true">{sign}</i> : <i className="ov-live" />}
      <b>{ac ?? n}</b>
      <span>{said}</span>
    </li>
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
