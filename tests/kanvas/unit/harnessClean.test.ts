/**
 * What may be drawn of the harness's texts (KC-S2.1.14). The fixture is the case file of the harness's own
 * cleaner (KC-S1.3.200, tests/fixtures/output_cleaning.json there), copied as it is. Where the app does not
 * do what a case asks, the case is named below with the reason. All secrets in it are made up.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanPayload, cleanText, LEFT_OUT, MARK, TEXT_CHARS } from '../../../shared/harness-clean';

interface Secret { name: string; parts: string[]; want: string; gone: string[]; held?: string[] }
interface EnvCase { name: string; args: Record<string, unknown>; output: string; gone: string[]; kept: string[]; alone?: boolean }
interface Shared {
  secrets: Secret[];
  unchanged: string[];
  env: EnvCase[];
  commands: { shown: string[]; not_shown: string[]; text: string[]; text_stays: string[] };
}
const shared: Shared = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/kanvas/fixtures/harness/output_cleaning.json'), 'utf8'),
);
const ALL = 100_000;
/** A made-up key in the shape of a real one, in parts, so that no scanner takes this file for a leak. */
const KEY = ['ghp', '_', 'a1B2'.repeat(9)].join('');

/** Only the harness knows these values: they have no shape and no name that tells what they are. */
const HELD = [
  'a value the harness holds', 'a held value in an address', 'a held value in JSON', 'the longer of two held values',
  'a held value in an address in small letters',
];
/** The harness finds the end of a key that is cut; the app leaves out all that follows it. */
const LONGER = ['a private key that is cut', 'a private key behind times that change'];
/** The app draws a word for the whole address or mail, where the harness keeps the host. */
const PLACES: Record<string, string> = {
  'a password in an address': '[address]',
  'a password in an address without a scheme': 'cannot reach [address]',
  'a token in place of a user': '[address]',
  'a password after a user': 'curl -u bob:*** [address]',
  'a password in an address that begins with digits': '[address]',
  'a password after a mail in an address': '[address]',
  'user:password@ before db.example.com': 'login [address] failed',
  'user:password@ before 192.0.2.5:5432': 'login [address] failed',
  'user:password@ before tcp(127.0.0.1:3306)/shop': 'login [address] failed',
  'user:password@ before [::1]:5432': 'login [address] failed',
  'user:password@ before db:5432': 'login [address] failed',
  'user:password@ before db': 'login [address] failed',
  'a password with letters only before a host': '[address]',
  "a mail server's user": 'from [address]',
  'a Slack webhook': '[address]',
};
/** The harness keeps these texts as they are; the app draws no address, mail, local path or colour code. */
const UNCHANGED: Record<string, string> = {
  'GET http://127.0.0.1:39200/runs/20261222T101240-88b2f4/events 200 at 10:12:40\n': 'GET [address] 200 at 10:12:40\n',
  'origin\tgit@git.local:shop/app.git (fetch)\n': 'origin\t[address] (fetch)\n',
  '\u001b[32m3 passed\u001b[0m in 0.12s\r\n': '3 passed in 0.12s\r\n',
  'open /tmp/kora_hai_50_task_results.json and /tmp/kora_hai_robust_100_report.json\n':
    'open kora_hai_50_task_results.json and kora_hai_robust_100_report.json\n',
  'serviceAccount:agent-runner@other-project.iam.gserviceaccount.com\n': 'serviceAccount:[mail]\n',
  'http://localhost:4873/@scope/pkg and http://127.0.0.1:5050/x@y\n': '[address] and [address]\n',
  'core:qwen4-35b@escalate served:kit-builder@cloud npm:string-width@latest mailto:ann@mail.local\n':
    'core:qwen4-35b@escalate served:kit-builder@cloud npm:string-width@latest mailto:[mail]\n',
  'error:foo@bar.py feat:login@web cc:bob@example.com author:ann@mail.local\n':
    'error:[mail] feat:login@web cc:[mail] author:[mail]\n',
};
/**
 * The harness knows the .env files of the work tree and the story's diff (`files` and `diff` of the fixture),
 * so it finds their values anywhere. The app has no work tree, and nothing in these texts tells of such a file.
 */
const NEEDS_THE_WORK_TREE = [
  'git diff without its headers', 'a diff in JSON', 'a diff in JSON over lines', 'a diff that stands to the right',
  'a diff in one line', 'a diff after one that was cut', 'a diff with numbered lines', 'a search without file names',
  'a search whose names are cut off', 'a search tool', 'a search tool that names no file',
  'a search tool of another name', 'the end of a diff', 'a loop over files', 'a read in quotes',
  'a command given to a shell', 'who changed the lines', 'a diff in a diff', 'a value alone', 'a value in capitals',
  'a value in JSON', 'a value in an address', 'a value in base64', 'a value in hex', 'values that are cut',
  'a password out of an address', 'a short value with its name', 'an older value with its name',
  'a value without its escapes',
];
/** The harness reads what a command writes and what a diff says without content; the app leaves out more. */
const ENV_LEAVES_OUT_MORE = [
  'a writing command', 'a patch through the shell', 'a patch for git', 'a patch for patch',
  'a patch in a file', 'a patch in a shell in a list', 'a patch in a quoted text', 'a diff with a new mode',
  'a diff of a copy', 'a new mode only', 'a new empty file', 'a new name only', 'a new name and a change', 'a copy only',
  'a binary file', 'a diff that was cut',
];
/** The harness reads the shell of a command. The app does not, and leaves out the output of these too. */
const HIDDEN_TOO = [
  'cat .env.example > .env && npm test',
  'echo "see .env"',
  'grep -c X .env || npm test',
  'grep -q X .env && npm test',
  "sed -i 's/a/b/' .env && npm test",
  "docker inspect --format '{{.State.Health.Status}}' app",
  "python3 -c 'import os; e = dict(os.environ, A=1); run(e)'",
  'npx vitest run env',
  'npm test -- env',
  'npm run test -- env',
  'ssh host ls env',
  "docker inspect app --format '{{.State.Health.Status}}'",
  "docker inspect -f '{{json .State}}' app",
  'docker compose config --quiet',
  'docker compose config --services',
  'grep -rn env\\|set src',
  'python3 -c "from app import env; print(env)"',
  "git commit -F - <<'EOF'\nfix(env): once\nenv\n`env`\nEOF",
  "cat > run.sh <<'EOF'\nset -e\nenv\nEOF",
  "python3 - <<'EOF'\nx = {1}\nset\nEOF",
  'npm test # (env)',
  "awk '/set/ {print} /env/ {print}' a.txt",
  "sed -n 's|.env|x|p' README.md",
  "docker inspect --format '{{.Config.Image}} {{.State.Status}}' app",
  "docker inspect -f '{{range .Mounts}}{{.Source}}{{end}}' app",
  'docker inspect -f {{.State.Status}} app',
  'docker compose exec app npm run config',
  'E=/etc/shop/env; ls -l $E',
  'git commit -m "$(cat <<\'EOF\'\nfix env\n\nenv\nset\nEOF\n)"',
  'npm run -s test -- env',
  'npx dotenv -e .env -- pytest -k env',
  'uv run -- make env',
];

const names = (cases: { name: string }[]) => cases.map((c) => c.name);

describe('harness-clean', () => {
  it('hides every secret of the shared cases, and leaves the rest of the text', () => {
    const own = shared.secrets.filter((c) => !HELD.includes(c.name));
    expect(names(shared.secrets.filter((c) => c.held))).toEqual(HELD);
    for (const c of own) {
      const got = cleanText(c.parts.join(''), ALL);
      for (const secret of c.gone) expect([c.name, got.includes(secret)]).toEqual([c.name, false]);
      if (!LONGER.includes(c.name)) expect([c.name, got]).toEqual([c.name, PLACES[c.name] ?? c.want]);
    }
    // A scheme that only its header's name makes a secret.
    expect(cleanText('Authorization: Digest quincegrovelane')).toBe(`Authorization: Digest ${MARK}`);
    expect(names(own)).toEqual(expect.arrayContaining([...LONGER, ...Object.keys(PLACES)]));
  });

  it('leaves texts without a secret as they are', () => {
    for (const text of shared.unchanged) expect(cleanText(text, ALL)).toBe(UNCHANGED[text] ?? text);
    expect(shared.unchanged).toEqual(expect.arrayContaining(Object.keys(UNCHANGED)));
  });

  it('leaves out what an .env file holds', () => {
    const alone = shared.env.filter((c) => c.alone);
    expect(names(shared.env.filter((c) => !c.alone))).toEqual(NEEDS_THE_WORK_TREE);
    expect(alone).toHaveLength(55);
    const more: string[] = [];
    for (const c of alone) {
      const payload = cleanPayload({ ...c.args, output: c.output }, ALL) as { output: string };
      for (const secret of c.gone) expect([c.name, JSON.stringify(payload).includes(secret)]).toEqual([c.name, false]);
      if (!c.kept.every((text) => payload.output.includes(cleanText(text, ALL)))) more.push(c.name);
    }
    expect(more).toEqual(ENV_LEAVES_OUT_MORE);
  });

  it('leaves out the output of a command that shows the environment', () => {
    const { shown, not_shown, text, text_stays } = shared.commands;
    const output = (command: string) => (cleanPayload({ command, output: 'plumharbour' }) as { output: string }).output;
    const drawn = (command: string) => (cleanPayload({ command }, ALL) as { command: string }).command;
    expect(shown.filter((command) => output(command) !== LEFT_OUT)).toEqual([]);
    expect(not_shown.filter((command) => output(command) !== 'plumharbour')).toEqual(HIDDEN_TOO);
    expect(text.filter((command) => drawn(command).includes('plumharbour'))).toEqual([]);
    expect(text_stays.filter((command) => drawn(command) !== command)).toEqual([]);
    // As the journals have it: the variables of a check, and then the check itself.
    const check = 'env REDIS_URL=redis://localhost:6379/0 JWT_SECRET_KEY=test-key-1 uv run pytest -q tests/test_health.py';
    expect(cleanPayload({ command: check, output_tail: '3 passed in 0.41s' })).toEqual({
      command: 'env REDIS_URL=[address] JWT_SECRET_KEY=*** uv run pytest -q tests/test_health.py',
      output_tail: '3 passed in 0.41s',
    });
  });

  it('cuts a local path to its last part, and draws a word for an address, an IP number and a mail', () => {
    const cases: [string, string][] = [
      // From real journals, with another name of the user and other numbers.
      [
        "FileNotFoundError: [Errno 2] No such file or directory: PosixPath('/Volumes/Data/Repos/shop/KIT-DevOps-app/custom-session-20261001-mde5')",
        "FileNotFoundError: [Errno 2] No such file or directory: PosixPath('custom-session-20261001-mde5')",
      ],
      [
        'DevOpsConnectionError: DevOps Agent not reachable at http://host.docker.internal:39100/mcp or http://host.docker.internal:39100/rpc',
        'DevOpsConnectionError: DevOps Agent not reachable at [address] or [address]',
      ],
      ['no running engine container serves http://192.168.117.6:4096', 'no running engine container serves [address]'],
      ['DATABASE_URL=postgresql://user:pass@localhost:5432/test uv run pytest -q', 'DATABASE_URL=[address] uv run pytest -q'],
      ['could not connect with user:pass@localhost', 'could not connect with [address]'],
      ['uv venv --allow-existing -p 3.14 /venv', 'uv venv --allow-existing -p 3.14 /venv'],
      ['exited 0:\n../../../../../../../venv/lib/python3.14/site-packages/authlib/client.py:5', 'exited 0:\nclient.py:5'],
      ['core:kit-builder@escalate, string-width@4.2.3', 'core:kit-builder@escalate, string-width@4.2.3'],
      ['POST /v1/tasks and import ../../shared/kanvas-port-config', 'POST /v1/tasks and import ../../shared/kanvas-port-config'],
      // By hand.
      ['see ~/.config/kit-harness/client-tokens and "/Users/ann/a b.txt"', 'see client-tokens and "a b.txt"'],
      ['cd /Users/ann && ls /home/ann/', 'cd ~ && ls ~'],
      ['--- a/Users/ann/app/main.py', '--- amain.py'],
      ['cmd >/home/ann/out.log 2>/tmp/x/y.log && curl -d @/home/ann/data.json', 'cmd >out.log 2>y.log && curl -d @data.json'],
      ["docker run -v/home/ann/app:/work a >/dev/null 2>&1, import '@/lib/a'", "docker run -vapp:/work a >/dev/null 2>&1, import '@/lib/a'"],
      ['{"tail": "line 1\\n/home/ann/app/main.py:3"}', '{"tail": "line 1\\nmain.py:3"}'],
      ['ask ann.lee@example.com or git@git.example.com:shop/app.git', 'ask [mail] or [address]'],
      ['10.20.0.5:5050, 10.20.0.5, ::1 and fe80::1c2:3ff:fe4:5 at 10:12:40', '[address], [address], [address] and [address] at 10:12:40'],
      ['at gateway.shop.internal:4000, and //docs.example.org', 'at [address], and [address]'],
      ['version 1.2.3, src/app.ts, a/b/c, tests/test_a.py::test_b, x.io(1)', 'version 1.2.3, src/app.ts, a/b/c, tests/test_a.py::test_b, x.io(1)'],
    ];
    for (const [text, want] of cases) expect(cleanText(text)).toBe(want);
  });

  it('cuts a text at 300 characters, and never in front of the cleaning', () => {
    expect(TEXT_CHARS).toBe(300);
    expect(cleanText('a'.repeat(300))).toBe('a'.repeat(300));
    expect(cleanText('a'.repeat(301))).toBe(`${'a'.repeat(299)}\u2026`);
    expect(cleanText(`${'a '.repeat(140)}${KEY} b`)).toBe(`${'a '.repeat(140)}${MARK} b`);
    expect(cleanText(`${'a '.repeat(145)}${KEY} b`)).not.toMatch(/ghp|a1B2/);
    // Only the start of a very long text is read. A key that is cut there is not drawn, at any limit.
    for (let room = 0; room < 60; room += 1) {
      const long = `${'a '.repeat(4066 + room)}${KEY}${' b'.repeat(4000)}`;
      expect(cleanText(long, ALL)).toMatch(/^[a ]+(?:\*\*\*)?[ b]*\u2026$/);
    }
  });

  it('needs little time for long and hostile texts', () => {
    const units = [
      'a', '/a', 'a.', 'a@', ':', '\n', '://', 'a://b:', 'postgres://1:1', 'user:a', '=', 'key ', 'api_key', 'password=', '--token ',
      'bearer ', 'cookie:', '-----BEGIN PRIVATE KEY-----\n', '\u001b[', '.env ', '--- a\n+++ b.env\n', 'eyJa.', '1:', '../', 'docker inspect ',
      'set ', 'env A=1 ',
    ];
    for (const unit of units) {
      const text = unit.repeat(100_000 / unit.length);
      const start = performance.now();
      cleanPayload({ command: text, output: text });
      expect([unit, performance.now() - start < 1000]).toEqual([unit, true]);
    }
  });

  it('cleans a payload at every depth, its keys too, and leaves the payload as it was', () => {
    const payload = {
      role: 'coder', round: 2, passed: true, error: null, api_token: 'plumharbour', tokens_in: 11616,
      lanes: { coder: 'kit-builder@escalate' },
      checks: [{ command: ['uv', 'run', 'pytest'], exit_code: 1, output_tail: `cannot read /home/ann/app/a.py, key ${KEY}` }],
      '/home/ann/app/b.py': ['ann@example.com'],
    };
    const before = JSON.stringify(payload);
    expect(cleanPayload(payload)).toEqual({
      role: 'coder', round: 2, passed: true, error: null, api_token: MARK, tokens_in: 11616,
      lanes: { coder: 'kit-builder@escalate' },
      checks: [{ command: 'uv run pytest', exit_code: 1, output_tail: `cannot read a.py, key ${MARK}` }],
      'b.py': ['[mail]'],
    });
    expect(JSON.stringify(payload)).toBe(before);
    expect(cleanPayload({ input: { filePath: 'app/.env' }, state: { output: 'plumharbour' } })).toEqual({
      input: { filePath: 'app/.env' },
      state: { output: LEFT_OUT },
    });
    // One check of a list says nothing of the next one.
    const checks = [{ command: 'printenv', output_tail: 'plumharbour' }, { command: 'npm test', output_tail: '3 passed' }];
    expect(cleanPayload({ id: 'AC1', checks })).toEqual({
      id: 'AC1',
      checks: [{ command: 'printenv', output_tail: LEFT_OUT }, { command: 'npm test', output_tail: '3 passed' }],
    });
    expect([cleanPayload(null), cleanPayload(7), cleanPayload([]), cleanPayload(undefined)]).toEqual([null, 7, [], undefined]);
  });
});
