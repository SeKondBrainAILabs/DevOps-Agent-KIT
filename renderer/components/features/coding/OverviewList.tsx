/**
 * OverviewList (KC-S2.1.20): one row for each story that is at work, waits or needs the user. It is the first tab
 * of the box under the graph; the terminal is the second one. A story stands here or in JustFinished, not in both.
 */

import React, { useEffect, useRef } from 'react';
import { cleanText } from '../../../../shared/harness-clean';
import { count, dayText, durationText, hasEnded, isLate, isOldQuestion, splitText, usualAt, type UsualOf } from '../../../../shared/harness-headline';
import { STATION_NAMES, type OverviewStory, type StoryAsk } from '../../../../shared/harness-overview';
import { pathOf, waitsForStart } from '../../../../shared/harness-output';
import { formatTokens } from './CodingBoard';
import { byUrgency, useTick } from './FlowGraph';
import { PathStrip } from './PathStrip';

const NAME = 'At work and waiting';
const ASKS: Record<StoryAsk, string> = {
  plan: 'Approve the plan', run: 'Approve the run', answer: 'Answer a question', resume_change: 'Resume the change',
};

/**
 * Does the story stand in Just finished? Beside each result that the headline counts, a story that never began, as its run
 * ended without it: most often one that it depends on was not done. Not one whose run was cancelled or that
 * the harness cancelled as it was submitted again: only the reason tells them apart, and one that is new to the app is shown.
 */
export const isOver = (story: OverviewStory) =>
  hasEnded(story) || (story.kind === 'cancelled' && !/^(its run was cancelled|superseded by |$)/.test(story.reason));

/** The stories of the list in the order of the graph. An old question is only named in the headline. */
export function inList(stories: OverviewStory[], at: number): OverviewStory[] {
  return stories
    .filter((story) => story.kind !== 'cancelled' && !hasEnded(story) && !isOldQuestion(story, at))
    .sort(byUrgency(at));
}

export const clock = (time: number) => new Date(time).toTimeString().slice(0, 5);
/** A time as it stands in a tooltip and is read aloud: it does not count. */
export const moment = (time: number) => `${dayText(time)}, ${clock(time)}`;

/** The start of this attempt, when the story stands in the panels more than once. */
export function attemptOf({ key, story_id, startedAt }: OverviewStory, all: OverviewStory[]): string {
  return startedAt !== null && all.some((other) => other.key !== key && other.story_id === story_id && (other.kind !== 'cancelled' || isOver(other))) ? `from ${clock(startedAt)}` : '';
}

/** Where a story is, as the words before its time and those after it. */
export function placeOf({ kind, station, since, round, ask, reason, rawState }: OverviewStory, offline: boolean, words: string): [string, string] {
  const at = `${station ? STATION_NAMES[station] : 'At work'}${words && `, ${words},`}`;
  if (ask) return [`${ASKS[ask]}${since === null ? '' : offline ? ', waited' : ', waits'}`, ''];
  // The reason speaks of the present.
  if (kind === 'waiting') return offline ? ['Waited', ''] : ['Waits', `: ${reason || 'not started'}`];
  if (kind === 'unknown') return [`Unknown state: ${rawState ?? 'no word for it'}${since === null ? '' : ','}`, ''];
  return [at, kind === 'paused' ? ', paused' : ''];
}

export function modelOf({ kind, model }: OverviewStory, offline: boolean): string {
  if (kind !== 'work') return '';
  if (model?.state === 'expected') return typeof model.alias === 'string' ? `expected: ${cleanText(model.alias)}` : '';
  if (model?.state === 'card') return 'tests from the card';
  return model ? `no model ${offline ? 'there' : 'here'}` : '';
}

/** The time in the station, and against the usual one. It counts up by itself, so no row is drawn again for it. */
export function Stay({ story, usual, lastSeen }: { story: OverviewStory; usual: UsualOf; lastSeen: number | null }): React.ReactElement {
  useTick(1000, lastSeen !== null);
  const now = lastSeen ?? Date.now();
  const late = isLate(story, now, usual);
  const middle = story.kind === 'work' && usualAt(story, usual)?.usual;
  return (
    <time className={late ? 'late' : ''}>
      {durationText(now - story.since!)}
      {middle && <small>{late ? ', late, ~' : ' of ~'}{durationText(middle)}</small>}
    </time>
  );
}

/** Without a visit only of a story that waits for its start: of a question that is known from the list of runs nothing else is known. */
const hasPath = (story: OverviewStory) => story.visits.length > 0 || waitsForStart(story);

/** The path as small hexagons, for a row without the path in words. */
function Pips({ story }: { story: OverviewStory }): React.ReactElement {
  return (
    <svg className="ov-pips" width="118" height="14" aria-hidden="true">
      {pathOf(story).map(({ name, mark }, i) => (
        <polygon key={name} className={mark ?? ''} transform={`translate(${7 + 13 * i} 7)`} points="0,-5 4.3,-2.5 4.3,2.5 0,5 -4.3,2.5 -4.3,-2.5" />
      ))}
    </svg>
  );
}

function Row({ story, from, usual, inWords, lastSeen, picked, onOpen }: {
  story: OverviewStory; from: string; usual: UsualOf; inWords: boolean; lastSeen: number | null; picked: boolean; onOpen: (story: OverviewStory) => void;
}): React.ReactElement {
  const { key, story_id, title, kind, round, since, back, reason, tokens } = story;
  const offline = lastSeen !== null;
  const [before, after] = placeOf(story, offline, round.short);
  const [place, more] = placeOf(story, offline, round.text);
  const model = modelOf(story, offline);
  const used = tokens.in + tokens.out;
  const spent = used > 0 ? `${formatTokens(used)} tokens` : '';
  const middle = kind === 'work' && usualAt(story, usual)?.usual;
  const facts = [
    story_id, from, title, `${place}${since === null ? '' : ` since ${moment(since)}`}${more}`, back && reason,
    isLate(story, lastSeen ?? Date.now(), usual) && 'longer than usual', middle && `usual ${durationText(middle)}`, model, spent,
  ].filter(Boolean);
  const known = hasPath(story);
  return (
    <li className={kind}>
      <button
        type="button"
        data-row={`list ${key}`}
        data-testid={`list-row-${story_id}`}
        aria-label={facts.join(', ')}
        aria-pressed={picked}
        title={facts.join('\n')}
        onClick={() => onOpen(story)}
      >
        <b>{story_id}</b>
        <span className="ov-about">
          <span>{from && <small>{from} </small>}{title}</span>
          {known && <Pips story={story} />}
        </span>
        <span className="ov-where">{before}{since !== null && <> <Stay story={story} usual={usual} lastSeen={lastSeen} /></>}{after}</span>
        <span className="ov-model">{model}</span>
        <span className="ov-spent">{spent}</span>
      </button>
      {known && inWords && <PathStrip story={story} lastSeen={lastSeen} name="list-path" />}
    </li>
  );
}

interface OverviewListProps {
  /** As inList gives them, and all stories, for the attempts. */
  stories: OverviewStory[];
  all: OverviewStory[];
  usual: UsualOf;
  /** The runs that have no story yet, as they are being split. */
  splitting: number;
  /** Set while the harness does not answer: nothing counts then. */
  lastSeen: number | null;
  loading: boolean;
  tabs: React.ReactNode;
  /** The key of the story whose details are open. */
  picked: string | null;
  onOpen: (story: OverviewStory) => void;
}

export function OverviewList({ stories, all, usual, splitting, lastSeen, loading, tabs, picked, onOpen }: OverviewListProps): React.ReactElement {
  const rows = stories.length + (splitting ? 1 : 0);
  // With one or two rows there is room for the path in words.
  const paths = rows > 2 ? 0 : stories.filter(hasPath).length;
  const empty = lastSeen === null
    ? 'No story is at work and none waits. New stories show up here as soon as they are submitted.'
    : 'No story was at work and none waited when last seen.';
  return (
    <section
      className={`ov-box ov-list${paths ? ' words' : ''}${paths === 2 ? ' two' : ''}`}
      style={{ '--rows': rows, '--paths': paths } as React.CSSProperties}
      aria-label={NAME}
      data-testid="overview-list"
    >
      <div className="ov-tabs">
        {tabs}
        {stories.length > 0 && <span className="ov-small">{count(stories.length, 'story', 'stories')}</span>}
      </div>
      <ul className="ov-rows">
        {stories.map((story) => (
          <Row key={story.key} story={story} from={attemptOf(story, all)} usual={usual} inWords={paths > 0} lastSeen={lastSeen} picked={story.key === picked} onOpen={onOpen} />
        ))}
        {splitting > 0 && <li className="ov-note">{splitText(splitting, lastSeen)}.</li>}
        {rows === 0 && <li className="ov-note">{loading ? 'Connecting to KIT Harness…' : empty}</li>}
      </ul>
    </section>
  );
}

/** The two tabs of the box. `moved` is set when the user goes to the other one: the focus goes with him, as the box is another one then. */
export function BoxTabs({ terminal, offline, moved, onTerminal }: {
  terminal: boolean; offline: boolean; moved: React.MutableRefObject<boolean>; onTerminal: (terminal: boolean) => void;
}): React.ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (moved.current) list.current!.querySelector<HTMLElement>('[aria-selected="true"]')!.focus();
    moved.current = false;
  }, []);
  const go = (to: boolean) => {
    if (to === terminal) return;
    moved.current = true;
    onTerminal(to);
  };
  return (
    <div ref={list} role="tablist" aria-label="Under the graph" onKeyDown={({ key }) => (key === 'ArrowLeft' || key === 'ArrowRight') && go(!terminal)}>
      {[false, true].map((is) => (
        <button key={String(is)} type="button" role="tab" aria-selected={is === terminal} tabIndex={is === terminal ? 0 : -1} onClick={() => go(is)}>
          {is ? 'Terminal' : offline ? `Last known: ${NAME.toLowerCase()}` : NAME}
        </button>
      ))}
    </div>
  );
}
