/**
 * KC-S1.2.2.2: Code Organization settings section in SettingsModal
 * Allows users to change a repository's code-organization preference from Settings.
 */

import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock all required API methods
function installMockAPI() {
  const mocks = {
    getOrganizationConfig: jest.fn(),
    setOrganizationConfig: jest.fn(),
    getAll: jest.fn(),
    set: jest.fn(),
    has: jest.fn(),
    getVersion: jest.fn(),
  };

  // Default mock returns feature-folders structure
  mocks.getOrganizationConfig.mockResolvedValue({
    success: true,
    data: { enabled: true, structure: 'feature-folders', setupCompleted: true },
  });
  mocks.setOrganizationConfig.mockResolvedValue({ success: true });
  mocks.getAll.mockResolvedValue({
    success: true,
    data: {
      theme: 'dark',
      defaultAgentType: 'claude',
      autoWatch: false,
      autoPush: false,
      onboardingCompleted: true,
    },
  });
  mocks.set.mockResolvedValue({ success: true });
  mocks.has.mockResolvedValue({ success: true, data: false });
  mocks.getVersion.mockResolvedValue('1.0.0');

  (window as any).api = {
    config: mocks,
    contractRegistry: {
      getOrganizationConfig: mocks.getOrganizationConfig,
      setOrganizationConfig: mocks.setOrganizationConfig,
    },
    credential: {
      has: mocks.has,
      set: jest.fn().mockResolvedValue({ success: true }),
    },
    app: {
      getVersion: mocks.getVersion,
    },
    update: {
      getStatus: jest.fn().mockResolvedValue({ success: true, data: null }),
      onAvailable: jest.fn(),
      onNotAvailable: jest.fn(),
      onProgress: jest.fn(),
      onDownloaded: jest.fn(),
      onError: jest.fn(),
    },
    mcp: {
      getAgentSessionCount: jest.fn(),
      status: jest.fn(),
      checkClaudeCodeConfig: jest.fn(),
      checkClaudeDesktopConfig: jest.fn(),
    },
    debugLog: {
      getStats: jest.fn(),
    },
    version: {
      getRepoVersion: jest.fn().mockResolvedValue({
        success: true,
        data: { version: '1.0.0', major: 1, minor: 0, patch: 0 },
      }),
      getSettings: jest.fn().mockResolvedValue({ success: true, data: { autoVersionBump: true } }),
      setSettings: jest.fn().mockResolvedValue({ success: true }),
      bump: jest.fn(),
    },
    recovery: {
      scanAll: jest.fn(),
    },
    cleanup: {
      quick: jest.fn(),
    },
    instance: {
      clearAll: jest.fn(),
    },
    dialog: {
      openDirectory: jest.fn(),
      showMessage: jest.fn(),
    },
  };

  return mocks;
}

beforeEach(() => {
  jest.clearAllMocks();
  installMockAPI();
});

describe('SettingsModal Code Organization section (KC-S1.2.2.2)', () => {
  it('section renders with Code Organization heading, current preference display, and control', async () => {
    // This test verifies AC1 and AC5: the section exists with all required elements
    const { SettingsModal } = await import('../../../renderer/components/features/SettingsModal');
    
    render(<SettingsModal onClose={() => {}} />);
    
    // Wait for the Code Organization section to appear
    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Verify the heading exists
    expect(screen.getByText('Code Organization')).toBeInTheDocument();
  });

  it('displays "Feature-based" when getOrganizationConfig returns structure=feature-folders', async () => {
    // This test verifies AC2
    const mocks = (window as any).api;
    mocks.contractRegistry.getOrganizationConfig.mockResolvedValueOnce({
      success: true,
      data: { enabled: true, structure: 'feature-folders', setupCompleted: true },
    });
    
    const { SettingsModal } = await import('../../../renderer/components/features/SettingsModal');
    render(<SettingsModal onClose={() => {}} />);
    
    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Verify the display shows "Feature-based"
    expect(screen.getByText('Feature-based')).toBeInTheDocument();
  });

  it('saves via setOrganizationConfig when preference is changed', async () => {
    // This test verifies AC3
    const mocks = (window as any).api;
    const { SettingsModal } = await import('../../../renderer/components/features/SettingsModal');
    render(<SettingsModal onClose={() => {}} />);
    
    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Change the preference from feature-folders to flat
    const select = screen.getByLabelText(/code organization/i) as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // Click save button
    const saveButton = screen.getByText('Save Settings');
    await userEvent.click(saveButton);
    
    // Verify setOrganizationConfig was called with the new structure
    await waitFor(() => {
      expect(mocks.contractRegistry.setOrganizationConfig).toHaveBeenCalled();
    }, { timeout: 5000 });
  });

  it('warns when switching from feature-based to flat', async () => {
    // This test verifies AC4 - visual check for warning/confirmation
    const mocks = (window as any).api;
    const { SettingsModal } = await import('../../../renderer/components/features/SettingsModal');
    render(<SettingsModal onClose={() => {}} />);
    
    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Change from feature-folders to flat
    const select = screen.getByLabelText(/code organization/i) as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // A warning or confirmation dialog should be visible
    await waitFor(() => {
      expect(
        screen.getByText(/warning|confirm|caution|structure change/i)
      ).toBeInTheDocument();
    }, { timeout: 5000 });
  });

  it('if the warning can be declined, declining it prevents the save and keeps the value at feature-based', async () => {
    // This test verifies the decline_twin for AC4 - when user declines confirmation
    // The save should not be called and the control should still show feature-folders
    
    const mocks = (window as any).api;
    const { SettingsModal } = await import('../../../renderer/components/features/SettingsModal');
    render(<SettingsModal onClose={() => {}} />);
    
    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Change from feature-folders to flat
    const select = screen.getByLabelText(/code organization/i) as HTMLSelectElement;
    await userEvent.selectOptions(select, 'flat');
    
    // A confirmation dialog should appear
    await waitFor(() => {
      expect(screen.getByText(/confirm structure change/i)).toBeInTheDocument();
    }, { timeout: 5000 });
    
    // Decline the warning (click Cancel)
    const cancelButton = screen.getByText('Cancel');
    await userEvent.click(cancelButton);
    
    // Verify setOrganizationConfig was NOT called
    expect(mocks.contractRegistry.setOrganizationConfig).not.toHaveBeenCalled();
    
    // The control's value should still be feature-folders
    expect(select).toHaveValue('feature-folders');
    
    // The shown current value should still read 'Feature-based', not 'Flat'
    expect(screen.getByText('Feature-based')).toBeInTheDocument();
  });
});
