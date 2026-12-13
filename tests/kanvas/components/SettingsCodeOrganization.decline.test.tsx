// Test for decline twin of AC4 (warning decline behavior)
/**
 * KC-S1.2.2.2: Decline twin test for Code Organization warning
 */

import '@testing-library/jest-dom';
import React from 'react';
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

  (window.api as any).contractRegistry = {
    getOrganizationConfig,
    setOrganizationConfig,
  };

  (window.api as any).config = {
    ...((window.api as any).config || {}),
    getAll: jest.fn(async () => ({ success: true, data: initialAppConfig })),
    set: jest.fn(async (key: string, value: any) => ({ success: true })),
  };

  (window.api as any).credential = {
    ...((window.api as any).credential || {}),
    has: jest.fn(async (key: string) => ({ success: true, data: false })),
    set: jest.fn(async (key: string, value: any) => ({ success: true })),
  };

  return { getOrganizationConfig, setOrganizationConfig };
}

describe('SettingsModal Code Organization decline twin (AC4)', () => {
  let user: ReturnType<typeof userEvent.setup>;
  let setOrganizationConfigMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
    const mocks = installOrganizationConfigApi();
    setOrganizationConfigMock = mocks.setOrganizationConfig;
  });

  it('decline warning and verify no save occurs', async () => {
    // Install fresh mocks for this test and capture them
    const mocks = installOrganizationConfigApi({
      enabled: true,
      structure: 'feature-folders',
      setupCompleted: true,
    });
    // Override the mock used by the component
    setOrganizationConfigMock = mocks.setOrganizationConfig;

    render(<SettingsModal onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Code Organization')).toBeInTheDocument();
    });

    const select = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
    // Verify starting value
    expect(select.value).toBe('feature-folders');
    expect(screen.getByText('Feature-based')).toBeInTheDocument();

    // Attempt to change to flat, triggering warning
    await user.selectOptions(select, 'flat');

    // Wait for warning dialog and click Cancel
    const cancelButton = screen.getByRole('button', { name: /cancel/i });
    await user.click(cancelButton);

    // Ensure no save call was made
    expect(setOrganizationConfigMock).not.toHaveBeenCalled();

    // Verify control still shows original value
    expect(select.value).toBe('feature-folders');
    expect(screen.getByText('Feature-based')).toBeInTheDocument();
  });
});
