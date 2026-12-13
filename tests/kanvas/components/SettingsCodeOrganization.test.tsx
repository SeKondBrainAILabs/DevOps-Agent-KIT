/**
 * KC-S1.2.2.2: Code Organization preference in Settings modal
 */

import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock the agentStore at the top level (must be before imports)
let mockReportedSessionsMap = new Map();
let mockSelectedSessionId = 'session-1';
jest.mock('../../../renderer/store/agentStore', () => ({
  useAgentStore: (selector: (state: any) => any) => selector({
    reportedSessions: mockReportedSessionsMap,
    selectedSessionId: mockSelectedSessionId,
  }),
}));

import { SettingsModal } from '../../../renderer/components/features/SettingsModal';

interface OrganizationConfig {
  enabled: boolean;
  structure: 'feature-folders' | 'flat' | 'custom';
  setupCompleted: boolean;
  setupCompletedAt?: string;
}

function installContractRegistryApi(initialConfig?: OrganizationConfig) {
  let storedConfig = initialConfig ?? { enabled: true, structure: 'feature-folders', setupCompleted: true };
  
  const api = {
    getOrganizationConfig: jest.fn(async (_repoPath: string): Promise<{ success: boolean; data?: OrganizationConfig; error?: { message: string } }> => {
      return { success: true, data: storedConfig };
    }),
    setOrganizationConfig: jest.fn(async (_repoPath: string, config: OrganizationConfig): Promise<{ success: boolean; error?: { message: string } }> => {
      storedConfig = config;
      return { success: true };
    }),
  };
  
  (window as any).api = { 
    ...(window as any).api, 
    contractRegistry: api,
    config: {
      getAll: jest.fn(async () => ({ success: true, data: { theme: 'dark', defaultAgentType: 'claude', autoWatch: false, autoPush: false, onboardingCompleted: true } })),
      set: jest.fn(async () => ({ success: true })),
    },
    version: {
      getRepoVersion: jest.fn(async () => ({ success: true, data: { version: '1.0.0', major: 1, minor: 0, patch: 0 } })),
      getSettings: jest.fn(async () => ({ success: true, data: { autoVersionBump: true } })),
    },
    app: {
      getVersion: jest.fn(async () => '1.0.0'),
    },
    update: {
      getStatus: jest.fn(async () => ({ success: true, data: {} })),
    },
    credential: {
      has: jest.fn(async () => ({ success: true, data: false })),
    },
  };
  
  return api;
}

function setupMockSessions() {
  mockReportedSessionsMap = new Map([
    ['session-1', { sessionId: 'session-1', repoPath: '/test/repo', sessionData: { task: 'Test task', branchName: 'test-branch', agentType: 'claude' } } as any]
  ]);
  mockSelectedSessionId = 'session-1';
}

describe('SettingsModal Code Organization section (KC-S1.2.2.2 AC1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMockSessions();
  });

  it('section renders with heading, current preference display, and a control to change it', async () => {
    installContractRegistryApi({ enabled: true, structure: 'feature-folders', setupCompleted: true });
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    // Wait for General tab to be active
    await waitFor(() => {
      expect(screen.getByText('General')).toBeInTheDocument();
    });
    
    // Check that the Code Organization section exists
    expect(screen.getByText('Code Organization')).toBeInTheDocument();
    
    // Check that the current preference is shown
    expect(screen.getAllByText('Feature-based')[0]).toBeInTheDocument();
    
    // Check that there's a control to change it (dropdown/select)
    const select = screen.getByRole('combobox');
    expect(select).toBeInTheDocument();
  });
});

describe('SettingsModal Code Organization current preference (KC-S1.2.2.2 AC2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMockSessions();
  });

  it('shows Feature-based when getOrganizationConfig returns {enabled: true, structure: "feature-folders"}', async () => {
    installContractRegistryApi({ enabled: true, structure: 'feature-folders', setupCompleted: true });
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    await waitFor(() => {
      expect(screen.getAllByText('Feature-based')[0]).toBeInTheDocument();
    });
    
    // Verify the dropdown has feature-folders as the selected value
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('feature-folders');
  });

  it('shows Flat when getOrganizationConfig returns {enabled: true, structure: "flat"}', async () => {
    installContractRegistryApi({ enabled: true, structure: 'flat', setupCompleted: true });
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    await waitFor(() => {
      expect(screen.getByText('Flat')).toBeInTheDocument();
    });
    
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('flat');
  });
});

describe('SettingsModal Code Organization saves (KC-S1.2.2.2 AC3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMockSessions();
  });

  it('changing the preference and saving calls setOrganizationConfig with the new structure', async () => {
    const api = installContractRegistryApi({ enabled: true, structure: 'feature-folders', setupCompleted: true });
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    await waitFor(() => {
      expect(screen.getAllByText('Feature-based')[0]).toBeInTheDocument();
    });
    
    // Change the preference to flat
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // Click save button
    const saveButton = screen.getByText('Save Settings');
    await userEvent.click(saveButton);
    
    // Verify setOrganizationConfig was called with the new structure
    await waitFor(() => {
      expect(api.setOrganizationConfig).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          structure: 'flat',
          enabled: true,
          setupCompleted: true,
        })
      );
    });
  });
});

describe('SettingsModal Code Organization warns (KC-S1.2.2.2 AC4)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMockSessions();
  });

  it('shows a warning when switching from feature-based to flat', async () => {
    installContractRegistryApi({ enabled: true, structure: 'feature-folders', setupCompleted: true });
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    await waitFor(() => {
      expect(screen.getAllByText('Feature-based')[0]).toBeInTheDocument();
    });
    
    // Change the preference to flat
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // A warning element should appear - check for an element with warning-related text
    // Use a more specific query than page-wide text search
    expect(screen.getByText(/warning/i)).toBeInTheDocument();
  });

  it('if the warning is declined, nothing is saved and the control stays on feature-based', async () => {
    const api = installContractRegistryApi({ enabled: true, structure: 'feature-folders', setupCompleted: true });
    
    // Mock dialog.showMessage to return false (user cancelled)
    (window as any).api.dialog = {
      showMessage: jest.fn(async () => ({ success: true, response: 0 })), // 0 = Cancel
    };
    
    const onClose = jest.fn();
    render(<SettingsModal onClose={onClose} />);
    
    await waitFor(() => {
      expect(screen.getAllByText('Feature-based')[0]).toBeInTheDocument();
    });
    
    // Get the current value display element before changing
    const currentValueDisplay = screen.getAllByText('Feature-based')[0];
    
    // Change the preference to flat
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // The dialog should be shown and user should decline
    // Since we mock the dialog to return Cancel, the select should revert
    await waitFor(() => {
      // Assert on the select element's value directly
      expect(select).toHaveValue('feature-folders');
    });
    
    // Verify setOrganizationConfig was NOT called
    expect(api.setOrganizationConfig).not.toHaveBeenCalled();
    
    // Assert on the current value display element with toHaveTextContent
    expect(currentValueDisplay).toHaveTextContent('Feature-based');
  });
});
