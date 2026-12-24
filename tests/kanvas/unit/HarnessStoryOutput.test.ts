/**
 * KC-S2.1.16: window.api.harness.storyOutput, from the preload script through the handler and the service to
 * the harness's GET /runs/<run>/stories/<story>/output. Only Electron and fetch are played here.
 */

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect, beforeAll, beforeEach, afterEach, jest } from '@jest/globals';

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const mockHandlers = new Map<string, Handler>();
const mockWindow: Record<string, any> = {};

jest.mock('electron', () => ({
  app: { getPath: () => '/nowhere' },
  dialog: {},
  BrowserWindow: class {},
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { mockWindow[name] = api; } },
  ipcMain: {
    handle: (name: string, handler: Handler) => { mockHandlers.set(name, handler); },
    on: () => {},
    removeHandler: () => {},
    removeAllListeners: () => {},
  },
  // As in Electron, only copies go through, and what cannot be copied is an error.
  ipcRenderer: {
    invoke: async (name: string, ...args: unknown[]) => mockClone(await mockHandlers.get(name)!({}, ...mockClone(args))),
  },
}));
jest.mock('../../../electron/services/DatabaseService', () => ({ databaseService: {} }));
const mockClone = (value: any) => require('v8').deserialize(require('v8').serialize(value));

import '../../../electron/preload';
import { registerIpcHandlers } from '../../../electron/ipc';
import { HarnessClientService } from '../../../electron/services/HarnessClientService';
import { HARNESS_ERRORS } from '../../../shared/harness-types';
import { REQUEST_CHANNELS } from '../../../shared/ipc-channels';

const TOKEN = 'marked-token-7f3a';
const RUN = '20261224T182138-140383';
const STORY = 'KC-S9.1.1';
const UNKNOWN = '{"error": "unknown story"}';

/** Items as the harness's recording.py makes them: a check, a command that shows an .env file, and a kind that is not known. */
const QA = { t: '2026-12-24T18:21:45.550+00:00', s: 'qa_functional:2', n: 1, of: 3, ac: 'AC1', id: '97bb5cda' };
const CODER = { t: '2026-12-24T18:21:45.550+00:00', s: 'coding:1', coder_attempt: 2, id: '154b7a63' };
const PAGE = {
  items: [
    { ...QA, k: 'command', text: 'npx jest tests/a.test.ts' },
    { ...QA, k: 'out', text: 'PASS tests/a.test.ts \u2713 <b>\u00e9</b>\n\u001b[32mok\u001b[0m\n' },
    { ...QA, k: 'command_end', exit: 0, seconds: 0.4 },
    { ...CODER, k: 'command', text: 'cat .env' },
    { ...CODER, k: 'harness', text: 'content left out: it may hold secrets' },
    { ...CODER, k: 'cut', text: '775,767 bytes left out: only 4 MB are read' },
    { ...CODER, k: 'command_end', exit: null, seconds: 2 },
    { k: 'of a newer harness', text: 'as it is' },
  ],
  cursor: '1294',
  more: true,
  live: true,
};

type Answer = { status?: number; body?: string | AsyncIterable<Uint8Array> | null };
let settings: () => { url: string | null; token: string | null };
let answer: (signal: AbortSignal) => Answer | Promise<Answer>;
let calls: Array<{ url: string; init: any }>;

/** A body as it comes over the wire: a short one byte by byte, so that a character is split too. */
async function* inChunks(text: string) {
  const bytes = Buffer.from(text);
  const size = bytes.length < 4096 ? 1 : 65536;
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

/** Whatever a test asks, the answer never holds the token or a line that was refused. */
const ask = async (options?: unknown, run: unknown = RUN, story: unknown = STORY) => {
  const result = await mockWindow.api.harness.storyOutput(run, story, options);
  expect(JSON.stringify(result)).not.toMatch(/marked-token|Bearer|printed-line/);
  expect(result.error?.details).toBeUndefined(); // an Error in it would be {} in the line above
  return result;
};
const code = async (options?: unknown, run?: unknown, story?: unknown) => (await ask(options, run, story)).error?.code;
const gives = (status: number, body: Answer['body']) => { answer = () => ({ status, body }); };

describe('storyOutput (KC-S2.1.16)', () => {
  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const harness = new HarnessClientService(() => settings(), async (url, init) => {
      calls.push({ url: new URL(url).href, init });
      const { status = 200, body = JSON.stringify(PAGE) } = await answer(init.signal);
      const text = async () => { throw new Error('the whole body in memory'); };
      return { ok: status < 300, status, headers: { get: () => null }, text, body: typeof body === 'string' ? inChunks(body) : body };
    });
    // At its end it starts the watchers of the sessions, which wait here for ever.
    const agentInstance = { repairOrphanWorktrees: () => new Promise(() => {}) };
    registerIpcHandlers({ harness, agentInstance } as any, {} as any);
  });

  beforeEach(() => {
    settings = () => ({ url: 'http://mcp-mini:39200/mcp', token: TOKEN });
    answer = () => ({});
    calls = [];
  });

  afterEach(() => { jest.useRealTimers(); });

  it('gives the answer of the harness through the bridge as it is', async () => {
    expect(await ask({ tail: 65536 })).toEqual({ success: true, data: PAGE });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`http://mcp-mini:39200/runs/${RUN}/stories/${STORY}/output?tail=65536&limit=65536`);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    gives(200, '{"items": [], "cursor": "0", "more": false, "live": false, "later": 1}');
    expect(await ask()).toEqual({ success: true, data: { items: [], cursor: '0', more: false, live: false } });
    gives(200, JSON.stringify({ ...PAGE, more: false }));
    expect(await ask()).toEqual({ success: true, data: { ...PAGE, more: false } });
    settings = () => ({ url: 'http://mcp-mini:39200/mcp/', token: TOKEN });
    await ask();
    expect(calls.at(-1)!.url).toBe(`http://mcp-mini:39200/runs/${RUN}/stories/${STORY}/output?limit=65536`);
    expect(mockHandlers.has('harness:story-output')).toBe(true);
    expect(REQUEST_CHANNELS as readonly string[]).toContain('harness:story-output');
  });

  it('sends the cursor or tail, never both, and a limit of 65536 at most', async () => {
    for (const [options, query] of [
      [undefined, 'limit=65536'],
      [null, 'limit=65536'],
      [{ after: null, tail: null, limit: null }, 'limit=65536'],
      [{ after: '1294' }, 'after=1294&limit=65536'],
      [{ after: '1294', tail: 65536, limit: 2000 }, 'after=1294&limit=2000'],
      [{ after: '0', tail: 65536 }, 'after=0&limit=65536'],
      [{ after: '1294', limit: 262144 }, 'after=1294&limit=65536'],
      [{ tail: 0, limit: 0 }, 'tail=0&limit=0'],
      [{ tail: 999999999999999, limit: 65537 }, 'tail=999999999999999&limit=65536'],
      [{ limit: 262144 }, 'limit=65536'],
    ] as const) {
      calls = [];
      expect((await ask(options)).success).toBe(true);
      expect(calls.map((call) => call.url.split('?')[1])).toEqual([query]);
    }
  });

  it('refuses a bad number without a call to the harness', async () => {
    const bad = [-1, 1.5, NaN, Infinity, 1e15, 1e21, '', ' 1', '-1', '1.5', '0x10', '1e3', '1\n', '9'.repeat(16), 'x', '1&tail=5', true, [5], {}];
    for (const value of bad) {
      for (const name of ['after', 'tail', 'limit']) {
        expect([name, value, await code({ [name]: value })]).toEqual([name, value, HARNESS_ERRORS.PROTOCOL]);
      }
    }
    expect(calls).toEqual([]);
  });

  it('encodes each id, and refuses one that is no part of a path', async () => {
    for (const [id, part] of [
      ['kit:o/r/KC-1', 'kit%3Ao%2Fr%2FKC-1'],
      ['../../x', '..%2F..%2Fx'],
      ['...', '...'],
      ['a.b', 'a.b'],
      ['%2e%2e', '%252e%252e'],
      ['100%', '100%25'],
      ['a?tail=1#b', 'a%3Ftail%3D1%23b'],
      ['a\\b c', 'a%5Cb%20c'],
      ['\u00e9\u2713\u{1f600}', '%C3%A9%E2%9C%93%F0%9F%98%80'],
    ]) {
      calls = [];
      await ask({}, id, STORY);
      await ask({}, RUN, id);
      expect(calls.map((call) => call.url)).toEqual([
        `http://mcp-mini:39200/runs/${part}/stories/${STORY}/output?limit=65536`,
        `http://mcp-mini:39200/runs/${RUN}/stories/${part}/output?limit=65536`,
      ]);
    }
    calls = [];
    for (const id of ['', '.', '..', '\ud800', null, 5, {}]) {
      expect([id, await code({}, id, STORY), await code({}, RUN, id)]).toEqual([id, HARNESS_ERRORS.PROTOCOL, HARNESS_ERRORS.PROTOCOL]);
    }
    expect(calls).toEqual([]);
  });

  it('has a code of its own for each reason why there is no output', async () => {
    gives(404, UNKNOWN);
    expect(await code()).toBe('HARNESS_UNKNOWN_STORY');
    for (const body of ['Not Found', '', null, 'null', '{"error": "not found"}', '{"error": "unknown run x"}', '{"detail": "unknown story"}', '"unknown story"']) {
      gives(404, body);
      expect([body, await code()]).toEqual([body, 'HARNESS_NOT_SUPPORTED']);
    }
    for (const status of [401, 403]) {
      gives(status, '{"error": "unauthorized"}');
      expect(await code()).toBe('HARNESS_UNAUTHORIZED');
    }
    for (const status of [204, 400, 500, 503]) {
      gives(status, UNKNOWN);
      expect([status, await code()]).toEqual([status, 'HARNESS_PROTOCOL_ERROR']);
    }
    answer = () => { throw new TypeError('fetch failed'); };
    expect(await code()).toBe('HARNESS_OFFLINE');
    gives(200, (async function* () { yield Buffer.from('{"items"'); throw new Error('other side closed'); })());
    expect(await code()).toBe('HARNESS_OFFLINE');
    settings = () => ({ url: 'http://mcp-mini:39200/mcp', token: null });
    expect(await code()).toBe('HARNESS_NOT_CONFIGURED');
  });

  it('refuses what is no output', async () => {
    const wrong = [
      { items: {} }, { items: null }, { items: undefined }, { items: [null] }, { items: ['printed-line'] }, { items: [{ text: 'printed-line' }] },
      { items: [...PAGE.items, { text: 'printed-line' }] },
      { items: [{ k: 'out', text: { a: 1 } }] }, { items: [{ k: 'out', text: null }] },
      { cursor: 12 }, { cursor: null }, { cursor: 'printed-line' }, { cursor: '' }, { more: 'false' }, { more: undefined }, { live: 0 }, { live: undefined },
    ].map((part) => JSON.stringify({ ...PAGE, ...part }));
    for (const body of [...wrong, '', null, 'null', '[]', '5', '<html></html>', JSON.stringify(PAGE).slice(0, -1)]) {
      gives(200, body);
      expect([body, await code()]).toEqual([body, HARNESS_ERRORS.PROTOCOL]);
    }
  });

  it('stops reading at 1 MB', async () => {
    const most = 1024 * 1024;
    const page = JSON.stringify(PAGE);
    gives(200, page + ' '.repeat(most - Buffer.byteLength(page)));
    expect(await ask()).toEqual({ success: true, data: PAGE });
    gives(200, page + ' '.repeat(most - Buffer.byteLength(page) + 1));
    expect(await code()).toBe(HARNESS_ERRORS.PROTOCOL);
    for (const status of [200, 404]) {
      let [read, closed] = [0, false];
      gives(status, (async function* () {
        try {
          for (; read < 4 * most; read += 65536) yield Buffer.alloc(65536, 32);
        } finally {
          closed = true;
        }
      })());
      expect(await code()).toBe(HARNESS_ERRORS.PROTOCOL);
      expect(read).toBeLessThanOrEqual(most);
      expect(closed).toBe(true);
    }
    gives(500, page);
    await ask();
    expect(calls.map((call) => call.init.signal.aborted)).not.toContain(false);
  });

  it('ends after 10 seconds, also when the answer has begun', async () => {
    jest.useFakeTimers();
    const ended = (signal: AbortSignal) => new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error(`aborted ${TOKEN}`)));
    });
    for (const slow of [
      (signal: AbortSignal) => ended(signal),
      (signal: AbortSignal) => ({
        body: (async function* () {
          yield Buffer.from('{');
          await new Promise((go) => { setTimeout(go, 6_000); });
          yield Buffer.from(' ');
          await ended(signal);
        })(),
      }),
    ]) {
      answer = slow;
      let result: any = null;
      void ask().then((value) => { result = value; }, (error) => { result = error; });
      await jest.advanceTimersByTimeAsync(9_999);
      expect(result).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      expect(result).toMatchObject({ success: false, error: { code: HARNESS_ERRORS.OFFLINE } });
    }
    answer = () => ({});
    expect((await ask()).success).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('shows the token to nobody and writes nothing to a log', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => jest.spyOn(console, name).mockImplementation(() => {}));
    const said = `Bearer ${TOKEN} printed-line`;
    const results: any[] = [await ask()];
    for (const [status, body] of [
      [401, said], [403, said], [404, said], [404, UNKNOWN], [500, said], [200, said], [200, `{"items": "${said}"}`],
      [200, JSON.stringify({ ...PAGE, cursor: said })], [200, said.repeat(40_000)],
    ] as const) {
      gives(status, body);
      results.push(await ask());
    }
    answer = () => { throw new TypeError(`Headers.append: "${said}" is an invalid header value.`, { cause: said }); };
    results.push(await ask());
    gives(200, (async function* () { yield Buffer.from(said); throw new Error(said); })());
    results.push(await ask());
    // Refused before the harness is asked, while the settings are good.
    results.push(await ask({ after: said }), await ask({}, ''), await ask({}, [said]), await ask({}, RUN, `${said}\ud800`));
    settings = () => { throw new Error(said); };
    results.push(await ask());
    expect(results.map((result) => result.success)).toEqual([true, ...Array(16).fill(false)]);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
    const renderer = join(__dirname, '../../../renderer');
    const files = readdirSync(renderer, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((name) => /\bBearer\b|\bfetch\(\s*[^)\s]/.test(readFileSync(join(renderer, name), 'utf8')))).toEqual([]);
  });
});
