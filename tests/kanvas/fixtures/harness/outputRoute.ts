/**
 * The output of a story's commands as KIT Harness serves it (KC-S2.1.17): read_output of its
 * src/kit_harness/recording.py, over a file in memory. RECORDED is what the route itself gave of seven commands,
 * without their long texts.
 */

import type { HarnessOutputItem, HarnessOutputPage, HarnessOutputQuery } from '../../../../shared/harness-types';

type Answer = { success: boolean; data?: HarnessOutputPage; error?: { code: string; message: string } };
export const failure = (code: string): Answer => ({ success: false, error: { code, message: 'No answer' } });

export class OutputFile {
  /** One item a line, in ASCII as Python writes it, so that a character is a byte. */
  text = '';
  live = true;

  add(...items: HarnessOutputItem[]): this {
    this.text += items.map((item) => `${JSON.stringify(item).replace(/[\x7f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`).join('');
    return this;
  }

  read({ after, tail, limit = 65_536 }: HarnessOutputQuery = {}): HarnessOutputPage {
    let at = 0;
    // A cursor stands behind a line; any other number is the start.
    if (Number(after)) at = this.text[Number(after) - 1] === '\n' ? Number(after) : 0;
    else if (tail != null && tail < this.text.length) at = this.text.lastIndexOf('\n', this.text.length - tail - 1) + 1;
    const items: HarnessOutputItem[] = [];
    let [left, more, some] = [Math.min(limit!, 262_144), false, false];
    for (let end; (end = this.text.indexOf('\n', at) + 1) > 0; at = end) {
      left -= end - at;
      if (left < 0 && some) {
        more = true;
        break;
      }
      some = true;
      try {
        items.push(JSON.parse(this.text.slice(at, end)));
      } catch { /* half a line of a harness that was stopped */ }
    }
    return { items, cursor: String(at), more, live: this.live };
  }

  answer = async (query?: HarnessOutputQuery): Promise<Answer> => ({ success: true, data: this.read(query) });
}

/** A command as the harness keeps it: its text, what it printed, and its end. Without an end it still runs. */
export function command(at: number, about: Partial<HarnessOutputItem>, text: string, out: string[] = [], exit?: number | null, seconds = 1): HarnessOutputItem[] {
  const item = (t: number, rest: HarnessOutputItem): HarnessOutputItem => ({ t: new Date(t).toISOString().replace('Z', '+00:00'), s: 'qa_functional:1', id: `${at}`, ...about, ...rest });
  return [
    item(at, { k: 'command', text }),
    ...out.map((printed, i) => item(at + i + 1, { k: 'out', text: printed })),
    ...(exit === undefined ? [] : [item(at + seconds * 1000, { k: 'command_end', exit, seconds })]),
  ];
}

export const RECORDED: HarnessOutputItem[] = [
  { t: '2026-12-24T20:04:38.214+00:00', s: 'preparing:0', id: '2d12d631', k: 'command', text: 'printf \'a\nb\'' },
  { t: '2026-12-24T20:04:38.215+00:00', s: 'preparing:0', id: '2d12d631', k: 'out', text: 'a\n' },
  { t: '2026-12-24T20:04:38.525+00:00', s: 'preparing:0', id: '2d12d631', k: 'out', text: 'b' },
  { t: '2026-12-24T20:04:38.525+00:00', s: 'preparing:0', id: '2d12d631', k: 'command_end', exit: 0, seconds: 0.3 },
  { t: '2026-12-24T20:04:38.525+00:00', s: 'preparing:0', id: 'cf963c6c', k: 'command', text: 'npm ci' },
  { t: '2026-12-24T20:04:38.525+00:00', s: 'preparing:0', id: 'cf963c6c', k: 'out', text: 'added 1 package\n' },
  { t: '2026-12-24T20:04:38.525+00:00', s: 'preparing:0', id: 'cf963c6c', k: 'out', text: 'next\n' },
  { t: '2026-12-24T20:04:38.829+00:00', s: 'preparing:0', id: 'cf963c6c', k: 'command_end', exit: 0, seconds: 0.3 },
  { t: '2026-12-24T20:04:38.829+00:00', s: 'coding:1', n: 1, of: 4, ac: 'AC1', coder_attempt: 2, id: '0d6f3c0c', k: 'command', text: 'npx jest tests/a.test.ts' },
  { t: '2026-12-24T20:04:38.829+00:00', s: 'coding:1', n: 1, of: 4, ac: 'AC1', coder_attempt: 2, id: '0d6f3c0c', k: 'out', text: 'a\n' },
  { t: '2026-12-24T20:04:39.129+00:00', s: 'coding:1', n: 1, of: 4, ac: 'AC1', coder_attempt: 2, id: '0d6f3c0c', k: 'command_end', exit: null, seconds: 0.3 },
  { t: '2026-12-24T20:04:39.129+00:00', s: 'qa_functional:1', n: 1, of: 4, ac: 'AC1', id: '54b88603', k: 'command', text: 'npx jest tests/a.test.ts' },
  { t: '2026-12-24T20:04:39.129+00:00', s: 'qa_functional:1', n: 1, of: 4, ac: 'AC1', id: '54b88603', k: 'out', text: '\x1b[1m\x1b[32mPASS\x1b[39m\x1b[0m tests/a.test.ts\n  <b>✓</b> adds (3 ms)\n\n' },
  { t: '2026-12-24T20:04:39.429+00:00', s: 'qa_functional:1', n: 1, of: 4, ac: 'AC1', id: '54b88603', k: 'out', text: '\r 10%\r 60%\r100% done\r\n' },
  { t: '2026-12-24T20:04:39.730+00:00', s: 'qa_functional:1', n: 1, of: 4, ac: 'AC1', id: '54b88603', k: 'command_end', exit: 0, seconds: 0.6 },
  { t: '2026-12-24T20:04:39.730+00:00', s: 'qa_functional:1', n: 2, of: 4, ac: 'AC2', id: '5ff3b1cb', k: 'command', text: 'git show HEAD:.env' },
  { t: '2026-12-24T20:04:39.730+00:00', s: 'qa_functional:1', n: 2, of: 4, ac: 'AC2', id: '5ff3b1cb', k: 'harness', text: 'content left out: it may hold secrets' },
  { t: '2026-12-24T20:04:40.038+00:00', s: 'qa_functional:1', n: 2, of: 4, ac: 'AC2', id: '5ff3b1cb', k: 'command_end', exit: 0, seconds: 0.3 },
  { t: '2026-12-24T20:04:40.038+00:00', s: 'qa_functional:1', n: 3, of: 4, ac: 'lint', id: '4fd197cd', k: 'command', text: 'uv run ruff check' },
  { t: '2026-12-24T20:04:40.038+00:00', s: 'qa_functional:1', n: 3, of: 4, ac: 'lint', id: '4fd197cd', k: 'out', text: 'one\n' },
  { t: '2026-12-24T20:04:40.342+00:00', s: 'qa_functional:1', n: 3, of: 4, ac: 'lint', id: '4fd197cd', k: 'out', text: 'two without an end' },
  { t: '2026-12-24T20:04:40.342+00:00', s: 'qa_functional:1', n: 3, of: 4, ac: 'lint', id: '4fd197cd', k: 'command_end', exit: 1, seconds: 0.3 },
  { t: '2026-12-24T20:04:40.342+00:00', s: 'qa_functional:1', n: 4, of: 4, ac: 'suite', id: 'b656b939', k: 'command', text: 'npx jest' },
  { t: '2026-12-24T20:04:40.342+00:00', s: 'qa_functional:1', n: 4, of: 4, ac: 'suite', id: 'b656b939', k: 'out', text: 'yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy\n' },
  { t: '2026-12-24T20:04:40.951+00:00', s: 'qa_functional:1', n: 4, of: 4, ac: 'suite', id: 'b656b939', k: 'cut', text: '76,609 bytes left out' },
  { t: '2026-12-24T20:04:40.951+00:00', s: 'qa_functional:1', n: 4, of: 4, ac: 'suite', id: 'b656b939', k: 'cut', text: '9 bytes left out: a line cut by the stop' },
  { t: '2026-12-24T20:04:40.951+00:00', s: 'qa_functional:1', n: 4, of: 4, ac: 'suite', id: 'b656b939', k: 'command_end', exit: 124, seconds: 0.6 },
];
