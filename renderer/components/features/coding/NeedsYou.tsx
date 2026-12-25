/**
 * NeedsYou (KC-S2.1.20): one box for each story that waits for the user, and one for each held run, with the way
 * to the page where he decides. With nothing to decide there is no box.
 */

import React from 'react';
import { count } from '../../../../shared/harness-headline';
import type { OverviewStory, StoryAsk } from '../../../../shared/harness-overview';
import { MAX_QUESTIONS } from './Gates';
import { Lasted } from './PathStrip';

const BUTTONS: Record<StoryAsk, string> = {
  plan: 'Read the plan and decide', run: 'Decide on the board', answer: 'Read and answer', resume_change: 'Open the story',
};

function titleOf({ story_id, ask }: OverviewStory, held: OverviewStory[], offline: boolean): string {
  if (ask === 'resume_change') return `The change to ${story_id} was interrupted`;
  const who = ask === 'run' ? `A run with ${count(held.length, 'story', 'stories')}` : story_id;
  return `${who} ${offline ? 'waited' : 'waits'} for your ${ask === 'answer' ? 'answer' : 'approval'}${offline ? ' when last seen' : ''}`;
}

function Box({ story, held, lastSeen, onOpen }: {
  story: OverviewStory;
  /** For a held run: its stories. */
  held: OverviewStory[];
  lastSeen: number | null;
  onOpen: (story: OverviewStory) => void;
}): React.ReactElement {
  const { key, ask, since } = story;
  const offline = lastSeen !== null;
  const about = ask === 'run' ? held.map(({ story_id }) => story_id).join(', ') : story.title;
  return (
    <article className="ov-ask">
      <h2>{titleOf(story, held, offline)}</h2>
      {about && <p>{about}</p>}
      {since !== null && <p>It {offline ? 'had waited' : 'waits'} <Lasted since={since} lastSeen={lastSeen} />.</p>}
      {ask === 'resume_change' && !offline && <p>The harness goes on with it after harness_revise_pr.</p>}
      {story.questions.slice(0, MAX_QUESTIONS).map((question, i) => <blockquote key={i}>{question}</blockquote>)}
      <button type="button" className="btn-primary-sm" data-row={`ask ${key}`} aria-disabled={offline || undefined} onClick={() => !offline && onOpen(story)}>
        {BUTTONS[ask!]}
      </button>
    </article>
  );
}

/** `stories` are those of the list, in its order. */
export function NeedsYou({ stories, lastSeen, onOpen }: {
  stories: OverviewStory[]; lastSeen: number | null; onOpen: (story: OverviewStory) => void;
}): React.ReactElement | null {
  const asking = stories.filter(({ ask }) => ask);
  if (!asking.length) return null;
  const heldBy = ({ run_id }: OverviewStory) => asking.filter((other) => other.ask === 'run' && other.run_id === run_id);
  return (
    <section className="ov-asks" aria-label="Needs you" data-testid="needs-you">
      {asking.filter((story) => story.ask !== 'run' || heldBy(story)[0] === story).map((story) => (
        <Box key={story.key} story={story} held={heldBy(story)} lastSeen={lastSeen} onOpen={onOpen} />
      ))}
    </section>
  );
}
