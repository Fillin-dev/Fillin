import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { expandSnippet } from './ExpansionCoordinator';
import { TextInputAdapter } from '../adapters/TextInputAdapter';
import { recentClient } from '../../services/recentClient';
import { statsService } from '../../services/StatsService';
import { cancelTemplateDialog } from '../templates/TemplateDialog';
import * as mediaDialog from '../media/MediaDialog';
import type { MediaSnippet } from '@fillin/shared';
import type { InputAdapter } from '../adapters/InputAdapter';

const identity = { id: 'one', updatedAt: 1 };
const invocation = { source: 'website' as const, identity };
let field: HTMLTextAreaElement;
beforeEach(() => {
  document.body.innerHTML = '<textarea>/one</textarea>';
  field = document.querySelector('textarea')!;
  field.focus();
  field.setSelectionRange(4, 4);
  vi.spyOn(recentClient, 'get').mockResolvedValue({
    version: 1,
    generation: 'opening',
    items: [],
    eventIds: [],
  });
  vi.spyOn(recentClient, 'record').mockResolvedValue(true);
  vi.spyOn(statsService, 'recordExpansion').mockResolvedValue({
    keystrokesSaved: 0,
    expansionCount: 1,
  });
});
afterEach(() => {
  cancelTemplateDialog();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('can report activity in page contexts without randomUUID', async () => {
  vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(7) });
  expect(await expandSnippet(new TextInputAdapter(field), { content: 'Hello' }, 0, 4, () => true, false, invocation)).toBe('inserted');
  expect(vi.mocked(recentClient.record).mock.calls[0][0].eventId).toMatch(/^[0-9a-f]{32}$/);
});
it('reports a confirmed insertion once using only identity, generation and a bounded event ID', async () => {
  expect(
    await expandSnippet(
      new TextInputAdapter(field),
      { content: 'Hello' },
      0,
      4,
      () => true,
      false,
      invocation,
    ),
  ).toBe('inserted');
  expect(recentClient.record).toHaveBeenCalledTimes(1);
  expect(recentClient.record).toHaveBeenCalledWith({
    ...identity,
    generation: 'opening',
    eventId: expect.any(String),
  });
  expect(statsService.recordExpansion).toHaveBeenCalledTimes(1);
});
it('does not record practice in activity or statistics', async () => {
  expect(
    await expandSnippet(
      new TextInputAdapter(field),
      { content: 'Hello' },
      0,
      4,
      () => true,
      false,
      { source: 'practice', identity },
    ),
  ).toBe('inserted');
  expect(recentClient.get).not.toHaveBeenCalled();
  expect(recentClient.record).not.toHaveBeenCalled();
  expect(statsService.recordExpansion).not.toHaveBeenCalled();
});
it('does not count copying or failed attempts and preserves a successful insertion after activity failure', async () => {
  const adapter: InputAdapter = new TextInputAdapter(field);
  const replace = vi.spyOn(adapter, 'replaceText').mockResolvedValue('copied');
  await expandSnippet(
    adapter,
    { content: 'Hello' },
    0,
    4,
    () => true,
    false,
    invocation,
  );
  replace.mockResolvedValue('failed');
  await expandSnippet(
    adapter,
    { content: 'Hello' },
    0,
    4,
    () => true,
    false,
    invocation,
  );
  expect(recentClient.record).not.toHaveBeenCalled();
  replace.mockRestore();
  vi.mocked(recentClient.record).mockRejectedValue(new Error('Quota'));
  expect(
    await expandSnippet(
      adapter,
      { content: 'Hello' },
      0,
      4,
      () => true,
      false,
      invocation,
    ),
  ).toBe('inserted');
  expect(field.value).toBe('Hello');
});
it('can still insert with unreadable activity but never overwrites that state', async () => {
  vi.mocked(recentClient.get).mockRejectedValue(new Error('Read failed'));
  expect(
    await expandSnippet(
      new TextInputAdapter(field),
      { content: 'Hello' },
      0,
      4,
      () => true,
      false,
      invocation,
    ),
  ).toBe('inserted');
  expect(recentClient.record).not.toHaveBeenCalled();
});
it('preserves typing or cursor changes made while the opening activity read is pending', async () => {
  let release!: (value: Awaited<ReturnType<typeof recentClient.get>>) => void;
  vi.mocked(recentClient.get).mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const result = expandSnippet(
    new TextInputAdapter(field),
    { content: 'Hello' },
    0,
    4,
    () => true,
    false,
    invocation,
  );
  field.value += '!';
  release({ version: 1, generation: 'opening', items: [], eventIds: [] });
  expect(await result).toBe('failed');
  expect(field.value).toBe('/one!');
  expect(recentClient.record).not.toHaveBeenCalled();
});
it('uses the generation captured before a fill-in dialog, counts its repeated fields once', async () => {
  const result = expandSnippet(
    new TextInputAdapter(field),
    { content: 'Hi {{name}} {{name}}', templateVersion: 1 },
    0,
    4,
    () => true,
    false,
    invocation,
  );
  await vi.waitFor(() =>
    expect(document.querySelector('#fillin-template-host')).not.toBeNull(),
  );
  const shadow = document.querySelector('#fillin-template-host')!.shadowRoot!;
  const input = shadow.querySelector('input')!;
  input.value = 'Sam';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  vi.mocked(recentClient.get).mockResolvedValue({
    version: 1,
    generation: 'cleared',
    items: [],
    eventIds: [],
  });
  const insert = [...shadow.querySelectorAll('button')].find(
    (button) => button.textContent === 'Insert',
  )!;
  insert.click();
  expect(await result).toBe('inserted');
  expect(field.value).toBe('Hi Sam Sam');
  expect(recentClient.record).toHaveBeenCalledTimes(1);
  expect(vi.mocked(recentClient.record).mock.calls[0][0].generation).toBe(
    'opening',
  );
});
it('records media only after confirmation and excludes its fallback results', async () => {
  const dialog = vi
    .spyOn(mediaDialog, 'showMediaDialog')
    .mockResolvedValue('copied');
  const snippet = { kind: 'media', ...identity } as MediaSnippet;
  await expandSnippet(
    new TextInputAdapter(field),
    snippet,
    0,
    4,
    () => true,
    false,
    invocation,
  );
  expect(recentClient.record).not.toHaveBeenCalled();
  dialog.mockResolvedValue('inserted');
  await expandSnippet(
    new TextInputAdapter(field),
    snippet,
    0,
    4,
    () => true,
    false,
    invocation,
  );
  expect(recentClient.record).toHaveBeenCalledTimes(1);
});
