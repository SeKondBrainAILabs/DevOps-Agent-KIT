/**
 * What the terminal of the Coding tab says (KC-S2.1.15), on the recorded runs of the fixture of KC-S2.1.10 and on
 * a few rows by hand, with payloads as the harness writes them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logLines } from '../../../shared/harness-log';
import { JOURNAL_ONLY, MARKS, journalOf, notStartedText, pathOf, stateText, wordOf } from '../../../shared/harness-output';
import { STATION_NAMES, overviewAt } from '../../../shared/harness-overview';
import type { OverviewRun, OverviewStory } from '../../../shared/harness-overview';

type Row = [time: string, story: string | null, type: string, payload?: Record<string, unknown>];
type Reply = [time: string, story: string | null, state: string, reason?: string];
interface Recorded { run_id: string; created_at: string; stories: string[]; events: Row[]; replies: Reply[] }

const recorded: Recorded[] = JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
const real = (part: string) => recorded.find(({ run_id }) => run_id.includes(part))!;

/** A run as the app holds it at `now`. */
function entryAt({ run_id, created_at, stories, events, replies }: Recorded, now: number): OverviewRun {
  const past = replies.filter(([time]) => Date.parse(time) <= now);
  const last = (id: string | null) => past.filter(([, story]) => story === id).pop();
  return {
    readAt: now,
    run: {
      run_id, created_at, status: last(null)?.[2] ?? 'running', role_totals: {}, totals: { sessions: 0, tokens_in: 0, tokens_out: 0, cost: 0 },
      stories: stories.map((story_id) => ({ story_id, title: `Title of ${story_id}`, state: last(story_id)?.[2] ?? 'queued', reason: last(story_id)?.[3] ?? '' })),
    },
    frames: events.filter(([time]) => Date.parse(time) <= now).map(([timestamp, story, type, payload], i) => ({
      schema_version: '1', event: 'feature_bus', event_id: `${run_id}#${i}`, timestamp,
      data: { run_id, event_type: `kit.${type}`, timestamp, correlation_id: story, payload: { ...(story ? { story_id: story } : {}), ...payload } },
    })),
  };
}

/** A story at `moment`, and what the terminal says of it. */
function look(run: Recorded, moment: string, id = run.stories[0]) {
  const now = Date.parse(moment);
  const entry = entryAt(run, now);
  const story = overviewAt({ runs: [entry] }, now).find(({ story_id }) => story_id === id)!;
  return { now, story, ...journalOf(story, entry, now) };
}
const ID = 'KC-S9.1.1';
/** A run of one story by hand; the times are seconds after 10:00. */
const at = (seconds: number) => new Date(Date.parse('2026-12-23T10:00:00Z') + seconds * 1000).toISOString();
const byHand = (rows: [number, string, Record<string, unknown>?][], replies: [number, string | null, string, string?][] = []): Recorded => ({
  run_id: '20261223T100000-abc123', created_at: at(0), stories: [ID],
  events: rows.map(([seconds, type, payload]) => [at(seconds), type.startsWith('run.') ? null : ID, type, payload]),
  replies: [[at(0), null, 'running'], ...replies.map(([seconds, ...rest]): Reply => [at(seconds), ...rest])],
});
const names = ({ visits }: ReturnType<typeof look>) => visits.map(({ mark, name }) => `${MARKS[mark][0]} ${name}`.trim());
const step = (story: OverviewStory) => pathOf(story).map(({ mark, name, times }) => `${mark ?? ''} ${name}${times > 1 ? ` ×${times}` : ''}`.trim());

describe('harness-output', () => {
  it('puts each line in the visit in which it was written', () => {
    const seen = look(real('88b2f4'), '2026-12-22T13:41:20Z');
    expect(names(seen)).toEqual([
      '✓ Set up', '✓ Refiner', '✓ Planner', '✓ Test writer', '✓ Coder', '✓ QA', '✓ Review', '✓ Pull request',
      '✓ Coder, round 1 of the change', '← QA, round 1 of the change', '✓ Coder, round 2 of the change',
      '✓ QA, round 2 of the change', '← Review, round 2 of the change', '✓ Coder, round 3 of the change', '✗ QA, round 3 of the change',
    ]);
    const said = seen.visits.map(({ lines }) => lines.map(({ text }) => text));
    expect(said.slice(7, 11)).toEqual([
      ['moves to Pull request', 'pull request opened', 'a change to the open pull request is asked for'],
      ['goes back to the Coder to change the open pull request', 'Coder finished on kit-builder, 1,149,723 tokens in'],
      ['moves to QA', 'QA: 4 checks failed'],
      ['QA sends it back to the Coder', 'Coder finished on kit-builder, 1,205,818 tokens in'],
    ]);
    expect(said[14]).toEqual(['moves to QA', 'QA: 3 criteria failed', 'the change to the pull request failed']);
    expect(seen.visits[14].lines[1].detail).toBe('AC12, AC13, AC14');

    // Self-repair starts a story again at Set up.
    const again = look(real('ece16b'), '2026-12-22T22:46:40Z');
    expect(again.visits.slice(1).map(({ name, lines }) => [name, ...lines.map(({ text }) => text)])).toEqual([
      ['Refiner', 'moves to Refiner', 'failed in Refiner', 'self-repair looks at the failure', 'self-repair runs it again'],
      ['Set up, try 2', 'starts again'],
      ['Refiner, try 2', 'moves to Refiner'],
    ]);
    // The end of the run says at once that a question stays open.
    const asked = byHand([[1, 'story.story_started'], [5, 'phase.start', { phase: 'CODE' }], [9, 'phase.end', { phase: 'CODE', next_state: 'blocked', reason: 'coder is blocked' }]]);
    const last = () => look(asked, at(10)).lines.pop()!.text;
    const before = last();
    asked.events.push([at(9.5), null, 'run.terminal', { status: 'done' }]);
    expect([before, last()]).toEqual(['the Coder is blocked, self-repair looks at it', 'waits for your answer: the Coder is blocked']);

    // The last word of a station and the first of the next one can have the same time: their order counts.
    const both = byHand([
      [1, 'story.story_started'], [5, 'phase.start', { phase: 'REFINE' }], [9, 'story.readiness', { score: 90, threshold: 70 }],
      [9, 'phase.end', { phase: 'REFINE', next_state: 'planning' }], [9, 'phase.start', { phase: 'PLAN' }], [9, 'story.lane_wait', { role: 'planner', seconds: 3, model: 'kit-builder-large' }],
    ]);
    // Another story of the run arrives somewhere in that moment too.
    both.events.splice(2, 0, [at(9), 'KC-S9.1.2', 'phase.start', { phase: 'CODE' }]);
    const quick = look(both, at(20));
    expect(quick.visits.map(({ lines }) => lines.map(({ text }) => text))).toEqual([
      ['starts'], ['moves to Refiner', 'card is ready: 90% (needs 70%)'], ['moves to Planner', 'the Planner waited 3 s for its turn on kit-builder-large'],
    ]);
  });

  it('gives every visit of the recorded runs the round and the times of overviewAt', () => {
    let visits = 0;
    const signs = new Set<string>();
    for (const run of recorded) {
      for (const [moment] of run.events) {
        for (const id of run.stories) {
          const { story, visits: mine, lines } = look(run, moment, id);
          expect(mine.map(({ name, from, to }) => [name, from, to])).toEqual(
            story.visits.map(({ station, round, from, to }) => [STATION_NAMES[station!] + (round.text && `, ${round.text}`), from, to]));
          // No line is lost or doubled, and none is of another story.
          expect(mine.flatMap((visit) => visit.lines)).toEqual(lines);
          expect(new Set(lines.map(({ story_id }) => story_id)).size).toBeLessThanOrEqual(1);
          story.visits.forEach(({ sessions, to }, i) => {
            if (to !== null && sessions.length && !sessions.some(({ end }) => end === 'finished')) expect(mine[i].mark).not.toBe('tick');
            signs.add(mine[i].mark);
          });
          visits += mine.length;
        }
      }
    }
    expect(visits).toBeGreaterThan(500);
    expect([...signs].sort()).toEqual(['back', 'cross', 'dash', 'now', 'open', 'tick', 'you']);
  });

  it('gives no tick to what was stopped, failed or waits for the user', () => {
    expect(names(look(real('c28ff9'), '2026-12-20T11:56:00Z')).pop()).toBe('– Coder, round 3');
    expect(names(look(real('ece16b'), '2026-12-22T22:45:30Z'))).toEqual(['✓ Set up', '✗ Refiner']);
    expect(names(look(real('a439db'), '2026-11-24T16:04:00Z', 'KC-S1.3.108')).pop()).toBe('! Coder, round 4');
    const rows: [number, string, Record<string, unknown>?][] = [
      [1, 'story.story_started'], [5, 'phase.start', { phase: 'CODE' }],
      [90, 'story.session', { role: 'coder', model: 'kit-builder', step: 'coding:1:coder', timed_out: true, error: 'no answer in time', seconds: 85, tokens_in: 9000, tokens_out: 0 }],
    ];
    expect(look(byHand([...rows, [91, 'phase.start', { phase: 'QA_FUNC' }]]), at(95)).visits.map(({ mark }) => mark)).toEqual(['tick', 'open', 'now']);
    const paused = look(byHand([...rows, [92, 'run.run_paused']], [[92, null, 'paused']]), at(95));
    expect([paused.story.kind, paused.visits[1].mark]).toEqual(['paused', 'still']);
    expect(Object.entries(MARKS).filter(([, [sign]]) => sign === '✓').map(([mark]) => mark)).toEqual(['tick']);
    // Only the words that speak of the present have one for the past.
    const both = [MARKS.now, MARKS.still, MARKS.you, MARKS.dash].map((mark) => [wordOf(mark, null), wordOf(mark, 1)]);
    expect(both).toEqual([['now', 'there when last seen'], ['still there', 'there when last seen'], ['waits for you', 'waited for you'], ['stopped', 'stopped']]);
    const strange = look(byHand([...rows, [92, 'phase.end', { phase: 'CODE', next_state: 'polishing at 192.168.7.20' }]]), at(95));
    expect(strange.visits[2]).toMatchObject({ name: expect.stringMatching(/^polishing at (?!192)/), mark: 'still' });
  });

  it('gives the path from Set up to Pull request with the same marks', () => {
    const { story } = look(real('88b2f4'), '2026-12-22T13:41:20Z');
    expect(step(story)).toEqual([
      'tick Set up', 'tick Refiner', 'tick Planner', 'policy Plan gate', 'tick Test writer', 'tick Coder ×4', 'cross QA ×4', 'back Review ×2', 'tick Pull request',
    ]);
    const qa = pathOf(story)[6];
    expect([qa.since, qa.ms]).toEqual([null, story.visits.filter(({ station }) => station === 'qa').reduce((sum, v) => sum + v.to! - v.from, 0)]);
    expect(qa.ms).toBeGreaterThan(11 * 60_000);
    // Its card brought the code, so it never was at the Coder.
    const card = look(real('1be200'), '2026-12-22T10:40:00Z');
    expect(step(card.story)).toEqual(['tick Set up', 'tick Refiner', 'tick Planner', 'policy Plan gate', 'tick Test writer', 'skipped Coder', 'now QA', 'Review', 'Pull request']);
    expect(pathOf(card.story)[6]).toMatchObject({ since: card.story.since, ms: 0, times: 1 });
    expect(step(look(real('c28ff9'), '2026-12-20T11:56:00Z').story)).toContain('dash Coder');
    // Self-repair starts it again with its plan: the gate was not passed in a way that is known.
    expect(step(look(byHand([[1, 'story.story_started'], [5, 'phase.start', { phase: 'TEST_WRITE' }]]), at(9)).story).slice(0, 5)).toEqual([
      'tick Set up', 'skipped Refiner', 'skipped Planner', 'skipped Plan gate', 'now Test writer',
    ]);
  });

  it('says of a story that has not started why it waits, and since when', () => {
    const { story, visits, lines, now } = look(real('88b2f4'), '2026-12-22T10:24:41Z');
    expect([visits, lines]).toEqual([[], []]);
    const soon = 'The lines of its journal appear here as soon as it starts.';
    const text = (over: Partial<OverviewStory> = {}, lastSeen: number | null = null, places: { used: number; limit: number } | null = null) =>
      notStartedText({ ...story, ...over }, now, lastSeen, places);
    expect(text()).toEqual(['KC-S1.8.5 has not started.', `It waits 12 min. The harness does not say why. ${soon}`]);
    expect(text({}, null, { used: 5, limit: 5 })[1]).toBe(`It waits 12 min. 5 of 5 places are in use. ${soon}`);
    expect(text({}, null, { used: 4, limit: 5 })[1]).toContain('does not say why');
    expect(text({ reason: 'waiting on KC-S1.8.4' }, null, { used: 5, limit: 5 })[1]).toBe(`It waits 12 min. Waiting on KC-S1.8.4. ${soon}`);
    expect(text({ kind: 'paused', reason: '' })[1]).toBe(`It waits 12 min. Its run is paused. ${soon}`);
    expect(text({ kind: 'needs_you', ask: 'run', reason: 'its run waits for your approval', since: null })[1]).toBe(`Its run waits for your approval. ${soon}`);
    expect(text({ kind: 'cancelled', reason: 'its run was cancelled' })).toEqual(['KC-S1.8.5 did not start.', 'Its run was cancelled.']);
    expect(text({ kind: 'work' })).toEqual(['No line of the journal of KC-S1.8.5 has come yet.', '']);
    // Offline the clock stands and nothing is said of the present.
    expect(text({ reason: 'waiting on KC-S1.8.4' }, now - 60_000, { used: 5, limit: 5 })).toEqual(['KC-S1.8.5 had not started when last seen.', 'It had waited 11 min.']);
  });

  it('says how a story ended or what it waits for', () => {
    const { story } = look(real('88b2f4'), '2026-12-22T13:02:00Z');
    const text = (over: Partial<OverviewStory>) => stateText({ ...story, ...over });
    const change = (state: 'revised' | 'failed' | 'refused' | 'cancelled') => ({ number: 1, state });
    expect([
      text({ pr_url: 'https://github.com/o/r/pull/7' }), text({}), text({ change: change('revised') }),
      text({ kind: 'failed', reason: 'refiner session failed' }), text({ kind: 'failed', change: change('failed'), reason: 'no green after 3 fix rounds' }),
      text({ kind: 'cancelled', reason: 'its run was cancelled' }), text({ kind: 'cancelled', change: change('refused'), reason: 'it is closed' }),
      text({ kind: 'cancelled', change: change('failed'), reason: '' }),
      text({ kind: 'needs_you', ask: 'plan' }), text({ kind: 'needs_you', ask: 'answer', reason: 'coder is blocked' }),
      text({ kind: 'needs_you', ask: 'run' }), text({ kind: 'needs_you', ask: 'resume_change' }),
      text({ kind: 'waiting', reason: 'your answer is in' }), text({ kind: 'paused' }), text({ kind: 'unknown', rawState: 'polishing' }),
    ]).toEqual([
      'This story is finished: its pull request was opened.', 'This story is finished.', 'This story is finished: its pull request was changed.',
      'This story failed: refiner session failed.', 'The change to its pull request failed: no green after 3 fix rounds.',
      'This story was cancelled: its run was cancelled.', 'The change to its pull request was refused: it is closed.',
      'The change to its pull request was stopped.',
      'Waits for you to approve the plan.', 'Waits for your answer.', 'Waits for you to approve its run.',
      'The change to its pull request was interrupted. It waits for you to resume it.',
      'Waits: your answer is in.', 'Its run is paused.', 'The harness calls its state "polishing", which this app does not know.',
    ]);
    expect(stateText(look(real('ece16b'), '2026-12-22T22:45:30Z').story)).toBe('Waits: self-repair runs it again after a pause.');
  });

  it('cleans every text of the harness and promises no output', () => {
    const { story, now } = look(real('88b2f4'), '2026-12-22T13:02:00Z');
    const reason = 'DevOps Agent not reachable at 192.168.7.20: /home/ann/work/kit/run.py';
    const over = { ...story, visits: [], reason, rawState: reason };
    const texts = [
      stateText({ ...over, kind: 'failed' }), stateText({ ...over, kind: 'waiting' }), stateText({ ...over, kind: 'cancelled' }), stateText({ ...over, kind: 'unknown' }),
      notStartedText({ ...over, kind: 'waiting' }, now, null, null)[1], notStartedText({ ...over, kind: 'cancelled' }, now, null, null)[1],
    ];
    for (const text of texts) {
      expect(text).toContain('run.py');
      expect(text).not.toMatch(/192\.168|\/home/);
    }
    expect(JOURNAL_ONLY).toBe('The harness does not send output yet. These are the lines of its journal. The output of a check or a session is not visible while it runs.');
    expect(texts.join(' ')).not.toMatch(/output/i);
  });

  it('names three stories of a run and counts the fourth, and opens a pull request once', () => {
    const run = byHand([
      [1, 'run.run_submitted', { stories: ['KC-S9.1.1', 'KC-S9.1.2', 'KC-S9.1.3', 'KC-S9.1.4'] }],
      [2, 'story.pr_opened', { url: 'https://git.example/pull/12' }],
      // A change that goes on after a restart of the harness has no revise_started.
      [3, 'story.revise_requested', { number: 1, resumed: true }], [3, 'story.revise_resumed', { number: 1, from_state: 'coding' }],
      [4, 'phase.start', { phase: 'CODE' }], [9, 'phase.end', { phase: 'CODE', next_state: 'pr_open' }], [9, 'story.pr_opened', { url: 'https://git.example/pull/12' }],
    ]);
    run.stories = ['KC-S9.1.1', 'KC-S9.1.2', 'KC-S9.1.3', 'KC-S9.1.4'];
    const lines = logLines(entryAt(run, Date.parse(at(10))), Date.parse(at(10)));
    expect(lines[0]).toMatchObject({ who: 'KC-S9.1.1, KC-S9.1.2, KC-S9.1.3 and 1 more', text: 'run submitted, 4 stories' });
    expect(lines.slice(1).map(({ text }) => text)).toEqual([
      'pull request #12 opened', 'a change to the open pull request is asked for',
      'goes back to the Coder to change the open pull request', 'moves to Pull request',
    ]);
  });
});
