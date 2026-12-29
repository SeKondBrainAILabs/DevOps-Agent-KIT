/**
 * What may be drawn of the harness's texts (KC-S2.1.14). Every text of a payload goes through cleanText or
 * cleanPayload before it is on screen, also in a tooltip: an event can hold what a check printed.
 *
 * The secrets are those of the harness's own cleaner (KC-S1.3.200, output.py of kit_coding_harness), with
 * its shapes and names in the same order: change both together. On top of that the app leaves out what
 * tells of the machine: a local path is cut to its last part, and an address, an IP number or a mail
 * becomes a word. The app does not know the harness's own secrets nor the .env files of a work tree, so a
 * value without a known shape or name stays.
 */

/** Stands in place of a secret, as in the harness. */
export const MARK = '***';
/** Stands in place of what comes from an .env file, as in the harness. */
export const LEFT_OUT = 'content left out: it may hold secrets';
/** The most characters of one text on screen. */
export const TEXT_CHARS = 300;

/** Read of a text. A secret that is cut at its end lies in the last part, which is not used. */
const READ_CHARS = 8 * 1024;
const SPARE_CHARS = 1024;

/** The letters of a pattern in both cases, for the parts where the case does not matter. */
const ci = (pattern: string) => pattern.replace(/\\.|[a-z]/g, (c) => (c.length > 1 ? c : `[${c}${c.toUpperCase()}]`));
const each = (pattern: string) => new RegExp(pattern, 'g');

// -- secrets, line by line ----------------------------------------------------------------------

/** A key starts a word; in JSON text the letter of an escaped newline may stand before it. */
const START = String.raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrt]))`;
const SHAPES = each(
  String.raw`gh[pousr]_[A-Za-z0-9]{30,}|${START}(?:` +
    [
      String.raw`(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|glpat-)[A-Za-z0-9_]{10,}[\w-]*`,
      String.raw`sk-(?=[\w-]{0,200}\d)[\w-]{16,}`,
      String.raw`(?:[rs]k_(?:live|test)|whsec)_(?=\w{0,200}\d)\w{16,}`,
      String.raw`kora_(?=[\w-]{0,64}?(?<![A-Za-z\d])(?=[A-Za-z]{0,64}\d)(?:[A-Za-z\d]{16}|(?=[a-z\d]{0,64}[A-Z])[A-Za-z\d]{8}))[\w-]{16,}`,
      String.raw`(?:AKIA|ASIA)[0-9A-Z]{16}`,
      String.raw`AIza[\w-]{30,}|ya29\.[\w.-]{16,}|GOCSPX-[\w-]{20,}`,
      String.raw`xox[a-z]-[\w-]{10,}|xapp-[\w-]{10,}`,
      String.raw`npm_[A-Za-z0-9]{30,}|pypi-[\w-]{32,}|hf_[A-Za-z0-9]{24,}`,
      String.raw`(?:ntn|secret)_[A-Za-z0-9]{32,}|ph[xs]_(?=\w{0,200}\d)\w{24,}|dop_v1_\w{32,}`,
      String.raw`SG\.[\w-]{16,}\.[\w-]{16,}|AGE-SECRET-KEY-1\w{20,}`,
      String.raw`(?:gsk_|xai-|nvapi-|pplx-|lin_api_|figd_|dckr_pat_|shpat_|glsa_|ATATT|tskey-[a-z]{2,10}-|sb_secret_|hvs\.|sntrys_|sbp_|sq0atp-|ATBB|CFPAT-|PMAK-|r8_)(?=[\w-]{0,200}\d)[\w-]{16,}`,
      String.raw`(?<=hooks\.slack\.com/services/)[\w/]{20,}|(?<=/api/webhooks/)\d{10,}/[\w-]{20,}`,
      String.raw`eyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?`,
    ].join('|') +
    ')',
);

const PASSWORD = ci('pass(?:word|wd|phrase)');
const NAME = ci(
  '(?:pass(?:word|wd|phrase)|secret|token|credential|authorization|' +
    '(?:api|app|access|account|agent|auth|service|private|secret|signing|encryption|master)[ _-]?key)s?',
);
const REFERENCE = String.raw`(?!\$\{?\w|\{|<|\*|%[({]|\$\()`; // $NAME, {name}, <name> and *** are no values
const DIGIT = String.raw`(?=[^\s"']{0,200}\d)`; // a word of a sentence or of code has none
const Q = String.raw`\\{0,3}["']?`;
const VALUE = String.raw`\w.~+/=!@#%^&*-`;

/** Each has two groups: the name, which stays, and the value. */
const NAMED = [
  String.raw`\b(${ci('authorization')}${Q}\s*[:=]\s*${Q}(?:${ci('basic|bearer|digest|token|negotiate|apikey')})\s+)${REFERENCE}(?![A-Z_]+\b)([^\s"'\`,;]{6,})`,
  String.raw`(\b${ci('bearer')}(?:\s+|%20))(?![a-z-]{1,24}(?![\w.~+/=])|[A-Z_]+(?![\w.~+/=-]))([\w.~+/=-]{8,})`,
  String.raw`(\b${ci('bearer')}[\s"'\\,:=]{1,6})${DIGIT}([\w.~+/=-]{12,})`,
  String.raw`(\b${ci('basic')}\s+)(?=[A-Za-z+/]{0,200}\d|[A-Za-z0-9+/]{0,200}=)([A-Za-z0-9+/]{8,}={0,2})`,
  String.raw`\b(${ci('(?:set-)?cookie')}${Q}\s*:\s*${Q})(?=[^"']*=)([^"']+)`,
  String.raw`([?&](?:${ci('key|sig')}|[\w-]{0,40}(?:${ci('token|secret|password|signature|api_?key')}))=)([^\s&"'#*]{8,})`,
  // NAME=value, as an environment is written
  String.raw`((?<![a-z-])(?<!PRIMARY_)(?<!FOREIGN_)(?<!SORT_)(?<!CACHE_)(?<!PROJECT_)(?:KEY|TOKEN|SECRET|PASS(?:WORD|WD|PHRASE)?|CREDENTIAL)S?=${Q})${REFERENCE}((?<=")[^"]{6,}(?=")|(?<=')[^']{6,}(?=')|[^\s"']{6,})`,
  // NAME: value of a YAML file, and a password in quotes; both also without a digit
  String.raw`((?<=_)(?<!PRIMARY_)(?<!FOREIGN_)(?:KEY|TOKEN|SECRET|PASS(?:WORD|WD|PHRASE)?): +${Q})${REFERENCE}(?![A-Z]\w*\b)([^\s"',]{6,})(?=[\s"',]|$)`,
  String.raw`((?:${PASSWORD}|${ci('secret')})${Q}\s*[:=]\s*\\{0,3}["'])${REFERENCE}([^\s"'\\]{6,})(?=\\*["'])`,
  String.raw`(${PASSWORD}${Q}\s*[:=]\s*${Q})${REFERENCE}(?=[^\s"']{0,200}[A-Za-z])${DIGIT}([${VALUE}]{6,})(?![([${VALUE}])`,
  // name: value, name = "value", "name": "value"
  String.raw`(${NAME}${Q}\]?\s*(?::|=>|=)\s*${Q})${REFERENCE}(?=[^\s"']{0,200}[A-Za-z])${DIGIT}([${VALUE}]{8,})(?![([${VALUE}])`,
  String.raw`((?<![\w/-])--?[A-Za-z-]{0,24}${NAME}(?:=|\s+)${Q})${REFERENCE}${DIGIT}([^\s"']{6,})`,
  String.raw`((?:(?:^|\s)-u|--user)(?:=|\s+)${Q}[^\s:"'$%]{1,64}:)(?!\d+\b|gid\b)${REFERENCE}([^\s"']{3,})`,
  // user:password@host, in an address up to its last @; digits after a host's colon are a port
  String.raw`((?:${ci('postgres(?:ql)?|mysql|mariadb|mongodb')}(?:\+srv)?|${ci('rediss?|amqps?')})://[^\s/:@"'<>]{0,256}:)(?=\d)([^\s"'<>]{1,1024})(?=@)`,
  String.raw`(://[^\s/:"'<>]{0,256}:)(?!\d{1,5}(?:[/?#\s"']|$)|\$\{?\w+\}?@|\{[\w.]+\}@|<\w+>@)([^\s"'<>]{1,1024})(?=@)`,
  String.raw`(://)([^\s/:@"'<>{$]{20,1024})(?=@)`,
  // ... and without a scheme: user:password@ before any host, but not a package or an image
  String.raw`((?<![\w./@:-])(?!(?:${ci('mailto|cc|to|from|author|error|feat|fix|chore|serviceaccount|npm|image|docker')}):)[A-Za-z_][\w.-]{0,63}:)([^\s:@/"'<>{$]{3,128})(?=@(?!sha256:|v?\d+(?:\.\d+){0,2}(?![.\d])|(?:latest|next|beta|alpha|canary|main|master|HEAD|cloud|escalate)\b)(?:\w+\(|\[[\da-fA-F:.]+\]|[\w-]+(?:\.[\w-]+)*(?![\w(@])))`,
].map(each);

const PRIVATE_KEY = each(
  String.raw`-----BEGIN (?:[A-Z0-9]+ ){0,4}PRIVATE KEY(?: BLOCK)?-----(?:(?!-----END )[^])*(?:-----END (?:[A-Z0-9]+ ){0,4}PRIVATE KEY(?: BLOCK)?-----)?`,
);
const COLOURS = /\x1b(?:\[[0-?]{0,40}[ -/]{0,8}[@-~]|\][^\x07\x1b]{0,200}(?:\x07|\x1b\\)|[@-Z\\^_])/g;

// -- .env files ---------------------------------------------------------------------------------

/** Whether a path is that of an .env file: `.env`, `.env.<something>` or `<something>.env`, no example. */
function isEnvFile(path: string): boolean {
  const name = path.split(/[/\\]/).pop()!.toLowerCase();
  if (/\.example$|\.schema(?:\.(?:json|ya?ml|[jt]s))?$/.test(name)) return false;
  return name === '.env' || name.startsWith('.env.') || name.endsWith('.env');
}

function namesEnvFile(text: string): boolean {
  const words = text.split(/[\s'"`()[\]{}=,:;@<>|&?#]+|\\n/);
  return words.some((word) => isEnvFile(word.replace(/\*+$/, '')) && !/(?:^|\.)(?:process|meta|Deno|Bun)\.env$/.test(word));
}

/** The first line of a file's part in a diff or a patch, and the lines of it that show no content. */
const FILE_PART = /^(?:diff --\w+ |Index: |\*\*\* (?:Add|Update|Delete) File: )/;
const FILE_HEAD = /^(?:(?:---|\+\+\+) |\*\*\* Move to: |(?:dis)?similarity index |(?:rename|copy) (?:from|to) |(?:old|new|new file) mode )/;
const IN_SEARCH = /^([^\s:=]{1,300}?)(?::(?=\S)|-\d+-|=\d+=)/;

/** The text without the parts of a diff, a patch or a search that show an .env file. */
function withoutEnvParts(text: string): string {
  if (!/\.env\b/i.test(text)) return text;
  const lines = text.split('\n');
  const out: string[] = [];
  let head = false; // in the lines before a file's content
  let ofEnv = false;
  let said = false;
  lines.forEach((line, i) => {
    const pair = line.startsWith('--- ') && Boolean(lines[i + 1]?.startsWith('+++ '));
    if (FILE_PART.test(line) || (pair && !head)) {
      [head, said, ofEnv] = [true, false, namesEnvFile(line) || (pair && namesEnvFile(lines[i + 1]))];
    } else if (!head || !FILE_HEAD.test(line)) {
      if (!line.startsWith('index ')) head = false;
      if (ofEnv || isEnvFile(IN_SEARCH.exec(line)?.[1] ?? '')) {
        if (!said) out.push(LEFT_OUT);
        said = true;
        return;
      }
    }
    out.push(line);
  });
  return out.join('\n');
}

// A command shows an .env file or the environment when a word of it does, without what is only looked for or
// said, what prints nothing, and `env NAME=value` before a command. Shell is not read: in doubt it shows it.
const SAID = /(\b(?:git\s+commit|e?grep|rg|jq|pytest|vitest|jest)\b[^\n;|&'"`]{0,200}\s)(?:"(?:[^"\\$`]|\\.){0,500}"|'[^']{0,500}')/g;
const CHOSEN = /\s(?:-[kmt]|--ext|--testPathPattern)\s+["'(]{0,2}(?:env|set)\b/g;
const SILENT =
  /(^|[\n;|&(])[ \t]{0,20}(?:ls|rm|cp|mv|touch|test|source|\.|git\s+(?:add|rm|check-ignore)|set\s+[-+]\w+|python3?\s+-m\s+venv)(?=\s)[^\n;|&`$<>"']{0,300}/g;
const SETS =
  /(?<![\w.-])env\s+(?:[A-Za-z_]\w*=(?:"[^"$`]{0,500}"|'[^']{0,500}'|[^\s"'$`;|&]{0,500})\s+)+(?=[\w./-])(?!env\b)/g;
/** What prints the environment, or a container's settings. */
const ENVIRONMENT =
  /(?<![\w.-])(?:env(?![\w.-])|printenv\b|set\s*(?:$|[;|&)"'`])|(?:export|declare|typeset)\s*(?:-[px]|$|[;|&)"'`]))|\benviron(?:\b(?!\.)|\))|process\.env\s*(?:\)|$)|\b(?:docker|podman)\b[^\n;|&]{0,200}\s(?:inspect|config)\b/m;

function showsEnv(command: string): boolean {
  const text = command.replace(SAID, '$1').replace(CHOSEN, '').replace(SILENT, '$1').replace(SETS, '');
  return namesEnvFile(text) || ENVIRONMENT.test(text);
}

/** What writes: of a command that also names an .env file the text may hold what goes into it. */
const WRITES =
  />(?!&)|<<|\*\*\* |\bopen\(|write|\b(?:tee|sponge|dd|set(?!\s[-+]))\b|\s-i\b|--in-place|(?:---|\+\+\+) /;

// -- the texts ----------------------------------------------------------------------------------

/** Addresses, IP numbers and mails; the app shows a word in their place. */
const PLACES: [RegExp, string][] = [
  [/(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9+.-]{1,20}:\/\/[^\s"'`<>\\]{0,2048}[^\s"'`<>\\.,;:!?)\]}]/g, '[address]'],
  // user:***@host, and user@host:path as git writes it
  [/(?<![\w.-])[\w.-]{1,64}:\*\*\*@[\w.:()[\]-]{1,255}(?:\/[^\s"'`]{0,255})?/g, '[address]'],
  [/(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,6}:(?=[\w~/.-]{0,255}\/)[^\s"'`]{1,255}/g, '[address]'],
  [/(?<![\w.+-])[\w.+-]{1,64}@(?:[\w-]{1,63}\.){1,6}[A-Za-z]{2,24}(?![\w-])/g, '[mail]'],
  [/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?![\w]|\.\d)/g, '[address]'],
  [/(?<![\w:])(?:[\da-f]{1,4}(?::[\da-f]{1,4}){7}|(?=[\da-f:]{0,40}\d)(?:[\da-f]{1,4}(?::[\da-f]{1,4}){0,6})?::(?:[\da-f]{1,4}(?::[\da-f]{1,4}){0,6})?)(?![\w:])/gi, '[address]'],
  [/(?<![\w./@-])(?:\/\/)?(?:[A-Za-z0-9-]{1,63}\.){1,6}(?:internal|lan|local|com|org|net|io|ai|dev|cloud)(?::\d{1,5})?(?![\w(-]|\.\w)/g, '[address]'],
];

/** A path from the root or the home folder, or one that climbs out of the work tree; no route such as /v1/tasks. */
const LOCAL_PATH =
  /(?:(?<![\w./@~)\]}*>$\\-])|(?<=\\[nrt])|(?=\/(?:Users|Volumes)\/)|(?<=[>@]|\s-[A-Za-z])(?=\/(?:home|private|root|tmp|var)\/))(?!\/v\d{1,2}\/)(?:~|\.\.(?:\/\.\.){4,60})?(?:\/[^\s/\\"'`<>|:;,()[\]{}=*?]{1,255}){1,64}\/?/g;

/** Its last part, as a name says enough. That of a home folder is the name of its user. */
function lastPart(path: string): string {
  if (/^\/(?:Users|home)\/[^/]+\/?$/.test(path)) return '~';
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : path;
}

function withoutSecrets(line: string): string {
  const named = NAMED.reduce((text, pattern) => text.replace(pattern, `$1${MARK}`), line);
  return named.replace(SHAPES, MARK);
}

/** The text as it may be drawn, in at most `limit` characters. */
export function cleanText(text: string, limit = TEXT_CHARS): string {
  const long = text.length > READ_CHARS;
  let clean = text.slice(0, READ_CHARS).replace(COLOURS, '');
  clean = clean.replace(PRIVATE_KEY, (key) => (key.includes('\n') ? `${MARK}\n` : MARK));
  clean = withoutEnvParts(clean).split('\n').map(withoutSecrets).join('\n');
  clean = PLACES.reduce((t, [pattern, word]) => t.replace(pattern, word), clean).replace(LOCAL_PATH, lastPart);
  if (long) clean = clean.slice(0, -SPARE_CHARS);
  return long || clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}\u2026` : clean;
}

/**
 * A text that was made of any value, as overviewAt makes one of a reason, a state or a model: what was no text is left out.
 */
export const cleanWord = (value: unknown): string =>
  (typeof value === 'string' ? cleanText(value) : '').replace(/\[object \w+\]|^(undefined|null)$/g, '').replace(/^[\s,]+|[\s,]+$/g, '');

const COMMAND_KEY = /(?:command|cmd|script|code|argv|args|verify)s?$/i;
const PATH_KEY = /path|file|dir|target|cwd/i;
const CONTENT_KEY = /content|text|body|old|new|before|after|value|data|stdin|stdout|stderr|output|tail|error|diff/i;
const NAME_KEY = /(?:^|_)(?:ac|role|name|tool|kind|id)$/;
const SECRET_KEY = new RegExp(`${NAME}$`);

const asText = (value: unknown): string => (Array.isArray(value) ? value.join(' ') : String(value ?? ''));

function isOfEnvFile(key: string, value: unknown): boolean {
  if (isEnvFile(key)) return true;
  const text = typeof value === 'string' || Array.isArray(value) ? asText(value).slice(0, READ_CHARS) : '';
  if (COMMAND_KEY.test(key)) return showsEnv(text);
  return PATH_KEY.test(key) && !text.includes('\n') && namesEnvFile(text);
}

function speaksOfEnvFile(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, v]) => isOfEnvFile(key, v) || speaksOfEnvFile(v));
}

/** How much of a value is left out for an .env file: nothing, its contents, or all but names and paths. */
type Left = 'nothing' | 'contents' | 'all';

/**
 * A payload, or any value of it, as it may be drawn: the same value with each text cleaned, also its keys.
 * What stands beside the name of an .env file, or beside a command that shows one, is left out.
 */
export function cleanPayload(value: unknown, limit = TEXT_CHARS): unknown {
  return clean(value, '', 'nothing', limit);
}

function clean(value: unknown, key: string, left: Left, limit: number): unknown {
  if (typeof value === 'string') {
    if (COMMAND_KEY.test(key)) return namesEnvFile(value.slice(0, READ_CHARS)) && WRITES.test(value) ? LEFT_OUT : cleanText(value, limit);
    const isLeftOut = left === 'all' ? !PATH_KEY.test(key) && !NAME_KEY.test(key) : left === 'contents' && CONTENT_KEY.test(key);
    if (value && isLeftOut) return LEFT_OUT;
    return value && SECRET_KEY.test(key) ? MARK : cleanText(value, limit);
  }
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    if (COMMAND_KEY.test(key) && value.every((v) => typeof v === 'string')) return clean(value.join(' '), key, left, limit);
    // One entry of a list says nothing of the next one, but its texts are the contents of its key.
    return value.map((v) => clean(v, key, left === 'contents' && typeof v === 'object' ? 'nothing' : left, limit));
  }
  const entries = Object.entries(value);
  let below = left;
  if (entries.some(([k, v]) => isOfEnvFile(k, v))) below = 'all';
  else if (left === 'nothing' && speaksOfEnvFile(value)) below = 'contents';
  return Object.fromEntries(entries.map(([k, v]) => [cleanText(k, limit), clean(v, k, below, limit)]));
}
