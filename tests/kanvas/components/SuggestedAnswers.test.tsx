/** The suggested answers to the questions of a blocked story (KC-S2.1.26), in the story view behind a mocked harness. */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import postcss, { type AtRule, type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CodingView } from '../../../renderer/components/features/coding/CodingView';
import { StoryRunView } from '../../../renderer/components/features/coding/StoryRunView';
import { useUIStore } from '../../../renderer/store/uiStore';
import { installHarnessApi, STORY_DONE } from '../fixtures/harness/mockHarness';
import { question, serve, START } from '../fixtures/harness/panelRuns';

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** The story view reads the story again every 5 s. */
const POLL = 5000;

const WHICH = 'The test test_running_stage waits for the end of a paused stage. Which of the two is right?';
const DISPUTE = { label: 'Dispute the test', answer: 'Raise a test_dispute on test_running_stage in tests/test_pause.py, as AC3 lets the story rest at its next boundary.' };
const KEEP = { label: 'Keep the test', answer: 'The test is right: the stage goes on to its end.\nThen the story pauses.' };
const FIRST = { label: 'Another test first', answer: 'Make test_in_flight independent of other runs first.' };
const THREE = [DISPUTE, KEEP, FIRST];

/** Open the story view on a blocked story. `reply` is what the harness says of it, and can be changed later. */
async function open(questions: unknown, suggested?: unknown) {
  const reply: Record<string, unknown> = { ...STORY_DONE, state: 'blocked', pr_url: null, questions };
  if (suggested !== undefined) reply.suggested_answers = suggested;
  const ok = async (data: unknown) => ({ success: true, data });
  const api = installHarnessApi({ getStory: jest.fn(() => ok(JSON.parse(JSON.stringify(reply)))), answer: jest.fn(() => ok({ requeued: true })) });
  const view = (runId = 'run-1') => <StoryRunView runId={runId} storyId="KC-S9.9.1" onBack={() => undefined} />;
  const page = render(view());
  await pass(0);
  return { api, reply, toRun: (runId: string) => page.rerender(view(runId)), ...page };
}
const box = () => screen.getByTestId('question-card');
const field = (n = 1) => box().querySelector<HTMLTextAreaElement>(`#harness-answer-${n - 1}`)!;
const buttons = (n = 1) => [...field(n).closest('li')!.querySelectorAll('button')];
const type = (text: string, n = 1) => fireEvent.change(field(n), { target: { value: text } });
const taken = (n = 1) => buttons(n).map((el) => el.getAttribute('aria-pressed') === 'true');
const send = () => screen.getByText('Send answers and re-queue');
const STAYS = 'Your own text stays. Empty the field to take a suggested answer.';

const sheet = (...files: string[]) => postcss.parse(files.map((name) => readFileSync(join(process.cwd(), `renderer/styles/${name}.css`), 'utf8')).join('\n'));

describe('Suggested answers to the questions of a blocked story (KC-S2.1.26)', () => {
  let faults: ReturnType<typeof jest.spyOn>;
  beforeEach(() => {
    jest.useFakeTimers({ now: START });
    faults = jest.spyOn(console, 'error');
  });
  afterEach(() => {
    const said = faults.mock.calls.map(([first]: unknown[]) => String(first));
    jest.restoreAllMocks();
    jest.useRealTimers();
    document.documentElement.classList.remove('dark');
    expect(said).toEqual([]);
  });

  it('stand in full between the question and its field', async () => {
    const { unmount } = await open(['One?', 'Two?', 'Three?', 'Four?'], [[DISPUTE], [KEEP], [], THREE]);
    expect([1, 2, 3].map((n) => buttons(n).length)).toEqual([1, 1, 0]);
    unmount();
    await open([WHICH, 'Which port?'], [THREE, [{ label: 'Port 5173', answer: 'Port 5173.' }, { label: 'Take the port of the app, as the …', answer: 'Take the port of the app, as the tests do.' }]]);
    for (const n of [1, 2]) {
      const [label, suggested, input] = field(n).closest('li')!.children;
      expect([label.tagName, suggested.className, input]).toEqual(['LABEL', 'suggested-answers', field(n)]);
      expect(suggested).toHaveTextContent('Suggested answers. A press fills the field and sends nothing.');
    }
    // The name of a button says whose question it answers, and which one is recommended.
    expect(buttons().map((el) => el.textContent)).toEqual([
      `Suggested answer to question 1: Dispute the test Recommended ${DISPUTE.answer}`,
      `Suggested answer to question 1: Keep the test ${KEEP.answer}`,
      `Suggested answer to question 1: Another test first ${FIRST.answer}`,
    ]);
    // A label that is only the beginning of the answer does not stand there twice.
    expect(buttons(2).map((el) => el.textContent)).toEqual([
      'Suggested answer to question 2: Recommended Port 5173.', 'Suggested answer to question 2: Take the port of the app, as the tests do.',
    ]);
    cleanup();
    // The first letters of a word are not the beginning of the answer, and the longest answer stands there whole.
    const longest = `${'The test waits for the end of a paused stage. '.repeat(14).slice(0, 599)}.`;
    await open([WHICH], [[{ label: 'No', answer: 'Not before the next release.' }, { label: 'Wait', answer: longest }]]);
    expect(buttons().map((el) => el.textContent)).toEqual([
      'Suggested answer to question 1: No Recommended Not before the next release.', `Suggested answer to question 1: Wait ${longest}`,
    ]);
  });

  it('fill the field and are sent word for word', async () => {
    const { api, unmount } = await open([WHICH], [THREE]);
    expect([taken(), send().matches(':disabled')]).toEqual([[false, false, false], true]);
    fireEvent.click(buttons()[1]);
    expect([field().value, taken(), screen.getAllByText('Taken').length]).toEqual([KEEP.answer, [false, true, false], 1]);
    expect(buttons()[1]).toContainElement(screen.getByText('Taken'));
    // A screen reader hears it as pressed, and not in its name as well.
    expect(buttons()[1]).toHaveAccessibleName(`Suggested answer to question 1: Keep the test ${KEEP.answer}`);
    fireEvent.click(buttons()[0]);
    expect([field().value, taken()]).toEqual([DISPUTE.answer, [true, false, false]]);
    // It is marked only as long as the field holds it unchanged.
    type(`${DISPUTE.answer} Do it soon.`);
    expect([taken(), screen.queryByText('Taken')]).toEqual([[false, false, false], null]);
    type(DISPUTE.answer);
    expect(taken()).toEqual([true, false, false]);
    expect(api.answer).not.toHaveBeenCalled();
    fireEvent.click(send());
    expect(buttons().every((el) => el.disabled)).toBe(true);
    await pass(0);
    expect(api.answer.mock.calls).toEqual([['run-1', 'KC-S9.9.1', DISPUTE.answer]]);
    unmount();
    // Several questions go in the form of today.
    const two = await open([WHICH, 'Which port?'], [THREE, []]);
    fireEvent.click(buttons()[2]);
    expect([field(2).value, send().matches(':disabled')]).toEqual(['', true]);
    type(' 5173 ', 2);
    fireEvent.click(send());
    await pass(0);
    expect(two.api.answer.mock.calls).toEqual([['run-1', 'KC-S9.9.1', `Q1: ${WHICH}\nA: ${FIRST.answer}\n\nQ2: Which port?\nA: 5173`]]);
  });

  it('never take the place of a text of the user', async () => {
    const { api, reply } = await open([WHICH, 'Which port?'], [THREE, [FIRST]]);
    const lines = () => within(box()).getAllByRole('status').map((el) => el.textContent);
    // A text of his own, and a suggested answer that he has changed.
    for (const own of ['Ask me tomorrow', `${DISPUTE.answer} Do it soon.`]) {
      type('');
      fireEvent.click(buttons()[0]);
      type(own);
      expect(lines()).toEqual(['', '']);
      fireEvent.click(buttons()[1]);
      fireEvent.click(buttons()[1]);
      expect([field().value, taken(), lines()]).toEqual([own, [false, false, false], [STAYS, '']]);
      type(`${own}!`);
      expect([field().value, lines()]).toEqual([`${own}!`, ['', '']]);
    }
    // The other question goes its own way, and an empty field takes an answer again.
    fireEvent.click(buttons(2)[0]);
    expect(field(2).value).toBe(FIRST.answer);
    type(' \n');
    fireEvent.click(buttons()[1]);
    expect([field().value, field(2).value, lines()]).toEqual([KEEP.answer, FIRST.answer, ['', '']]);
    // A taken answer is no text of his own either when the harness gives other ones in its place.
    reply.suggested_answers = [[DISPUTE], [KEEP]];
    await pass(POLL);
    expect([field().value, taken(), field(2).value, taken(2)]).toEqual([KEEP.answer, [false], FIRST.answer, [false]]);
    fireEvent.click(buttons()[0]);
    fireEvent.click(buttons(2)[0]);
    expect([field().value, field(2).value, lines()]).toEqual([DISPUTE.answer, KEEP.answer, ['', '']]);
    expect(api.answer).not.toHaveBeenCalled();
  });

  it('come later without a change to the field, and go with their question', async () => {
    const { reply, toRun } = await open([WHICH], [[]]);
    const input = field();
    input.focus();
    type('Ask me');
    input.setSelectionRange(2, 4);
    expect(buttons()).toEqual([]);
    reply.suggested_answers = [THREE];
    await pass(POLL);
    expect(buttons()).toHaveLength(3);
    expect(field()).toBe(input);
    expect(input).toHaveFocus();
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Ask me', 2, 4]);
    // Another question, and later one more: nothing of the first stays, and all can be answered.
    Object.assign(reply, { questions: ['Which port?'], suggested_answers: [[]] });
    await pass(POLL);
    expect([field().value, buttons()]).toEqual(['', []]);
    type('5173');
    Object.assign(reply, { questions: ['Which port?', WHICH], suggested_answers: [[FIRST], THREE] });
    await pass(POLL);
    expect([field().value, field(2).value, buttons().length, buttons(2).length]).toEqual(['', '', 1, 3]);
    expect(send()).toBeDisabled();
    type('5173');
    type('The test', 2);
    reply.questions = ['Which port?', 'Which host?'];
    await pass(POLL);
    expect([field().value, field(2).value]).toEqual(['', '']);
    // The same question in another run is another one too.
    type('5173');
    await act(async () => toRun('run-2'));
    expect(field().value).toBe('');
  });

  it('leave the box as it was when they are missing, broken or not to be shown', async () => {
    const drawn = async (questions: unknown, suggested?: unknown) => {
      const { unmount } = await open(questions, suggested);
      const html = screen.queryByTestId('question-card')?.innerHTML;
      unmount();
      return html;
    };
    const two = [WHICH, 'Which port?'];
    const today = await drawn(two);
    expect(today).toContain('</label><textarea id="harness-answer-0" class="input mt-1 h-16"></textarea></li>');
    // A right reply is drawn, so what follows says something.
    expect(await drawn(two, [THREE, []])).not.toBe(today);
    const lists = [null, 'text', 7, {}, [], [THREE], [THREE, [], []], { 0: THREE, 1: [], length: 2 }];
    const entries = [null, 'text', 7, { 0: DISPUTE, length: 1 }, [null], ['text'], [7], [[]], [{}], [{ label: 'No answer' }], [{ label: 'Empty', answer: ' \n' }], [{ label: 'A', answer: { text: 'B' } }]];
    for (const suggested of [...lists, ...entries.map((entry) => [entry, entry])]) expect([suggested, await drawn(two, suggested)]).toEqual([suggested, today]);
    // What can be read of a list stays, at most three, and the second one is never called the recommended one.
    await open([WHICH], [[{ label: 'No answer' }, { label: { a: 1 }, answer: 'Yes.' }, { answer: 'No.' }, FIRST]]);
    expect(buttons().map((el) => el.textContent)).toEqual(['Suggested answer to question 1: Yes.', 'Suggested answer to question 1: No.']);
    cleanup();
    // A question that is no text is left out, and with it all suggested answers, as nobody knows whose they are.
    const { reply, unmount: close } = await open([WHICH, null, { a: 1 }], [THREE, THREE, THREE]);
    expect([box().querySelectorAll('li').length, buttons()]).toEqual([1, []]);
    for (const questions of ['text', 7, {}, null, [null]]) {
      reply.questions = questions;
      await pass(POLL);
      expect(screen.queryByTestId('question-card')).toBeNull();
      expect(screen.getByTestId('story-run-view')).toBeInTheDocument();
    }
    Object.assign(reply, { questions: [WHICH], suggested_answers: [THREE] });
    await pass(POLL);
    expect(buttons()).toHaveLength(3);
    close();
    // No secret, local path, address or mail: such an answer is not offered at all, as the words in their place would be sent.
    const key = `ghp_${'a1B2'.repeat(9)}`;
    const bad = [`Use the token ${key}.`, 'Read /Users/someone/notes/plan.md first.', 'Ask http://10.1.2.3:5050/v1 for it.', 'Write to someone@example.org.', `${'long '.repeat(1700)}end`];
    for (const answer of bad) {
      const { unmount } = await open([WHICH], [[{ label: `Do it: ${answer}`, answer }, { label: `Not so: ${answer}`, answer: 'Leave it out.' }]]);
      expect(buttons()).toHaveLength(1);
      expect(buttons()[0]).toHaveTextContent(/Leave it out\.$/);
      expect(document.body.innerHTML).not.toMatch(/ghp_|someone|10\.1\.2|(long ){70}/);
      unmount();
    }
  });

  it('can be read and used in both themes, in a narrow window and with the keyboard', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await open([WHICH], [THREE]);
    await user.click(screen.getByText('Blocked: the story needs answers'));
    act(() => buttons()[0].focus());
    await user.keyboard('{Enter}');
    expect(buttons()[0]).toHaveFocus();
    await user.tab();
    await user.keyboard(' ');
    expect(field().value).toBe(KEEP.answer);
    await user.tab();
    await user.tab();
    expect(field()).toHaveFocus();
    await user.keyboard('!');
    fireEvent.click(buttons()[1]);
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark);
      const drawn = [box().querySelector('.suggested-answers')!, ...box().querySelectorAll('.suggested-answers *')];
      const texts = drawn.filter((el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()));
      expect(texts.length).toBeGreaterThan(9);
      expect(texts.filter((el) => !(contrast(el) >= 4.5)).map((el) => [dark, el.textContent])).toEqual([]);
    }
    // Nothing cuts a text, long words break, and the frame of a taken one leaves the ring of the focus as it is.
    const rules: Record<string, Record<string, string>> = {};
    sheet('panels').walkRules((rule) => {
      if (rule.selector.includes('suggested-answers')) rule.walkDecls(({ prop, value }) => { (rules[rule.selector] ??= {})[prop] = value; });
    });
    expect(rules['.suggested-answers button']['overflow-wrap']).toBe('anywhere');
    expect(rules['.suggested-answers button > :last-child']).toEqual({ display: 'block', 'white-space': 'pre-line' });
    expect(rules[".suggested-answers button[aria-pressed='true']"]).toEqual({ 'border-color': 'var(--c-black)' });
    const cuts = Object.entries(rules).filter(([name]) => !name.endsWith('textarea')).flatMap(([, rule]) => Object.keys(rule));
    expect(cuts.filter((prop) => /height$|overflow$|text-overflow|clamp|outline|shadow/.test(prop) && prop !== 'line-height')).toEqual([]);
    expect(rules['.suggested-answers + textarea']).toMatchObject({ 'field-sizing': 'content', height: 'auto' });
  });

  it('are on the page of the story and not in the short box of the Overview', async () => {
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1070);
    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
    useUIStore.setState({ ...useUIStore.getInitialState(), mainView: 'coding' });
    const blocked = question('KC-S9.1.1', 5, [WHICH]);
    const server = serve([blocked]);
    render(<CodingView />);
    await pass(1000);
    const short = () => screen.getByTestId('needs-you').innerHTML.replace(/[\d.]+ min/, '');
    const before = short();
    expect(before).toContain(WHICH);
    server.calls.length = 0;
    Object.assign(blocked.reply.stories[0], { suggested_answers: [THREE] });
    blocked.entry.last_event_at = new Date(START).toISOString();
    await pass(20_000);
    expect(server.calls).toContain('reply');
    expect(short()).toBe(before);
    expect(document.body).not.toHaveTextContent('Raise a test_dispute');
    fireEvent.click(screen.getByRole('button', { name: 'Read and answer' }));
    await pass(100);
    expect(buttons()).toHaveLength(3);
  });
});

interface Declared { selector: string; prop: string; value: string; weight: number }
let declared: Declared[] | undefined;
/** The colours of the four style sheets, the one that wins first. */
function colourRules(): Declared[] {
  const found: Declared[] = [];
  sheet('globals', 'overview', 'terminal', 'panels').walkDecls(/^(--|color$|background)/, ({ parent, prop, value }) => {
    if (parent?.type !== 'rule' || (parent.parent as AtRule).name === 'keyframes') return;
    for (const selector of (parent as Rule).selectors.filter((s) => !s.includes(':') || s === ':root')) {
      found.push({ selector, prop, value, weight: 100 * (selector.match(/[.:#[]/g) ?? []).length + selector.split(/[ >]+/).length });
    }
  });
  return found.reverse().sort((a, b) => b.weight - a.weight);
}
/** What the style sheets say of an element, its tones filled in. What they do not say comes from its parent. */
function look(el: Element, prop: string, own = false): string {
  declared ??= colourRules();
  const mine = declared.find((d) => d.prop === prop && el.matches(d.selector));
  if (!mine) return own || !el.parentElement ? '' : look(el.parentElement, prop);
  return mine.value.replace(/var\((--[\w-]+)(?:, ([^()]+\([^()]*\)))?\)/g, (_, name, other = '') => look(el, name) || other);
}
type Colour = number[];
const colours = (value: string): Colour[] => (value.match(/#[\da-f]{6}|rgba?\([^)]*\)/gi) ?? []).map((c) =>
  (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g)!.map(Number)));
const over = (under: Colour, [r, g, b, a = 1]: Colour): Colour => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)).concat(1);
const light = (c: Colour) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How a text stands out from all backgrounds that it stands in. */
function contrast(el: Element): number {
  const around: string[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) around.unshift(look(at, 'background', true));
  const ground = around.flatMap((value) => colours(value).reverse()).reduce(over, [255, 255, 255, 1]);
  const [a, b] = [light(over(ground, colours(look(el, 'color'))[0])), light(ground)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
