/**
 * How a stored agent instance is reported to the window.
 *
 * Shared by the main process (window load, and every later change of a session)
 * and the window's own first load, so both describe a session the same way.
 */

import type { AgentInfo, SessionReport } from './agent-protocol';
import type { AgentInstance } from './types';
import { INACTIVE_INSTANCE_STATUSES } from './instance-status';

export type ReportedAgent = AgentInfo & {
  isAlive: boolean;
  sessions: string[];
  lastHeartbeat?: string;
  repoPath?: string;
};

/** One stored session as the window receives it. The session applies first, then the agent. */
export interface StoredSessionEntry {
  session: SessionReport;
  agent: ReportedAgent;
}

/** The repo + branch a session occupies, or null when it has none. */
export function branchKey(at: { repoPath?: string; branchName?: string } | undefined): string | null {
  return at?.repoPath && at.branchName ? `${at.repoPath}\u0000${at.branchName}` : null;
}

/**
 * Build the entries for `instances`, in the same order.
 *
 * `updated` is not a real change time, but the sidebar sorts on it. It rises by
 * 1 ms per entry and ends at `now`, so later instances still sort first although
 * the whole list is built within a few milliseconds.
 *
 * A damaged record without an agent type or repository path gets a stand-in, so
 * that it cannot keep the whole list out of the window.
 */
export function buildStoredSessionEntries(
  instances: AgentInstance[],
  pid: number,
  now: number = Date.now()
): StoredSessionEntry[] {
  const stored = instances.filter((i) => i.sessionId && i.config);
  return stored.map((instance, index) => {
    const { config } = instance;
    const sessionId = instance.sessionId!;
    const agentType = config.agentType || 'custom';
    const agentId = `kanvas-${agentType}-${sessionId.replace('sess_', '').slice(0, 8)}`;
    const repoName = (config.repoPath || 'unknown').replace(/\/+$/, '').split('/').pop() || '';
    const updated = new Date(now - (stored.length - 1 - index)).toISOString();

    const session: SessionReport = {
      sessionId,
      agentId,
      agentType,
      task: config.taskDescription || config.branchName || `${agentType} session`,
      branchName: config.branchName,
      baseBranch: (config.baseBranch || 'main').replace(/^origin\//, ''), // The branch this session was created from (merge target)
      // Only expose worktreePath when a real git worktree exists (distinct from repoPath).
      // Falling back to repoPath makes worktreePath === repoPath, which confuses the
      // conflict-resolution modal into running git ops on the root instead of the worktree.
      worktreePath: instance.worktreePath && instance.worktreePath !== config.repoPath
        ? instance.worktreePath
        : undefined,
      repoPath: config.repoPath,
      // Report terminal statuses honestly. This used to flatten EVERY status
      // to 'active' or 'idle', so a closed session was re-emitted as 'idle'
      // and looked alive — at fan-out the sidebar filled with sessions that
      // had already been torn down.
      status: INACTIVE_INSTANCE_STATUSES.has(instance.status as string)
        ? 'closed'
        : (instance.status as string) === 'running'
          ? 'active'
          : 'idle',
      created: instance.createdAt,
      updated,
      commitCount: 0,
      // Lineage + origin, so the sidebar can distinguish an agent-created
      // session from one the user made, and nest children under parents.
      createdBy: config.createdBy ?? 'ui',
      parentSessionId: config.parentSessionId,
      worktreeStatus: instance.worktreeStatus,
      reviewRequest: instance.reviewRequest,
    };

    const agent: ReportedAgent = {
      agentId,
      agentType,
      agentName: `${agentType.charAt(0).toUpperCase()}${agentType.slice(1)} (${repoName})`,
      version: '1.0.0',
      pid,
      startedAt: instance.createdAt,
      repoPath: config.repoPath,
      capabilities: ['code-generation', 'file-editing'] as AgentInfo['capabilities'],
      sessions: [sessionId],
      lastHeartbeat: updated,
      isAlive: (instance.status as string) === 'running',
    };

    return { session, agent };
  });
}

/**
 * The instances to send when `changed` changed, in stored order.
 *
 * The window shows one session per repo + branch, the last one it was told
 * about. So when a changed session is not the last stored one on its branch,
 * the last one is sent after it; alone, the older session would replace it.
 * A changed session that is no longer in `all` was deleted: only the last one
 * left on its branch is sent, because the deleted one may have hidden it.
 */
export function instancesToReport(
  all: AgentInstance[],
  changed: AgentInstance[]
): AgentInstance[] {
  const send = new Set(changed);
  const branches = new Set(changed.map((i) => branchKey(i.config)).filter(Boolean));
  const lastOnBranch = new Map<string, AgentInstance>();
  for (const instance of all) {
    const key = instance.sessionId ? branchKey(instance.config) : null;
    if (key && branches.has(key)) lastOnBranch.set(key, instance);
  }
  for (const instance of lastOnBranch.values()) send.add(instance);
  return all.filter((instance) => send.has(instance));
}
