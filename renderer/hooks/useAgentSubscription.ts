/**
 * useAgentSubscription Hook
 * Subscribes to agent events from the main process
 * Kanvas monitors agents that report into it
 */

import { useEffect } from 'react';
import { useAgentStore, type AgentReport } from '../store/agentStore';
import { buildStoredSessionEntries } from '../../shared/stored-sessions';

export function useAgentSubscription(): void {
  const {
    setAgents,
    addAgent,
    removeAgent,
    updateAgentStatus,
    updateAgentHeartbeat,
    addReports,
    addReportedSession,
    removeReportedSession,
    addActivity,
    setInitialized,
  } = useAgentStore();

  useEffect(() => {
    // Guard: ensure window.api is available (preload script loaded)
    if (!window.api?.agent) {
      console.warn('window.api.agent not available - preload may not be loaded');
      return;
    }

    // Load initial agent list
    window.api.agent.list().then((result) => {
      if (result.success && result.data) {
        setAgents(result.data);
      }
    }).catch((err) => {
      console.error('Failed to load agents:', err);
    });

    // Reports that arrive while the stored list below is still on its way. That
    // list can be older than they are (a session closed in between), so they are
    // applied again after it, in the same store update.
    let early: AgentReport[] | null = [];

    // Load persisted Kanvas instances and populate sessions from the store.
    // This eliminates the race condition where emitStoredSessions() fires
    // before the renderer's event listeners are ready (S9N-925 fix).
    const loadStoredInstances = async () => {
      try {
        const result = await window.api?.instance?.list?.();
        if (result?.success && result.data) {
          // A session that is gone from the store by now was removed again.
          const { reportedSessions } = useAgentStore.getState();
          const stillThere = (early ?? []).filter(
            ({ session }) => !session || reportedSessions.has(session.sessionId)
          );
          addReports([...buildStoredSessionEntries(result.data, 0), ...stillThere]);
          console.log(`[useAgentSubscription] Loaded ${result.data.length} stored instance(s)`);
        }
      } catch (err) {
        console.error('Failed to load stored instances:', err);
      } finally {
        early = null;
        setInitialized(true);
      }
    };
    loadStoredInstances();

    // Subscribe to agent registered events
    const unsubRegistered = window.api.agent.onRegistered((agent) => {
      early?.push({ agent });
      addAgent(agent);
    });

    // Subscribe to agent unregistered events
    const unsubUnregistered = window.api.agent.onUnregistered((agentId) => {
      removeAgent(agentId);
    });

    // Subscribe to agent heartbeat events
    const unsubHeartbeat = window.api.agent.onHeartbeat(({ agentId, timestamp }) => {
      updateAgentHeartbeat(agentId, timestamp);
    });

    // Subscribe to agent status change events
    const unsubStatusChanged = window.api.agent.onStatusChanged(({ agentId, isAlive, lastHeartbeat }) => {
      updateAgentStatus(agentId, isAlive, lastHeartbeat);
    });

    // Subscribe to session reported events
    const unsubSessionReported = window.api.agent.onSessionReported((session) => {
      console.log('[useAgentSubscription] Session reported:', session);
      early?.push({ session });
      addReportedSession(session);
    });

    // Subscribe to stored sessions: all of them at window load, then only the
    // ones that changed. One message is one store update.
    const unsubSessionsReported = window.api.agent.onSessionsReported((entries) => {
      if (early) early = early.concat(entries);
      addReports(entries);
    });

    // Subscribe to activity reported events (from external agents)
    const unsubActivityReported = window.api.agent.onActivityReported((activity) => {
      addActivity(activity);
    });

    // Subscribe to internal activity log events (from WatcherService, etc.)
    const unsubLogEntry = window.api.activity?.onLog?.((entry) => {
      // Convert ActivityLogEntry to AgentActivityReport format
      addActivity({
        agentId: `internal-${entry.sessionId?.slice(0, 8) || 'system'}`,
        sessionId: entry.sessionId,
        type: entry.type,
        message: entry.message,
        details: entry.details,
        timestamp: entry.timestamp,
      });
    });

    // Cleanup subscriptions
    return () => {
      unsubRegistered();
      unsubUnregistered();
      unsubHeartbeat();
      unsubStatusChanged();
      unsubSessionReported();
      unsubSessionsReported();
      unsubActivityReported();
      unsubLogEntry?.();
    };
  }, [
    setAgents,
    addAgent,
    removeAgent,
    updateAgentStatus,
    updateAgentHeartbeat,
    addReports,
    addReportedSession,
    removeReportedSession,
    addActivity,
    setInitialized,
  ]);
}
