/**
 * Stored sessions on their way to the window.
 *
 * The app holds thousands of sessions, nearly all closed. Each change used to
 * send every one of them again, one message and one store update at a time, and
 * that froze the window. These tests run the real AgentInstanceService, the real
 * subscription hook and the real store, joined by a fake message channel.
 */

import '@testing-library/jest-dom';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const mockSent: { channel: string; payload: any }[] = [];
const mockStored: { instances: any[] } = { instances: [] };

jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [
      { webContents: { send: (channel: string, payload: any) => mockSent.push({ channel, payload }) } },
    ],
  },
  ipcMain: {},
  app: {},
}));
jest.mock('electron-store', () => ({
  __esModule: true,
  default: class {
    get(key: string, fallback: unknown) {
      return key === 'instances' ? mockStored.instances : fallback;
    }
    set() {}
  },
}));
jest.mock('../../../electron/services/DatabaseService', () => ({
  databaseService: {
    getSessionLimits: () => (jest.requireActual('../../../shared/session-admission') as any).DEFAULT_SESSION_LIMITS,
    purgeSessionTelemetry: () => {},
  },
}));
jest.mock('execa', () => ({ execa: async () => ({ stdout: '  develop\n', stderr: '' }) }));
// The logo is loaded through import.meta.url, which jest cannot parse here.
jest.mock('../../../renderer/components/ui/KITMark', () => ({ KITMarkContainer: () => null }));
jest.mock('../../../renderer/components/ui/KanvasLogo', () => ({ KanvasLogo: () => null }));
jest.mock('../../../renderer/components/ui/HomeArtefactLeft', () => ({ HomeArtefactLeft: () => null }));
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => null }));

import App from '../../../renderer/App';
import { useUIStore } from '../../../renderer/store/uiStore';
import { AgentInstanceService } from '../../../electron/services/AgentInstanceService';
import { useAgentSubscription } from '../../../renderer/hooks/useAgentSubscription';
import { useAgentStore } from '../../../renderer/store/agentStore';
import { Sidebar } from '../../../renderer/components/layouts/Sidebar';
import { StatusBar } from '../../../renderer/components/layouts/StatusBar';
import {
  copy,
  endState,
  fakeAppApi,
  fakeWindowApi,
  makeInstance,
  manyInstances,
  oldApply,
  oldReplayMessages,
  variedInstances,
  type Instance,
  type Message,
  type SessionMaps,
} from '../fixtures/sessions/storedSessions';

const SESSION_CHANNELS = ['session:reported', 'agent:registered', 'sessions:reported'];
const LIVE = 3500;

let log: jest.SpiedFunction<typeof console.log>;
let originalApi: unknown;

beforeEach(() => {
  mockSent.length = 0;
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  originalApi = (window as any).api;
  useAgentStore.setState(useAgentStore.getInitialState(), true);
});

afterEach(() => {
  cleanup();
  (window as any).api = originalApi;
});

function service(instances: Instance[]): AgentInstanceService {
  mockStored.instances = instances;
  return new AgentInstanceService();
}

/** The session messages sent since the last call. */
function takeSent(): Message[] {
  return mockSent.splice(0).filter((m) => SESSION_CHANNELS.includes(m.channel));
}

function sessionsIn(messages: Message[]): any[] {
  return messages.flatMap(({ channel, payload }) =>
    channel === 'sessions:reported'
      ? payload.map((e: any) => e.session)
      : channel === 'session:reported' ? [payload] : []
  );
}

const sessionIds = (messages: Message[]): string[] => sessionsIn(messages).map((s) => s.sessionId);

function Subscription({ children }: { children?: React.ReactNode }) {
  useAgentSubscription();
  return <>{children}</>;
}

/** Open the window. The stored list answers when `answerList` is called. */
async function openWindow(children?: React.ReactNode) {
  let answerList: (instances: Instance[]) => Promise<void> = async () => {};
  const { api, deliver } = fakeWindowApi(
    () =>
      new Promise((resolve) => {
        answerList = async (data) => {
          await act(async () => resolve({ success: true, data: copy(data) }));
        };
      })
  );
  (window as any).api = api;
  await act(async () => {
    render(<Subscription>{children}</Subscription>);
  });
  return {
    answerList: (data: Instance[]) => answerList(data),
    deliver: (messages: Message[]) => {
      for (const message of messages) act(() => deliver(message));
    },
  };
}

/** Count the store updates that touch sessions or agents while `run` runs. */
async function countUpdates(run: () => unknown): Promise<number> {
  let updates = 0;
  const stop = useAgentStore.subscribe((now, before) => {
    if (now.reportedSessions !== before.reportedSessions || now.agents !== before.agents) updates++;
  });
  await run();
  stop();
  return updates;
}

const oldReplay = (start: SessionMaps, instances: Instance[]) =>
  oldReplayMessages(instances).reduce(oldApply, start);

const empty = (): SessionMaps => ({ reportedSessions: new Map(), agents: new Map() });

describe('window load', () => {
  it('sends all 3,500 sessions in one message', () => {
    service(manyInstances(LIVE)).emitStoredSessions();
    const sent = takeSent();
    expect(sent).toHaveLength(1);
    expect(sessionIds(sent)).toHaveLength(LIVE);
  });

  it('puts 3,500 sessions into the store in one update per list, with no log line per session', async () => {
    const instances = manyInstances(LIVE);
    const main = service(instances);
    const win = await openWindow();
    log.mockClear();

    expect(await countUpdates(() => win.answerList(instances))).toBe(1);
    main.emitStoredSessions();
    expect(await countUpdates(() => win.deliver(takeSent()))).toBe(1);

    expect(useAgentStore.getState().reportedSessions.size).toBe(LIVE);
    expect(log.mock.calls.length).toBeLessThan(5);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'ends in the same state as the one-by-one replay, order included (mix %i)',
    async (seed) => {
      const instances = variedInstances(150, seed);
      const main = service(instances);
      const win = await openWindow();
      await win.answerList([]);

      // Sessions the window already has, some on the same branches or ids.
      const before = oldReplayMessages(variedInstances(40, seed + 100));
      win.deliver(before);
      main.emitStoredSessions();
      win.deliver(takeSent());

      const expected = oldReplay(before.reduce(oldApply, empty()), instances);
      expect(expected.reportedSessions.size).toBeLessThan(instances.length); // duplicates were dropped
      expect(endState(useAgentStore.getState())).toEqual(endState(expected));
    }
  );

  it('keeps the newest stored session first in the sidebar order', () => {
    service(manyInstances(50)).emitStoredSessions();
    const stamps = sessionsIn(takeSent()).map((s) => s.updated);
    expect(new Set(stamps).size).toBe(50);
    expect(stamps).toEqual([...stamps].sort());
    expect(Date.parse(stamps[49])).toBeLessThanOrEqual(Date.now());
  });

  it('never shows a closed session as open while the list loads', async () => {
    const win = await openWindow();
    let shownAsOpen = 0;
    const stop = useAgentStore.subscribe((s) => {
      for (const session of s.reportedSessions.values()) if (session.status !== 'closed') shownAsOpen++;
    });
    await win.answerList([makeInstance(1), makeInstance(2, { status: 'completed' })]);
    stop();
    expect(shownAsOpen).toBe(0);
  });
});

describe('a change of one session', () => {
  const changes: [string, (main: AgentInstanceService, id: string) => unknown][] = [
    ['markSessionClosed', (main, id) => main.markSessionClosed(id)],
    ['markSessionReaped', (main, id) => main.markSessionReaped(id, 'snapshot')],
    ['updateSessionConfig', (main, id) => main.updateSessionConfig(id, { taskDescription: 'New' })],
    ['setReviewRequest', (main, id) => main.setReviewRequest(id, { summary: 'Ready' })],
    ['clearReviewRequest', (main, id) => main.clearReviewRequest(id)],
    ['setSessionPinned', (main, id) => main.setSessionPinned(id, true)],
  ];

  it.each(changes)('%s sends only that session, as one message and one store update', async (_name, change) => {
    const instances = manyInstances(LIVE);
    const main = service(instances);
    const win = await openWindow();
    await win.answerList(instances);
    const id = instances[200].sessionId;

    await change(main, id);
    const sent = takeSent();
    expect(sent).toHaveLength(1);
    expect(sessionIds(sent)).toEqual([id]);
    expect(await countUpdates(() => win.deliver(sent))).toBe(1);
    expect(useAgentStore.getState().reportedSessions.size).toBe(LIVE);
  });

  it('a new base branch on a closed session leaves it closed', async () => {
    const instances = [makeInstance(1, { worktreePath: '/wt/1' }), makeInstance(2)];
    const main = service(instances);
    await main.updateBaseBranch(instances[0].sessionId, 'develop');
    const sent = sessionsIn(takeSent());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ sessionId: instances[0].sessionId, baseBranch: 'develop', status: 'closed' });
  });

  it('a new in-place session is reported without a worktree, not only after a later replay', async () => {
    const main = service([makeInstance(1)]);
    const stub = async () => undefined;
    Object.assign(main, {
      validateRepository: async () => ({ success: true, data: { isValid: true, hasKanvasDir: true } }),
      createWorktreeIfNeeded: async () => ({ status: 'created', path: '/repos/new', warnings: [] }),
      addRecentRepo: stub,
      createSessionFile: stub,
      setupAgentEnvironment: stub,
    });
    const created = await main.createInstance({
      repoPath: '/repos/new', agentType: 'claude', branchName: 'new', baseBranch: 'main',
      taskDescription: 'New', rebaseFrequency: 'never', createdBy: 'ui',
    } as any);
    expect(created.success).toBe(true);
    const sent = sessionsIn(takeSent());
    expect(sent.map((s) => s.sessionId)).toEqual([created.data!.sessionId]);
    expect(sent[0].worktreePath).toBeUndefined();
  });

  it('a session whose creation breaks off half-way is shown, because it stays stored', async () => {
    const main = service([makeInstance(1)]);
    Object.assign(main, {
      validateRepository: async () => ({ success: true, data: { isValid: true, hasKanvasDir: true } }),
      addRecentRepo: async () => undefined,
      createWorktreeIfNeeded: async () => { throw new Error('disk error'); },
    });
    const created = await main.createInstance({
      repoPath: '/repos/new', agentType: 'claude', branchName: 'new', baseBranch: 'main',
      taskDescription: 'New', rebaseFrequency: 'never', createdBy: 'ui',
    } as any);
    expect(created.error?.code).toBe('CREATE_ERROR');
    const stored = main.listInstances().data!;
    expect(stored).toHaveLength(2);
    expect(sessionIds(takeSent())).toEqual([stored[1].sessionId]);
  });

  it('the startup reaper sends only the sessions it closed', () => {
    const instances = [
      makeInstance(1),
      makeInstance(2, { status: 'waiting', worktreePath: '/no/such/worktree' }),
      makeInstance(3, { status: 'waiting', worktreePath: process.cwd(), config: { repoPath: process.cwd() } }),
    ];
    const main = service(instances);
    expect(main.reapOrphanInstances()).toBe(1);
    expect(sessionIds(takeSent())).toEqual([instances[1].sessionId]);
  });

  it.each(changes)('%s on a session hidden by a later one on its branch does not bring it back', async (_name, change) => {
    const onBranch = { config: { repoPath: '/repos/a', branchName: 'same' } };
    const instances = [
      makeInstance(1, { status: 'waiting', ...onBranch }),
      makeInstance(2),
      makeInstance(3, { status: 'waiting', ...onBranch }),
    ];
    const main = service(instances);
    const win = await openWindow();
    await win.answerList(instances);

    await change(main, instances[0].sessionId);
    win.deliver(takeSent());

    const state = useAgentStore.getState();
    const expected = oldReplay(empty(), instances);
    expect(endState(state).sessions).toEqual(endState(expected).sessions);
    for (const [id, agent] of expected.agents) expect(state.agents.get(id)?.sessions).toEqual(agent.sessions);
  });

  it('a close that arrives before the stored list and the batch stays closed', async () => {
    const instances = [makeInstance(1, { status: 'waiting', worktreePath: '/wt/1' }), makeInstance(2)];
    const main = service(instances);
    const win = await openWindow();
    const olderList = copy(instances);

    main.markSessionClosed(instances[0].sessionId);
    win.deliver(takeSent());
    const status = () => useAgentStore.getState().reportedSessions.get(instances[0].sessionId)?.status;
    expect(status()).toBe('closed');

    await win.answerList(olderList); // read before the close
    expect(status()).toBe('closed');
    main.emitStoredSessions();
    win.deliver(takeSent());
    expect(status()).toBe('closed');
    expect(useAgentStore.getState().reportedSessions.size).toBe(2);
  });

  it('a single session message that arrives before the stored list wins over it', async () => {
    const session = makeInstance(1, { status: 'waiting' });
    const win = await openWindow();
    win.deliver([oldReplayMessages([{ ...session, status: 'closed' }])[0]]);
    await win.answerList([session]);
    expect(useAgentStore.getState().reportedSessions.get(session.sessionId)?.status).toBe('closed');
  });

  it('single session and agent messages still work', async () => {
    const win = await openWindow();
    await win.answerList([makeInstance(1)]);
    const messages = oldReplayMessages([makeInstance(2, { status: 'running' })]);
    win.deliver(messages);
    const state = useAgentStore.getState();
    expect(state.reportedSessions.get(messages[0].payload.sessionId)).toEqual(messages[0].payload);
    expect(state.agents.get(messages[1].payload.agentId)).toEqual(messages[1].payload);
  });
});

describe('a deleted session', () => {
  const onBranch = { config: { repoPath: '/repos/a', branchName: 'story/same' } };
  /** The first session is closed with a kept worktree and hidden by the second, on the same branch. */
  const threeSessions = () => [
    makeInstance(1, { worktreePath: '/wt/same', ...onBranch }),
    makeInstance(2, { status: 'waiting', ...onBranch }),
    makeInstance(3, { status: 'waiting' }),
  ];
  const shown = () =>
    Array.from(useAgentStore.getState().reportedSessions.values(), (s) => `${s.sessionId} ${s.status}`).sort();

  it.each(['the message first', 'the delete dialog first', 'no delete dialog'])(
    'gives its branch back to the session it hid (%s)',
    async (order) => {
      const instances = threeSessions();
      const main = service(instances);
      const win = await openWindow(<><Sidebar /><StatusBar /></>);
      await win.answerList(instances);
      expect(screen.queryByText(/worktree retained/)).toBeNull();
      const dialogDone = () =>
        act(() => useAgentStore.getState().removeReportedSession(instances[1].sessionId));

      await main.deleteInstanceWithCleanup(instances[1].sessionId, {});
      if (order === 'the delete dialog first') dialogDone();
      win.deliver(takeSent());
      if (order === 'the message first') dialogDone();

      expect(shown()).toEqual([`${instances[0].sessionId} closed`, `${instances[2].sessionId} idle`]);
      expect(screen.getByText(/1 closed · worktree retained/)).toBeInTheDocument();
      expect(screen.getByText('2 sessions')).toBeInTheDocument();
    }
  );

  it('gives its branch back too when it is a new session that got no worktree', async () => {
    const instances = threeSessions().filter((_, n) => n !== 1);
    const main = service(instances);
    const win = await openWindow();
    await win.answerList(instances);
    Object.assign(main, {
      validateRepository: async () => ({ success: true, data: { isValid: true, hasKanvasDir: true } }),
      addRecentRepo: async () => undefined,
      createWorktreeIfNeeded: async () => {
        main.emitStoredSessions(); // the window loads while the worktree is made
        return { status: 'failed', path: '/repos/a', warnings: [], error: 'no space' };
      },
    });
    const created = await main.createInstance({
      ...onBranch.config, agentType: 'claude', baseBranch: 'main',
      taskDescription: 'New', rebaseFrequency: 'never', createdBy: 'mcp',
    } as any);
    expect(created.error?.code).toBe('WORKTREE_CREATE_FAILED');
    win.deliver(takeSent());
    expect(shown()).toEqual([`${instances[0].sessionId} closed`, `${instances[1].sessionId} idle`]);
  });

  it('sends nothing more when no other session is on its branch', async () => {
    const instances = threeSessions();
    const main = service(instances);
    await main.deleteSessionById(instances[2].sessionId);
    expect(takeSent()).toEqual([]);
  });

  it('leaves the shown session in place when it was the hidden one', async () => {
    const instances = threeSessions();
    const main = service(instances);
    const win = await openWindow();
    await win.answerList(instances);
    await main.deleteSessionById(instances[0].sessionId);
    win.deliver(takeSent());
    expect(shown()).toEqual([`${instances[1].sessionId} idle`, `${instances[2].sessionId} idle`]);
  });

  it('does not come back when it goes while the stored list loads', async () => {
    const instances = [makeInstance(1), makeInstance(2)];
    const main = service(instances);
    const win = await openWindow();
    main.emitStoredSessions();
    win.deliver(takeSent());

    await main.deleteSessionById(instances[0].sessionId);
    act(() => useAgentStore.getState().removeReportedSession(instances[0].sessionId));
    await win.answerList(main.listInstances().data!);
    expect(shown()).toEqual([`${instances[1].sessionId} closed`]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'and any other change leave the same sessions as a full replay after each (mix %i)',
    async (seed) => {
      const instances = variedInstances(40, seed);
      const main = service(copy(instances));
      const win = await openWindow();
      await win.answerList(instances);
      let expected = oldReplay(empty(), instances);
      const contents = (state: SessionMaps) => endState(state).sessions.sort(([a], [b]) => (a < b ? -1 : 1));
      const ids = instances.filter((i) => i.sessionId).map((i) => i.sessionId);

      for (let step = 0; step < 25; step++) {
        const id = ids[(step * 7 + seed) % ids.length];
        if (step % 3 === 0) {
          await main.deleteSessionById(id);
          if (step % 2) {
            act(() => useAgentStore.getState().removeReportedSession(id));
            expected.reportedSessions.delete(id);
          }
        } else if (step % 3 === 1) main.markSessionClosed(id);
        else main.setSessionPinned(id, true);
        win.deliver(takeSent());
        expected = oldReplay(expected, main.listInstances().data!);
        expect(contents(useAgentStore.getState())).toEqual(contents(expected));
      }
    }
  );
});

describe('a session deleted in the app', () => {
  /** S1 hides S0, which is closed with a kept worktree on the same branch. S2 is a bystander. */
  const stored = () => {
    const onBranch = { config: { repoPath: '/repos/a', branchName: 'story/one' } };
    return [
      makeInstance(0, { worktreePath: '/wt/one', ...onBranch }),
      makeInstance(1, { status: 'waiting', worktreePath: '/wt/one', ...onBranch }),
      makeInstance(2, { status: 'waiting', worktreePath: '/wt/2', config: { repoPath: '/repos/b' } }),
    ];
  };
  const shown = () =>
    Array.from(useAgentStore.getState().reportedSessions.values(), (s) => `${s.sessionId} ${s.status}`).sort();

  /** The real App on the real service. `flush` lets every pending answer and message arrive. */
  async function openApp(main: AgentInstanceService, over: Record<string, any> = {}) {
    const { api, deliver } = fakeAppApi(main, over);
    (window as any).api = api;
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'dashboard' }, true);
    const flush = async () => {
      for (let i = 0; i < 5; i++) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        for (const message of takeSent()) act(() => deliver(message));
      }
    };
    await act(async () => { render(<App />); });
    await flush();
    const click = async (element: HTMLElement) => {
      fireEvent.click(element);
      await flush();
    };
    return { flush, click };
  }

  const deleteInDetailView = async (id: string, { flush, click }: Awaited<ReturnType<typeof openApp>>) => {
    act(() => useAgentStore.getState().setSelectedSession(id));
    await flush();
    await click(within(screen.getByRole('main')).getByTitle('Delete session'));
    await click(screen.getByTitle('Click again to confirm'));
  };
  const mergeFromSidebar = async (_id: string, { click }: Awaited<ReturnType<typeof openApp>>) => {
    const row = screen.getByTitle(/story\/one/);
    await click(within(row).getByTitle('Merge to main'));
    await click(screen.getByText('Continue'));
    await click(screen.getByText('Execute Merge'));
    await click(screen.getByText('Close'));
  };

  it.each([
    ['the Delete button of the detail view', deleteInDetailView],
    ['a merge that also removes the session', mergeFromSidebar],
  ])('%s deletes it for real and shows the session it hid', async (_name, remove) => {
    const instances = stored();
    const main = service(copy(instances));
    const app = await openApp(main);
    expect(shown()).toEqual([`${instances[1].sessionId} idle`, `${instances[2].sessionId} idle`]);

    await remove(instances[1].sessionId, app);
    const left = [`${instances[0].sessionId} closed`, `${instances[2].sessionId} idle`];
    expect(main.listInstances().data!.map((i) => i.sessionId)).toEqual([instances[0].sessionId, instances[2].sessionId]);
    expect(shown()).toEqual(left);

    main.setSessionPinned(instances[2].sessionId, true);
    await app.flush();
    expect(shown()).toEqual(left);
  });

  it('the Delete button removes the row of a session alone on its branch', async () => {
    const instances = stored();
    const main = service(copy(instances));
    const app = await openApp(main);
    await deleteInDetailView(instances[2].sessionId, app);
    expect(main.listInstances().data!.map((i) => i.sessionId)).not.toContain(instances[2].sessionId);
    expect(shown()).toEqual([`${instances[1].sessionId} idle`]);
  });

  it.each([
    ['the Delete button of the detail view', deleteInDetailView],
    ['a merge that also removes the session', mergeFromSidebar],
  ])('stays in the window when the main process cannot delete it (%s)', async (_name, remove) => {
    const instances = stored();
    const main = service(copy(instances));
    const refuse = async () => ({ success: false, error: { code: 'X', message: 'no' } });
    const app = await openApp(main, { instance: { delete: refuse, deleteSession: refuse } });
    await remove(instances[1].sessionId, app);
    expect(shown()).toEqual([`${instances[1].sessionId} idle`, `${instances[2].sessionId} idle`]);
  });
});

describe('a damaged stored session', () => {
  it.each(['repoPath', 'agentType'])('without %s does not hide the others', async (field) => {
    const instances = [makeInstance(1), makeInstance(2, { config: { [field]: undefined } }), makeInstance(3)];
    const main = service(instances);
    const win = await openWindow(<><Sidebar /><StatusBar /></>);
    await win.answerList(instances);
    expect(useAgentStore.getState().reportedSessions.size).toBe(3);

    main.emitStoredSessions();
    const sent = takeSent();
    expect(sessionIds(sent)).toEqual(instances.map((i) => i.sessionId));
    win.deliver(sent);
    expect(screen.getByText('3 sessions')).toBeInTheDocument();
  });
});

describe('what the user sees', () => {
  it('a safe close moves the row to the kept-worktree group at once and keeps the counts', async () => {
    const instances = [
      makeInstance(1, { status: 'waiting', worktreePath: '/wt/1' }),
      makeInstance(2, { worktreePath: '/wt/2' }),
      makeInstance(3),
    ];
    const main = service(instances);
    const win = await openWindow(<><Sidebar /><StatusBar /></>);
    await win.answerList(instances);
    main.emitStoredSessions();
    win.deliver(takeSent());
    expect(screen.getByText(/1 closed · worktree retained/)).toBeInTheDocument();
    expect(screen.getByText('3 sessions')).toBeInTheDocument();
    expect(screen.getByText('3 agents')).toBeInTheDocument();

    main.markSessionClosed(instances[0].sessionId);
    win.deliver(takeSent());
    expect(screen.getByText(/2 closed · worktree retained/)).toBeInTheDocument();
    expect(screen.getByText(instances[0].config.branchName)).toBeInTheDocument();
    expect(screen.getByText('3 sessions')).toBeInTheDocument();
    expect(screen.getByText('3 agents')).toBeInTheDocument();
  });
});
