/**
 * KC-S2.1.1 AC2: App renders the Coding view for mainView === 'coding', which is
 * where the app opens. The rest of the shell (layout, other views, modals and
 * the agent subscriptions) is stubbed: only App's view selection is under test.
 */

import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react';

function mockStub(name: string) {
  return () => ({ [name]: () => null });
}
jest.mock('../../../renderer/components/layouts/MainLayout', () => ({
  MainLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
jest.mock('../../../renderer/components/layouts/Sidebar', mockStub('Sidebar'));
jest.mock('../../../renderer/components/layouts/StatusBar', mockStub('StatusBar'));
jest.mock('../../../renderer/components/features/DashboardCanvas', () => ({ DashboardCanvas: () => <div data-testid="dashboard" /> }));
jest.mock('../../../renderer/components/features/SessionDetailView', mockStub('SessionDetailView'));
jest.mock('../../../renderer/components/features/UniversalCommitsView', () => ({ UniversalCommitsView: () => <div data-testid="commits-view" /> }));
jest.mock('../../../renderer/components/features/WorkspaceBrowserView', mockStub('WorkspaceBrowserView'));
jest.mock('../../../renderer/components/ui/HomeArtefactLeft', mockStub('HomeArtefactLeft'));
jest.mock('../../../renderer/components/features/NewSessionWizard', mockStub('NewSessionWizard'));
jest.mock('../../../renderer/components/features/CloseSessionDialog', mockStub('CloseSessionDialog'));
jest.mock('../../../renderer/components/features/SettingsModal', mockStub('SettingsModal'));
jest.mock('../../../renderer/components/features/CreateAgentWizard', mockStub('CreateAgentWizard'));
jest.mock('../../../renderer/components/features/RepoDetailModal', mockStub('RepoDetailModal'));
jest.mock('../../../renderer/components/features/RebaseMergeErrorDialog', mockStub('RebaseMergeErrorDialog'));
jest.mock('../../../renderer/components/features/OnboardingModal', mockStub('OnboardingModal'));
jest.mock('../../../renderer/components/features/StaleSessionsDialog', mockStub('StaleSessionsDialog'));
jest.mock('../../../renderer/components/features/AgentSessionsExpiredDialog', mockStub('AgentSessionsExpiredDialog'));
jest.mock('../../../renderer/hooks/useKeyboardShortcuts', () => ({ useKeyboardShortcuts: () => undefined }));
jest.mock('../../../renderer/hooks/useAgentSubscription', () => ({ useAgentSubscription: () => undefined }));
jest.mock('../../../renderer/hooks/useContractGenerationSubscription', () => ({ useContractGenerationSubscription: () => undefined }));

import App from '../../../renderer/App';
import { useUIStore } from '../../../renderer/store/uiStore';
import { installHarnessApi } from '../fixtures/harness/mockHarness';

// jsdom has none; the Overview measures its graph with it (KC-S2.1.13).
(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };

describe('App (KC-S2.1.1 AC2)', () => {
  it('opens on the sessions view and switches to the Coding view from the store', async () => {
    installHarnessApi();
    const api = (window as any).api;
    api.config = { ...api.config, get: jest.fn(async () => ({ success: true, data: true })) };
    useUIStore.setState({ mainView: useUIStore.getInitialState().mainView });
    render(<App />);
    expect(screen.queryByTestId('coding-view')).not.toBeInTheDocument();

    act(() => useUIStore.getState().setMainView('coding'));
    expect(screen.getByTestId('coding-view')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('overview-headline')).toBeInTheDocument());

    act(() => useUIStore.getState().setMainView('commits'));
    expect(screen.queryByTestId('coding-view')).not.toBeInTheDocument();
    expect(screen.getByTestId('commits-view')).toBeInTheDocument();

    act(() => useUIStore.getState().setMainView('coding'));
    expect(screen.getByTestId('coding-view')).toBeInTheDocument();
  });
});

describe('App: devops-agent:// links (KC-S2.3.1)', () => {
  it('a devops-agent://coding?run=… link opens the Coding view on that run', async () => {
    let deliver: ((runId: string | null) => void) | undefined;
    installHarnessApi({
      onOpenRun: jest.fn((cb: (runId: string | null) => void) => {
        deliver = cb;
        return () => undefined;
      }),
    });
    const api = (window as any).api;
    api.config = { ...api.config, get: jest.fn(async () => ({ success: true, data: true })) };
    useUIStore.setState({ mainView: 'commits', codingFocusRunId: null });
    render(<App />);
    expect(screen.getByTestId('commits-view')).toBeInTheDocument();

    act(() => deliver?.('20260929T181500-ab12cd'));

    expect(screen.getByTestId('coding-view')).toBeInTheDocument();
    expect(useUIStore.getState().codingFocusRunId).toBe('20260929T181500-ab12cd');
    expect(screen.getByTestId('coding-focused-run')).toHaveTextContent('20260929T181500-ab12cd');
  });
});

