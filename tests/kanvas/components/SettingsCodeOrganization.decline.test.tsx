// Tests for decline twin of Code Organization warning
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SettingsModal } from '../../../../renderer/components/features/SettingsModal';

jest.mock('../../../../renderer/components/features/SettingsModal', () => {
  // We need to import the actual component for testing
  const actual = jest.requireActual('../../../../renderer/components/features/SettingsModal');
  return actual;
});

// Mock the useAgentStore hook
jest.mock('../../../../src/store/agentStore', () => ({
  useAgentStore: (selector: any) => {
    const state = {
      reportedSessions: [{ repoPath: '/tmp/repo', sessionId: '1', sessionData: {}, lastModified: new Date() }],
      selectedSessionId: '1',
    };
    return selector(state);
  },
}));

// Mock window.api.contractRegistry methods
const mockGetOrgConfig = jest.fn().mockResolvedValue({ success: true, data: { enabled: true, structure: 'feature-folders', setupCompleted: true } });
const mockSetOrgConfig = jest.fn().mockResolvedValue({ success: true });

beforeAll(() => {
  // @ts-ignore
  window.api = {
    contractRegistry: {
      getOrganizationConfig: mockGetOrgConfig,
      setOrganizationConfig: mockSetOrgConfig,
    },
    config: { getAll: jest.fn().mockResolvedValue({ success: true, data: { theme: 'dark', defaultAgentType: 'claude', autoWatch: false, autoPush: false } }) },
    credential: { has: jest.fn().mockResolvedValue({ success: true, data: false }) },
    app: { getVersion: jest.fn().mockResolvedValue('1.0.0') },
    update: { getStatus: jest.fn().mockResolvedValue({ success: true, data: {} }) },
    version: { getRepoVersion: jest.fn().mockResolvedValue({ success: true, data: { version: '0.1.0', major: 0, minor: 1, patch: 0 } }), getSettings: jest.fn().mockResolvedValue({ success: true, data: { autoVersionBump: true } }) },
  };
});

afterEach(() => {
  jest.clearAllMocks();
});

test('decline warning prevents save and retains original structure', async () => {
  render(<SettingsModal onClose={() => {}} />);

  // Wait for organization config to load
  await waitFor(() => expect(mockGetOrgConfig).toHaveBeenCalled());

  // Change the select to "Flat"
  const select = screen.getByLabelText('Code organization structure');
  fireEvent.change(select, { target: { value: 'flat' } });

  // Warning dialog should appear
  expect(screen.getByText(/Confirm structure change/i)).toBeInTheDocument();

  // Click Cancel button in warning
  const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
  fireEvent.click(cancelBtn);

  // Ensure warning disappears
  await waitFor(() => expect(screen.queryByText(/Confirm structure change/i)).not.toBeInTheDocument());

  // Click Save Settings
  const saveBtn = screen.getByRole('button', { name: /Save Settings/i });
  fireEvent.click(saveBtn);

  // setOrganizationConfig should NOT have been called because the change was declined
  await waitFor(() => expect(mockSetOrgConfig).not.toHaveBeenCalled());
});
