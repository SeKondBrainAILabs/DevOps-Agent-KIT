/**
 * The usual times of the repositories with a story at work (KC-S2.1.18). They change once when all runs of
 * a repository are read, and again when a run ends.
 */

import { useMemo } from 'react';
import type { UsualOf } from '../../shared/harness-headline';
import type { OverviewStory } from '../../shared/harness-overview';
import { runsToMeasure, staysIn, usualTimes } from '../../shared/harness-usual';
import type { HarnessLive } from './useHarnessLive';
import { useRunEvents } from './useRunEvents';

export function useUsualTimes({ status, list }: HarnessLive, stories: OverviewStory[]): UsualOf {
  const atWork = [...new Set(stories.flatMap(({ kind, repo }) => (kind === 'work' && repo ? [repo] : [])))].sort().join('\n');
  const runs = useMemo(
    () => new Map(atWork.split('\n').filter(Boolean).map((repo) => [repo, runsToMeasure(list, repo, Date.now())])),
    [list, atWork],
  );
  const stays = useRunEvents([...runs.values()].flat(), status === 'ready', staysIn);
  const times = useMemo(
    () => new Map([...runs].map(([repo, ids]) => [repo, usualTimes(ids.flatMap((id) => stays.get(id) ?? []))])),
    [stays, runs],
  );
  return ({ repo }) => times.get(repo ?? '') ?? {};
}
