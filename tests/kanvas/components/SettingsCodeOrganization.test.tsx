/**
 * KC-S1.2.2.2: Code Organization section in Settings modal
 * Tests for viewing and changing the repository's code-organization preference
 */

import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsModal } from '../../../renderer/components/features/SettingsModal';

// Helper to mock the preload API for organization config
function installOrganizationConfigApi(
  initialConfig: {
    enabled: boolean;
    structure: 'feature-folders' | 'flat' | 'custom';
    setupCompleted: boolean;
    setupCompletedAt?: string;
  } = { enabled: true, structure: 'feature-folders', setupCompleted: true },
  initialAppConfig: any = {
    theme: 'dark',
    defaultAgentType: 'claude',
    autoWatch: false,
    autoPush: false,
  }
) {
  let storedConfig = initialConfig;
  
  const getOrganizationConfig = jest.fn(async (repoPath: string) => {
    return { success: true, data: storedConfig };
  });
  
  const setOrganizationConfig = jest.fn(async (repoPath: string, config: {
    enabled: boolean;
    structure: 'feature-folders' | 'flat' | 'custom';
    setupCompleted: boolean;
    setupCompletedAt?: string;
  }) => {
    storedConfig = config;
    return { success: true };
  });

  // Extend the mock API with contractRegistry
  (window.api as any).contractRegistry = {
    getOrganizationConfig,
    setOrganizationConfig,
  };

  // Also mock config.getAll which SettingsModal requires
  (window.api as any).config = {
    ...((window.api as any).config || {}),
    getAll: jest.fn(async () => ({ success: true, data: initialAppConfig })),
    set: jest.fn(async (key: string, value: any) => ({ success: true })),
  };

  // Also mock credential.has which SettingsModal requires
  (window.api as any).credential = {
    ...((window.api as any).credential || {}),
    has: jest.fn(async (key: string) => ({ success: true, data: false })),
    set: jest.fn(async (key: string, value: any) => ({ success: true })),
  };

  return { getOrganizationConfig, setOrganizationConfig };
}

describe('SettingsModal Code Organization section (KC-S1.2.2.2)', () => {
  let user: ReturnType<typeof userEvent.setup>;
  let getOrganizationConfigMock: jest.Mock;
  let setOrganizationConfigMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    
    // Install the organization config API mocks
    const mocks = installOrganizationConfigApi();
    getOrganizationConfigMock = mocks.getOrganizationConfig;
    setOrganizationConfigMock = mocks.setOrganizationConfig;
  });

  describe('AC1: Settings shows a Code Organization section', () => {
    it('section', async () => {
      render(<SettingsModal onClose={jest.fn()} />);
      
      // Open the General tab (default)
      await waitFor(() => {
        expect(screen.getByText('General')).toBeInTheDocument();
      });

      // Look for the Code Organization section
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
      expect(screen.getByText('Repository Code Structure')).toBeInTheDocument();
      expect(screen.getByText('Current Structure:')).toBeInTheDocument();
      
      // Should have a control to change the preference
      const select = screen.getAllByRole('combobox')[0];
      expect(select).toBeInTheDocument();
    });
  });

  describe('AC2: Current preference display', () => {
    it('current preference', async () => {
      // Mock the API to return feature-folders structure
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      // Should display "Feature-based" for feature-folders
      expect(screen.getByText('Feature-based')).toBeInTheDocument();
      
      // The select should have feature-folders as value
      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      expect(select.value).toBe('feature-folders');
    });

    it('shows Flat for flat structure', async () => {
const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      expect(screen.getByText('Flat')).toBeInTheDocument();
      
      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      expect(select.value).toBe('flat');
    });
  });

  describe('AC3: Saving changes calls setOrganizationConfig', () => {
    it('saves', async () => {
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      // Change the structure to flat
      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      await user.selectOptions(select, 'flat');
      
      // Click save button
      const saveButton = screen.getByRole('button', { name: /save settings/i });
      await user.click(saveButton);

      // Verify setOrganizationConfig was called with the new structure
      await waitFor(() => {
        expect(setOrganizationConfigMock).toHaveBeenCalledWith(
          expect.any(String), // repoPath
          expect.objectContaining({
            structure: 'flat',
            enabled: true,
            setupCompleted: true,
          })
        );
      });
    });

    it('saves with Custom structure', async () => {
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      await user.selectOptions(select, 'custom');
      
      const saveButton = screen.getByRole('button', { name: /save settings/i });
      await user.click(saveButton);

      await waitFor(() => {
        expect(setOrganizationConfigMock).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            structure: 'custom',
            enabled: true,
            setupCompleted: true,
          })
        );
      });
    });
  });

  describe('AC4: Warning when switching from feature-based to flat', () => {
    it('warns', async () => {
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      // Change from feature-folders to flat
      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      await user.selectOptions(select, 'flat');

      // A warning dialog should appear
      expect(screen.getByText(/warning/i)).toBeInTheDocument();
      expect(screen.getByText(/structure change/i)).toBeInTheDocument();
      
      // The warning should explain the impact
      expect(screen.getByText(/existing feature folders/i)).toBeInTheDocument();
    });

    it('decline', async () => {
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      
      // First verify the starting value
      expect(select.value).toBe('feature-folders');
      expect(screen.getByText('Feature-based')).toBeInTheDocument();

      // Try to change to flat
      await user.selectOptions(select, 'flat');

      // Warning appears - click Cancel
      const cancelButton = screen.getByRole('button', { name: /cancel/i });
      await user.click(cancelButton);

      // After declining, nothing should be saved
      expect(setOrganizationConfigMock).not.toHaveBeenCalled();
      
      // The control should still show the original value
      expect(select.value).toBe('feature-folders');
      expect(screen.getByText('Feature-based')).toBeInTheDocument();
    });

    it('confirms and saves after warning', async () => {
      const mocks = installOrganizationConfigApi({ 
        enabled: true, 
        structure: 'feature-folders', 
        setupCompleted: true 
      });
      setOrganizationConfigMock = mocks.setOrganizationConfig;
      getOrganizationConfigMock = mocks.getOrganizationConfig;
      setOrganizationConfigMock = mocks.setOrganizationConfig;

      render(<SettingsModal onClose={jest.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Code Organization')).toBeInTheDocument();
      });

      const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
      await user.selectOptions(select, 'flat');

      // Warning appears - click Confirm/Continue
      const confirmButton = screen.getByRole('button', { name: /confirm/i });
      await user.click(confirmButton);

      // Now the save should happen
      await waitFor(() => {
        expect(setOrganizationConfigMock).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({ structure: 'flat' })
        );
      });
      
      // The display should update
      expect(screen.getByText('Flat')).toBeInTheDocument();
      expect(select.value).toBe('flat');
    });
  });
});
