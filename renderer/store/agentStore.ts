/**
 * Agent Store
 * Manages state for agents that report into Kanvas
 * Kanvas is a DASHBOARD - it monitors agents, not the other way around
 */

import { create } from 'zustand';
import type { AgentInfo, SessionReport, AgentActivityReport } from '../../shared/agent-protocol';
import { branchKey } from '../../shared/stored-sessions';

interface RegisteredAgent extends AgentInfo {
  isAlive: boolean;
  sessions: string[];
  lastHeartbeat?: string;
}

/** What a session or agent message carries. The session applies first, then the agent. */
export interface AgentReport {
  session?: SessionReport;
  agent?: RegisteredAgent;
}

/**
 * Apply reports in order on one copy of the maps. The result is the same as one
 * store update per report, without copying and scanning every session each time.
 */
function applyReports(
  state: AgentState,
  reports: AgentReport[]
): Pick<AgentState, 'reportedSessions' | 'agents'> {
  const reportedSessions = new Map(state.reportedSessions);
  const agents = new Map(state.agents);

  // Which sessions sit on the branches being reported. Only those are indexed,
  // so one report stays cheap with thousands of sessions present.
  const branches = new Set(reports.map((r) => r.session?.branchName));
  const idsByBranch = new Map<string, Set<string>>();
  const index = (session: SessionReport) => {
    const key = branchKey(session);
    if (!key) return;
    const ids = idsByBranch.get(key);
    if (ids) ids.add(session.sessionId);
    else idsByBranch.set(key, new Set([session.sessionId]));
  };
  for (const session of reportedSessions.values()) {
    if (branches.has(session.branchName)) index(session);
  }

  for (const { session, agent: registered } of reports) {
    if (session) {
      // Dedupe by repo + branch. A "Restart" creates a brand-new sessionId that
      // reuses the same branch; without this we'd show two rows on the same branch
      // (e.g. "1-31eb" and "2-31eb"). Two live sessions on one branch is invalid
      // anyway — git can't check out a branch in two worktrees — so drop any prior
      // session on the same repo+branch and keep the one being added (the newest).
      const key = branchKey(session);
      for (const sid of (key && idsByBranch.get(key)) || []) {
        if (sid === session.sessionId) continue;
        const stale = reportedSessions.get(sid)!;
        reportedSessions.delete(sid);
        idsByBranch.get(key!)!.delete(sid);
        // Also drop the stale id from its agent's session list.
        const staleAgent = agents.get(stale.agentId);
        if (staleAgent) {
          agents.set(stale.agentId, {
            ...staleAgent,
            sessions: staleAgent.sessions.filter((s) => s !== sid),
          });
        }
      }

      // A session reported again on another branch leaves its old one.
      const previousKey = branchKey(reportedSessions.get(session.sessionId));
      if (previousKey && previousKey !== key) {
        idsByBranch.get(previousKey)?.delete(session.sessionId);
      }
      reportedSessions.set(session.sessionId, session);
      index(session);

      // Update agent's session list
      const agent = agents.get(session.agentId);
      if (agent && !agent.sessions.includes(session.sessionId)) {
        agents.set(session.agentId, {
          ...agent,
          sessions: [...agent.sessions, session.sessionId],
        });
      }
    }
    if (registered) agents.set(registered.agentId, registered);
  }

  return { reportedSessions, agents };
}

export interface AgentState {
  agents: Map<string, RegisteredAgent>;
  reportedSessions: Map<string, SessionReport>;
  recentActivity: AgentActivityReport[];
  selectedAgentId: string | null;
  selectedAgentType: string | null;  // For grouped agent view
  selectedSessionId: string | null;  // For session detail view
  viewedCommitCounts: Map<string, number>;  // sessionId → commitCount at last view
  lastRebaseTimes: Map<string, { success: boolean; timestamp: string; message: string }>;
  isInitialized: boolean;

  // Actions
  setLastRebaseTime: (sessionId: string, data: { success: boolean; timestamp: string; message: string }) => void;
  setAgents: (agents: RegisteredAgent[]) => void;
  addAgent: (agent: RegisteredAgent) => void;
  removeAgent: (agentId: string) => void;
  updateAgentStatus: (agentId: string, isAlive: boolean, lastHeartbeat?: string) => void;
  updateAgentHeartbeat: (agentId: string, timestamp: string) => void;

  /** Apply many session and agent reports, in order, as one store update. */
  addReports: (reports: AgentReport[]) => void;
  addReportedSession: (session: SessionReport) => void;
  removeReportedSession: (sessionId: string) => void;
  updateReportedSession: (sessionId: string, updates: Partial<SessionReport>) => void;

  addActivity: (activity: AgentActivityReport) => void;
  clearActivity: () => void;

  setSelectedAgent: (agentId: string | null) => void;
  setSelectedAgentType: (agentType: string | null) => void;
  setSelectedSession: (sessionId: string | null) => void;
  setInitialized: (initialized: boolean) => void;
}

export const useAgentStore = create<AgentState>((set) => ({
  agents: new Map(),
  reportedSessions: new Map(),
  recentActivity: [],
  selectedAgentId: null,
  selectedAgentType: null,
  selectedSessionId: null,
  viewedCommitCounts: new Map(),
  lastRebaseTimes: new Map(),
  isInitialized: false,

  setLastRebaseTime: (sessionId, data) =>
    set((state) => {
      const newMap = new Map(state.lastRebaseTimes);
      newMap.set(sessionId, data);
      return { lastRebaseTimes: newMap };
    }),

  setAgents: (agents) =>
    set({
      agents: new Map(agents.map((a) => [a.agentId, a])),
    }),

  addAgent: (agent) =>
    set((state) => {
      const newAgents = new Map(state.agents);
      newAgents.set(agent.agentId, agent);
      return { agents: newAgents };
    }),

  removeAgent: (agentId) =>
    set((state) => {
      const newAgents = new Map(state.agents);
      newAgents.delete(agentId);
      return {
        agents: newAgents,
        selectedAgentId: state.selectedAgentId === agentId ? null : state.selectedAgentId,
      };
    }),

  updateAgentStatus: (agentId, isAlive, lastHeartbeat) =>
    set((state) => {
      const agent = state.agents.get(agentId);
      if (!agent) return state;

      const newAgents = new Map(state.agents);
      newAgents.set(agentId, {
        ...agent,
        isAlive,
        lastHeartbeat: lastHeartbeat || agent.lastHeartbeat,
      });
      return { agents: newAgents };
    }),

  updateAgentHeartbeat: (agentId, timestamp) =>
    set((state) => {
      const agent = state.agents.get(agentId);
      if (!agent) return state;

      const newAgents = new Map(state.agents);
      newAgents.set(agentId, {
        ...agent,
        lastHeartbeat: timestamp,
        isAlive: true,
      });
      return { agents: newAgents };
    }),

  addReports: (reports) => set((state) => applyReports(state, reports)),

  addReportedSession: (session) => set((state) => applyReports(state, [{ session }])),

  removeReportedSession: (sessionId) =>
    set((state) => {
      const session = state.reportedSessions.get(sessionId);
      const newSessions = new Map(state.reportedSessions);
      newSessions.delete(sessionId);

      // Update agent's session list
      if (session) {
        const agent = state.agents.get(session.agentId);
        if (agent) {
          const newAgents = new Map(state.agents);
          newAgents.set(session.agentId, {
            ...agent,
            sessions: agent.sessions.filter((id) => id !== sessionId),
          });
          return { reportedSessions: newSessions, agents: newAgents };
        }
      }

      return { reportedSessions: newSessions };
    }),

  updateReportedSession: (sessionId, updates) =>
    set((state) => {
      const session = state.reportedSessions.get(sessionId);
      if (!session) return state;

      const newSessions = new Map(state.reportedSessions);
      newSessions.set(sessionId, { ...session, ...updates });
      return { reportedSessions: newSessions };
    }),

  addActivity: (activity) =>
    set((state) => ({
      recentActivity: [activity, ...state.recentActivity].slice(0, 50), // Keep last 50 (reduced from 100 for performance)
    })),

  clearActivity: () =>
    set({ recentActivity: [] }),

  setSelectedAgent: (agentId) =>
    set({ selectedAgentId: agentId }),

  setSelectedAgentType: (agentType) =>
    set({ selectedAgentType: agentType, selectedSessionId: null }),

  setSelectedSession: (sessionId) =>
    set((state) => {
      if (sessionId) {
        const session = state.reportedSessions.get(sessionId);
        if (session) {
          const newViewed = new Map(state.viewedCommitCounts);
          newViewed.set(sessionId, session.commitCount || 0);
          return { selectedSessionId: sessionId, viewedCommitCounts: newViewed };
        }
      }
      return { selectedSessionId: sessionId };
    }),

  setInitialized: (initialized) =>
    set({ isInitialized: initialized }),
}));

// Selectors
export const selectAgentList = (state: AgentState) => Array.from(state.agents.values());
export const selectAliveAgents = (state: AgentState) =>
  Array.from(state.agents.values()).filter((a) => a.isAlive);
export const selectAgentById = (state: AgentState, agentId: string) =>
  state.agents.get(agentId);
export const selectSessionsByAgent = (state: AgentState, agentId: string) => {
  const agent = state.agents.get(agentId);
  if (!agent) return [];
  return agent.sessions
    .map((id) => state.reportedSessions.get(id))
    .filter((s): s is SessionReport => s !== undefined);
};
export const selectSessionsByAgentType = (state: AgentState, agentType: string) => {
  return Array.from(state.reportedSessions.values())
    .filter((s) => s.agentType === agentType);
};
export const selectAllSessions = (state: AgentState) =>
  Array.from(state.reportedSessions.values());
export const selectSessionById = (state: AgentState, sessionId: string) =>
  state.reportedSessions.get(sessionId);
