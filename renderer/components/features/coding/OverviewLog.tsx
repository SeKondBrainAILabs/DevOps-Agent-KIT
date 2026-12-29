/**
 * OverviewLog (KC-S2.1.21): one sentence for each event of all runs that the Overview follows, in the order of time, with
 * the newest at the end, and under them which story at work is silent longest. The sentences are those of the terminal.
 */

import React, { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayText, durationText, usualAt, type UsualOf, type UsualTime } from '../../../../shared/harness-headline';
import { logLines, type LogLine } from '../../../../shared/harness-log';
import { STATION_NAMES, type OverviewRun, type OverviewStory } from '../../../../shared/harness-overview';
import { useTick } from './FlowGraph';
import { attemptOf, clock, moment } from './OverviewList';
import { AT_END } from './TerminalPane';

/** So many lines are kept. The followed runs had 389 together in the middle, and more than 500 at about one moment in six. */
const MOST = 500;
/** While the log follows, only the lines at its end are drawn, always more than its box shows: a line is 22 px high or more, and the box less than three quarters of the window. */
const atEnd = () => Math.ceil(window.innerHeight / 30) + 1;

type Line = LogLine & { key: string; from: string };
interface Log {
  lines: Line[];
  /** So many older lines are left out. */
  left: number;
  /** The time of the last line of each story by its key, and of the last one of each run itself by `run_id/`. */
  last: ReadonlyMap<string, number>;
}

/** The lines of all runs, or in them of the story `only`. Two of the same moment stand in the order of their runs, the oldest run first, and in that of its events. */
function logOf(runs: OverviewRun[], at: number, only?: string): Log {
  const read = [...runs].reverse().flatMap(({ run, frames }) => {
    try {
      const stories = run.stories.filter((story) => typeof story?.story_id === 'string');
      const lines = logLines({ run: { ...run, stories }, frames }, at)
        // As in the graph: what comes later than `at` is not there yet, and a story without an id is none.
        .filter((line) => line.at <= at && (line.story_id === null || (typeof line.story_id === 'string' && line.story_id)));
      return [{ ids: stories.map(({ story_id }) => story_id), start: Date.parse(run.created_at), lines }];
    } catch {
      return []; // No one can read this run. The others stay.
    }
  });
  const ids = read.flatMap((run) => run.ids);
  const twice = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  const all = read.flatMap(({ ids: mine, start, lines }) => lines.map((line): Line => {
    const again = line.story_id === null ? mine.some((id) => twice.has(id)) : twice.has(line.story_id);
    return { ...line, key: `${line.run_id} ${line.event_id}`, from: again && start ? `from ${clock(start)}` : '' };
  })).sort((a, b) => a.at - b.at);
  const told = only === undefined ? all : all.filter(({ story_id }) => story_id === only);
  return {
    lines: told.slice(-MOST),
    left: Math.max(0, told.length - MOST),
    last: new Map(all.map((line) => [`${line.run_id}/${line.story_id ?? ''}`, line.at])),
  };
}

/** Only what is new is drawn: the props are plain values. The sign of the tone comes from the style sheet. */
const Sentence = memo(function Sentence({ at, who, from, text, tone, detail }: Pick<Line, 'at' | 'who' | 'from' | 'text' | 'tone' | 'detail'>): React.ReactElement {
  return (
    <p className={tone} title={[moment(at), detail].filter(Boolean).join('\n')}>
      <time>{clock(at)}</time>
      <b>{who}</b> {from && <small>{from} </small>}{text}
    </p>
  );
});

/** How long the story has no new line, and against the usual silence at its station, if that is known. It counts up by itself. */
function Quiet({ story: { story_id, station }, from, since, time }: {
  story: OverviewStory; from: string; since: number; time: UsualTime | undefined;
}): React.ReactElement {
  useTick(1000);
  const ms = Date.now() - since;
  const long = time !== undefined && ms > time.lateAfter!;
  return (
    <>
      <b>{story_id}</b> {from && <small>{from} </small>}no new line for <time>{durationText(ms)}</time>.
      {time && (
        <>
          {' '}<span className={long ? 'late' : ''}>That is {long ? 'longer than normal' : 'normal'}</span> at {STATION_NAMES[station!]}: usually{' '}
          {durationText(time.usual)}, up to {durationText(time.lateAfter!)}.
        </>
      )}
    </>
  );
}

export function OverviewLog({ runs, at, stories, only, usual, lastSeen, loading }: {
  runs: OverviewRun[];
  /** The time of the state on screen. */
  at: number;
  /** All stories. */
  stories: OverviewStory[];
  /** The story whose lines alone are shown; `runs` is then its run. */
  only: OverviewStory | null;
  usual: UsualOf;
  /** Set while the harness does not answer: nothing counts then. */
  lastSeen: number | null;
  loading: boolean;
}): React.ReactElement {
  const now = useMemo(() => logOf(runs, at, only?.story_id), [runs, at, only?.story_id]);
  /** What the user looks at instead of the newest lines: the log as it was when he scrolled up. So nothing can move under his eyes. */
  const [held, setHeld] = useState<Log | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** How high the lines were when he did. */
  const height = useRef(0);
  const lines = held ? held.lines : now.lines.slice(-atEnd());
  const seen = new Set(held?.lines.map(({ key }) => key));
  const end = lines[lines.length - 1]?.at ?? 0;
  /** Older lines that come later, as those of a finished run, are not new. */
  const fresh = held ? now.lines.filter(({ key, at: time }) => time >= end && !seen.has(key)).length : 0;

  // No list of dependencies: the newest line is in view after everything that is drawn, also when only the box has another height.
  useLayoutEffect(() => {
    if (!held) box.current!.scrollTop = box.current!.scrollHeight;
  });
  // Then all older lines come above those that were there, and these stay where they are.
  useLayoutEffect(() => {
    if (held) box.current!.scrollTop += box.current!.scrollHeight - height.current;
  }, [held]);
  const scrolled = () => {
    const { scrollHeight, scrollTop, clientHeight } = box.current!;
    const atNewest = scrollHeight - scrollTop - clientHeight < AT_END;
    if (atNewest === !held) return;
    height.current = scrollHeight;
    setHeld(atNewest ? null : now);
  };

  const offline = lastSeen !== null;
  const work = stories.filter(({ key, kind }) => kind === 'work' && (!only || key === only.key));
  const [silent] = work.map((story) => ({
    story, since: Math.max(now.last.get(story.key) ?? 0, now.last.get(`${story.run_id}/`) ?? 0),
  })).filter(({ since }) => since > 0).sort((a, b) => a.since - b.since);
  const whose = only ? [only.story_id, runs[0].frames.length > 0 && attemptOf(only, stories)].filter(Boolean).join(' ') : 'all stories';
  let foot: React.ReactNode = only ? `${only.story_id} is not at work.` : 'No story is at work.';
  if (loading) foot = null;
  else if (offline) foot = 'No new line can come in while the harness does not answer.';
  else if (only && !stories.some(({ key }) => key === only.key)) foot = 'The Overview does not follow it any more.';
  else if (silent) foot = <Quiet {...silent} from={attemptOf(silent.story, stories)} time={usualAt(silent.story, usual)?.silence} />;
  else if (work.length) foot = only ? `No line of ${only.story_id} is here.` : 'No story at work has a line yet.';
  const empty = only ? 'No line of it is here.' : offline ? 'There was no line when last seen.' : 'There is no line yet.';
  return (
    <section className="ov-box ov-log" aria-label="Live log" data-testid="overview-log">
      <div className="ov-tabs">
        <h2>Live log</h2>
        {held ? (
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
        ) : <span className="ov-small">{only && 'only '}{whose}</span>}
      </div>
      {/* New lines are not read aloud: the headline speaks when a story moves. */}
      <div
        ref={box}
        className="ov-said selectable"
        role="log"
        aria-live="off"
        aria-label={`Lines of ${whose}`}
        tabIndex={0}
        onScroll={scrolled}
        data-testid="overview-log-lines"
      >
        {held && held.left > 0 && <div className="ov-note">Only the newest {MOST} lines are here, {held.left} older ones are left out. The terminal has all lines of one story.</div>}
        {lines.length === 0 && <div className="ov-note">{loading ? 'Connecting to KIT Harness…' : empty}</div>}
        {lines.map(({ key, at: time, who, from, text, tone, detail }, i) => {
          const day = dayText(time);
          return (
            <React.Fragment key={key}>
              {(i === 0 || day !== dayText(lines[i - 1].at)) && <h3>{day}</h3>}
              <Sentence at={time} who={who} from={from} text={text} tone={tone} detail={detail} />
            </React.Fragment>
          );
        })}
      </div>
      <p className="ov-silence" data-testid="overview-log-foot">{foot}</p>
    </section>
  );
}
