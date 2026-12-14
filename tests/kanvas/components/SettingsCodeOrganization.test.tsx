/**
 * SettingsModal Code Organization Section Tests
 * Story KC-S1.2.2.2 - Change the code-organization preference from Settings
 */

import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsModal } from '../../../renderer/components/features/SettingsModal';

// Mock the useAgentStore
jest.mock('../../../renderer/store/agentStore', () => ({
  useAgentStore: jest.fn(),
}));

const mockUseAgentStore = jest.requireMock('../../../renderer/store/agentStore').useAgentStore;

// Minimal API mock - only what's needed for the tests
function createMinimalApi() {
  const mocks = {
    config: {
      getAll: jest.fn().mockResolvedValue({ success: true, data: { theme: 'dark', defaultAgentType: 'claude', autoWatch: false, autoPush: false } }),
      set: jest.fn().mockResolvedValue({ success: true }),
    },
    credential: {
      has: jest.fn().mockResolvedValue({ success: true, data: false }),
      set: jest.fn().mockResolvedValue({ success: true }),
    },
    app: {
      getVersion: jest.fn().mockResolvedValue('1.0.0'),
    },
    update: {
      getStatus: jest.fn().mockResolvedValue({ success: true, data: null }),
      onAvailable: jest.fn().mockReturnValue(() => {}),
      onNotAvailable: jest.fn().mockReturnValue(() => {}),
      onProgress: jest.fn().mockReturnValue(() => {}),
      onDownloaded: jest.fn().mockReturnValue(() => {}),
      onError: jest.fn().mockReturnValue(() => {}),
    },
    dialog: {
      openDirectory: jest.fn().mockResolvedValue({ success: true, data: '/test/repo' }),
    },
    version: {
      getRepoVersion: jest.fn().mockResolvedValue({ success: true, data: { version: '1.0.0', major: 1, minor: 0, patch: 0 } }),
      getSettings: jest.fn().mockResolvedValue({ success: true, data: { autoVersionBump: true } }),
      setSettings: jest.fn().mockResolvedValue({ success: true }),
      bump: jest.fn().mockResolvedValue({ success: true, data: { version: '1.0.1', major: 1, minor: 0, patch: 1 } }),
    },
    contractRegistry: {
      getOrganizationConfig: jest.fn().mockResolvedValue({
        success: true,
        data: { enabled: true, structure: 'feature-folders' as const, setupCompleted: true },
      }),
      setOrganizationConfig: jest.fn().mockResolvedValue({ success: true, data: undefined }),
    },
    mcp: {
      getAgentSessionCount: jest.fn().mockResolvedValue({ success: true, data: { limits: null } }),
      status: jest.fn().mockResolvedValue({ success: true, data: null }),
      checkClaudeCodeConfig: jest.fn().mockResolvedValue({ success: true, data: null }),
      checkClaudeDesktopConfig: jest.fn().mockResolvedValue({ success: true, data: null }),
      setAgentSessionPolicy: jest.fn().mockResolvedValue({ success: true, data: null }),
    },
    debugLog: {
      getStats: jest.fn().mockResolvedValue({ success: true, data: null }),
    },
    recovery: { scanAll: jest.fn(), recoverSession: jest.fn(), deleteOrphaned: jest.fn() },
    cleanup: { quick: jest.fn() },
    instance: { clearAll: jest.fn() },
  };

  (window as any).api = mocks as any;
  return mocks;
}

describe('SettingsModal - Code Organization Section', () => {
  const defaultProps = { onClose: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    const mockSessions = new Map([['s1', { sessionId: 's1', repoPath: '/test/repo', sessionData: {}, lastModified: new Date() }]]);
    mockUseAgentStore.mockImplementation((selector) => {
      if (typeof selector === 'function') {
        return selector({ reportedSessions: mockSessions, selectedSessionId: 's1' });
      }
      return null;
    });
    createMinimalApi();
  });

  describe('AC1: section', () => {
    it('should show a Code Organization section with heading and control', async () => {
      render(<SettingsModal {...defaultProps} />);

      // Wait for initial content to load
      await waitFor(() => expect(screen.getByText(/repo version/i)).toBeInTheDocument(), { timeout: 5000 });

      // Check for Code Organization heading
      expect(screen.getByText(/code organization/i)).toBeInTheDocument();

      // Check for current preference display
      const codeOrgSection = screen.getByRole('heading', { name: /code organization/i }).closest('section') || screen.getByRole('heading', { name: /code organization/i }).parentElement;
    expect(within(codeOrgSection!).getByText(/feature-based/i)).toBeInTheDocument();

      // Check for a control to change the preference
      const select = screen.getByRole('combobox', { name: /code organization/i });
      expect(select).toBeInTheDocument();
    });
  });

  describe('AC2: current preference', () => {
    it('should display "Feature-based" for feature-folders structure', async () => {
      const api = createMinimalApi();
      api.contractRegistry.getOrganizationConfig.mockResolvedValue({
        success: true,
        data: { enabled: true, structure: 'feature-folders' as const, setupCompleted: true },
      });

      render(<SettingsModal {...defaultProps} />);
      await waitFor(() => expect(screen.getByText(/code organization/i)).toBeInTheDocument(), { timeout: 5000 });

      const codeOrgSection = screen.getByRole('heading', { name: /code organization/i }).closest('section') || screen.getByRole('heading', { name: /code organization/i }).parentElement;
    expect(within(codeOrgSection!).getByText(/feature-based/i)).toBeInTheDocument();
    });

    it('should display "Flat" for flat structure', async () => {
      const api = createMinimalApi();
      api.contractRegistry.getOrganizationConfig.mockResolvedValue({
        success: true,
        data: { enabled: true, structure: 'flat' as const, setupCompleted: true },
      });

      render(<SettingsModal {...defaultProps} />);
      await waitFor(() => expect(screen.getByText(/code organization/i)).toBeInTheDocument(), { timeout: 5000 });

      const flatSection = screen.getByRole('heading', { name: /code organization/i }).closest('section') || screen.getByRole('heading', { name: /code organization/i }).parentElement;
    expect(within(flatSection!).getByText(/flat/i)).toBeInTheDocument();
    });
  });

  describe('AC3: saves', () => {
    it('should call setOrganizationConfig with the new structure when saving', async () => {
      const api = createMinimalApi();

      render(<SettingsModal {...defaultProps} />);
      await waitFor(() => expect(screen.getByText(/code organization/i)).toBeInTheDocument(), { timeout: 5000 });

      const select = screen.getByRole('combobox', { name: /code organization/i });
      await userEvent.selectOptions(select, 'flat');

      const saveButton = screen.getByRole('button', { name: /save settings/i });
      await userEvent.click(saveButton);

      await waitFor(() => {
        expect(api.contractRegistry.setOrganizationConfig).toHaveBeenCalledWith(
          '/test/repo',
          expect.objectContaining({ structure: 'flat' })
        );
      }, { timeout: 5000 });
    });
  });

  describe('AC4: warns', () => {
    it('should show a warning when switching from feature-based to flat', async () => {
      const api = createMinimalApi();
      api.contractRegistry.getOrganizationConfig.mockResolvedValue({
        success: true,
        data: { enabled: true, structure: 'feature-folders' as const, setupCompleted: true },
      });

      render(<SettingsModal {...defaultProps} />);
      await waitFor(() => expect(screen.getByText(/code organization/i)).toBeInTheDocument(), { timeout: 5000 });

      jest.spyOn(window, 'confirm').mockReturnValue(true);

      const select = screen.getByRole('combobox', { name: /code organization/i });
      await userEvent.selectOptions(select, 'flat');

      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Warning'));
    });

    it('should not save if warning is declined', async () => {
      const api = createMinimalApi();
      api.contractRegistry.getOrganizationConfig.mockResolvedValue({
        success: true,
        data: { enabled: true, structure: 'feature-folders' as const, setupCompleted: true },
      });

      render(<SettingsModal {...defaultProps} />);
      await waitFor(() => expect(screen.getByText(/code organization/i)).toBeInTheDocument(), { timeout: 5000 });

      jest.spyOn(window, 'confirm').mockReturnValue(false);

      const select = screen.getByRole('combobox', { name: /code organization/i });
      await userEvent.selectOptions(select, 'flat');

      expect(api.contractRegistry.setOrganizationConfig).not.toHaveBeenCalled();
      expect(select).toHaveValue('feature-folders');
    });
  });
});
