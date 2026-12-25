/** Usual times (KC-S2.1.18): which runs count, which stays of them, and what the times say. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { headlineAt, isLate, type UsualTimes } from '../../../shared/harness-headline';
import { overviewAt } from '../../../shared/harness-overview';
import type { HarnessRunSummary } from '../../../shared/harness-types';
import { runsToMeasure, staysIn, usualTimes, type Stay } from '../../../shared/harness-usual';
import { DAK, eventsOf, framesOf, KIT, MINUTE, runOf, WAY, type Event, type Stays } from '../fixtures/harness/usualRuns';

const NOW = Date.parse('2026-12-25T03:00:00Z');
const DAY = 24 * 60 * MINUTE;
const STORY = 'KC-S1.9.0';
const run = (events: Event[]) => framesOf('20261224T080000-abcdef', events.sort((a, b) => a[0] - b[0]));
const names = (stays: Stay[]) => stays.map(({ station }) => station);
const seconds = (stays: Stay[]) => stays.map(({ station, ms }) => `${station} ${Math.round(ms / 1000)}`);
const many = (station: Stay['station'], ...minutes: number[]): Stay[] => minutes.map((m) => ({ station, ms: m * MINUTE }));

describe('Usual times (KC-S2.1.18)', () => {
  it('takes the newest 20 finished runs of one repository', () => {
    const entry = (run_id: string, more: Partial<HarnessRunSummary> = {}): HarnessRunSummary =>
      ({ run_id, status: 'done', created_at: new Date(NOW - DAY).toISOString(), stories: { done: 1 }, repos: [KIT], ...more });
    const others = [
      entry('running', { status: 'running' }), entry('paused', { status: 'paused' }), entry('proposal', { status: 'awaiting_approval' }),
      entry('cancelled', { status: 'cancelled' }), entry('other', { repos: [DAK] }), entry('both', { repos: [DAK, KIT] }),
      entry('older harness', { repos: undefined }), entry('newer harness', { status: 'archived' }),
    ];
    const good = Array.from({ length: 25 }, (_, i) => entry(`R${i}`, i % 2 ? { status: 'failed' } : {}));
    expect(runsToMeasure([...others, ...good], KIT, NOW)).toEqual(good.slice(0, 20).map((r) => r.run_id));
    expect(runsToMeasure([...others, ...good], DAK, NOW)).toEqual(['other']);
    const aged = (days: number) => entry(`${days} days`, { created_at: new Date(NOW - days * DAY).toISOString() });
    expect(runsToMeasure([aged(13.9), aged(14.1), aged(40)], KIT, NOW)).toEqual(['13.9 days']);
  });

  it('counts the stays of real runs that ended with a step', () => {
    const recorded: { run_id: string; events: [string, string | null, string, Record<string, unknown>?][] }[] =
      JSON.parse(readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/overview.json'), 'utf8'));
    const staysOf = (id: string, story: string) => {
      const { events } = recorded.find((r) => r.run_id === id)!;
      return seconds(staysIn(framesOf(id, events.filter((e) => e[1] === null || e[1] === story).map(([at, s, type, p]) => [Date.parse(at), `kit.${type}`, s, p]))));
    };
    // The times are those of the journals. A pull request with two changes: neither the hours between them count, nor QA of the first, which failed it.
    expect(staysOf('20261222T101240-88b2f4', 'KC-S1.8.5')).toEqual([
      'setup 11', 'refiner 133', 'planner 120', 'tests 69', 'coder 528', 'qa 166', 'review 387', 'pr 4',
      'coder 283', 'qa 202', 'coder 279', 'qa 192', 'review 362', 'coder 215', 'coder 353', 'qa 224', 'review 210', 'pr 4',
    ]);
    // The Refiner failed three times: only the starts of self-repair count.
    expect(staysOf('20261222T223917-ece16b', 'KC-S4.3.2')).toEqual(['setup 10', 'setup 11', 'setup 16']);
    // Cancelled after 54 min at the Coder.
    expect(staysOf('20261220T105414-c28ff9', 'KC-S1.3.193')).toEqual(['setup 16', 'refiner 137', 'planner 151', 'tests 105']);
    // Its Coder asked a question (74 s) and went on after the answer (71 s).
    expect(staysOf('20261124T143032-a439db', 'KC-S1.3.108').filter((s) => s.startsWith('coder'))).toEqual(['coder 1449', 'coder 77', 'coder 801', 'coder 71']);
  });

  it('leaves out each stay in which the story could not work', () => {
    const whole = eventsOf(STORY, WAY, 0, 'done');
    expect(names(staysIn(run(whole)))).toEqual(['setup', 'refiner', 'planner', 'tests', 'qa', 'review', 'pr']);
    // The Planner is there from 4.2 to 6.2 min, the Test writer to 9.2, QA to 26.2.
    const without = (...more: Event[]) => names(staysIn(run([...whole, ...more])));
    const at = (minutes: number, name: string, story: string | null = null): Event => [minutes * MINUTE, name, story];
    const rest = (...gone: string[]) => ['setup', 'refiner', 'planner', 'tests', 'qa', 'review', 'pr'].filter((s) => !gone.includes(s));
    // Paused while the Planner worked: the Test writer then waited, and began to work at 8 min.
    expect(without(at(5, 'kit.run.run_paused'), at(8, 'kit.run.run_resumed'))).toEqual(rest('planner', 'tests'));
    expect(without(at(5, 'kit.run.run_paused'), at(20, 'kit.run.run_recovered'))).toEqual(rest('planner', 'tests', 'qa'));
    const twice = [at(5, 'kit.run.run_paused'), at(6, 'kit.run.run_resumed'), at(12, 'kit.run.run_paused'), at(14, 'kit.run.run_resumed')];
    expect(without(...twice)).toEqual(rest('planner', 'qa'));
    expect(without(at(5, 'kit.run.run_paused'))).toEqual(['setup', 'refiner']); // nothing says when it went on
    expect(without(at(20, 'kit.run.run_recovered'))).toEqual(rest('qa'));
    expect(without(at(20, 'kit.story.resumed', STORY))).toEqual(rest('qa'));
    expect(without(at(5, 'kit.story.plan_overlap_hold', STORY))).toEqual(rest('planner'));
    expect(without(at(0.1, 'kit.story.waiting_for_devops_slot', STORY))).toEqual(rest('setup'));
    expect(without(at(28, 'kit.story.lane_wait', STORY))).toEqual(rest('review')); // it had waited for a free model
    expect(without(at(10, 'kit.story.heavy_qa_wait', STORY))).toEqual(rest('qa')); // for its turn to run all tests
    expect(without(at(5, 'kit.story.plan_overlap_hold', 'KC-S1.9.1'))).toEqual(rest()); // another story of the run waited
    expect(without(at(5, 'kit.story.kemory_recalled', STORY))).toEqual(rest());

    // A person approved the plan after an hour, and the harness stopped for good while the story was in QA.
    const asked: Stays = [['preparing', 1], ['refining', 1], ['planning', 1], ['awaiting_plan_approval', 60], ['test_writing', 1], ['qa_functional', 9]];
    expect(names(staysIn(run(eventsOf(STORY, asked, 0))))).toEqual(['setup', 'refiner', 'planner', 'tests']);
    expect(staysIn([])).toEqual([]);
  });

  it('gives the middle time, 9 in 10 and when a story is late', () => {
    const times = usualTimes([
      ...many('qa', 20, 3, 17, 90, 12, 18, 25, 16, 19, 30), ...many('review', 5, 1, 4, 2, 3), ...many('coder', 9, 9, 9, 9),
      ...many('pr', 0.1, 0.1, 0.1, 0.1, 0.1),
    ]);
    expect(times).toEqual({
      qa: { usual: 18 * MINUTE, nineInTen: 30 * MINUTE, lateAfter: 60 * MINUTE },
      review: { usual: 3 * MINUTE, nineInTen: 5 * MINUTE, lateAfter: 10 * MINUTE },
      pr: { usual: 0.1 * MINUTE, nineInTen: 0.1 * MINUTE, lateAfter: 2 * MINUTE },
    });
    expect(usualTimes([])).toEqual({});
  });

  it('judges each story by the times of its repository', () => {
    const qa = (lateAfter: number): UsualTimes => ({ qa: { usual: 7 * MINUTE, nineInTen: 12 * MINUTE, lateAfter: lateAfter * MINUTE } });
    const usual = ({ repo }: { repo: string | null }) => (repo === DAK ? qa(24) : repo === KIT ? qa(140) : {});
    const inQa = (repo: string, story: string) => {
      const { reply, frames } = runOf(repo, WAY.slice(0, 5), { since: NOW - 30 * MINUTE, story });
      return overviewAt({ runs: [{ run: reply, frames, readAt: NOW }] }, NOW)[0];
    };
    const [dak, kit, new_] = [inQa(DAK, 'KC-S2.1.9'), inQa(KIT, 'KC-S1.3.9'), inQa('SeKondBrainAILabs/new', 'KC-S9.1.1')];
    expect([dak, kit, new_].map((story) => isLate(story, NOW, usual))).toEqual([true, false, false]);
    expect(isLate(dak, dak.since! + 24 * MINUTE, usual)).toBe(false);
    expect(isLate(dak, dak.since! + 24 * MINUTE + 1, usual)).toBe(true);
    const line = (stories: typeof dak[]) => headlineAt({ stories, now: NOW, usual }).second.filter(({ tone }) => tone === 'late').map(({ text }) => text);
    expect(line([dak, kit, new_])).toEqual(['KC-S2.1.9 takes longer than usual']);
    expect(line([kit, new_])).toEqual([]);
    const alone = (story: typeof dak) => headlineAt({ stories: [story], now: NOW, usual }).rest;
    expect(alone(dak)).toBe(', usual 7 min. Nothing waits, nothing needs you.');
    expect(alone(new_)).toBe('. Nothing waits, nothing needs you.');
  });
});
