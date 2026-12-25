/**
 * JustFinished (KC-S2.1.20): how the stories of the runs that the Overview follows ended, the last one first, and
 * which ones never began as their run ended without them. Opened is not merged: the harness does not know what became of a pull request.
 */

import React from 'react';
import { durationText } from '../../../../shared/harness-headline';
import { STATION_NAMES, type OverviewStory } from '../../../../shared/harness-overview';
import { asShown, ENDS } from './FlowGraph';
import { attemptOf, isOver, moment } from './OverviewList';

/** `story` is as the graph shows it: a change that did not come through is no success. */
function resultOf({ kind, station, visits, change, reason, pr_url }: OverviewStory): string {
  const number = /\/pull\/(\d+)/.exec(pr_url ?? '')?.[1];
  const pr = number ? `PR #${number}` : 'PR';
  if (kind === 'done') return `${pr} ${change ? 'changed' : 'opened'}`;
  if (change) return `change to ${pr} ${kind === 'failed' ? 'failed' : change.state === 'refused' ? 'refused' : 'stopped'}${reason && `: ${reason}`}`;
  if (kind === 'cancelled') return visits.length ? 'cancelled' : `did not start: ${reason}`;
  return reason || `failed${station ? ` at ${STATION_NAMES[station]}` : ''}`;
}

export function JustFinished({ stories, lastSeen, loading, selects, onOpen }: {
  /** All stories. */
  stories: OverviewStory[];
  lastSeen: number | null;
  loading: boolean;
  /** A click only selects the story for the terminal: that needs no harness. */
  selects: boolean;
  onOpen: (story: OverviewStory) => void;
}): React.ReactElement {
  const off = lastSeen !== null && !selects;
  const ended = stories.filter(isOver).sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
  const empty = lastSeen === null ? 'None of the newest runs has a result yet.' : 'None of the newest runs had a result when last seen.';
  return (
    <section className="ov-box ov-finished" aria-label="Just finished" data-testid="just-finished">
      <div className="ov-tabs">
        <h2>Just finished</h2>
        <span className="ov-small">opened is not merged</span>
      </div>
      <ul className="ov-rows">
        {ended.map((story) => {
          const shown = asShown(story);
          const [word, sign] = ENDS[shown.kind]!;
          const [from, result] = [attemptOf(story, stories), resultOf(shown)];
          const facts = [story.story_id, from, story.title, word, result !== word && result, story.since !== null && moment(story.since)].filter(Boolean);
          return (
            <li key={story.key} className={shown.kind}>
              <button
                type="button"
                data-row={`end ${story.key}`}
                data-testid={`end-row-${story.story_id}`}
                aria-label={facts.join(', ')}
                aria-disabled={off || undefined}
                title={facts.join('\n')}
                onClick={() => !off && onOpen(story)}
              >
                <i aria-hidden="true">{sign}</i>
                <b>{story.story_id}</b>
                <span>{from && <small>{from} </small>}{result}</span>
                {story.since !== null && <time>{durationText((lastSeen ?? Date.now()) - story.since).replace(/ h .*/, ' h')} {lastSeen === null ? 'ago' : 'before'}</time>}
              </button>
            </li>
          );
        })}
        {ended.length === 0 && !loading && <li className="ov-note">{empty}</li>}
      </ul>
    </section>
  );
}
