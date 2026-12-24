/**
 * UI Store
 * Zustand store for UI state (modals, sidebar, etc.)
 */

import { create } from 'zustand';

/**
 * Main views. 'coding' (KIT Harness, KC-S2.1.1) comes first on the rail as the
 * cross-repo board; the app opens on the sessions dashboard, and each session
 * has its own Code tab for its repo's runs.
 */
export type MainView = 'coding' | 'dashboard' | 'commits' | 'artefacts' | 'workspaces';

export const DEFAULT_MAIN_VIEW: MainView = 'dashboard';
/** The two views of the Coding tab (KC-S2.1.13). */
export type CodingTabView = 'overview' | 'board';
export type SidebarTab = 'artefacts' | 'agents';

interface UIState {
  // Sidebar
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  sidebarTab: SidebarTab;

  // Main view
  mainView: MainView;
  /** A KIT Harness run to bring forward in the Coding tab (a devops-agent:// link, KC-S2.3.1). */
  codingFocusRunId: string | null;
  /** The view of the Coding tab, kept while the app runs. */
  codingView: CodingTabView;

  // Modals
  showNewSessionWizard: boolean;
  showCloseSessionDialog: boolean;
  showSettingsModal: boolean;
  showCreateAgentWizard: boolean;
  /** Optional repo path to pre-fill when CreateAgentWizard opens (Day 2). */
  createAgentWizardRepoPath: string | null;
  /** Optional task description to pre-fill when CreateAgentWizard opens. */
  createAgentWizardTask: string | null;
  showOnboarding: boolean;
  closeSessionId: string | null;
  /** Repo path whose RepoDetailModal is currently open (Day 2). */
  repoDetailPath: string | null;

  // Split pane
  mainSplitPosition: number;

  // Actions
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setMainView: (view: MainView) => void;
  setCodingFocusRunId: (runId: string | null) => void;
  setCodingView: (view: CodingTabView) => void;
  setShowNewSessionWizard: (show: boolean) => void;
  setShowCloseSessionDialog: (show: boolean, sessionId?: string) => void;
  setShowSettingsModal: (show: boolean) => void;
  setShowCreateAgentWizard: (show: boolean) => void;
  /** Open the wizard with a specific repo path pre-selected (Day 2). */
  openCreateAgentWizardForRepo: (repoPath: string) => void;
  /** Open the wizard pre-filled with both repo path and task description. */
  openCreateAgentWizardWithTask: (repoPath: string, task: string) => void;
  setShowOnboarding: (show: boolean) => void;
  /** Open / close the RepoDetailModal (Day 2). */
  openRepoDetail: (repoPath: string) => void;
  closeRepoDetail: () => void;
  setMainSplitPosition: (position: number) => void;
}

export const useUIStore = create<UIState>((set) => ({
  // Sidebar
  sidebarCollapsed: false,
  sidebarWidth: 300,
  sidebarTab: 'agents',

  // Main view
  mainView: DEFAULT_MAIN_VIEW,
  codingFocusRunId: null,
  codingView: 'overview',

  // Modals
  showNewSessionWizard: false,
  showCloseSessionDialog: false,
  showSettingsModal: false,
  showCreateAgentWizard: false,
  createAgentWizardRepoPath: null,
  createAgentWizardTask: null,
  showOnboarding: false,
  closeSessionId: null,
  repoDetailPath: null,

  // Split pane
  mainSplitPosition: 60, // percentage

  // Actions
  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  setSidebarWidth: (width) => set({ sidebarWidth: width }),

  setSidebarTab: (tab) => set({ sidebarTab: tab }),

  setMainView: (view) => set({ mainView: view }),

  // The run is brought forward on the board, where a proposed run is approved.
  setCodingFocusRunId: (runId) => set(runId === null ? { codingFocusRunId: null } : { codingFocusRunId: runId, codingView: 'board' }),

  setCodingView: (view) => set({ codingView: view }),

  setShowNewSessionWizard: (show) => set({ showNewSessionWizard: show }),

  setShowCloseSessionDialog: (show, sessionId) =>
    set({ showCloseSessionDialog: show, closeSessionId: sessionId || null }),

  setShowSettingsModal: (show) => set({ showSettingsModal: show }),

  setShowCreateAgentWizard: (show) =>
    set((state) => ({
      showCreateAgentWizard: show,
      // Clear prefill when explicitly closing; leave alone when opening so
      // openCreateAgentWizardForRepo's prefill survives.
      createAgentWizardRepoPath: show ? state.createAgentWizardRepoPath : null,
      createAgentWizardTask: show ? state.createAgentWizardTask : null,
    })),

  openCreateAgentWizardForRepo: (repoPath) =>
    set({ showCreateAgentWizard: true, createAgentWizardRepoPath: repoPath, createAgentWizardTask: null }),

  openCreateAgentWizardWithTask: (repoPath, task) =>
    set({ showCreateAgentWizard: true, createAgentWizardRepoPath: repoPath, createAgentWizardTask: task }),

  setShowOnboarding: (show) => set({ showOnboarding: show }),

  openRepoDetail: (repoPath) => set({ repoDetailPath: repoPath }),
  closeRepoDetail: () => set({ repoDetailPath: null }),

  setMainSplitPosition: (position) => set({ mainSplitPosition: position }),
}));
