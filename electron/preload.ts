/**
 * Electron Preload Script
 * Exposes type-safe API to renderer via contextBridge
 */

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { StoredSessionEntry } from '../shared/stored-sessions';
import type {
  Session,
  CreateSessionRequest,
  CloseSessionRequest,
  GitStatus,
  GitCommit,
  BranchInfo,
  FileLock,
  FileConflict,
  RepoLockSummary,
  LockChangeEvent,
  FileChangeEvent,
  CommitTriggerEvent,
  CommitCompleteEvent,
  ChatMessage,
  ActivityLogEntry,
  AppConfig,
  Credentials,
  WorktreeMode,
  Workspace,
  WorkspaceCreateInput,
  WorkspaceUpdateInput,
  WorkspaceScanResult,
  WorkspaceRepoChangeEvent,
  ProjectGroup,
  ProjectGroupCreateInput,
  ProjectGroupUpdateInput,
  IpcResult,
  RepoVersionInfo,
  RepoVersionSettings,
  AppUpdateInfo,
  StorageMetricsOverview,
  WorktreeSafetyInfo,
} from '../shared/types';
import type {
  AgentInfo,
  AgentStatusUpdate,
  AgentActivityReport,
  SessionReport,
} from '../shared/agent-protocol';
import type {
  AgentInstance,
  AgentInstanceConfig,
  RepoValidation,
  RecentRepo,
  AgentType,
} from '../shared/types';
import type { McpServerStatus } from '../shared/mcp-types';
import type {
  CloudEscalationPolicy,
  HarnessClusterStatus,
  HarnessConnection,
  HarnessEventsPage,
  HarnessOutputPage,
  HarnessOutputQuery,
  HarnessRun,
  HarnessRunSummary,
  HarnessStory,
} from '../shared/harness-types';
import type { SessionDiff } from '../shared/git-name-status';

/**
 * Type-safe API exposed to renderer process
 */
const api = {
  // ==========================================================================
  // SESSION API
  // ==========================================================================
  session: {
    create: (request: CreateSessionRequest): Promise<IpcResult<Session>> =>
      ipcRenderer.invoke(IPC.SESSION_CREATE, request),

    list: (): Promise<IpcResult<Session[]>> =>
      ipcRenderer.invoke(IPC.SESSION_LIST),

    get: (id: string): Promise<IpcResult<Session | null>> =>
      ipcRenderer.invoke(IPC.SESSION_GET, id),

    close: (request: CloseSessionRequest): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.SESSION_CLOSE, request),

    claim: (sessionId: string): Promise<IpcResult<Session>> =>
      ipcRenderer.invoke(IPC.SESSION_CLAIM, sessionId),

    onCreated: (callback: (session: Session) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, session: Session) => callback(session);
      ipcRenderer.on(IPC.SESSION_CREATED, handler);
      return () => ipcRenderer.removeListener(IPC.SESSION_CREATED, handler);
    },

    onUpdated: (callback: (session: Session) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, session: Session) => callback(session);
      ipcRenderer.on(IPC.SESSION_UPDATED, handler);
      return () => ipcRenderer.removeListener(IPC.SESSION_UPDATED, handler);
    },

    onClosed: (callback: (sessionId: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, sessionId: string) => callback(sessionId);
      ipcRenderer.on(IPC.SESSION_CLOSED, handler);
      return () => ipcRenderer.removeListener(IPC.SESSION_CLOSED, handler);
    },

    onCrossSessionOverlap: (callback: (data: {
      sessionId: string;
      repoPath: string;
      overlaps: Array<{ file: string; committedBySession: string; lockedBySession: string }>;
      commitHash: string;
      timestamp: string;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: any) => callback(data);
      ipcRenderer.on(IPC.CROSS_SESSION_OVERLAP_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.CROSS_SESSION_OVERLAP_DETECTED, handler);
    },
  },

  // ==========================================================================
  // GIT API
  // ==========================================================================
  git: {
    status: (sessionId: string): Promise<IpcResult<GitStatus>> =>
      ipcRenderer.invoke(IPC.GIT_STATUS, sessionId),

    commit: (sessionId: string, message: string): Promise<IpcResult<GitCommit>> =>
      ipcRenderer.invoke(IPC.GIT_COMMIT, sessionId, message),

    push: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_PUSH, sessionId),

    merge: (sessionId: string, targetBranch: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_MERGE, sessionId, targetBranch),

    branches: (sessionId: string): Promise<IpcResult<BranchInfo[]>> =>
      ipcRenderer.invoke(IPC.GIT_BRANCHES, sessionId),

    detectSubmodules: (repoPath: string): Promise<IpcResult<Array<{ name: string; path: string; url: string }>>> =>
      ipcRenderer.invoke(IPC.GIT_DETECT_SUBMODULES, repoPath),

    /** Compact status snapshot for the RepoStatusCard (Day 1.5). */
    getRepoStatus: (repoPath: string): Promise<IpcResult<import('../shared/types').RepoStatus>> =>
      ipcRenderer.invoke(IPC.GIT_GET_REPO_STATUS, repoPath),

    /** Branches with C7 hygiene metadata (Day 2). */
    listBranchesForRepo: (repoPath: string): Promise<IpcResult<import('../shared/types').RepoBranchRow[]>> =>
      ipcRenderer.invoke(IPC.GIT_LIST_BRANCHES_FOR_REPO, repoPath),

    /** Worktree list keyed on repoPath (Day 2). */
    listWorktrees: (repoPath: string): Promise<IpcResult<Array<{ path: string; branch: string; head: string; bare: boolean }>>> =>
      ipcRenderer.invoke(IPC.GIT_LIST_WORKTREES, repoPath),

    pruneWorktrees: (repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_PRUNE_WORKTREES, repoPath),

    removeWorktreeByPath: (repoPath: string, worktreePath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_REMOVE_WORKTREE_PATH, repoPath, worktreePath),

    getChangedFiles: (repoPath: string, baseBranch?: string): Promise<IpcResult<Array<{
      path: string;
      status: string;
      additions: number;
      deletions: number;
    }>>> =>
      ipcRenderer.invoke(IPC.GIT_GET_CHANGED_FILES, repoPath, baseBranch),

    getFilesWithStatus: (repoPath: string, baseBranch?: string): Promise<IpcResult<Array<{
      path: string;
      status: string;
      additions: number;
      deletions: number;
      gitState: 'staged' | 'unstaged' | 'committed' | 'untracked';
      commitHash?: string;
      commitShortHash?: string;
      commitMessage?: string;
    }>>> =>
      ipcRenderer.invoke(IPC.GIT_GET_FILES_WITH_STATUS, repoPath, baseBranch),

    getDiffSummary: (repoPath: string): Promise<IpcResult<{
      totalFiles: number;
      totalAdditions: number;
      totalDeletions: number;
      filesByType: Record<string, number>;
      summary: string;
      files: Array<{
        path: string;
        status: string;
        additions: number;
        deletions: number;
        diff: string;
      }>;
    }>> =>
      ipcRenderer.invoke(IPC.GIT_GET_DIFF_SUMMARY, repoPath),

    getCommitHistory: (repoPath: string, baseBranch?: string, limit?: number, branchName?: string): Promise<IpcResult<Array<{
      hash: string;
      shortHash: string;
      message: string;
      author: string;
      date: string;
      filesChanged: number;
      additions: number;
      deletions: number;
      files?: Array<{
        path: string;
        status: 'added' | 'modified' | 'deleted' | 'renamed';
        additions: number;
        deletions: number;
      }>;
    }>>> =>
      ipcRenderer.invoke(IPC.GIT_GET_COMMIT_HISTORY, repoPath, baseBranch, limit, branchName),

    getCommitDiff: (repoPath: string, commitHash: string): Promise<IpcResult<{
      commit: {
        hash: string;
        shortHash: string;
        message: string;
        author: string;
        date: string;
        filesChanged: number;
        additions: number;
        deletions: number;
      };
      files: Array<{
        path: string;
        status: string;
        additions: number;
        deletions: number;
        diff: string;
        language?: string;
      }>;
    }>> =>
      ipcRenderer.invoke(IPC.GIT_GET_COMMIT_DIFF, repoPath, commitHash),

    analyzeStaleBranches: (repoPath: string, baseBranch?: string, staleDays?: number): Promise<IpcResult<Array<{
      name: string;
      lastCommitDate: string;
      lastCommitIso: string;
      daysSinceLastCommit: number;
      isMerged: boolean;
      hasNoDiffVsBase: boolean;
      aheadCount: number;
      behindCount: number;
      isStale: boolean;
      safeToPrune: boolean;
    }>>> =>
      ipcRenderer.invoke(IPC.GIT_ANALYZE_STALE_BRANCHES, repoPath, baseBranch, staleDays),

    archiveBranch: (repoPath: string, branchName: string, options: {
      deleteOriginal?: boolean;
      deleteRemote?: boolean;
    }): Promise<IpcResult<{ archiveBranchName: string }>> =>
      ipcRenderer.invoke(IPC.GIT_ARCHIVE_BRANCH, repoPath, branchName, options),

    fetch: (repoPath: string, remote?: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_FETCH, repoPath, remote),

    /** Stage + commit all changes in a worktree (pre-merge/rebase save). */
    commitWorktree: (worktreePath: string, message: string): Promise<IpcResult<{ committed: boolean; hash?: string }>> =>
      ipcRenderer.invoke(IPC.GIT_COMMIT_WORKTREE, worktreePath, message),

    /** Existing version-tag prefixes in a repo (e.g. "SDDMini-KH/v"). */
    detectTagPrefixes: (repoPath: string): Promise<IpcResult<Array<{ prefix: string; count: number; latest: string }>>> =>
      ipcRenderer.invoke(IPC.GIT_DETECT_TAG_PREFIXES, repoPath),

    /** Next version tag for a prefix (patch-bumped from the latest). */
    nextVersionTag: (repoPath: string, prefix: string): Promise<IpcResult<{ latest: string | null; next: string }>> =>
      ipcRenderer.invoke(IPC.GIT_NEXT_VERSION_TAG, repoPath, prefix),

    /** Create + push a tag (its push fires the matching GitHub Action). */
    createAndPushTag: (repoPath: string, tag: string, ref?: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_CREATE_PUSH_TAG, repoPath, tag, ref),

    stashPop: (repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.GIT_STASH_POP, repoPath),

    performRebase: (repoPath: string, baseBranch: string): Promise<IpcResult<{
      success: boolean;
      message: string;
      hadChanges: boolean;
      commitsAdded?: number;
      beforeHead?: string;
      afterHead?: string;
    }>> =>
      ipcRenderer.invoke(IPC.GIT_PERFORM_REBASE, repoPath, baseBranch),

    onStatusChanged: (callback: (data: { sessionId: string; status: GitStatus }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; status: GitStatus }) => callback(data);
      ipcRenderer.on(IPC.GIT_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.GIT_STATUS_CHANGED, handler);
    },

    getWorktreeSafetyInfo: (worktreePath: string): Promise<IpcResult<WorktreeSafetyInfo>> =>
      ipcRenderer.invoke(IPC.GIT_WORKTREE_SAFETY_INFO, worktreePath),
  },

  // ==========================================================================
  // WATCHER API
  // ==========================================================================
  watcher: {
    start: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WATCHER_START, sessionId),

    stop: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WATCHER_STOP, sessionId),

    status: (sessionId: string): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.WATCHER_STATUS, sessionId),

    onFileChanged: (callback: (event: FileChangeEvent) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: FileChangeEvent) => callback(data);
      ipcRenderer.on(IPC.FILE_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FILE_CHANGED, handler);
    },

    onCommitTriggered: (callback: (event: CommitTriggerEvent) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: CommitTriggerEvent) => callback(data);
      ipcRenderer.on(IPC.COMMIT_TRIGGERED, handler);
      return () => ipcRenderer.removeListener(IPC.COMMIT_TRIGGERED, handler);
    },

    onCommitCompleted: (callback: (event: CommitCompleteEvent) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: CommitCompleteEvent) => callback(data);
      ipcRenderer.on(IPC.COMMIT_COMPLETED, handler);
      return () => ipcRenderer.removeListener(IPC.COMMIT_COMPLETED, handler);
    },
  },

  // ==========================================================================
  // LOCK API
  // ==========================================================================
  lock: {
    // Legacy session-based API
    declare: (sessionId: string, files: string[], operation: 'edit' | 'read' | 'delete'): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.LOCK_DECLARE, sessionId, files, operation),

    release: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.LOCK_RELEASE, sessionId),

    // New auto-lock API (repo/file-based)
    checkConflicts: (repoPath: string, files: string[], excludeSessionId?: string): Promise<IpcResult<FileConflict[]>> =>
      ipcRenderer.invoke(IPC.LOCK_CHECK, repoPath, files, excludeSessionId),

    getRepoLocks: (repoPath: string): Promise<IpcResult<RepoLockSummary>> =>
      ipcRenderer.invoke(IPC.LOCK_LIST, repoPath),

    forceRelease: (repoPath: string, filePath: string): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.LOCK_FORCE_RELEASE, repoPath, filePath),

    // Legacy list (for backwards compatibility)
    list: (): Promise<IpcResult<FileLock[]>> =>
      ipcRenderer.invoke(IPC.LOCK_LIST),

    // Backwards compatibility alias
    check: (files: string[]): Promise<IpcResult<FileConflict[]>> =>
      ipcRenderer.invoke(IPC.LOCK_CHECK, files),

    // Events
    onConflictDetected: (callback: (conflicts: FileConflict[]) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, conflicts: FileConflict[]) => callback(conflicts);
      ipcRenderer.on(IPC.CONFLICT_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.CONFLICT_DETECTED, handler);
    },

    onLockChanged: (callback: (event: LockChangeEvent) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, lockEvent: LockChangeEvent) => callback(lockEvent);
      ipcRenderer.on(IPC.LOCK_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.LOCK_CHANGED, handler);
    },
  },

  // ==========================================================================
  // CONFIG API
  // ==========================================================================
  config: {
    get: <K extends keyof AppConfig>(key: K): Promise<IpcResult<AppConfig[K]>> =>
      ipcRenderer.invoke(IPC.CONFIG_GET, key),

    set: <K extends keyof AppConfig>(key: K, value: AppConfig[K]): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONFIG_SET, key, value),

    getAll: (): Promise<IpcResult<AppConfig>> =>
      ipcRenderer.invoke(IPC.CONFIG_GET_ALL),
  },

  // ==========================================================================
  // CREDENTIAL API
  // ==========================================================================
  credential: {
    get: (key: keyof Credentials): Promise<IpcResult<string | null>> =>
      ipcRenderer.invoke(IPC.CREDENTIAL_GET, key),

    set: (key: keyof Credentials, value: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CREDENTIAL_SET, key, value),

    has: (key: keyof Credentials): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.CREDENTIAL_HAS, key),
  },

  // ==========================================================================
  // PER-REPO WORKSPACE API (C5 Single-Session Mode)
  // ==========================================================================
  repoWorkspace: {
    getWorktreeMode: (repoPath: string): Promise<IpcResult<WorktreeMode>> =>
      ipcRenderer.invoke(IPC.REPO_GET_WORKTREE_MODE, repoPath),

    setWorktreeMode: (repoPath: string, mode: WorktreeMode): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REPO_SET_WORKTREE_MODE, repoPath, mode),

    getActiveSessionCount: (repoPath: string): Promise<IpcResult<number>> =>
      ipcRenderer.invoke(IPC.REPO_GET_ACTIVE_SESSION_COUNT, repoPath),

    getRunningSessionCount: (repoPath: string): Promise<IpcResult<number>> =>
      ipcRenderer.invoke(IPC.REPO_GET_RUNNING_SESSION_COUNT, repoPath),
  },

  // ==========================================================================
  // WORKSPACE API (Epic A — multi-workspace, multi-repo discovery)
  // ==========================================================================
  workspace: {
    list: (): Promise<IpcResult<Workspace[]>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_LIST),
    get: (id: string): Promise<IpcResult<Workspace>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_GET, id),
    add: (input: WorkspaceCreateInput): Promise<IpcResult<Workspace>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_ADD, input),
    update: (id: string, patch: WorkspaceUpdateInput): Promise<IpcResult<Workspace>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_UPDATE, id, patch),
    remove: (id: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_REMOVE, id),
    getActive: (): Promise<IpcResult<Workspace | null>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_GET_ACTIVE),
    setActive: (id: string | null): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_SET_ACTIVE, id),
    scan: (id: string): Promise<IpcResult<WorkspaceScanResult>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_SCAN, id),
    startWatching: (id: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_WATCH_START, id),
    stopWatching: (id: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WORKSPACE_WATCH_STOP, id),
    /** Subscribe to repo-added / repo-removed events. Returns an unsubscribe fn. */
    onRepoChange: (cb: (event: WorkspaceRepoChangeEvent) => void): (() => void) => {
      const handler = (_: unknown, event: WorkspaceRepoChangeEvent) => cb(event);
      ipcRenderer.on(IPC.WORKSPACE_REPO_CHANGE, handler);
      return () => ipcRenderer.removeListener(IPC.WORKSPACE_REPO_CHANGE, handler);
    },
  },

  // ==========================================================================
  // PROJECT GROUP API (Epic F — cross-repo project groups)
  // ==========================================================================
  projectGroup: {
    list: (): Promise<IpcResult<ProjectGroup[]>> =>
      ipcRenderer.invoke(IPC.PROJECT_GROUP_LIST),
    get: (id: string): Promise<IpcResult<ProjectGroup>> =>
      ipcRenderer.invoke(IPC.PROJECT_GROUP_GET, id),
    add: (input: ProjectGroupCreateInput): Promise<IpcResult<ProjectGroup>> =>
      ipcRenderer.invoke(IPC.PROJECT_GROUP_ADD, input),
    update: (id: string, patch: ProjectGroupUpdateInput): Promise<IpcResult<ProjectGroup>> =>
      ipcRenderer.invoke(IPC.PROJECT_GROUP_UPDATE, id, patch),
    remove: (id: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.PROJECT_GROUP_REMOVE, id),
  },

  // ==========================================================================
  // AI/CHAT API
  // ==========================================================================
  ai: {
    chat: (messages: ChatMessage[]): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.AI_CHAT, messages),

    startStream: (messages: ChatMessage[]): void => {
      ipcRenderer.send(IPC.AI_STREAM_START, messages);
    },

    stopStream: (): void => {
      ipcRenderer.send(IPC.AI_STREAM_STOP);
    },

    onChunk: (callback: (chunk: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, chunk: string) => callback(chunk);
      ipcRenderer.on(IPC.AI_STREAM_CHUNK, handler);
      return () => ipcRenderer.removeListener(IPC.AI_STREAM_CHUNK, handler);
    },

    onEnd: (callback: () => void): (() => void) => {
      const handler = () => callback();
      ipcRenderer.on(IPC.AI_STREAM_END, handler);
      return () => ipcRenderer.removeListener(IPC.AI_STREAM_END, handler);
    },

    onError: (callback: (error: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, error: string) => callback(error);
      ipcRenderer.on(IPC.AI_STREAM_ERROR, handler);
      return () => ipcRenderer.removeListener(IPC.AI_STREAM_ERROR, handler);
    },

    // Mode-based prompts
    chatWithMode: (options: {
      modeId: string;
      promptKey: string;
      variables?: Record<string, string>;
      userMessage?: string;
    }): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.AI_CHAT_WITH_MODE, options),

    startStreamWithMode: (options: {
      modeId: string;
      promptKey: string;
      variables?: Record<string, string>;
      userMessage?: string;
    }): void => {
      ipcRenderer.send(IPC.AI_STREAM_WITH_MODE, options);
    },

    listModes: (): Promise<IpcResult<Array<{ id: string; name: string; description: string }>>> =>
      ipcRenderer.invoke(IPC.AI_LIST_MODES),

    getMode: (modeId: string): Promise<IpcResult<{
      id: string;
      name: string;
      description: string;
      settings: { temperature?: number; max_tokens?: number; model?: string };
      prompts: Record<string, unknown>;
    } | null>> =>
      ipcRenderer.invoke(IPC.AI_GET_MODE, modeId),

    reloadConfig: (): Promise<IpcResult<{ modes: number; models: number }>> =>
      ipcRenderer.invoke(IPC.AI_RELOAD_CONFIG),

    getConfigSources: (): Promise<IpcResult<{
      modelsPath: string;
      modesDirectory: string;
      externalConfigPath: string | null;
      submodulePath: string | null;
    }>> =>
      ipcRenderer.invoke(IPC.AI_GET_CONFIG_SOURCES),

    isConfigured: (): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.AI_IS_CONFIGURED),

    healthCheck: (): Promise<IpcResult<{ online: boolean; configured: boolean; error?: string }>> =>
      ipcRenderer.invoke(IPC.AI_HEALTH_CHECK),

    refineSessionTask: (input: {
      rawTask: string;
      agentType: string;
      repoName?: string;
    }): Promise<IpcResult<{ persona: string; taskTitle: string; refinedTask: string }>> =>
      ipcRenderer.invoke(IPC.AI_REFINE_SESSION_TASK, input),

    resolveRepo: (repoPath: string, repoName: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.AI_RESOLVE_REPO, repoPath, repoName),
  },

  // ==========================================================================
  // ACTIVITY LOG API
  // ==========================================================================
  activity: {
    get: (sessionId: string, limit?: number, offset?: number): Promise<IpcResult<ActivityLogEntry[]>> =>
      ipcRenderer.invoke(IPC.LOG_GET, sessionId, limit, offset),

    clear: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.LOG_CLEAR, sessionId),

    getCommits: (sessionId: string, limit?: number): Promise<IpcResult<Array<{
      hash: string;
      message: string;
      timestamp: string;
      filesChanged: number;
      additions: number;
      deletions: number;
    }>>> =>
      ipcRenderer.invoke(IPC.LOG_GET_COMMITS, sessionId, limit),

    getTimeline: (sessionId: string, limit?: number): Promise<IpcResult<Array<{
      type: 'activity' | 'commit';
      timestamp: string;
      data: ActivityLogEntry | {
        hash: string;
        message: string;
        filesChanged: number;
        additions: number;
        deletions: number;
      };
    }>>> =>
      ipcRenderer.invoke(IPC.LOG_GET_TIMELINE, sessionId, limit),

    onLog: (callback: (entry: ActivityLogEntry) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, entry: ActivityLogEntry) => callback(entry);
      ipcRenderer.on(IPC.LOG_ENTRY, handler);
      return () => ipcRenderer.removeListener(IPC.LOG_ENTRY, handler);
    },
  },

  // ==========================================================================
  // AGENT API
  // Kanvas monitors agents that report into it (dashboard pattern)
  // ==========================================================================
  agent: {
    initialize: (baseDir: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.AGENT_INITIALIZE, baseDir),

    list: (): Promise<IpcResult<(AgentInfo & { isAlive: boolean; sessions: string[] })[]>> =>
      ipcRenderer.invoke(IPC.AGENT_LIST),

    get: (agentId: string): Promise<IpcResult<(AgentInfo & { isAlive: boolean; sessions: string[] }) | null>> =>
      ipcRenderer.invoke(IPC.AGENT_GET, agentId),

    getSessions: (agentId: string): Promise<IpcResult<SessionReport[]>> =>
      ipcRenderer.invoke(IPC.AGENT_SESSIONS, agentId),

    // Events - Agents report into Kanvas
    onRegistered: (callback: (agent: AgentInfo & { isAlive: boolean; sessions: string[] }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, agent: AgentInfo & { isAlive: boolean; sessions: string[] }) => callback(agent);
      ipcRenderer.on(IPC.AGENT_REGISTERED, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_REGISTERED, handler);
    },

    onUnregistered: (callback: (agentId: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, agentId: string) => callback(agentId);
      ipcRenderer.on(IPC.AGENT_UNREGISTERED, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_UNREGISTERED, handler);
    },

    onHeartbeat: (callback: (data: { agentId: string; timestamp: string }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { agentId: string; timestamp: string }) => callback(data);
      ipcRenderer.on(IPC.AGENT_HEARTBEAT, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_HEARTBEAT, handler);
    },

    onStatusChanged: (callback: (data: { agentId: string; isAlive: boolean; lastHeartbeat: string }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { agentId: string; isAlive: boolean; lastHeartbeat: string }) => callback(data);
      ipcRenderer.on(IPC.AGENT_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_STATUS_CHANGED, handler);
    },

    onSessionReported: (callback: (session: SessionReport) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, session: SessionReport) => callback(session);
      ipcRenderer.on(IPC.SESSION_REPORTED, handler);
      return () => ipcRenderer.removeListener(IPC.SESSION_REPORTED, handler);
    },

    onSessionsReported: (callback: (entries: StoredSessionEntry[]) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, entries: StoredSessionEntry[]) => callback(entries);
      ipcRenderer.on(IPC.SESSIONS_REPORTED, handler);
      return () => ipcRenderer.removeListener(IPC.SESSIONS_REPORTED, handler);
    },

    onActivityReported: (callback: (activity: AgentActivityReport) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, activity: AgentActivityReport) => callback(activity);
      ipcRenderer.on(IPC.ACTIVITY_REPORTED, handler);
      return () => ipcRenderer.removeListener(IPC.ACTIVITY_REPORTED, handler);
    },
  },

  // ==========================================================================
  // INSTANCE API
  // Create and manage agent instances from Kanvas dashboard
  // ==========================================================================
  instance: {
    create: (config: AgentInstanceConfig): Promise<IpcResult<AgentInstance>> =>
      ipcRenderer.invoke(IPC.INSTANCE_CREATE, config),

    validateRepo: (path: string): Promise<IpcResult<RepoValidation>> =>
      ipcRenderer.invoke(IPC.INSTANCE_VALIDATE_REPO, path),

    initializeKanvas: (path: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_INITIALIZE_KANVAS, path),

    getInstructions: (agentType: AgentType, config: AgentInstanceConfig): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.INSTANCE_GET_INSTRUCTIONS, agentType, config),

    launch: (instanceId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_LAUNCH, instanceId),

    list: (): Promise<IpcResult<AgentInstance[]>> =>
      ipcRenderer.invoke(IPC.INSTANCE_LIST),

    get: (instanceId: string): Promise<IpcResult<AgentInstance | null>> =>
      ipcRenderer.invoke(IPC.INSTANCE_GET, instanceId),

    findActiveSibling: (sessionId: string): Promise<IpcResult<{
      sessionId: string;
      branchName: string;
      lastActivity: string;
    } | null>> =>
      ipcRenderer.invoke(IPC.INSTANCE_FIND_ACTIVE_SIBLING, sessionId),

    delete: (instanceId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_DELETE, instanceId),

    deleteSession: (sessionId: string, repoPath?: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_DELETE_SESSION, sessionId, repoPath),

    deleteSafetyCheck: (sessionId: string, hints?: { repoPath?: string; branchName?: string }): Promise<IpcResult<{
      hasWorktree: boolean;
      worktreePath: string | null;
      hasUncommittedChanges: boolean;
      unpushedCommitCount: number;
      hasRemoteBranch: boolean;
      branchName: string;
      repoPath: string;
    }>> =>
      ipcRenderer.invoke(IPC.INSTANCE_DELETE_SAFETY_CHECK, sessionId, hints),

    deleteWithCleanup: (
      sessionId: string,
      options: {
        deleteWorktree?: boolean;
        deleteLocalBranch?: boolean;
        deleteRemoteBranch?: boolean;
      },
      hints?: { repoPath?: string; branchName?: string; worktreePath?: string }
    ): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_DELETE_WITH_CLEANUP, sessionId, options, hints),

    restart: (sessionId: string, sessionData?: {
      repoPath: string;
      branchName: string;
      baseBranch?: string;
      worktreePath?: string;
      agentType?: string;
      task?: string;
    }, commitChanges?: boolean): Promise<IpcResult<AgentInstance>> =>
      ipcRenderer.invoke(IPC.INSTANCE_RESTART, sessionId, sessionData, commitChanges),

    /** Pin a session so the agent-session reaper skips it (R2). */
    setPinned: (sessionId: string, pinned: boolean): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_SET_PINNED, sessionId, pinned),

    /** Run a reaper pass on demand. Dry-run unless told otherwise (R2). */
    reapNow: (opts?: { dryRun?: boolean }): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke(IPC.INSTANCE_REAP_NOW, opts),

    /** Real "last change" time: max of last activity / last commit / newest changed file mtime. */
    getLastChange: (sessionId: string): Promise<IpcResult<string | null>> =>
      ipcRenderer.invoke(IPC.INSTANCE_GET_LAST_CHANGE, sessionId),

    clearAll: (): Promise<IpcResult<{ count: number }>> =>
      ipcRenderer.invoke(IPC.INSTANCE_CLEAR_ALL),

    updateBaseBranch: (sessionId: string, newBaseBranch: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.INSTANCE_UPDATE_BASE_BRANCH, sessionId, newBaseBranch),

    repairStaleRebase: (instanceId: string): Promise<IpcResult<{ backupBranches: string[]; landedAt: string }>> =>
      ipcRenderer.invoke(IPC.INSTANCE_REPAIR_STALE_REBASE, instanceId),

    getRecentRepos: (): Promise<IpcResult<RecentRepo[]>> =>
      ipcRenderer.invoke(IPC.RECENT_REPOS_LIST),

    addRecentRepo: (repo: RecentRepo): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.RECENT_REPOS_ADD, repo),

    removeRecentRepo: (path: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.RECENT_REPOS_REMOVE, path),

    onStatusChanged: (callback: (instance: AgentInstance) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, instance: AgentInstance) => callback(instance);
      ipcRenderer.on(IPC.INSTANCE_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.INSTANCE_STATUS_CHANGED, handler);
    },

    onDeleted: (callback: (instanceId: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, instanceId: string) => callback(instanceId);
      ipcRenderer.on(IPC.INSTANCE_DELETED, handler);
      return () => ipcRenderer.removeListener(IPC.INSTANCE_DELETED, handler);
    },

    onCleared: (callback: () => void): (() => void) => {
      const handler = () => callback();
      ipcRenderer.on(IPC.INSTANCES_CLEARED, handler);
      return () => ipcRenderer.removeListener(IPC.INSTANCES_CLEARED, handler);
    },
  },

  // ==========================================================================
  // DIALOG API
  // ==========================================================================
  dialog: {
    openDirectory: (): Promise<IpcResult<string | null>> =>
      ipcRenderer.invoke(IPC.DIALOG_OPEN_DIRECTORY),

    showMessage: (options: { type: 'info' | 'warning' | 'error'; title: string; message: string }): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.DIALOG_SHOW_MESSAGE, options),
  },

  // ==========================================================================
  // APP API
  // ==========================================================================
  app: {
    getVersion: (): Promise<string> =>
      ipcRenderer.invoke(IPC.APP_GET_VERSION),

    reload: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.APP_RELOAD),

    quit: (): void => {
      ipcRenderer.send(IPC.APP_QUIT);
    },
  },

  // ==========================================================================
  // VERSION MANAGEMENT API
  // ==========================================================================
  version: {
    getRepoVersion: (repoPath: string): Promise<IpcResult<RepoVersionInfo>> =>
      ipcRenderer.invoke(IPC.VERSION_GET, repoPath),

    bump: (repoPath: string, component: 'major' | 'minor' | 'patch'): Promise<IpcResult<RepoVersionInfo>> =>
      ipcRenderer.invoke(IPC.VERSION_BUMP, repoPath, component),

    getSettings: (repoPath: string): Promise<IpcResult<RepoVersionSettings>> =>
      ipcRenderer.invoke(IPC.VERSION_GET_SETTINGS, repoPath),

    setSettings: (repoPath: string, settings: RepoVersionSettings): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.VERSION_SET_SETTINGS, repoPath, settings),
  },

  // ==========================================================================
  // RECOVERY API
  // Session recovery for orphaned sessions
  // ==========================================================================
  recovery: {
    scanRepo: (repoPath: string): Promise<IpcResult<Array<{
      sessionId: string;
      repoPath: string;
      sessionData: { task?: string; branchName?: string; agentType?: string };
      lastModified: Date;
    }>>> =>
      ipcRenderer.invoke(IPC.RECOVERY_SCAN_REPO, repoPath),

    scanAll: (): Promise<IpcResult<Array<{
      sessionId: string;
      repoPath: string;
      sessionData: { task?: string; branchName?: string; agentType?: string };
      lastModified: Date;
    }>>> =>
      ipcRenderer.invoke(IPC.RECOVERY_SCAN_ALL),

    recoverSession: (sessionId: string, repoPath: string): Promise<IpcResult<AgentInstance>> =>
      ipcRenderer.invoke(IPC.RECOVERY_RECOVER_SESSION, sessionId, repoPath),

    recoverMultiple: (sessions: Array<{ sessionId: string; repoPath: string }>): Promise<IpcResult<{
      recovered: AgentInstance[];
      failed: Array<{ sessionId: string; error: string }>;
    }>> =>
      ipcRenderer.invoke(IPC.RECOVERY_RECOVER_MULTIPLE, sessions),

    deleteOrphaned: (sessionId: string, repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.RECOVERY_DELETE_ORPHANED, sessionId, repoPath),

    onRecovered: (callback: (instance: AgentInstance) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, instance: AgentInstance) => callback(instance);
      ipcRenderer.on(IPC.INSTANCE_RECOVERED, handler);
      return () => ipcRenderer.removeListener(IPC.INSTANCE_RECOVERED, handler);
    },

    onOrphanedSessionsFound: (callback: (sessions: Array<{
      sessionId: string;
      repoPath: string;
      sessionData: { task?: string; branchName?: string; agentType?: string };
      lastModified: Date;
    }>) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, sessions: Array<{
        sessionId: string;
        repoPath: string;
        sessionData: { task?: string; branchName?: string; agentType?: string };
        lastModified: Date;
      }>) => callback(sessions);
      ipcRenderer.on(IPC.ORPHANED_SESSIONS_FOUND, handler);
      return () => ipcRenderer.removeListener(IPC.ORPHANED_SESSIONS_FOUND, handler);
    },

    onStaleSessionsFound: (
      callback: (sessions: import('../shared/types').StaleSessionInfo[]) => void
    ): (() => void) => {
      const handler = (_event: IpcRendererEvent, sessions: import('../shared/types').StaleSessionInfo[]) => callback(sessions);
      ipcRenderer.on(IPC.STALE_SESSIONS_FOUND, handler);
      return () => ipcRenderer.removeListener(IPC.STALE_SESSIONS_FOUND, handler);
    },

    onAgentSessionsExpired: (
      callback: (sessions: import('../shared/types').ExpiredAgentSessionInfo[]) => void
    ): (() => void) => {
      const handler = (
        _event: IpcRendererEvent,
        sessions: import('../shared/types').ExpiredAgentSessionInfo[]
      ) => callback(sessions);
      ipcRenderer.on(IPC.AGENT_SESSIONS_EXPIRED, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_SESSIONS_EXPIRED, handler);
    },

    onStaleSessionsAutoRemoved: (
      callback: (sessions: import('../shared/types').StaleSessionInfo[]) => void
    ): (() => void) => {
      const handler = (_event: IpcRendererEvent, sessions: import('../shared/types').StaleSessionInfo[]) => callback(sessions);
      ipcRenderer.on(IPC.STALE_SESSIONS_AUTOREMOVED, handler);
      return () => ipcRenderer.removeListener(IPC.STALE_SESSIONS_AUTOREMOVED, handler);
    },
  },

  // ==========================================================================
  // CLEANUP API
  // Repository cleanup for worktrees, branches, and Kanvas files
  // ==========================================================================
  cleanup: {
    analyze: (repoPath: string, targetBranch?: string): Promise<IpcResult<{
      repoPath: string;
      worktreesToRemove: Array<{ path: string; branch: string; isOrphaned?: boolean }>;
      branchesToDelete: Array<{ name: string; isMerged: boolean; hasAssociatedSession?: boolean }>;
      branchesToMerge: Array<{ branch: string; targetBranch: string; order: number }>;
      estimatedActions: number;
    }>> =>
      ipcRenderer.invoke(IPC.CLEANUP_ANALYZE, repoPath, targetBranch),

    execute: (plan: {
      repoPath: string;
      worktreesToRemove: Array<{ path: string; branch: string }>;
      branchesToDelete: Array<{ name: string; isMerged: boolean }>;
      branchesToMerge: Array<{ branch: string; targetBranch: string; order: number }>;
    }, options?: {
      removeWorktrees?: boolean;
      deleteMergedBranches?: boolean;
      mergeCompletedBranches?: boolean;
      deleteRemoteBranches?: boolean;
    }): Promise<IpcResult<{
      success: boolean;
      worktreesRemoved: number;
      branchesDeleted: number;
      branchesMerged: number;
      errors: string[];
    }>> =>
      ipcRenderer.invoke(IPC.CLEANUP_EXECUTE, plan, options),

    quick: (repoPath: string): Promise<IpcResult<{
      worktreesPruned: boolean;
      kanvasCleanup: {
        removedSessionFiles: number;
        removedAgentFiles: number;
        removedActivityFiles: number;
      };
    }>> =>
      ipcRenderer.invoke(IPC.CLEANUP_QUICK, repoPath),

    kanvas: (repoPath: string): Promise<IpcResult<{
      removedSessionFiles: number;
      removedAgentFiles: number;
      removedActivityFiles: number;
    }>> =>
      ipcRenderer.invoke(IPC.CLEANUP_KANVAS, repoPath),

    getStorageMetrics: (repoPaths: string[]): Promise<IpcResult<StorageMetricsOverview>> =>
      ipcRenderer.invoke(IPC.CLEANUP_GET_STORAGE_METRICS, repoPaths),

    onProgress: (callback: (data: { message: string; result: unknown }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { message: string; result: unknown }) => callback(data);
      ipcRenderer.on(IPC.CLEANUP_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.CLEANUP_PROGRESS, handler);
    },
  },

  // ==========================================================================
  // CONTRACT DETECTION API
  // Detect contract changes in commits (API specs, schemas, interfaces)
  // ==========================================================================
  contract: {
    analyzeCommit: (repoPath: string, commitHash?: string): Promise<IpcResult<{
      commitHash: string;
      commitMessage: string;
      timestamp: string;
      hasContractChanges: boolean;
      changes: Array<{
        file: string;
        type: string;
        changeType: 'added' | 'modified' | 'deleted';
        additions: number;
        deletions: number;
        impactLevel: 'breaking' | 'non-breaking' | 'unknown';
      }>;
      breakingChanges: Array<{
        file: string;
        type: string;
        changeType: 'added' | 'modified' | 'deleted';
        impactLevel: 'breaking';
      }>;
      summary: string;
      recommendations: string[];
    }>> =>
      ipcRenderer.invoke(IPC.CONTRACT_ANALYZE_COMMIT, repoPath, commitHash),

    analyzeRange: (repoPath: string, fromRef?: string, toRef?: string): Promise<IpcResult<Array<{
      commitHash: string;
      commitMessage: string;
      timestamp: string;
      hasContractChanges: boolean;
      changes: Array<{
        file: string;
        type: string;
        changeType: 'added' | 'modified' | 'deleted';
        additions: number;
        deletions: number;
        impactLevel: 'breaking' | 'non-breaking' | 'unknown';
      }>;
      breakingChanges: Array<{
        file: string;
        type: string;
        impactLevel: 'breaking';
      }>;
      summary: string;
      recommendations: string[];
    }>>> =>
      ipcRenderer.invoke(IPC.CONTRACT_ANALYZE_RANGE, repoPath, fromRef, toRef),

    analyzeStaged: (repoPath: string): Promise<IpcResult<Array<{
      file: string;
      type: string;
      changeType: 'added' | 'modified' | 'deleted';
      additions: number;
      deletions: number;
      impactLevel: 'breaking' | 'non-breaking' | 'unknown';
    }>>> =>
      ipcRenderer.invoke(IPC.CONTRACT_ANALYZE_STAGED, repoPath),

    getPatterns: (): Promise<IpcResult<string[]>> =>
      ipcRenderer.invoke(IPC.CONTRACT_GET_PATTERNS),

    onChangesDetected: (callback: (data: {
      repoPath: string;
      commitHash: string;
      hasBreakingChanges: boolean;
      changes: Array<{ file: string; type: string; impactLevel: string }>;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        repoPath: string;
        commitHash: string;
        hasBreakingChanges: boolean;
        changes: Array<{ file: string; type: string; impactLevel: string }>;
      }) => callback(data);
      ipcRenderer.on(IPC.CONTRACT_CHANGES_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.CONTRACT_CHANGES_DETECTED, handler);
    },
  },

  // ==========================================================================
  // CONTRACT REGISTRY API
  // JSON-based contract tracking at repo and feature levels
  // ==========================================================================
  contractRegistry: {
    initialize: (repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REGISTRY_INIT, repoPath),

    getRepoSummary: (repoPath: string): Promise<IpcResult<{
      version: string;
      lastUpdated: string;
      summary: {
        totalFeatures: number;
        totalTests: number;
        totalApiContracts: number;
        coverageScore: number;
        breakingChangesLast7Days: number;
        breakingChangesLast30Days: number;
      };
      features: Record<string, { ref: string; testCount: number; coverageScore: number }>;
      recentBreakingChanges: Array<{
        id: string;
        file: string;
        type: string;
        description: string;
        timestamp: string;
        commitHash: string;
      }>;
    }>> =>
      ipcRenderer.invoke(IPC.REGISTRY_GET_REPO, repoPath),

    getFeatureContracts: (repoPath: string, feature: string): Promise<IpcResult<{
      feature: string;
      version: string;
      lastUpdated: string;
      contracts: {
        api: Array<{ file: string; type: string; endpoints?: string[]; lastModified: string }>;
        e2e: Array<{ file: string; type: string; testCount: number; testNames: string[]; lastModified: string }>;
        unit: Array<{ file: string; type: string; testCount: number; testNames: string[]; lastModified: string }>;
        integration: Array<{ file: string; type: string; testCount: number; testNames: string[]; lastModified: string }>;
        fixtures: Array<{ file: string; type: string; usedBy: string[]; lastModified: string }>;
      };
      dependencies: string[];
      coverageScore: number;
      breakingChanges: Array<{
        id: string;
        file: string;
        type: string;
        description: string;
        timestamp: string;
        commitHash: string;
      }>;
    } | null>> =>
      ipcRenderer.invoke(IPC.REGISTRY_GET_FEATURE, repoPath, feature),

    updateFeature: (repoPath: string, feature: string, contracts: {
      api?: Array<{ file: string; type: string; endpoints?: string[]; lastModified: string }>;
      e2e?: Array<{ file: string; type: string; testCount: number; testNames: string[]; lastModified: string }>;
      unit?: Array<{ file: string; type: string; testCount: number; testNames: string[]; lastModified: string }>;
    }): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REGISTRY_UPDATE_FEATURE, repoPath, feature, contracts),

    listFeatures: (repoPath: string): Promise<IpcResult<string[]>> =>
      ipcRenderer.invoke(IPC.REGISTRY_LIST_FEATURES, repoPath),

    recordBreakingChange: (repoPath: string, feature: string, change: {
      file: string;
      type: string;
      description: string;
      timestamp: string;
      commitHash: string;
    }): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REGISTRY_RECORD_BREAKING, repoPath, feature, change),

    // Feature organization config
    getOrganizationConfig: (repoPath: string): Promise<IpcResult<{
      enabled: boolean;
      structure: 'feature-folders' | 'flat' | 'custom';
      setupCompleted: boolean;
      setupCompletedAt?: string;
    }>> =>
      ipcRenderer.invoke(IPC.REGISTRY_GET_ORG_CONFIG, repoPath),

    setOrganizationConfig: (repoPath: string, config: {
      enabled: boolean;
      structure: 'feature-folders' | 'flat' | 'custom';
      setupCompleted: boolean;
      setupCompletedAt?: string;
    }): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REGISTRY_SET_ORG_CONFIG, repoPath, config),

    needsFirstRunSetup: (repoPath: string): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.REGISTRY_NEEDS_SETUP, repoPath),

    // Events
    onRegistryUpdated: (callback: (data: { repoPath: string; feature?: string }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { repoPath: string; feature?: string }) => callback(data);
      ipcRenderer.on(IPC.CONTRACT_REGISTRY_UPDATED, handler);
      return () => ipcRenderer.removeListener(IPC.CONTRACT_REGISTRY_UPDATED, handler);
    },

    onBreakingChangeDetected: (callback: (data: {
      repoPath: string;
      feature: string;
      change: { file: string; type: string; description: string };
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        repoPath: string;
        feature: string;
        change: { file: string; type: string; description: string };
      }) => callback(data);
      ipcRenderer.on(IPC.BREAKING_CHANGE_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.BREAKING_CHANGE_DETECTED, handler);
    },
  },

  // ==========================================================================
  // CONTRACT GENERATION API
  // Scan codebase and generate contract documentation
  // ==========================================================================
  contractGeneration: {
    discoverFeatures: (repoPath: string, useAI?: boolean): Promise<IpcResult<Array<{
      name: string;
      description?: string;
      basePath: string;
      files: {
        api: string[];
        schema: string[];
        tests: { e2e: string[]; unit: string[]; integration: string[] };
        fixtures: string[];
        config: string[];
        other: string[];
      };
      contractPatternMatches: number;
    }>>> =>
      ipcRenderer.invoke(IPC.CONTRACT_DISCOVER_FEATURES, repoPath, useAI),

    saveDiscoveredFeatures: (repoPath: string, features: unknown[]): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONTRACT_SAVE_DISCOVERED_FEATURES, repoPath, features),

    loadDiscoveredFeatures: (repoPath: string): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke(IPC.CONTRACT_LOAD_DISCOVERED_FEATURES, repoPath),

    generateFeature: (repoPath: string, feature: {
      name: string;
      basePath: string;
      files: {
        api: string[];
        schema: string[];
        tests: { e2e: string[]; unit: string[]; integration: string[] };
        fixtures: string[];
        config: string[];
        other: string[];
      };
      contractPatternMatches: number;
    }, options?: {
      includeCodeSamples?: boolean;
      maxFilesPerFeature?: number;
    }): Promise<IpcResult<{
      feature: string;
      success: boolean;
      markdownPath?: string;
      jsonPath?: string;
      error?: string;
    }>> =>
      ipcRenderer.invoke(IPC.CONTRACT_GENERATE_FEATURE, repoPath, feature, options),

    generateAll: (repoPath: string, options?: {
      includeCodeSamples?: boolean;
      maxFilesPerFeature?: number;
      skipExisting?: boolean;
      features?: string[];
    }): Promise<IpcResult<{
      totalFeatures: number;
      generated: number;
      skipped: number;
      failed: number;
      results: Array<{
        feature: string;
        success: boolean;
        markdownPath?: string;
        jsonPath?: string;
        error?: string;
      }>;
      duration: number;
    }>> =>
      ipcRenderer.invoke(IPC.CONTRACT_GENERATE_ALL, repoPath, options),

    generateSingle: (repoPath: string, contractType: string): Promise<IpcResult<{
      file: string;
      success: boolean;
      error?: string;
    }>> =>
      ipcRenderer.invoke(IPC.CONTRACT_GENERATE_SINGLE, repoPath, contractType),

    cancel: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONTRACT_CANCEL_GENERATION),

    onProgress: (callback: (progress: {
      total: number;
      completed: number;
      currentFeature: string;
      currentStep: 'discovering' | 'analyzing' | 'generating' | 'saving';
      errors: string[];
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, progress: {
        total: number;
        completed: number;
        currentFeature: string;
        currentStep: 'discovering' | 'analyzing' | 'generating' | 'saving';
        errors: string[];
      }) => callback(progress);
      ipcRenderer.on(IPC.CONTRACT_GENERATION_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.CONTRACT_GENERATION_PROGRESS, handler);
    },

    onComplete: (callback: (result: {
      totalFeatures: number;
      generated: number;
      skipped: number;
      failed: number;
      results: Array<{
        feature: string;
        success: boolean;
        markdownPath?: string;
        jsonPath?: string;
        error?: string;
      }>;
      duration: number;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, result: {
        totalFeatures: number;
        generated: number;
        skipped: number;
        failed: number;
        results: Array<{
          feature: string;
          success: boolean;
          markdownPath?: string;
          jsonPath?: string;
          error?: string;
        }>;
        duration: number;
      }) => callback(result);
      ipcRenderer.on(IPC.CONTRACT_GENERATION_COMPLETE, handler);
      return () => ipcRenderer.removeListener(IPC.CONTRACT_GENERATION_COMPLETE, handler);
    },
  },

  // ==========================================================================
  // SEED DATA API
  // Generate seed contracts, merge into execution plan, and execute
  // ==========================================================================
  seedData: {
    generateFeature: (repoPath: string, feature: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke(IPC.SEED_GENERATE_FEATURE, repoPath, feature),

    generateAll: (repoPath: string, features: unknown[]): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke(IPC.SEED_GENERATE_ALL, repoPath, features),

    mergePlan: (repoPath: string): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke(IPC.SEED_MERGE_PLAN, repoPath),

    execute: (repoPath: string): Promise<IpcResult<{ status: string; executed: number; skipped: number; errors: string[] }>> =>
      ipcRenderer.invoke(IPC.SEED_EXECUTE, repoPath),

    getStatus: (): Promise<IpcResult<{ executing: boolean }>> =>
      ipcRenderer.invoke(IPC.SEED_GET_STATUS),

    getPlan: (repoPath: string): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke(IPC.SEED_GET_PLAN, repoPath),

    onProgress: (callback: (progress: {
      total: number;
      completed: number;
      currentTable: string;
      currentFeature: string;
      errors: string[];
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, progress: {
        total: number;
        completed: number;
        currentTable: string;
        currentFeature: string;
        errors: string[];
      }) => callback(progress);
      ipcRenderer.on(IPC.SEED_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.SEED_PROGRESS, handler);
    },
  },

  // ==========================================================================
  // STARTUP / PORT DISCOVERY API
  // ==========================================================================
  startup: {
    discoverPorts: (services: Array<{ name: string; preferredPort?: number }>): Promise<IpcResult<Array<{ serviceName: string; port: number; preferredPort?: number }>>> =>
      ipcRenderer.invoke(IPC.STARTUP_DISCOVER_PORTS, services),

    getPorts: (): Promise<IpcResult<Array<{ serviceName: string; port: number; preferredPort?: number }>>> =>
      ipcRenderer.invoke(IPC.STARTUP_GET_PORTS),

    getStatus: (): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke(IPC.STARTUP_GET_STATUS),

    onStatusChanged: (callback: (status: unknown) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, status: unknown) => callback(status);
      ipcRenderer.on(IPC.STARTUP_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.STARTUP_STATUS_CHANGED, handler);
    },
  },

  // ==========================================================================
  // REPOSITORY ANALYSIS API
  // AST parsing, code analysis, and intelligent contract generation
  // ==========================================================================
  analysis: {
    scanRepo: (repoPath: string): Promise<IpcResult<{
      features: Array<{
        name: string;
        basePath: string;
        files: {
          api: string[];
          schema: string[];
          tests: { e2e: string[]; unit: string[]; integration: string[] };
          fixtures: string[];
          config: string[];
          other: string[];
        };
        contractPatternMatches: number;
      }>;
      languages: Array<{
        language: string;
        files: number;
        lines: number;
        percentage: number;
      }>;
      totalFiles: number;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_SCAN_REPO, repoPath),

    parseFile: (filePath: string, options?: { useCache?: boolean }): Promise<IpcResult<{
      language: string;
      filePath: string;
      contentHash: string;
      exports: Array<{
        name: string;
        type: string;
        line: number;
        column: number;
        signature?: string;
        isDefault: boolean;
      }>;
      imports: Array<{
        name: string;
        alias?: string;
        source: string;
        isDefault: boolean;
        isNamespace: boolean;
        line: number;
      }>;
      functions: Array<{
        name: string;
        line: number;
        column: number;
        endLine: number;
        params: Array<{ name: string; type?: string; optional: boolean }>;
        returnType?: string;
        isAsync: boolean;
        isExported: boolean;
        isArrow: boolean;
      }>;
      classes: Array<{
        name: string;
        line: number;
        column: number;
        endLine: number;
        extends?: string;
        implements?: string[];
        methods: Array<{ name: string; line: number; visibility: string; isStatic: boolean; isAsync: boolean }>;
        properties: Array<{ name: string; line: number; type?: string; visibility: string; isStatic: boolean }>;
        isExported: boolean;
        isAbstract: boolean;
      }>;
      types: Array<{
        name: string;
        kind: string;
        line: number;
        column: number;
        isExported: boolean;
      }>;
      parseTime: number;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_PARSE_FILE, filePath, options),

    analyzeRepo: (repoPath: string, options?: {
      useCache?: boolean;
      forceRefresh?: boolean;
      useLLM?: boolean;
      generateContracts?: boolean;
      features?: string[];
    }): Promise<IpcResult<{
      success: boolean;
      analysis?: {
        repoPath: string;
        repoName: string;
        analyzedAt: string;
        features: Array<{
          name: string;
          basePath: string;
          language: string;
          frameworks: string[];
          exports: Array<{ name: string; type: string; line: number }>;
          dependencies: string[];
          internalDependencies: string[];
          externalDependencies: string[];
          fileCount: number;
          lineCount: number;
          lastAnalyzed: string;
        }>;
        dependencyGraph: {
          nodes: Array<{ id: string; name: string; type: string; path?: string; exports: string[] }>;
          edges: Array<{ source: string; target: string; type: string; symbols: string[] }>;
          circularDependencies: string[][];
          externalDependencies: Array<{ name: string; usedBy: string[]; importCount: number }>;
        };
        languages: Array<{ language: string; files: number; lines: number; percentage: number }>;
        totalFiles: number;
        totalLines: number;
        analysisDuration: number;
      };
      progress: {
        phase: string;
        totalFiles: number;
        processedFiles: number;
        currentFile?: string;
        currentFeature?: string;
        errors: Array<{ file: string; line?: number; message: string; severity: string; recoverable: boolean }>;
        startedAt: string;
      };
      errors: Array<{ file: string; message: string; severity: string; recoverable: boolean }>;
      duration: number;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_ANALYZE_REPO, repoPath, options),

    getCacheStats: (): Promise<IpcResult<{
      totalEntries: number;
      totalSize: number;
      hitCount: number;
      missCount: number;
      hitRate: number;
      oldestEntry: string;
      newestEntry: string;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_GET_CACHE_STATS),

    clearCache: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_CLEAR_CACHE),

    // Phase 2: Schema Extraction
    extractSchemaFile: (filePath: string): Promise<IpcResult<Array<{
      name: string;
      source: string;
      sourceType: string;
      file: string;
      line: number;
      columns: Array<{
        name: string;
        type: string;
        nullable: boolean;
        primaryKey: boolean;
        unique: boolean;
        defaultValue?: string;
        references?: { table: string; column: string };
      }>;
      relations: Array<{
        type: string;
        target: string;
        foreignKey?: string;
        references?: string;
      }>;
      indexes: Array<{
        columns: string[];
        unique: boolean;
        name?: string;
      }>;
    }>>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXTRACT_SCHEMA_FILE, filePath),

    extractSchemas: (files: Array<{ path: string }>): Promise<IpcResult<Array<{
      name: string;
      source: string;
      sourceType: string;
      file: string;
      line: number;
      columns: Array<{
        name: string;
        type: string;
        nullable: boolean;
        primaryKey: boolean;
        unique: boolean;
      }>;
      relations: Array<{
        type: string;
        target: string;
        foreignKey?: string;
      }>;
      indexes: Array<{
        columns: string[];
        unique: boolean;
      }>;
    }>>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXTRACT_SCHEMAS, files),

    // Phase 2: Event Tracking
    extractEventsFile: (filePath: string): Promise<IpcResult<Array<{
      name: string;
      file: string;
      line: number;
      type: 'producer' | 'consumer';
      pattern: string;
      handler?: string;
      payloadHint?: string;
    }>>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXTRACT_EVENTS_FILE, filePath),

    extractEvents: (files: Array<{ path: string }>): Promise<IpcResult<Array<{
      name: string;
      file: string;
      line: number;
      type: 'producer' | 'consumer';
      pattern: string;
      handler?: string;
      payloadHint?: string;
    }>>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXTRACT_EVENTS, files),

    getEventFlow: (events: Array<{
      name: string;
      type: 'producer' | 'consumer';
      file: string;
    }>): Promise<IpcResult<{
      events: Map<string, {
        name: string;
        producers: Array<{ file: string; line: number }>;
        consumers: Array<{ file: string; line: number; handler?: string }>;
      }>;
      orphanedProducers: string[];
      orphanedConsumers: string[];
      eventChains: Array<string[]>;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_GET_EVENT_FLOW, events),

    // Phase 2: Dependency Graph
    buildFileGraph: (repoPath: string): Promise<IpcResult<{
      nodes: Array<{ id: string; name: string; type: string; path?: string; exports: string[] }>;
      edges: Array<{ source: string; target: string; type: string; symbols: string[] }>;
      circularDependencies: string[][];
      externalDependencies: Array<{ name: string; usedBy: string[]; importCount: number }>;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_BUILD_FILE_GRAPH, repoPath),

    buildFeatureGraph: (features: Array<{
      name: string;
      basePath: string;
      exports: Array<{ name: string }>;
      internalDependencies: string[];
      externalDependencies: string[];
    }>): Promise<IpcResult<{
      nodes: Array<{ id: string; name: string; type: string; path?: string; exports: string[] }>;
      edges: Array<{ source: string; target: string; type: string; symbols: string[] }>;
      circularDependencies: string[][];
      externalDependencies: Array<{ name: string; usedBy: string[]; importCount: number }>;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_BUILD_FEATURE_GRAPH, features),

    getGraphStats: (graph: {
      nodes: Array<{ id: string }>;
      edges: Array<{ source: string; target: string }>;
      circularDependencies: string[][];
      externalDependencies: Array<{ name: string; usedBy: string[]; importCount: number }>;
    }): Promise<IpcResult<{
      totalNodes: number;
      totalEdges: number;
      avgDependencies: number;
      maxDependencies: { node: string; count: number };
      circularCount: number;
      externalPackages: number;
      mostUsedExternal: { name: string; usedBy: string[]; importCount: number } | null;
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_GET_GRAPH_STATS, graph),

    exportGraphDot: (graph: {
      nodes: Array<{ id: string; name: string }>;
      edges: Array<{ source: string; target: string }>;
      circularDependencies: string[][];
    }, options?: { title?: string; highlightCircular?: boolean }): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXPORT_GRAPH_DOT, graph, options),

    exportGraphJson: (graph: {
      nodes: Array<{ id: string; name: string; type: string }>;
      edges: Array<{ source: string; target: string; type: string }>;
    }): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_EXPORT_GRAPH_JSON, graph),

    // Phase 3: Infrastructure Parsing
    parseInfrastructure: (repoPath: string): Promise<IpcResult<{
      terraform: {
        resources: Array<{
          type: string;
          name: string;
          provider: string;
          file: string;
          line: number;
          dependencies: string[];
        }>;
        providers: Array<{ name: string; version?: string; file: string; line: number }>;
        variables: Array<{ name: string; type?: string; description?: string; file: string; line: number }>;
        outputs: Array<{ name: string; value: string; description?: string; file: string; line: number }>;
        modules: string[];
      };
      kubernetes: {
        resources: Array<{
          apiVersion: string;
          kind: string;
          name: string;
          namespace?: string;
          file: string;
        }>;
        namespaces: string[];
        deployments: string[];
        services: string[];
        configMaps: string[];
        secrets: string[];
        ingresses: string[];
      };
      docker: {
        composeFiles: Array<{
          version?: string;
          services: Array<{ name: string; image?: string; file: string }>;
          networks: string[];
          volumes: string[];
          file: string;
        }>;
        services: Array<{ name: string; image?: string; depends_on?: string[]; file: string }>;
        networks: string[];
        volumes: string[];
      };
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_PARSE_INFRA, repoPath),

    parseTerraformFile: (filePath: string): Promise<IpcResult<{
      resources: Array<{ type: string; name: string; provider: string; file: string; line: number }>;
      providers: Array<{ name: string; version?: string; file: string; line: number }>;
      variables: Array<{ name: string; type?: string; file: string; line: number }>;
      outputs: Array<{ name: string; value: string; file: string; line: number }>;
      modules: string[];
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_PARSE_TERRAFORM, filePath),

    parseKubernetesFile: (filePath: string): Promise<IpcResult<Array<{
      apiVersion: string;
      kind: string;
      name: string;
      namespace?: string;
      file: string;
    }>>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_PARSE_KUBERNETES, filePath),

    parseDockerComposeFile: (filePath: string): Promise<IpcResult<{
      version?: string;
      services: Array<{ name: string; image?: string; depends_on?: string[]; file: string }>;
      networks: string[];
      volumes: string[];
      file: string;
    } | null>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_PARSE_DOCKER_COMPOSE, filePath),

    getInfraSummary: (analysis: unknown): Promise<IpcResult<{
      terraform: { resourceCount: number; providerCount: number; moduleCount: number };
      kubernetes: { resourceCount: number; namespaceCount: number };
      docker: { serviceCount: number; networkCount: number };
    }>> =>
      ipcRenderer.invoke(IPC.ANALYSIS_GET_INFRA_SUMMARY, analysis),

    // Events
    onProgress: (callback: (progress: {
      phase: string;
      totalFiles: number;
      processedFiles: number;
      currentFile?: string;
      currentFeature?: string;
      errors: Array<{ file: string; message: string; severity: string }>;
      startedAt: string;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, progress: {
        phase: string;
        totalFiles: number;
        processedFiles: number;
        currentFile?: string;
        currentFeature?: string;
        errors: Array<{ file: string; message: string; severity: string }>;
        startedAt: string;
      }) => callback(progress);
      ipcRenderer.on(IPC.ANALYSIS_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.ANALYSIS_PROGRESS, handler);
    },

    onComplete: (callback: (result: {
      success: boolean;
      duration: number;
      analysis?: { repoName: string; totalFiles: number; totalLines: number };
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, result: {
        success: boolean;
        duration: number;
        analysis?: { repoName: string; totalFiles: number; totalLines: number };
      }) => callback(result);
      ipcRenderer.on(IPC.ANALYSIS_COMPLETE, handler);
      return () => ipcRenderer.removeListener(IPC.ANALYSIS_COMPLETE, handler);
    },

    onError: (callback: (error: {
      file: string;
      message: string;
      severity: string;
      recoverable: boolean;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, error: {
        file: string;
        message: string;
        severity: string;
        recoverable: boolean;
      }) => callback(error);
      ipcRenderer.on(IPC.ANALYSIS_ERROR, handler);
      return () => ipcRenderer.removeListener(IPC.ANALYSIS_ERROR, handler);
    },
  },

  // ==========================================================================
  // REBASE WATCHER API
  // Auto-rebase on remote changes (on-demand mode)
  // ==========================================================================
  rebaseWatcher: {
    start: (config: {
      sessionId: string;
      repoPath: string;
      baseBranch: string;
      currentBranch: string;
      rebaseFrequency: 'never' | 'daily' | 'weekly' | 'on-demand';
      pollIntervalMs?: number;
    }): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_START, config),

    stop: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_STOP, sessionId),

    pause: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_PAUSE, sessionId),

    resume: (sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_RESUME, sessionId),

    getStatus: (sessionId: string): Promise<IpcResult<{
      sessionId: string;
      isWatching: boolean;
      isPaused: boolean;
      isRebasing: boolean;
      behindCount: number;
      aheadCount: number;
      lastChecked: string | null;
      lastRebaseResult: {
        success: boolean;
        message: string;
        timestamp: string;
      } | null;
    } | null>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_GET_STATUS, sessionId),

    forceCheck: (sessionId: string): Promise<IpcResult<{ hasChanges: boolean; behindCount: number }>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_FORCE_CHECK, sessionId),

    triggerRebase: (sessionId: string): Promise<IpcResult<{ success: boolean; message: string }>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_TRIGGER, sessionId),

    list: (): Promise<IpcResult<string[]>> =>
      ipcRenderer.invoke(IPC.REBASE_WATCHER_LIST),

    // Events
    onStatusChanged: (callback: (status: {
      sessionId: string;
      isWatching: boolean;
      isPaused: boolean;
      isRebasing: boolean;
      behindCount: number;
      aheadCount: number;
      lastChecked: string | null;
      lastRebaseResult: { success: boolean; message: string; timestamp: string } | null;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, status: {
        sessionId: string;
        isWatching: boolean;
        isPaused: boolean;
        isRebasing: boolean;
        behindCount: number;
        aheadCount: number;
        lastChecked: string | null;
        lastRebaseResult: { success: boolean; message: string; timestamp: string } | null;
      }) => callback(status);
      ipcRenderer.on(IPC.REBASE_WATCHER_STATUS, handler);
      return () => ipcRenderer.removeListener(IPC.REBASE_WATCHER_STATUS, handler);
    },

    onStopped: (callback: (data: { sessionId: string }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string }) => callback(data);
      ipcRenderer.on(IPC.REBASE_WATCHER_STOPPED, handler);
      return () => ipcRenderer.removeListener(IPC.REBASE_WATCHER_STOPPED, handler);
    },

    onRemoteChangesDetected: (callback: (data: {
      sessionId: string;
      repoPath: string;
      baseBranch: string;
      behindCount: number;
      newCommits: number;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        sessionId: string;
        repoPath: string;
        baseBranch: string;
        behindCount: number;
        newCommits: number;
      }) => callback(data);
      ipcRenderer.on(IPC.REBASE_REMOTE_CHANGES_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.REBASE_REMOTE_CHANGES_DETECTED, handler);
    },

    onAutoRebaseCompleted: (callback: (data: {
      sessionId: string;
      success: boolean;
      message: string;
      hadUncommittedChanges: boolean;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        sessionId: string;
        success: boolean;
        message: string;
        hadUncommittedChanges: boolean;
      }) => callback(data);
      ipcRenderer.on(IPC.REBASE_AUTO_COMPLETED, handler);
      return () => ipcRenderer.removeListener(IPC.REBASE_AUTO_COMPLETED, handler);
    },
  },

  // ==========================================================================
  // FILE SYSTEM API
  // ==========================================================================
  file: {
    readContent: (filePath: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.FILE_READ_CONTENT, filePath),
  },

  // ==========================================================================
  // SHELL/QUICK ACTION API
  // ==========================================================================
  shell: {
    openTerminal: (dirPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.SHELL_OPEN_TERMINAL, dirPath),

    openVSCode: (dirPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.SHELL_OPEN_VSCODE, dirPath),

    openFinder: (dirPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.SHELL_OPEN_FINDER, dirPath),

    copyPath: (pathToCopy: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.SHELL_COPY_PATH, pathToCopy),

    execGitSafe: (repoPath: string, command: string): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number }> =>
      ipcRenderer.invoke(IPC.SHELL_EXEC_GIT_SAFE, repoPath, command),
  },

  // ==========================================================================
  // TERMINAL LOG API
  // ==========================================================================
  terminal: {
    getLogs: (sessionId?: string, limit?: number): Promise<IpcResult<Array<{
      id: string;
      timestamp: string;
      level: string;
      message: string;
      sessionId?: string;
      source?: string;
      command?: string;
      output?: string;
      exitCode?: number;
      duration?: number;
    }>>> =>
      ipcRenderer.invoke(IPC.TERMINAL_GET_LOGS, sessionId, limit),

    clearLogs: (sessionId?: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.TERMINAL_CLEAR, sessionId),

    onLog: (callback: (entry: {
      id: string;
      timestamp: string;
      level: string;
      message: string;
      sessionId?: string;
      source?: string;
      command?: string;
      output?: string;
      exitCode?: number;
      duration?: number;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, entry: {
        id: string;
        timestamp: string;
        level: string;
        message: string;
        sessionId?: string;
        source?: string;
        command?: string;
        output?: string;
        exitCode?: number;
        duration?: number;
      }) => callback(entry);
      ipcRenderer.on(IPC.TERMINAL_LOG, handler);
      return () => ipcRenderer.removeListener(IPC.TERMINAL_LOG, handler);
    },
  },

  // ==========================================================================
  // MERGE WORKFLOW API
  // ==========================================================================
  pr: {
    /** Every pull request this branch has had, newest first (KIT-PR-P11). */
    list: (worktreePath: string, branchName: string): Promise<IpcResult<Array<{
      number: number; url: string; state: string; title: string; createdAt: string; isDraft: boolean;
    }>>> => ipcRenderer.invoke(IPC.PR_LIST, worktreePath, branchName),

    /** GitHub refuses self-approval; this says whether the button can work. */
    canApprove: (worktreePath: string, prNumber: number): Promise<IpcResult<{ allowed: boolean; reason?: string }>> =>
      ipcRenderer.invoke(IPC.PR_CAN_APPROVE, worktreePath, prNumber),

    review: (
      worktreePath: string,
      prNumber: number,
      action: 'approve' | 'request-changes' | 'comment',
      body?: string
    ): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.PR_REVIEW, worktreePath, prNumber, action, body),

    /** Get PR checks for CI status (KIT-PR-P11) */
    checks: (worktreePath: string, branchName: string): Promise<IpcResult<import('../shared/pr-checks-summary').PrChecksSummary>> =>
      ipcRenderer.invoke(IPC.PR_CHECKS, worktreePath, branchName),
  },

  merge: {
    preview: (repoPath: string, sourceBranch: string, targetBranch: string): Promise<IpcResult<{
      sourceBranch: string;
      targetBranch: string;
      canMerge: boolean;
      hasConflicts: boolean;
      conflictingFiles: string[];
      filesChanged: Array<{
        path: string;
        additions: number;
        deletions: number;
        status: string;
      }>;
      commitCount: number;
      aheadBy: number;
      behindBy: number;
      untrackedBlockingFiles?: string[];
      blockingError?: string;
      crossSessionOverlaps?: Array<{ file: string; sessionId: string }>;
    }>> =>
      ipcRenderer.invoke(IPC.MERGE_PREVIEW, repoPath, sourceBranch, targetBranch),

    execute: (
      repoPath: string,
      sourceBranch: string,
      targetBranch: string,
      options?: {
        deleteWorktree?: boolean;
        deleteLocalBranch?: boolean;
        deleteRemoteBranch?: boolean;
        worktreePath?: string;
        skipCiGate?: boolean;
      }
    ): Promise<IpcResult<{
      success: boolean;
      message: string;
      mergeCommitHash?: string;
      filesChanged?: number;
      conflictingFiles?: string[];
      stashRecovered?: boolean;
      stashConflictFiles?: string[];
      gateReason?: 'CI_RED' | 'CI_PENDING' | 'WIP_COMMITS' | 'GH_UNAVAILABLE' | 'CI_UNKNOWN';
      gateDetails?: unknown;
    }>> =>
      ipcRenderer.invoke(IPC.MERGE_EXECUTE, repoPath, sourceBranch, targetBranch, options),

    abort: (repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.MERGE_ABORT, repoPath),

    /**
     * Stash untracked files that are blocking a merge
     * (files that exist locally as untracked but are committed in the source branch)
     * Files are safely stashed, not deleted, and can be recovered via git stash pop.
     */
    cleanUntracked: (repoPath: string, blockingFiles: string[]): Promise<IpcResult<{
      stashed: string[];
      failed: string[];
      stashRef: string;
    }>> =>
      ipcRenderer.invoke(IPC.MERGE_CLEAN_UNTRACKED, repoPath, blockingFiles),

    /**
     * Resolve the actual active branch inside a worktree or repo directory.
     * Use this instead of assuming the session branch name matches reality.
     */
    resolveActiveBranch: (dirPath: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.MERGE_RESOLVE_BRANCH, dirPath),
  },

  // ==========================================================================
  // COMMIT ANALYSIS API
  // AI-powered commit message generation from file diffs
  // ==========================================================================
  commitAnalysis: {
    analyzeStaged: (repoPath: string, options?: {
      includeBody?: boolean;
      maxFilesToAnalyze?: number;
      contextTask?: string;
      contextBranch?: string;
      useAI?: boolean;
    }): Promise<IpcResult<{
      overallType: 'feat' | 'fix' | 'refactor' | 'docs' | 'style' | 'test' | 'build' | 'ci' | 'chore' | 'perf';
      scope: string | null;
      subject: string;
      body: string;
      breakingChange: boolean;
      filesAnalyzed: Array<{
        path: string;
        status: 'added' | 'modified' | 'deleted' | 'renamed';
        additions: number;
        deletions: number;
        diff: string;
        language: string;
        changeType: 'feature' | 'fix' | 'refactor' | 'style' | 'docs' | 'test' | 'config' | 'other';
        summary: string;
      }>;
      suggestedMessage: string;
      alternativeMessages: string[];
    }>> =>
      ipcRenderer.invoke(IPC.COMMIT_ANALYZE_STAGED, repoPath, options),

    analyzeCommit: (repoPath: string, commitHash: string, options?: {
      includeBody?: boolean;
      maxFilesToAnalyze?: number;
      contextTask?: string;
      contextBranch?: string;
      useAI?: boolean;
    }): Promise<IpcResult<{
      overallType: 'feat' | 'fix' | 'refactor' | 'docs' | 'style' | 'test' | 'build' | 'ci' | 'chore' | 'perf';
      scope: string | null;
      subject: string;
      body: string;
      breakingChange: boolean;
      filesAnalyzed: Array<{
        path: string;
        status: 'added' | 'modified' | 'deleted' | 'renamed';
        additions: number;
        deletions: number;
        diff: string;
        language: string;
        changeType: 'feature' | 'fix' | 'refactor' | 'style' | 'docs' | 'test' | 'config' | 'other';
        summary: string;
      }>;
      suggestedMessage: string;
      alternativeMessages: string[];
    }>> =>
      ipcRenderer.invoke(IPC.COMMIT_ANALYZE_COMMIT, repoPath, commitHash, options),

    /**
     * Enable/disable automatic AI-enhanced commit messages
     * When enabled, commits will analyze actual file diffs to generate detailed messages
     */
    setEnhancedEnabled: (enabled: boolean): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.COMMIT_SET_ENHANCED_ENABLED, enabled),

    /**
     * Get whether enhanced commit messages are enabled
     */
    getEnhancedEnabled: (): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.COMMIT_GET_ENHANCED_ENABLED),
  },

  // ==========================================================================
  // DEBUG LOG API
  // Error tracking and diagnostics
  // ==========================================================================
  debugLog: {
    /**
     * Write a log entry from the renderer process
     */
    write: (level: 'debug' | 'info' | 'warn' | 'error', source: string, message: string, details?: unknown): Promise<void> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_WRITE, level, source, message, details),

    /**
     * Get recent logs from memory buffer
     */
    getRecent: (count?: number, level?: string): Promise<IpcResult<Array<{
      timestamp: string;
      level: 'debug' | 'info' | 'warn' | 'error';
      source: string;
      message: string;
      details?: unknown;
    }>>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_GET_RECENT, count, level),

    /**
     * Export all logs for sharing
     */
    export: (): Promise<IpcResult<{
      exportedAt: string;
      appVersion: string;
      platform: string;
      entries: Array<{
        timestamp: string;
        level: 'debug' | 'info' | 'warn' | 'error';
        source: string;
        message: string;
        details?: unknown;
      }>;
    }>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_EXPORT),

    /**
     * Clear all logs
     */
    clear: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_CLEAR),

    /**
     * Get log statistics
     */
    getStats: (): Promise<IpcResult<{
      memoryEntries: number;
      fileSize: number;
      rotatedFiles: number;
    }>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_GET_STATS),

    /**
     * Get log file path
     */
    getPath: (): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_GET_PATH),

    /**
     * Open log folder in system file explorer
     */
    openFolder: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.DEBUG_LOG_OPEN_FOLDER),
  },

  // ==========================================================================
  // CONFLICT RESOLUTION API
  // AI-powered conflict analysis and resolution with user approval
  // ==========================================================================
  conflict: {
    /**
     * Generate AI resolution previews for conflicted files.
     * Returns the full ConflictPreviewResult (previews array + metrics + abort flags).
     */
    generatePreviews: (repoPath: string, targetBranch: string): Promise<IpcResult<{
      repoPath: string;
      currentBranch: string;
      targetBranch: string;
      previews: Array<{
        file: string;
        language: string;
        originalContent: string;
        proposedContent: string;
        status: 'pending' | 'approved' | 'rejected' | 'modified' | 'skipped';
        userModifiedContent?: string;
        skippedReason?: string;
        analysis?: unknown;
        triage?: unknown;
      }>;
      totalConflicts: number;
      resolvedByAI: number;
      failedToResolve: number;
      skippedFiles: number;
      metrics: unknown;
      aborted?: boolean;
      abortReason?: string;
      rebaseSucceededCleanly?: boolean;
    }>> =>
      ipcRenderer.invoke(IPC.CONFLICT_GENERATE_PREVIEWS, repoPath, targetBranch),

    /**
     * Apply user-approved conflict resolutions.
     * Takes the full ConflictResolutionPreview objects from generatePreviews with status set.
     */
    applyApproved: (repoPath: string, previews: Array<{
      file: string;
      language: string;
      originalContent: string;
      proposedContent: string;
      status: 'pending' | 'approved' | 'rejected' | 'modified' | 'skipped';
      userModifiedContent?: string;
      skippedReason?: string;
    }>): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONFLICT_APPLY_APPROVED, repoPath, previews),

    /**
     * Abort rebase and restore previous state
     */
    abortRebase: (repoPath: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONFLICT_ABORT_REBASE, repoPath),

    /**
     * Check if a rebase is currently in progress
     */
    isRebaseInProgress: (repoPath: string): Promise<IpcResult<boolean>> =>
      ipcRenderer.invoke(IPC.CONFLICT_IS_REBASE_IN_PROGRESS, repoPath),

    /**
     * Create a backup branch before applying AI changes
     * Branch name: backup_kit/<sessionId>
     */
    createBackup: (repoPath: string, sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONFLICT_CREATE_BACKUP, repoPath, sessionId),

    /**
     * Delete backup branch after successful resolution
     */
    deleteBackup: (repoPath: string, sessionId: string): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.CONFLICT_DELETE_BACKUP, repoPath, sessionId),

    // Events
    onPreviewsReady: (callback: (data: {
      repoPath: string;
      previews: Array<{ filePath: string; resolution: string }>;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        repoPath: string;
        previews: Array<{ filePath: string; resolution: string }>;
      }) => callback(data);
      ipcRenderer.on(IPC.CONFLICT_PREVIEWS_READY, handler);
      return () => ipcRenderer.removeListener(IPC.CONFLICT_PREVIEWS_READY, handler);
    },

    onRebaseErrorDetected: (callback: (data: {
      sessionId: string;
      repoPath: string;
      baseBranch: string;
      currentBranch: string;
      conflictedFiles: string[];
      errorMessage: string;
      rawError?: string;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: {
        sessionId: string;
        repoPath: string;
        baseBranch: string;
        currentBranch: string;
        conflictedFiles: string[];
        errorMessage: string;
        rawError?: string;
      }) => callback(data);
      ipcRenderer.on(IPC.REBASE_ERROR_DETECTED, handler);
      return () => ipcRenderer.removeListener(IPC.REBASE_ERROR_DETECTED, handler);
    },
  },

  // ==========================================================================
  // WORKER PROCESS API
  // Monitor utility process status and control
  // ==========================================================================
  worker: {
    status: (): Promise<IpcResult<{
      workerAlive: boolean;
      workerReady: boolean;
      workerPid: number | null;
      restartCount: number;
      activeMonitors: number;
      uptimeMs: number;
      workerUptimeSec: number;
      lastPingLatencyMs: number;
      restartHistory: { timestamp: string; exitCode: number; reason: string }[];
      spawnedAt: string | null;
    }>> =>
      ipcRenderer.invoke(IPC.WORKER_STATUS),

    restart: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.WORKER_RESTART),

    onStatusChanged: (callback: (status: {
      workerAlive: boolean;
      workerReady: boolean;
      workerPid: number | null;
      restartCount: number;
      activeMonitors: number;
      uptimeMs: number;
      workerUptimeSec: number;
      lastPingLatencyMs: number;
      restartHistory: { timestamp: string; exitCode: number; reason: string }[];
      spawnedAt: string | null;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, status: Parameters<typeof callback>[0]) => callback(status);
      ipcRenderer.on(IPC.WORKER_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.WORKER_STATUS_CHANGED, handler);
    },
  },

  // ==========================================================================
  // MCP SERVER API
  // ==========================================================================
  // ==========================================================================
  // KIT HARNESS API (KC-S2.1.2) — the Coding tab
  // ==========================================================================
  harness: {
    connection: (): Promise<IpcResult<HarnessConnection>> =>
      ipcRenderer.invoke(IPC.HARNESS_CONNECTION),
    setConnection: (url: string, token?: string): Promise<IpcResult<HarnessConnection>> =>
      ipcRenderer.invoke(IPC.HARNESS_SET_CONNECTION, url, token),
    escalation: (): Promise<IpcResult<CloudEscalationPolicy>> =>
      ipcRenderer.invoke(IPC.HARNESS_GET_ESCALATION),
    setEscalation: (policy: CloudEscalationPolicy): Promise<IpcResult<CloudEscalationPolicy>> =>
      ipcRenderer.invoke(IPC.HARNESS_SET_ESCALATION, policy),
    listRuns: (): Promise<IpcResult<HarnessRunSummary[]>> =>
      ipcRenderer.invoke(IPC.HARNESS_LIST_RUNS),
    getRun: (runId: string): Promise<IpcResult<HarnessRun>> =>
      ipcRenderer.invoke(IPC.HARNESS_GET_RUN, runId),
    getStory: (runId: string, storyId: string): Promise<IpcResult<HarnessStory>> =>
      ipcRenderer.invoke(IPC.HARNESS_GET_STORY, runId, storyId),
    submitStories: (
      stories: unknown[],
      options?: { repo?: string; auto_approve?: boolean; models?: Record<string, string> }
    ): Promise<IpcResult<{ run_id: string; stories: string[] }>> =>
      ipcRenderer.invoke(IPC.HARNESS_SUBMIT_STORIES, stories, options),
    submitEpic: (
      source: string,
      repo: string,
      options?: { auto_approve?: boolean; kind?: string; id_prefix?: string }
    ): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_SUBMIT_EPIC, source, repo, options),
    approve: (runId: string, storyId: string | null, approved: boolean, comment?: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_APPROVE, runId, storyId, approved, comment),
    answer: (runId: string, storyId: string, text: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_ANSWER, runId, storyId, text),
    pause: (runId: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_PAUSE, runId),
    resume: (runId: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_RESUME, runId),
    cancel: (runId: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke(IPC.HARNESS_CANCEL, runId),
    clusterStatus: (): Promise<IpcResult<HarnessClusterStatus>> =>
      ipcRenderer.invoke(IPC.HARNESS_CLUSTER_STATUS),
    events: (runId: string, afterEventId?: string | null): Promise<IpcResult<HarnessEventsPage>> =>
      ipcRenderer.invoke(IPC.HARNESS_EVENTS, runId, afterEventId),
    storyDiff: (runId: string, storyId: string): Promise<IpcResult<SessionDiff>> =>
      ipcRenderer.invoke(IPC.HARNESS_STORY_DIFF, runId, storyId),
    screenshot: (runId: string, storyId: string, path: string): Promise<IpcResult<string>> =>
      ipcRenderer.invoke(IPC.HARNESS_SCREENSHOT, runId, storyId, path),
    /** What a story's commands print (KC-S2.1.16); the codes of HARNESS_ERRORS tell the failures apart. */
    storyOutput: (runId: string, storyId: string, options?: HarnessOutputQuery): Promise<IpcResult<HarnessOutputPage>> =>
      ipcRenderer.invoke(IPC.HARNESS_STORY_OUTPUT, runId, storyId, options),
    /** A devops-agent://coding?run=… link was opened (KC-S2.3.1); runId is null for a bare link. */
    onOpenRun: (callback: (runId: string | null) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, runId: string | null) => callback(runId);
      ipcRenderer.on(IPC.HARNESS_OPEN_RUN, handler);
      return () => ipcRenderer.removeListener(IPC.HARNESS_OPEN_RUN, handler);
    },
  },

  mcp: {
    status: (): Promise<IpcResult<McpServerStatus>> =>
      ipcRenderer.invoke(IPC.MCP_SERVER_STATUS),

    getAgentSessionPolicy: (): Promise<IpcResult<{
      enabled: boolean;
      maxConcurrentGlobal: number;
      maxConcurrentPerRepo: number;
      agentsMayCloseUiSessions: boolean;
    }>> => ipcRenderer.invoke(IPC.MCP_GET_AGENT_SESSION_POLICY),

    setAgentSessionPolicy: (patch: {
      enabled?: boolean;
      maxConcurrentGlobal?: number;
      maxConcurrentPerRepo?: number;
      agentsMayCloseUiSessions?: boolean;
    }): Promise<IpcResult<{
      enabled: boolean;
      maxConcurrentGlobal: number;
      maxConcurrentPerRepo: number;
      agentsMayCloseUiSessions: boolean;
    }>> => ipcRenderer.invoke(IPC.MCP_SET_AGENT_SESSION_POLICY, patch),

    getAgentSessionCount: (): Promise<IpcResult<{
      active: number;
      limits: { enabled: boolean; maxConcurrentGlobal: number; maxConcurrentPerRepo: number };
    }>> => ipcRenderer.invoke(IPC.MCP_GET_AGENT_SESSION_COUNT),

    getCallLog: (limit?: number): Promise<IpcResult<Array<{
      timestamp: string;
      toolName: string;
      sessionId: string;
      success: boolean;
      durationMs: number;
      error?: string;
    }>>> =>
      ipcRenderer.invoke(IPC.MCP_GET_CALL_LOG, limit),

    onServerStarted: (callback: (data: { port: number; url: string }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, data: { port: number; url: string }) => callback(data);
      ipcRenderer.on(IPC.MCP_SERVER_STARTED, handler);
      return () => ipcRenderer.removeListener(IPC.MCP_SERVER_STARTED, handler);
    },

    onToolCalled: (callback: (entry: {
      timestamp: string;
      toolName: string;
      sessionId: string;
      success: boolean;
      durationMs: number;
      error?: string;
    }) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, entry: any) => callback(entry);
      ipcRenderer.on(IPC.MCP_TOOL_CALLED, handler);
      return () => ipcRenderer.removeListener(IPC.MCP_TOOL_CALLED, handler);
    },

    installClaudeCode: (): Promise<IpcResult<{ path: string }>> =>
      ipcRenderer.invoke(IPC.MCP_INSTALL_CLAUDE_CODE),

    uninstallClaudeCode: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.MCP_UNINSTALL_CLAUDE_CODE),

    checkClaudeCodeConfig: (): Promise<IpcResult<{
      installed: boolean;
      path: string;
      currentUrl: string | null;
      portMismatch: boolean;
    }>> =>
      ipcRenderer.invoke(IPC.MCP_CHECK_CLAUDE_CODE_CONFIG),

    installClaudeDesktop: (): Promise<IpcResult<{ path: string }>> =>
      ipcRenderer.invoke(IPC.MCP_INSTALL_CLAUDE_DESKTOP),

    uninstallClaudeDesktop: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.MCP_UNINSTALL_CLAUDE_DESKTOP),

    checkClaudeDesktopConfig: (): Promise<IpcResult<{
      installed: boolean;
      path: string;
      currentUrl: string | null;
      portMismatch: boolean;
    }>> =>
      ipcRenderer.invoke(IPC.MCP_CHECK_CLAUDE_DESKTOP_CONFIG),
  },

  // ==========================================================================
  // AUTO-UPDATE API
  // ==========================================================================
  update: {
    check: (): Promise<IpcResult<AppUpdateInfo>> =>
      ipcRenderer.invoke(IPC.UPDATE_CHECK),

    download: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.UPDATE_DOWNLOAD),

    install: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.UPDATE_INSTALL),

    getStatus: (): Promise<IpcResult<AppUpdateInfo>> =>
      ipcRenderer.invoke(IPC.UPDATE_GET_STATUS),
    markStarted: (): Promise<IpcResult<void>> =>
      ipcRenderer.invoke(IPC.UPDATE_MARK_STARTED),

    onAvailable: (callback: (info: AppUpdateInfo) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, info: AppUpdateInfo) => callback(info);
      ipcRenderer.on(IPC.UPDATE_AVAILABLE, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_AVAILABLE, handler);
    },

    onNotAvailable: (callback: (info: AppUpdateInfo) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, info: AppUpdateInfo) => callback(info);
      ipcRenderer.on(IPC.UPDATE_NOT_AVAILABLE, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_NOT_AVAILABLE, handler);
    },

    onProgress: (callback: (info: AppUpdateInfo) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, info: AppUpdateInfo) => callback(info);
      ipcRenderer.on(IPC.UPDATE_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_PROGRESS, handler);
    },

    onDownloaded: (callback: (info: AppUpdateInfo) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, info: AppUpdateInfo) => callback(info);
      ipcRenderer.on(IPC.UPDATE_DOWNLOADED, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_DOWNLOADED, handler);
    },

    onError: (callback: (info: AppUpdateInfo) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, info: AppUpdateInfo) => callback(info);
      ipcRenderer.on(IPC.UPDATE_ERROR, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_ERROR, handler);
    },
  },

  };

// Expose to renderer
contextBridge.exposeInMainWorld('api', api);

// Export type for renderer usage
export type ElectronAPI = typeof api;
