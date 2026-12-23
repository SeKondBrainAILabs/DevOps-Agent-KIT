/**
 * Helpers for the stored-session tests: instance lists, a message bus between
 * the real AgentInstanceService and the real window subscription, and the
 * one-by-one replay the app used before, kept as the reference for end states.
 */

import type { AgentState } from '../../../../renderer/store/agentStore';

export type Instance = Record<string, any>;
export interface Message { channel: string; payload: any }

/** A message or an answer reaches the window as a copy (jsdom has no structuredClone). */
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function makeInstance(n: number, over: Instance = {}): Instance {
  const id = n.toString(36).padStart(8, '0');
  const { config, ...rest } = over;
  return {
    id: `inst_${id}`,
    sessionId: `sess_${id}`,
    status: 'closed',
    createdAt: '2026-12-01T00:00:00.000Z',
    worktreePath: undefined,
    ...rest,
    config: {
      agentType: 'custom',
      repoPath: `/repos/repo-${n % 7}`,
      branchName: `story/${id}`,
      baseBranch: 'main',
      taskDescription: `Story ${n}`,
      createdBy: 'mcp',
      ...config,
    },
  };
}

/** Like the live list: nearly all closed, a few with a kept worktree, a few alive. */
export function manyInstances(count: number): Instance[] {
  return Array.from({ length: count }, (_, n) => {
    if (n % 100 === 0) return makeInstance(n, { status: 'waiting', worktreePath: `/wt/${n}` });
    if (n % 100 === 1) return makeInstance(n, { worktreePath: `/wt/${n}` });
    return makeInstance(n);
  });
}

/** Repeatable mix of statuses, agent types, missing branches and repo+branch duplicates. */
export function variedInstances(count: number, seed: number): Instance[] {
  let state = seed;
  const pick = (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * max);
  };
  return Array.from({ length: count }, (_, n) => {
    const repoPath = `/repos/repo-${pick(3)}`;
    const instance = makeInstance(n, {
      status: ['waiting', 'idle', 'running', 'closed', 'completed', 'failed'][pick(6)],
      worktreePath: [undefined, repoPath, `/wt/${n}`][pick(3)],
      reviewRequest: pick(5) === 0 ? { summary: 's', requestedAt: 'now' } : undefined,
      config: {
        repoPath,
        agentType: ['claude', 'codex', 'custom'][pick(3)],
        branchName: pick(12) === 0 ? '' : `branch-${pick(Math.ceil(count / 3))}`,
        baseBranch: ['origin/main', 'main', undefined][pick(3)],
        taskDescription: pick(4) === 0 ? '' : `Story ${n}`,
      },
    });
    if (pick(15) === 0) delete instance.sessionId;
    // Two sessions that share the 8 characters their agent id is made of.
    if (instance.sessionId && pick(10) === 0) instance.sessionId = `sess_00000000_${n}`;
    return instance;
  });
}

/** The messages the app sent before: one session and one agent per instance. */
export function oldReplayMessages(instances: Instance[]): Message[] {
  const messages: Message[] = [];
  for (const instance of instances) {
    if (!instance.sessionId) continue;
    const { config } = instance;
    const agentId = `kanvas-${config.agentType}-${instance.sessionId.replace('sess_', '').slice(0, 8)}`;
    const now = new Date().toISOString();
    messages.push({
      channel: 'session:reported',
      payload: {
        sessionId: instance.sessionId,
        agentId,
        agentType: config.agentType,
        task: config.taskDescription || config.branchName || `${config.agentType} session`,
        branchName: config.branchName,
        baseBranch: (config.baseBranch || 'main').replace(/^origin\//, ''),
        worktreePath:
          instance.worktreePath && instance.worktreePath !== config.repoPath ? instance.worktreePath : undefined,
        repoPath: config.repoPath,
        status: ['completed', 'closed', 'failed'].includes(instance.status)
          ? 'closed'
          : instance.status === 'running' ? 'active' : 'idle',
        created: instance.createdAt,
        updated: now,
        commitCount: 0,
        createdBy: config.createdBy ?? 'ui',
        parentSessionId: config.parentSessionId,
        worktreeStatus: instance.worktreeStatus,
        reviewRequest: instance.reviewRequest,
      },
    });
    messages.push({
      channel: 'agent:registered',
      payload: {
        agentId,
        agentType: config.agentType,
        agentName: `${config.agentType.charAt(0).toUpperCase()}${config.agentType.slice(1)} (${config.repoPath.split('/').pop()})`,
        version: '1.0.0',
        pid: process.pid,
        startedAt: instance.createdAt,
        repoPath: config.repoPath,
        capabilities: ['code-generation', 'file-editing'],
        sessions: [instance.sessionId],
        lastHeartbeat: now,
        isAlive: instance.status === 'running',
      },
    });
  }
  return messages;
}

export type SessionMaps = Pick<AgentState, 'reportedSessions' | 'agents'>;

/** The store's former handling of one message, copied unchanged from before the batch. */
export function oldApply(state: SessionMaps, { channel, payload }: Message): SessionMaps {
  const newAgents = new Map(state.agents);
  if (channel === 'agent:registered') {
    newAgents.set(payload.agentId, payload);
    return { ...state, agents: newAgents };
  }
  const session = payload;
  const newSessions = new Map(state.reportedSessions);
  if (session.branchName && session.repoPath) {
    for (const [sid, existing] of state.reportedSessions) {
      if (sid !== session.sessionId &&
          existing.branchName === session.branchName &&
          existing.repoPath === session.repoPath) {
        newSessions.delete(sid);
        const staleAgent = newAgents.get(existing.agentId);
        if (staleAgent) {
          newAgents.set(existing.agentId, {
            ...staleAgent,
            sessions: staleAgent.sessions.filter((s) => s !== sid),
          });
        }
      }
    }
  }
  newSessions.set(session.sessionId, session);
  const agent = newAgents.get(session.agentId);
  if (agent && !agent.sessions.includes(session.sessionId)) {
    newAgents.set(session.agentId, { ...agent, sessions: [...agent.sessions, session.sessionId] });
  }
  return { reportedSessions: newSessions, agents: newAgents };
}

/** Both maps as ordered lists, without the time stamps every replay renews. */
export function endState({ reportedSessions, agents }: SessionMaps) {
  return {
    sessions: Array.from(reportedSessions, ([id, { updated: _u, ...rest }]) => [id, rest]),
    agents: Array.from(agents, ([id, { lastHeartbeat: _h, ...rest }]) => [id, rest]),
  };
}

/** window.api as the subscription needs it; `deliver` plays one message from the main process. */
export function fakeWindowApi(list: () => Promise<any>) {
  const listeners = new Map<string, (payload: any) => void>();
  const on = (channel: string) => (callback: (payload: any) => void) => {
    listeners.set(channel, callback);
    return () => listeners.delete(channel);
  };
  const api = {
    agent: {
      list: async () => ({ success: true, data: [] }),
      onRegistered: on('agent:registered'),
      onUnregistered: on('agent:unregistered'),
      onHeartbeat: on('agent:heartbeat'),
      onStatusChanged: on('agent:status-changed'),
      onSessionReported: on('session:reported'),
      onSessionsReported: on('sessions:reported'),
      onActivityReported: on('activity:reported'),
    },
    instance: { list },
  };
  return {
    api,
    deliver: ({ channel, payload }: Message) => listeners.get(channel)?.(copy(payload)),
  };
}

/**
 * window.api for the whole App on the real service. Deletes go to the same
 * service calls as in electron/ipc/index.ts. A merge succeeds. Everything the
 * test does not care about answers "not successful".
 */
export function fakeAppApi(main: any, over: Record<string, any> = {}) {
  const { api, deliver } = fakeWindowApi(async () => copy(main.listInstances()));
  const known: Record<string, any> = {
    ...api,
    app: { getVersion: async () => '0.0.0' },
    config: { get: async () => ({ success: true, data: true }) },
    merge: {
      preview: async () => ({
        success: true,
        data: { canMerge: true, hasConflicts: false, conflictingFiles: [], filesChanged: [], commitCount: 1, aheadBy: 1, behindBy: 0 },
      }),
      execute: async () => ({ success: true, data: { success: true, message: 'Merged' } }),
    },
    instance: {
      ...api.instance,
      delete: async (instanceId: string) => main.deleteInstance(instanceId),
      deleteSession: async (sessionId: string, repoPath?: string) => main.deleteSessionById(sessionId, repoPath),
      ...over.instance,
    },
  };
  const namespace = (own: Record<string, any> = {}) =>
    new Proxy(own, {
      get: (target, name: string) =>
        name in target ? target[name] : /^on[A-Z]/.test(name) ? () => () => {} : async () => ({ success: false }),
    });
  const namespaces = new Map<string, any>();
  const whole = new Proxy({}, {
    get: (_target, name: string) => {
      if (!namespaces.has(name)) namespaces.set(name, namespace(known[name]));
      return namespaces.get(name);
    },
  });
  return { api: whole, deliver };
}
