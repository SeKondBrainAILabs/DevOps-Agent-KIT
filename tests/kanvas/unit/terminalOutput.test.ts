/**
 * KC-S2.1.17: what the commands of a story print, as lines of the terminal. The items are those that the route of
 * KIT Harness gives.
 */

import { describe, expect, it } from '@jest/globals';
import {
  checksOf, inOrder, NO_OUTPUT, outputIn, plainLines, withItems, type JournalVisit, type OutputCommand, type StoryOutput, type TerminalLine,
} from '../../../shared/harness-output';
import type { LogLine } from '../../../shared/harness-log';
import { command, RECORDED } from '../fixtures/harness/outputRoute';

const said = (lines: readonly TerminalLine[]) => lines.map(({ tone, lead, text }) => [tone, lead, text]);
const visit = (from: number): JournalVisit => ({ name: '', mark: 'tick', from, to: null, lines: [] });
const texts = (output: { lines: readonly TerminalLine[] }) => output.lines.map(({ text }) => text);

describe('the output in the terminal', () => {
  it('makes a line of each line that the harness kept', () => {
    const output = withItems(NO_OUTPUT, RECORDED);
    expect(said(output.lines)).toEqual([
      ['move', '$', "printf 'a\nb'"], ['out', '', 'a'], ['out', '', 'b'], ['ok', '', 'exit code 0 after 0 s'],
      ['move', '$', 'npm ci'], ['out', '', 'added 1 package'], ['out', '', 'next'], ['ok', '', 'exit code 0 after 0 s'],
      ['move', 'attempt 2, AC1 $', 'npx jest tests/a.test.ts'], ['out', 'attempt 2 |', 'a'], ['warn', 'attempt 2 |', 'ended without an exit code after 0 s'],
      ['move', 'AC1 $', 'npx jest tests/a.test.ts'], ['out', '', 'PASS tests/a.test.ts'], ['out', '', '  <b>✓</b> adds (3 ms)'], ['out', '', ''],
      ['out', '', '100% done'], ['ok', '', 'exit code 0 after 0 s'],
      ['move', 'AC2 $', 'git show HEAD:.env'], ['own', 'harness:', 'content left out: it may hold secrets'], ['ok', '', 'exit code 0 after 0 s'],
      ['move', 'lint $', 'uv run ruff check'], ['out', '', 'one'], ['out', '', 'two without an end'], ['bad', '', 'exit code 1 after 0 s'],
      ['move', 'suite $', 'npx jest'], ['out', '', 'y'.repeat(70)],
      ['own', 'harness:', '76,609 bytes left out'], ['own', 'harness:', '9 bytes left out: a line cut by the stop'], ['bad', '', 'exit code 124 after 0 s'],
    ]);
    expect([output.lines[1].at, output.lines[15].at]).toEqual(['2026-12-24T20:04:38.215Z', '2026-12-24T20:04:39.429Z'].map(Date.parse));
    // A kind of a newer harness shows its text, and one without a text nothing. A command that is no check may fail.
    const at = Date.parse('2026-12-24T20:04:38.000Z');
    const newer = withItems(NO_OUTPUT, [{ k: 'diff', t: '2026-12-24T20:04:38.000+00:00', id: 'x', text: '+ a\n- b\n' }, { k: 'usage' }, ...command(at, { n: undefined }, 'grep', [], 1, 90)]);
    expect(said(newer.lines)).toEqual([['out', '', '+ a'], ['out', '', '- b'], ['move', '$', 'grep'], ['warn', '', 'exit code 1 after 1.5 min']]);
    expect(newer.lines[0].at).toBe(at);
    expect(withItems(newer, [{ k: 'out', text: 'without a time' }]).lines[4].at).toBe(at + 90_000);
  });

  it('leaves plain text of what is meant for a terminal', () => {
    expect(plainLines('\x1b[1;31mred\x1b[0m \x1b[38:2::1:2:3mx\x1b[K\n\x1b]0;title\x07a\x1b]8;;https://example.com/a?b=c\x1b\\link\x1b]8;;\x1b\\\n')).toEqual(['red x', 'alink']);
    expect(plainLines('\x1b(B\x1b7\x1b[?25l\x9b31mc\x1bM\x1bPq#0\x1b\\d\x1b[31')).toEqual(['cd']);
    // One that was cut goes on to the end of its line, or to the next one. The harness cuts a line in the middle.
    expect(plainLines('a\x1b]0;my title\nsee \x1b]8;;https://example.com/very/lo [the rest of this line is left out]\nend')).toEqual(['a', 'see ', 'end']);
    expect(plainLines('\x1bP1$r0m\x1b[31mred\x1b]0;title\x1b[0m again')).toEqual(['red again']);
    expect(plainLines('\u061ca\u200eb\u200fc')).toEqual(['abc']);
    expect(plainLines('a\x08\x07\x00b\x7f\x85 \u202egnp.exe\u202c \u2066x\u2069\tc\x0c')).toEqual(['ab gnp.exe x\tc']);
    expect(plainLines('one\r\ntwo\r\n\r\n')).toEqual(['one', 'two', '']);
    const progress = Array.from({ length: 5000 }, (_, i) => `\r\x1b[2K${i} of 5000`).join('');
    expect(plainLines(`start${progress}\r\nend`)).toEqual(['4999 of 5000', 'end']);
    expect(plainLines('<img src=x onerror=alert(1)> [a](javascript:b) &amp;')).toEqual(['<img src=x onerror=alert(1)> [a](javascript:b) &amp;']);
    expect(plainLines('')).toEqual(['']);
    const long = 'é'.repeat(60_000);
    expect(plainLines(`${long}\n`)).toEqual([long]);
    const began = performance.now();
    for (const part of ['\x1b[', '\x1b]8;;', '\x1b[1;', '\x9b0', '\r', '\x1b ']) plainLines(part.repeat(20_000));
    expect(performance.now() - began).toBeLessThan(1000);
  });

  it('gives the same lines however the items are cut into answers', () => {
    const whole = withItems(NO_OUTPUT, RECORDED);
    const plain = ({ lines, commands }: StoryOutput) => [lines.map(({ place, key, ...line }) => line), [...commands]];
    for (let cut = 0; cut <= RECORDED.length; cut += 1) {
      const [one, two] = [RECORDED.slice(0, cut), RECORDED.slice(cut)];
      const after = withItems(withItems(NO_OUTPUT, one), two);
      expect(after).toEqual(whole);
      const late = withItems(NO_OUTPUT, two);
      const before = withItems(late, one, true);
      expect(plain(before)).toEqual(plain(whole));
      // What was read first keeps its keys and places, and the next line goes on behind it.
      expect(before.lines.slice(before.lines.length - late.lines.length)).toEqual(late.lines);
      expect(before.next).toBe(late.next);
      expect(before.lines.map(({ place }) => place)).toEqual(before.lines.map((_, i) => late.next - before.lines.length + i));
      expect(new Set(before.lines.map(({ key }) => key)).size).toBe(whole.lines.length);
    }
  });

  it('puts all lines of a command in the visit in which it began', () => {
    const attempt = (n: number) => ({ s: 'coding:1', coder_attempt: n, n: 1, of: 2, ac: 'AC1' });
    const output = withItems(NO_OUTPUT, [
      ...command(900, { s: 'preparing:0', id: 'a' }, 'npm ci', ['installed\n'], 0),
      ...command(2000, { ...attempt(1), id: 'b' }, 'one', ['late\n'], null, 5),
      ...command(3000, { s: 'qa_functional:1', id: 'c' }, 'two', ['now\n']),
    ]);
    const visits = [visit(1000), visit(1950), visit(3000)];
    expect(texts(outputIn(output, visits, 0))).toEqual(['npm ci', 'installed', 'exit code 0 after 1 s']);
    expect(texts(outputIn(output, visits, 1))).toEqual(['one', 'late', 'ended without an exit code after 5 s']);
    expect(texts(outputIn(output, visits, 2))).toEqual(['two', 'now']);
    expect(outputIn(output, visits, 1).commands).toEqual([{ at: 2000, text: 'one', n: 1, of: 2, ac: 'AC1', attempt: 1, end: { exit: null, seconds: 5 } }]);
    expect(texts(outputIn(output, [], -1))).toEqual([]);
  });

  it('puts the journal and the output in one order by time', () => {
    const line = (at: number): LogLine => ({ event_id: `e${at}`, run_id: 'r', story_id: 's', who: 's', at, text: `journal ${at}`, tone: 'bad', detail: `of ${at}` });
    const output = withItems(NO_OUTPUT, [...command(20, {}, 'a', ['b\n', 'c\n']), ...command(40, {}, 'd')]);
    const all = inOrder([line(10), line(21), line(40), line(50)], output.lines);
    expect(all.map(({ text }) => text)).toEqual(['journal 10', 'a', 'b', 'journal 21', 'c', 'd', 'journal 40', 'journal 50']);
    expect(all[0]).toEqual({ key: 'e10', at: 10, tone: 'bad', text: 'journal 10', detail: 'of 10' });
    expect(inOrder([], output.lines)).toEqual(output.lines);
    expect(inOrder([line(10)], []).map(({ key }) => key)).toEqual(['e10']);
  });

  it('knows the checks of QA and those of each attempt', () => {
    const check = (n: number, text: string, exit?: number | null, rest: Partial<OutputCommand> = {}): OutputCommand =>
      ({ at: 0, n, of: 4, ac: `AC${n}`, text, ...rest, ...(exit === undefined ? {} : { end: { exit, seconds: 1 } }) });
    const [first, slow, again, probe, last] = [check(1, 'a', 0), check(2, 'b', 124), check(2, 'b', 0), check(2, 'part of b', 0), check(3, 'c')];
    expect(checksOf([{ at: 0, text: 'npm ci' }, first, slow, probe, again, last])).toEqual([[first, again, last]]);
    expect(checksOf([first, check(2, 'b'), again])).toEqual([[first, again]]); // the harness was stopped during the first run
    const red = check(1, 'a', 1);
    expect(checksOf([red, check(1, 'grep a', 0), check(1, 'a', 0)])).toEqual([[red]]); // a second look excuses nothing here
    expect(checksOf([first, slow, last, red])).toEqual([[red]]); // QA began again
    const [one, two] = [check(1, 'a', 1, { attempt: 1 }), check(1, 'a', 0, { attempt: 2 })];
    expect(checksOf([one, two, { ...slow, attempt: 1 }])).toEqual([[one, { ...slow, attempt: 1 }], [two]]);
    expect(checksOf([{ at: 0, text: 'npm ci' }])).toEqual([]);
  });
});
