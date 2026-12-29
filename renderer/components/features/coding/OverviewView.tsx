/**
 * OverviewView (KC-S2.1.13): the first view of the Coding tab. One sentence says what KIT Harness does
 * now, and the graph under it shows where every story is. Everything is drawn from one useHarnessLive.
 * Under the graph is a box with the list of the stories (KC-S2.1.20) and the terminal (KC-S2.1.15), beside it what
 * needs the user, what has just finished and the live log (KC-S2.1.21). A click on a story puts its details in the place of what
 * has just finished and narrows the log to it (KC-S2.1.25). Over that column opens the FeatureBus drawer (KC-S2.1.22) or the
 * Kemory drawer (KC-S2.1.24), one at a time.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cleanText, cleanWord } from '../../../../shared/harness-clean';
import { durationText, headlineAt, type HeadlineInput, type UsualOf } from '../../../../shared/harness-headline';
import { overviewAt, STATION_NAMES, type OverviewInput, type OverviewRun, type OverviewStory } from '../../../../shared/harness-overview';
import { useHarnessLive, type HarnessLive } from '../../../hooks/useHarnessLive';
import { useOpenQuestions } from '../../../hooks/useOpenQuestions';
import { useUsualTimes } from '../../../hooks/useUsualTimes';
import { useUIStore } from '../../../store/uiStore';
import { FeatureBusDrawer } from './FeatureBusDrawer';
import { FlowGraph, onGraph, useTick } from './FlowGraph';
import { HarnessOffline } from './HarnessOffline';
import { JustFinished } from './JustFinished';
import { KemoryDrawer } from './KemoryDrawer';
import { NeedsYou } from './NeedsYou';
import { OverviewDetail } from './OverviewDetail';
import { BoxTabs, inList, OverviewList } from './OverviewList';
import { OverviewLog } from './OverviewLog';
import { StoryRunView } from './StoryRunView';
import { TerminalPane } from './TerminalPane';

const DAY = 24 * 60 * 60_000;
/** How often the state is worked out again without news: a card that leaves, or a failure that is final. */
const AGAIN_MS = 5_000;

const text = (value: unknown) => (typeof value === 'string' ? cleanText(value) : '');

/** A story as every panel can draw it, with clean texts. The harness can send anything: what is no text is left out, and so is a story without an id. */
function readable(story: OverviewStory): OverviewStory[] {
  const id: unknown = story.story_id;
  if (typeof id !== 'string' || !id) return [];
  const title = text(story.title);
  return [{
    ...story,
    // Most titles begin with the id, which stands beside them everywhere.
    title: `${title} `.startsWith(`${id} `) ? title.slice(id.length + 1) : title,
    reason: cleanWord(story.reason),
    rawState: cleanWord(story.rawState) || null,
    questions: Array.isArray(story.questions) ? story.questions.map(text).filter(Boolean) : [],
  }];
}

/** overviewAt, without the runs that no one can read: one of them must not take the others off the screen. */
function statesOf(input: OverviewInput, at: number): OverviewStory[] {
  try {
    return overviewAt(input, at);
  } catch {
    const runs = input.runs.filter((run) => {
      try {
        return overviewAt({ runs: [run] }, at);
      } catch {
        return false;
      }
    });
    return overviewAt({ ...input, runs }, at);
  }
}

/** The time to look at: now, or when the harness was last there, but not before the last event of its own clock. */
function timeOf({ runs, lastSeen }: HarnessLive): number {
  const events = runs.map(({ frames }) => Date.parse(frames[frames.length - 1]?.timestamp ?? '') || 0);
  return Math.max(lastSeen ?? Date.now(), ...events);
}

type Places = HeadlineInput['places'];

/** `slot` is the place in the header of the tab for what belongs to this view, `presses` counts the clicks on its switch. */
export function OverviewView({ slot, presses }: { slot: HTMLElement | null; presses: number }): React.ReactElement {
  const live = useHarnessLive();
  const { status, list, runs, engines, lastSeen, refresh } = live;
  const offline = status === 'offline';
  const setView = useUIStore((s) => s.setCodingView);
  const setShowSettingsModal = useUIStore((s) => s.setShowSettingsModal);
  const [story, setStory] = useState<OverviewStory | null>(null);
  /** The key of the story whose details are open, that story as it was last seen, and the card or the row that was clicked for it. */
  const [picked, setPicked] = useState<string | null>(null);
  const kept = useRef<{ story: OverviewStory; at: number; runs: OverviewRun[] } | null>(null);
  const origin = useRef<string | null>(null);
  /** behind: the list is in front of the terminal, which was opened before and keeps its story and its place. */
  const [box, setBox] = useState<'list' | 'behind' | 'terminal'>('list');
  const terminal = box === 'terminal';
  const moved = useRef(false);
  const main = useRef<HTMLDivElement>(null);
  /** The card, the row or the button that was clicked last. After Back and Close the focus goes to it again. */
  const clicked = useRef<string | null>(null);
  const [larger, setLarger] = useState(false);
  /** Is there room for the graph and the terminal? */
  const [room, setRoom] = useState(true);
  const [followed, setFollowed] = useState<string | null>(null);
  /** The drawer that is open: opening one closes the other. */
  const [beside, setBeside] = useState<'bus' | 'kemory' | null>(null);
  const drawer = useRef<HTMLElement>(null);
  const busButton = useRef<HTMLButtonElement>(null);
  const kemoryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (beside) drawer.current?.focus();
  }, [beside]);
  const answered = useRef(false);
  if (status === 'ready') answered.current = true;
  const places = useRef<Places>(null);
  // After a failed call there is no cluster: then the last known places stay, also while a story view is open.
  if (live.cluster) places.current = live.cluster.scheduling?.open_stories;
  useEffect(() => {
    // A click on the switch closes the story view, and the focus stays on the switch.
    clicked.current = null;
    setStory(null);
  }, [presses]);
  useEffect(() => {
    if (story || beside || !clicked.current) return;
    const rows = [...(main.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])].reverse();
    const key = clicked.current.slice(clicked.current.indexOf(' '));
    // Its story can stand in another panel by now, or in none. A row comes before the card in the graph.
    (rows.find((row) => row.dataset.row === clicked.current) ?? rows.find((row) => row.dataset.row!.endsWith(key)) ?? main.current)?.focus();
    clicked.current = null;
  }, [story, picked, beside]);

  const tick = useTick(AGAIN_MS, offline);
  const { asked, unsure } = useOpenQuestions(live, tick);
  const known = useMemo(() => [...runs, ...asked], [runs, asked]);
  const [stories, shown, at] = useMemo(() => {
    const at = timeOf(live);
    const all = statesOf({ runs: known, engines }, at).flatMap(readable);
    return [all, onGraph(all, at), at] as const;
  }, [known, engines, lastSeen, tick]);
  const usual = useUsualTimes(live, stories);
  const found = stories.find(({ key }) => key === picked);
  if (found) {
    const run = known.find((one) => one.run.run_id === found.run_id)!;
    kept.current = { story: found, at, runs: kept.current?.runs[0] === run ? kept.current.runs : [run] };
  }
  const detail = kept.current?.story.key === picked ? kept.current : null;
  const splitting = list.filter((run) => run.status === 'decomposing').length;

  const board = () => setView('board');
  const toggle = () => {
    setBox(terminal ? 'list' : 'terminal');
    // It opens beside the graph again.
    setLarger(false);
  };
  const closeDrawer = () => {
    clicked.current = null;
    setBeside(null);
    (beside === 'bus' ? busButton : kemoryButton).current?.focus();
  };
  const openView = (next: OverviewStory) => {
    // A held run is approved as a whole, and that stands on the board.
    if (next.ask === 'run') return board();
    if (box === 'behind') setBox('list');
    setBeside(null);
    setStory(next);
  };
  const closeDetail = () => {
    clicked.current = origin.current;
    setPicked(null);
  };
  /** A click on a card or a row: the details of its story, also in the place of a drawer. The terminal shows this story too. */
  const pick = ({ key }: OverviewStory) => {
    setBeside(null);
    if (picked === key && !beside) return setPicked(null);
    origin.current = clicked.current;
    clicked.current = `detail ${key}`;
    setPicked(key);
    setFollowed(key);
  };
  const follow = () => {
    setFollowed(picked);
    if (!terminal) toggle();
  };

  const loading = status === 'loading';
  const away = offline ? lastSeen : null;
  const listed = useMemo(() => inList(stories, at), [stories, at]);
  const tabs = <BoxTabs terminal={terminal} offline={offline} moved={moved} onTerminal={(to) => setBox(to ? 'terminal' : 'behind')} />;
  const picture = !story && (status === 'loading' || status === 'ready' || (offline && answered.current));
  let body: React.ReactNode;
  if (story) {
    body = <StoryRunView runId={story.run_id} storyId={story.story_id} from="Overview" onBack={() => setStory(null)} />;
  } else if (picture) {
    body = (
      <div
        className={`ov ov-page${offline ? ' offline' : ''}${beside ? ' beside' : ''}`}
        onKeyDown={(event) => {
          if (!(beside || detail) || event.key !== 'Escape') return;
          event.stopPropagation();
          if (beside) closeDrawer();
          else closeDetail();
        }}
        data-testid="coding-overview"
      >
        <div className="ov-top">
          <Headline live={live} stories={stories} usual={usual} places={places.current} splitting={splitting} unsure={unsure} />
          {offline && (
            <div className="ov-banner" data-testid="overview-offline">
              <span>
                <b role="status">KIT Harness is offline.</b> Showing the last known state, from <Ago time={lastSeen!} />.
              </span>
              <button type="button" className="kb-btn-sm" onClick={refresh}>Retry</button>
            </div>
          )}
        </div>
        <div
          ref={main}
          className="ov-main"
          tabIndex={-1}
          onClickCapture={({ target }) => { clicked.current = (target as Element).closest<HTMLElement>('button[data-row]')?.dataset.row ?? null; }}
        >
          <div className="ov-stage">
            {!(terminal && (larger || !room)) && (
              <FlowGraph
                stories={loading ? [] : shown}
                engines={engines}
                usual={usual}
                lastSeen={away}
                picked={detail && detail.story}
                onOpen={pick}
                onBoard={board}
              />
            )}
            {box !== 'list' && (
              <TerminalPane
                stories={loading ? [] : stories}
                shown={loading ? [] : shown}
                runs={known}
                at={at}
                lastSeen={away}
                loading={loading}
                places={places.current}
                chosen={followed}
                onChoose={(key, byUser) => {
                  setFollowed(key);
                  // The details never show another story than the one that the user has just chosen here.
                  if (!byUser || !picked) return;
                  origin.current = `card ${key}`;
                  setPicked(key);
                }}
                room={room}
                onRoom={setRoom}
                larger={larger}
                onLarger={setLarger}
                hidden={!terminal}
                tabs={terminal ? tabs : null}
              />
            )}
            {!terminal && (
              <OverviewList
                stories={loading ? [] : listed}
                all={stories}
                usual={usual}
                splitting={loading ? 0 : splitting}
                lastSeen={away}
                loading={loading}
                tabs={tabs}
                picked={picked}
                onOpen={pick}
              />
            )}
          </div>
          <div className="ov-side">
            <NeedsYou stories={loading ? [] : listed} lastSeen={away} onOpen={openView} />
            {detail ? (
              <OverviewDetail
                key={`detail ${picked}`}
                story={detail.story}
                usual={usual}
                lastSeen={found ? away : detail.at}
                gone={!found}
                read={detail.runs[0].frames.length > 0}
                onOpen={openView}
                onFollow={follow}
                onClose={closeDetail}
              />
            ) : <JustFinished stories={loading ? [] : stories} lastSeen={away} loading={loading} onOpen={pick} />}
            <OverviewLog
              key={`log ${detail && picked}`}
              runs={detail ? detail.runs : loading ? [] : runs}
              at={detail ? detail.at : at}
              stories={loading ? [] : stories}
              only={detail && detail.story}
              usual={usual}
              lastSeen={away}
              loading={loading}
            />
          </div>
        </div>
        {beside === 'bus' && <FeatureBusDrawer ref={drawer} live={live} at={at} onClose={closeDrawer} />}
        {beside === 'kemory' && <KemoryDrawer ref={drawer} live={live} at={at} onClose={closeDrawer} />}
      </div>
    );
  } else {
    body = <HarnessOffline state={status} error={live.error} onOpenSettings={() => setShowSettingsModal(true)} onRetry={refresh} />;
  }
  return (
    <>
      {slot && createPortal(
        <>
          {picture && (
            <button type="button" className="ov-tool" aria-pressed={terminal} title="The journal of one story, line by line" onClick={toggle}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4l4 4-4 4M9 12h5" /></svg>
              Terminal
            </button>
          )}
          {picture && (
            <button ref={busButton} type="button" className="ov-tool" aria-pressed={beside === 'bus'} title="Every event of today" onClick={() => (beside === 'bus' ? closeDrawer() : setBeside('bus'))}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 7v2M5 4.5a5 5 0 000 7M11 4.5a5 5 0 010 7M2.7 2.5a8 8 0 000 11M13.3 2.5a8 8 0 010 11" /></svg>
              FeatureBus
            </button>
          )}
          {picture && (
            <button
              ref={kemoryButton}
              type="button"
              className="ov-tool"
              aria-pressed={beside === 'kemory'}
              title="What was looked up and saved in Kemory today"
              onClick={() => (beside === 'kemory' ? closeDrawer() : setBeside('kemory'))}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3 4a5 2 0 0010 0a5 2 0 00-10 0v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
              </svg>
              Kemory
            </button>
          )}
          <Health live={live} />
        </>,
        slot,
      )}
      <div className="flex-1 min-h-0 overflow-auto">{body}</div>
    </>
  );
}

function Ago({ time }: { time: number }): React.ReactElement {
  useTick(1000);
  return <>{durationText(Date.now() - time)} ago</>;
}

/** The sentence and the line under it. Its times count up, so it draws itself again and nothing else. */
function Headline({ live, stories, usual, places, splitting, unsure }: {
  live: HarnessLive; stories: OverviewStory[]; usual: UsualOf; places: Places; splitting: number; unsure: boolean;
}): React.ReactElement {
  const { list, runs } = live;
  const offline = live.status === 'offline';
  useTick(1000, offline);
  if (live.status === 'loading') return <p className="ov-headline"><b>Connecting to KIT Harness…</b></p>;

  const now = Date.now();
  const lastSeen = offline ? live.lastSeen : null;
  const read = new Set(runs.map(({ run }) => run.run_id));
  // Every pull request so far was opened on the day its run was made or on the next one.
  const from = new Date(lastSeen ?? now).setHours(0, 0, 0, 0) - DAY;
  const { needsYou, main, rest, second } = headlineAt({
    stories,
    now,
    lastSeen,
    usual,
    places,
    unsure,
    splitting,
    partial: list.some((run) => !read.has(run.run_id) && Date.parse(run.created_at) >= from),
  });
  const work = stories.filter((s) => s.kind === 'work');
  const waiting = stories.filter((s) => s.kind === 'waiting').length;
  const late = second.find(({ tone }) => tone === 'late')?.text ?? '';
  const whereabouts = work.map((s) => `${s.story_id} in ${s.station ? STATION_NAMES[s.station] : 'an unknown state'}`);
  return (
    <>
      <svg className={`ov-sign ${needsYou ? 'needs_you' : work.length ? 'work' : ''}`} width="34" height="38" viewBox="-17 -19 34 38" aria-hidden="true">
        <polygon points="0,-17 14.7,-8.5 14.7,8.5 0,17 -14.7,8.5 -14.7,-8.5" />
        <polygon points="0,-9 7.8,-4.5 7.8,4.5 0,9 -7.8,4.5 -7.8,-4.5" />
      </svg>
      <div className="ov-headline">
        <p data-testid="overview-headline">
          {needsYou && <><span className="ov-need">{needsYou}</span><span className="sr-only">.</span> </>}
          <b>{main}</b>{rest}
        </p>
        <p className="ov-second" data-testid="overview-second">
          {second.map(({ text, tone }, i) => <span key={i} className={tone}>{text}</span>)}
        </p>
      </div>
      {/* Spoken when a story moves or a count changes, and not with each second. */}
      <p role="status" className="sr-only" data-testid="overview-spoken">
        {offline ? '' : [needsYou, `${work.length} at work`, `${waiting} waiting`, ...whereabouts, late].filter(Boolean).join(', ')}
      </p>
    </>
  );
}

/** Whether each service answered its last call. */
function Health({ live: { status, cluster } }: { live: HarnessLive }): React.ReactElement {
  const up = status === 'ready';
  const services: [string, boolean | undefined][] = [
    ['Harness', up || (status === 'offline' ? false : undefined)],
    ['Model gateway', up ? (cluster?.core ?? cluster?.litellm)?.ok : undefined],
    ['DevOps Agent', up ? cluster?.devops_agent?.ok : undefined],
  ];
  return (
    <>
      {services.map(([name, ok]) => (
        <span key={name} className="ov-pill" data-testid="health-pill">
          <i className={ok === undefined ? '' : ok ? 'ok' : 'bad'} />
          {ok === undefined ? `${name}: not known` : ok ? `${name} answers` : `${name} does not answer`}
        </span>
      ))}
    </>
  );
}
