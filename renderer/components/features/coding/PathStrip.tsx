/**
 * PathStrip (KC-S2.1.15): the way of one story in words, from Set up to Pull request. It takes the place of
 * the graph when the terminal needs the room.
 */

import React from 'react';
import { durationText } from '../../../../shared/harness-headline';
import type { OverviewStory } from '../../../../shared/harness-overview';
import { MARKS, pathOf, wordOf, type Mark, type PathStep } from '../../../../shared/harness-output';
import { useTick } from './FlowGraph';

/** A length of time that counts up by itself while `since` is set, and not while the harness is away. */
export function Lasted({ ms = 0, since, lastSeen }: { ms?: number; since: number | null; lastSeen: number | null }): React.ReactElement {
  useTick(1000, since === null || lastSeen !== null);
  return <time>{durationText(ms + (since === null ? 0 : (lastSeen ?? Date.now()) - since))}</time>;
}

const SIGNS: Record<string, Mark> = { ...MARKS, policy: ['✓', 'passed'], skipped: ['', 'left out'] };

function Step({ step: { name, mark, ms, since, times }, lastSeen }: { step: PathStep; lastSeen: number | null }): React.ReactElement {
  const about = SIGNS[mark ?? ''] ?? ['', 'not yet'];
  const [[sign], word] = [about, wordOf(about, lastSeen)];
  return (
    <li className={`ov-step ${mark ?? ''}`} title={word}>
      {sign && <i aria-hidden="true">{sign}</i>}
      {name}
      <span className="sr-only">, {word}</span>
      {times > 0 && <> <Lasted ms={ms} since={since} lastSeen={lastSeen} /></>}
      {mark === 'policy' && <small>by policy</small>}
      {times > 1 && <small title={`Was at this station ${times} times in all. This is not the round.`}>×{times}</small>}
    </li>
  );
}

/** `name` is its test id: the list has such a path too, and this one is alone above the terminal. */
export function PathStrip({ story, lastSeen, name = 'path-strip' }: { story: OverviewStory; lastSeen: number | null; name?: string }): React.ReactElement {
  return (
    <ol className="ov-path" aria-label={`Path of ${story.story_id}`} data-testid={name}>
      {pathOf(story).map((step) => <Step key={step.name} step={step} lastSeen={lastSeen} />)}
    </ol>
  );
}
