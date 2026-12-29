/**
 * FlowGraph (KC-S2.1.13): the master flow of the Overview. Ten fixed stations, every story as a card at
 * its station, and the lines between the stations. Each place comes from flowLayout and each state from
 * overviewAt; asShown alone adds to it. Only a line into a working station moves.
 */

import React, { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { dayText, durationText, isLate, isOldQuestion, usualAt, type UsualOf, type UsualTime } from '../../../../shared/harness-headline';
import { STATION_NAMES } from '../../../../shared/harness-overview';
import type { OverviewInput, OverviewStory, Station, StoryAsk, StoryKind } from '../../../../shared/harness-overview';
import { FLOW_STATIONS, flowLayout, type FlowStation } from './flowLayout';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The room that a scrollbar takes (globals.css). */
const SCROLLBAR = 6;

/** On a card narrower than this the id and a time fill the line. */
const TIGHT = 90;
/** Who wants to be drawn again, by the time between two turns: all of them share one timer, so that React draws them at once. */
const TICKING = new Map<number, { timer: ReturnType<typeof setInterval>; all: Set<() => void> }>();

/** How long the card of a story that ended stays in the graph. */
const STAYS: Partial<Record<StoryKind, number>> = { done: 6 * MINUTE, cancelled: 6 * MINUTE, failed: 25 * MINUTE };
/** The order of the cards at a station. When not all have room, the last ones are only counted. */
const ORDER: StoryKind[] = ['needs_you', 'work', 'waiting', 'paused', 'unknown', 'failed', 'done', 'cancelled'];
const ASKS: Record<StoryAsk, string> = {
  plan: 'Approve plan', run: 'Approve run', answer: 'Your answer', resume_change: 'Resume',
};
/** The word for an end, and the sign for a narrow card. */
export const ENDS: Partial<Record<StoryKind, [string, string]>> = {
  done: ['done', '✓'], failed: ['failed', '✗'], cancelled: ['stopped', '–'],
};

/** What stands under the name of a station: the job of the harness, or the role whose model works there. */
const JOBS: Partial<Record<Station, string>> = {
  queue: 'for a free place', setup: 'workspace', gate: 'policy or you', qa: 'tests run, no model', pr: 'DevOps Agent',
};
const ROLES: Partial<Record<Station, string>> = {
  refiner: 'refiner', planner: 'planner', tests: 'test-writer', coder: 'coder', review: 'reviewer',
};

interface Line {
  from: Station;
  to: Station;
  /** How far the curve bends away from the straight line. */
  bow: number;
  /** A way back is dotted. */
  loop?: boolean;
  tone?: 'work' | 'back' | 'change' | 'you' | 'held';
}

const LINES: Line[] = [
  { from: 'queue', to: 'setup', bow: 0 },
  { from: 'setup', to: 'refiner', bow: 10 },
  { from: 'refiner', to: 'planner', bow: 0 },
  { from: 'planner', to: 'gate', bow: 12 },
  { from: 'gate', to: 'tests', bow: 12 },
  { from: 'tests', to: 'coder', bow: 0 },
  { from: 'coder', to: 'qa', bow: 13 },
  { from: 'qa', to: 'review', bow: 12 },
  { from: 'review', to: 'pr', bow: 12 },
  { from: 'tests', to: 'qa', bow: 34 },
  { from: 'qa', to: 'coder', bow: 13, loop: true },
  { from: 'review', to: 'coder', bow: -34, loop: true },
  { from: 'coder', to: 'tests', bow: -20, loop: true },
  { from: 'pr', to: 'coder', bow: -16, loop: true },
];

/** Draw the component again every `ms`, and not at all while `still`. */
export function useTick(ms: number, still = false): number {
  const [tick, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (still) return undefined;
    let clock = TICKING.get(ms);
    if (!clock) {
      const all = new Set<() => void>();
      clock = { all, timer: setInterval(() => all.forEach((draw) => draw()), ms) };
      TICKING.set(ms, clock);
    }
    const { all, timer } = clock;
    all.add(again);
    return () => {
      all.delete(again);
      if (all.size) return;
      clearInterval(timer);
      TICKING.delete(ms);
    };
  }, [ms, still]);
  return tick;
}

/** A change to the open pull request that did not come through is no success: it is shown where it stopped. */
export function asShown(story: OverviewStory): OverviewStory {
  const { kind, change, visits } = story;
  if (kind !== 'done' || !change || change.state === 'revised') return story;
  const last = visits[visits.length - 1];
  const stop = last?.round.change === change.number ? last : null;
  return {
    ...story,
    // The harness calls it failed also when the user stopped it: then the station has a dash.
    kind: change.state === 'failed' && stop?.mark !== 'dash' ? 'failed' : 'cancelled',
    station: stop?.station ?? 'pr',
    round: stop?.round ?? story.round,
  };
}

/** What needs the user comes first, and of each kind the one that is there longest. */
export const byUrgency = (at: number) => (a: OverviewStory, b: OverviewStory) =>
  ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.since ?? at) - (b.since ?? at);

/** The stories that have a card, in the order of their cards. An old question has none. */
export function onGraph(stories: OverviewStory[], at: number): OverviewStory[] {
  const stays = ({ kind, since }: OverviewStory) => {
    const most = STAYS[kind];
    return most === undefined || (since !== null && at - since < most);
  };
  return stories
    .map(asShown)
    .filter((s) => s.station !== null && !isOldQuestion(s, at) && stays(s))
    .sort(byUrgency(at));
}

/** The lines that a story has taken so far. The ways back are not among them: they say what did not pass. */
function wayOf({ visits }: OverviewStory): Set<string> {
  return new Set(visits.flatMap(({ station: to }, i) => {
    const from = i ? visits[i - 1].station : 'queue';
    return from === 'planner' && to === 'tests' ? ['planner-gate', 'gate-tests'] : [`${from}-${to}`];
  }));
}

/**
 * All lines, with the tone of the last one that each story took. A story that is started again with its plan goes from
 * Set up to the Test writer: that way has no line.
 */
function linesFor(stories: OverviewStory[]): Line[] {
  const lines = new Map(LINES.map((line) => [`${line.from}-${line.to}`, line]));
  for (const kind of ['paused', 'needs_you', 'work']) {
    for (const story of stories) {
      const { station: to, previous, back } = story;
      if (story.kind !== kind || !to || !previous || previous === to) continue;
      // A plan that passes by policy goes through the Plan gate without a stop.
      const from = previous === 'planner' && to === 'tests' ? 'gate' : previous;
      const line = lines.get(`${from}-${to}`);
      if (!line) continue;
      const work = back ? 'back' : story.change ? 'change' : 'work';
      lines.set(`${from}-${to}`, { ...line, tone: kind === 'work' ? work : kind === 'paused' ? 'held' : 'you' });
    }
  }
  return [...lines.values()];
}

function curve(a: FlowStation, b: FlowStation, bow: number, gap: number): string {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy);
  const away = (2 * bow) / length;
  // In a small graph the line keeps a third of the room between its two stations.
  const free = Math.min(gap, (length - a.r - b.r) / 3);
  const [x, y] = [(a.x + b.x) / 2 + dy * away, (a.y + b.y) / 2 - dx * away];
  const end = (s: FlowStation) => {
    const part = (s.r + free) / Math.hypot(x - s.x, y - s.y);
    return `${(s.x + (x - s.x) * part).toFixed(1)},${(s.y + (y - s.y) * part).toFixed(1)}`;
  };
  return `M${end(a)} Q${x.toFixed(1)},${y.toFixed(1)} ${end(b)}`;
}

function hexagon(r: number): string {
  const corner = (i: number) => (Math.PI / 3) * i - Math.PI / 2;
  return Array.from({ length: 6 }, (_, i) => `${(r * Math.cos(corner(i))).toFixed(1)},${(r * Math.sin(corner(i))).toFixed(1)}`).join(' ');
}

/** "46 s", "51 min", "1:09 h", "3 days"; for a narrow card "46s", "51m", "1:09", "3d". */
function cardTime(ms: number, narrow: boolean): string {
  const minutes = Math.floor(ms / MINUTE);
  let text = durationText(ms);
  if (minutes >= 1 && minutes < 60) text = `${minutes} min`;
  else if (minutes >= 60 && ms < 2 * DAY) text = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
  return narrow ? text.replace(/ h$/, '').replace(/ (\w)\w*$/, '$1') : text;
}

/** The time in the station. It counts up by itself, so nothing else is drawn again for it. */
function CardTime({ since, lastSeen, narrow }: { since: number; lastSeen: number | null; narrow: boolean }): React.ReactElement {
  useTick(1000, lastSeen !== null);
  return <time>{cardTime((lastSeen ?? Date.now()) - since, narrow)}</time>;
}

/** The time in the station against the usual one, which has a mark. The bar is full when the story is late. It counts up like the time. */
function UsualBar({ story, time, lastSeen, width, narrow }: {
  story: OverviewStory; time: UsualTime; lastSeen: number | null; width: number; narrow: boolean;
}): React.ReactElement {
  useTick(1000, lastSeen !== null);
  const now = lastSeen ?? Date.now();
  const late = isLate(story, now, { [story.station!]: time });
  const share = (ms: number) => `${Math.min(100, (100 * ms) / (time.lateAfter ?? time.nineInTen)).toFixed(1)}%`;
  const usual = `~${durationText(time.usual)}`;
  return (
    <span className={`ov-usual${late ? ' late' : ''}`}>
      <i><i style={{ width: share(now - story.since!) }} /><u style={{ left: share(time.usual) }} /></i>
      {width >= TIGHT && <em>{!late ? (narrow ? usual.replace(/ /g, '').replace('min', 'm') : usual) : narrow ? 'late' : `late, ${usual}`}</em>}
    </span>
  );
}

/** The second line of a card. */
function noteOf(story: OverviewStory, offline: boolean): string {
  const { kind, ask, back, reason, change, pr_url } = story;
  if (ask) return ASKS[ask];
  if (kind === 'work') return (back && reason) || story.title;
  if (kind === 'waiting') return offline ? 'waited' : reason || 'not started';
  if (kind === 'paused') return 'paused';
  if (kind !== 'done') return change ? 'PR change' : `at ${STATION_NAMES[story.station!]}`;
  const number = /\/pull\/(\d+)/.exec(pr_url ?? '')?.[1];
  return number ? `PR #${number}` : 'PR opened';
}

interface FlowGraphProps {
  /** As onGraph gives them. */
  stories: OverviewStory[];
  /** The alias each role is set to now. */
  engines: OverviewInput['engines'];
  usual: UsualOf;
  /** Set while the harness does not answer: nothing moves or counts then, and the board does not open. */
  lastSeen: number | null;
  /** The story whose details are open. Its way is green; without one that of the only story at work. */
  picked: OverviewStory | null;
  onOpen: (story: OverviewStory) => void;
  onBoard: () => void;
}

export function FlowGraph({ stories, engines, usual, lastSeen, picked, onOpen, onBoard }: FlowGraphProps): React.ReactElement {
  const frame = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = frame.current!;
    const measure = () => {
      // The box without its scrollbars: they take room from the client size, and only the border from the offset size.
      const width = Math.max(el.clientWidth, el.offsetWidth - 2 * el.clientLeft);
      const height = Math.max(el.clientHeight, el.offsetHeight - 2 * el.clientTop);
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const offline = lastSeen !== null;
  const at = (key: Station) => stories.filter((s) => s.station === key);
  const counts = Object.fromEntries(FLOW_STATIONS.map(({ key }) => [key, at(key).length]));
  // A box below the smallest layout scrolls, and only in the direction it needs. The bar at the right gets its room here,
  // the one at the bottom covers the empty edge of the graph, so neither calls for the other.
  let layout = flowLayout(size.width, size.height, counts);
  const bar = layout.height > size.height ? SCROLLBAR : 0;
  if (bar) layout = flowLayout(size.width - bar, size.height, counts);
  const overflowX = layout.width > size.width - bar ? 'auto' : 'hidden';
  const overflowY = layout.height > size.height ? 'auto' : 'hidden';
  const { stations, halo, machines } = layout;
  /** A card narrower than this has no room for the id and a long time in one line. */
  const roomy = layout.size === 'big' ? 128 : 114;
  const work = stories.filter(({ kind }) => kind === 'work');
  const shown = picked ?? (work.length === 1 ? work[0] : null);
  const way = shown && wayOf(shown);
  return (
    <section ref={frame} className={`ov-flow ${layout.size}`} style={{ overflowX, overflowY }} aria-label="Flow of all stories" tabIndex={-1} data-testid="flow-graph">
      <div className="ov-canvas" style={{ width: layout.width, height: layout.height }}>
        <svg className="ov-lines" width={layout.width} height={layout.height} aria-hidden="true">
          {linesFor(stories).map(({ from, to, bow, loop, tone }) => (
            <path
              key={`${from}-${to}`}
              data-line={`${from}-${to}`}
              className={`${loop ? 'loop' : way?.has(`${from}-${to}`) ? 'way' : ''} ${tone ?? ''} ${tone && !['you', 'held'].includes(tone) && !offline ? 'moving' : ''}`}
              d={curve(stations[from], stations[to], layout.size === 'big' ? bow * 1.3 : bow, halo + 4)}
            />
          ))}
        </svg>
        {FLOW_STATIONS.flatMap(({ key }) => {
          const station = stations[key];
          const here = at(key);
          const more = here.slice(station.cards.length);
          return [
            <StationMark
              key={key}
              station={station}
              stories={here}
              caption={JOBS[key] ?? engines?.[ROLES[key]!]?.model ?? ''}
              halo={halo}
              still={offline}
            />,
            ...station.cards.map((box, i) => {
              const story = here[i];
              const { kind, since, round, startedAt } = story;
              const narrow = box.width < roomy;
              const note = noteOf(story, offline);
              const time = kind === 'work' && since !== null ? usualAt(story, usual) : undefined;
              // Only a title, or the bar, gives way to the time.
              const timed = box.width >= TIGHT || note === story.title || time;
              const pace = time && `${isLate(story, lastSeen ?? Date.now(), usual) ? 'longer than usual, ' : ''}usual ${durationText(time.usual)}`;
              const now = [station.name, round.text, ENDS[kind]?.[0]].filter(Boolean).join(', ');
              const ran = startedAt && `Run from ${dayText(startedAt)}, ${new Date(startedAt).toTimeString().slice(0, 5)}`;
              const twice = stories.some((other) => other !== story && other.story_id === story.story_id);
              const words = [story.story_id, now, note === story.title || note === `at ${station.name}` ? '' : note, pace, twice && ran];
              const facts = [
                [story.story_id, story.title].filter(Boolean).join(': '),
                now,
                pace,
                offline ? '' : story.reason,
                ran,
              ];
              return (
                <button
                  key={story.key}
                  type="button"
                  data-row={`card ${story.key}`}
                  data-testid={`flow-card-${story.story_id}`}
                  className={`ov-card ${kind}`}
                  style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                  aria-label={words.filter(Boolean).join(', ')}
                  aria-pressed={story.key === picked?.key}
                  title={facts.filter(Boolean).join('\n')}
                  onClick={() => onOpen(story)}
                >
                  <b>{story.story_id.replace(/^[A-Z]+-/, '')}</b>
                  {ENDS[kind] ? (
                    <time>{ENDS[kind][narrow ? 1 : 0]}</time>
                  ) : (
                    timed && since !== null && <CardTime since={since} lastSeen={lastSeen} narrow={narrow} />
                  )}
                  {time ? <UsualBar story={story} time={time} lastSeen={lastSeen} width={box.width} narrow={narrow} /> : <span>{note}</span>}
                </button>
              );
            }),
            station.more && (
              <button
                key={`${key}-more`}
                type="button"
                className="ov-more"
                style={{ left: station.more.box.x, top: station.more.box.y, width: station.more.box.width, height: station.more.box.height }}
                aria-label={`${station.more.count} more at ${station.name}, on the board`}
                aria-disabled={offline || undefined}
                title={more.map((s) => s.story_id).join('\n')}
                onClick={() => !offline && onBoard()}
              >
                + {station.more.count} more
              </button>
            ),
          ];
        })}
        {machines && (
          <div className="ov-legend" style={{ left: machines.x, top: machines.y, width: machines.width, height: machines.height }}>
            <span className="work">work comes in here</span>
            <span className="back">sent back</span>
            <span className="change">change to an open PR</span>
          </div>
        )}
      </div>
    </section>
  );
}

function StationMark({
  station,
  stories,
  caption,
  halo,
  still,
}: {
  station: FlowStation;
  stories: OverviewStory[];
  caption: string;
  halo: number;
  still: boolean;
}): React.ReactElement {
  const { name, x, y, r, label } = station;
  const is = (kind: StoryKind) => stories.some((s) => s.kind === kind);
  const count = stories.filter((s) => !ENDS[s.kind]).length;
  const tone = is('needs_you') ? 'needs_you' : is('work') ? 'work' : count ? 'waiting' : is('failed') ? 'failed' : is('done') ? 'done' : '';
  const sign = count || (tone === 'failed' ? '!' : tone === 'done' ? '✓' : '');
  // The Plan gate alone calls for the user.
  const pulse = tone === 'needs_you' && station.key === 'gate' && !still;
  return (
    <div
      role="img"
      aria-label={`${name}: ${count} ${count === 1 ? 'story' : 'stories'}${caption && `, ${caption}`}`}
      title={caption && `${name}: ${caption}`}
      className={`ov-station ${tone}`}
      data-testid={`station-${station.key}`}
    >
      <svg style={{ left: x - r, top: y - r }} width={2 * r} height={2 * r} viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`}>
        {halo > 0 && <polygon className={`ring${pulse ? ' pulse' : ''}`} points={hexagon(r + halo)} />}
        <polygon className="back" points={hexagon(r)} />
        <polygon className="edge" points={hexagon(r)} />
        {sign ? (
          <text>{sign}</text>
        ) : (
          <>
            <polygon className="core" points={hexagon(r * 0.52)} />
            <circle r="2.5" />
          </>
        )}
      </svg>
      <div className="ov-label" style={{ left: label.x, top: label.y, width: label.width, height: label.height }}>
        <b>{name}</b>
        {label.lines > 0 && <span style={{ WebkitLineClamp: label.lines }}>{caption}</span>}
      </div>
    </div>
  );
}
