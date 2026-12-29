/**
 * OverviewDetail (KC-S2.1.25): the one story that the user has clicked, in the column beside the graph: what it does now, why it
 * came back, and its way so far with the model and the tokens of the sessions that have ended.
 */

import React from 'react';
import { cleanWord } from '../../../../shared/harness-clean';
import { hasEnded, type UsualOf } from '../../../../shared/harness-headline';
import { markOf, MARKS, nameAt, stateText, wordOf } from '../../../../shared/harness-output';
import type { OverviewSession, OverviewStory, OverviewVisit } from '../../../../shared/harness-overview';
import { formatTokens } from './CodingBoard';
import { asShown } from './FlowGraph';
import { modelOf, moment, placeOf, Stay } from './OverviewList';
import { Lasted } from './PathStrip';

/** Only a session that finished gave an answer. */
const ENDINGS: Record<OverviewSession['end'], string> = {
  finished: '', stopped: ', stopped', timed_out: ', ran out of time', error: ', no usable answer',
};

const amount = (tokens: number) => (Number.isFinite(tokens) && tokens > 0 ? tokens : 0);
const spent = (tokensIn: number, tokensOut: number) =>
  (tokensIn + tokensOut > 0 ? `${formatTokens(tokensIn)} in, ${formatTokens(tokensOut)} out` : '');

/** The ended sessions of a visit, all of one role: those on the same model that ended alike are one line, such as the lenses of a Review. */
function sessionLines({ sessions }: OverviewVisit): string[] {
  const lines = new Map<string, { times: number; in: number; out: number }>();
  for (const { model, end, tokensIn, tokensOut } of sessions) {
    const name = `${cleanWord(model) || 'model not known'}${ENDINGS[end]}`;
    const line = lines.get(name) ?? { times: 0, in: 0, out: 0 };
    lines.set(name, { times: line.times + 1, in: line.in + amount(tokensIn), out: line.out + amount(tokensOut) });
  }
  return [...lines].map(([name, line]) => [`${name}${line.times > 1 ? ` ×${line.times}` : ''}`, spent(line.in, line.out)].filter(Boolean).join(' · '));
}

function Visit({ story, visit, lastSeen }: { story: OverviewStory; visit: OverviewVisit; lastSeen: number | null }): React.ReactElement {
  const mark = markOf(story, visit);
  const word = wordOf(MARKS[mark], lastSeen);
  return (
    <li className={mark}>
      <i aria-hidden="true">{MARKS[mark][0] || '•'}</i>
      <span>
        {[cleanWord(nameAt(visit)) || 'Unknown state', cleanWord(visit.round.text)].filter(Boolean).join(', ')}
        <span className={mark === 'tick' || mark === 'now' ? 'sr-only' : 'word'}>, {word}</span>
      </span>
      <Lasted ms={visit.to === null ? 0 : visit.to - visit.from} since={visit.to === null ? visit.from : null} lastSeen={lastSeen} />
      {sessionLines(visit).map((line) => <small key={line}>{line}</small>)}
    </li>
  );
}

export function OverviewDetail({ story, usual, lastSeen, gone, read, onOpen, onFollow, onClose }: {
  story: OverviewStory;
  usual: UsualOf;
  /** Set while the harness does not answer, and for a story that is gone: nothing counts then. */
  lastSeen: number | null;
  /**
   * It is not among the stories of the Overview any more, and this is how it was last: the Overview does not follow its run any
   * more, no one can read that now, or a later run has the story of its question.
   */
  gone: boolean;
  /** An event of its run was read. Without one it is not known here if it has started, and `startedAt` can be the time of its question. */
  read: boolean;
  onOpen: (story: OverviewStory) => void;
  onFollow: () => void;
  onClose: () => void;
}): React.ReactElement {
  const { key, story_id, title, repo, startedAt, kind, since, back, reason, ask, tokens, visits } = story;
  const offline = lastSeen !== null;
  const over = hasEnded(story) || kind === 'cancelled';
  const [place, more] = placeOf(story, offline, cleanWord(story.round.text));
  const facts = [cleanWord(repo), read && startedAt !== null && `run from ${moment(startedAt)}`, spent(amount(tokens.in), amount(tokens.out))];
  return (
    <section className="ov-box ov-detail" aria-label={`Details of ${story_id}`} tabIndex={-1} data-row={`detail ${key}`} data-testid="overview-detail">
      <div className="ov-tabs">
        <h2>{story_id}</h2>
        <button type="button" className="kb-btn-sm" onClick={onClose}>Close</button>
      </div>
      <div className="ov-told selectable" role="group" aria-label={`What is known of ${story_id}`} tabIndex={0}>
        <p><b>{title}</b></p>
        <p className="soft">{facts.filter(Boolean).join(' · ')}</p>
        {gone && <p className="soft">The Overview does not follow it any more. This is how it was last.</p>}
        <h3>{over ? 'How it ended' : offline ? 'When last seen' : 'Now'}</h3>
        <p className="ov-where">
          {over ? stateText(asShown(story)) : <>{place}{since !== null && <> <Stay story={story} usual={usual} lastSeen={lastSeen} /></>}{more}</>}
        </p>
        {over && since !== null && <p className="soft">{moment(since)}</p>}
        {modelOf(story, offline) && <p className="soft">{modelOf(story, offline)}</p>}
        {!over && back && reason && <p>Came back: {reason}</p>}
        <p className="ov-ways">
          <button type="button" className="btn-primary-sm" data-row={`open ${key}`} aria-disabled={offline || undefined} onClick={() => !offline && onOpen(story)}>
            {ask === 'run' ? 'Decide on the board' : 'Open the story view'}
          </button>
          <button type="button" className="kb-btn-sm" aria-disabled={gone || undefined} onClick={() => !gone && onFollow()}>Follow the output</button>
        </p>
        <h3>Way so far</h3>
        {visits.length === 0 && <p className="soft">{!read ? 'Its journal is not read here.' : over ? 'It did not start.' : offline ? 'It had not started.' : 'It has not started.'}</p>}
        <ol>{visits.map((visit, i) => <Visit key={i} story={story} visit={visit} lastSeen={lastSeen} />)}</ol>
      </div>
    </section>
  );
}
