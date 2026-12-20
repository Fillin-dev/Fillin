import { describe, it, expect, beforeEach, vi } from 'vitest';
import { handleKeyDown, updateCache, updateStoredSnippetCache, isSnippetCurrent, getDeepActiveElement, getTargetElement } from './index';
import { commandPalette } from './CommandPalette';

describe('Content Script Replacer', () => {
  let input: HTMLInputElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);
    input.focus();

    updateCache([
      { trigger: '/email', content: 'test@example.com' },
      { trigger: '/sig', content: 'Thanks,\nJohn' },
      { trigger: '/empty', content: '' }
    ]);
  });

  const triggerExpansion = () => {
    const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true });
    handleKeyDown(event);
    return event;
  };

  it('disables expansion for invalid stored snippets and recovers with valid data', async () => {
    const saved = { id: 'saved', trigger: '/email', content: 'saved@example.com', createdAt: 1, updatedAt: 1 };
    for (const invalid of [null, false, {}, [saved, { content: 'broken' }]]) {
      expect(() => updateStoredSnippetCache(invalid)).not.toThrow();
      input.value = '/email';
      input.selectionStart = input.selectionEnd = 6;
      expect(triggerExpansion().defaultPrevented).toBe(false);
      expect(input.value).toBe('/email');
    }

    updateStoredSnippetCache([saved]);
    expect(triggerExpansion().defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe('saved@example.com'));
  });
  it('does not invalidate an active snippet on pin-only envelope updates', () => {
    const saved = { id: 'one', trigger: '/email', content: 'Saved', createdAt: 1, updatedAt: 1 };
    const update = vi.spyOn(commandPalette, 'updateSnippets');
    try {
      updateStoredSnippetCache({ libraryVersion: 1, revision: 1, lastMutationId: 'one', snippets: [saved], pins: {} });
      const current = update.mock.calls[0][0][0];
      updateStoredSnippetCache({ libraryVersion: 1, revision: 2, lastMutationId: 'two', snippets: [saved], pins: { one: 10 } });
      expect(update).toHaveBeenCalledTimes(1); expect(isSnippetCurrent(current)).toBe(true);
      updateStoredSnippetCache([{ ...saved, content: 'Changed', updatedAt: 2 }]);
      expect(isSnippetCurrent(current)).toBe(false);
    } finally { update.mockRestore(); }
  });

  it('intercepts Ctrl+Space and replaces trigger at the beginning', async () => {
    input.value = '/email';
    input.selectionStart = 6;
    input.selectionEnd = 6;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe('test@example.com'));
    expect(input.selectionStart).toBe(16);
  });

  it('intercepts Ctrl+Space and replaces trigger in the middle', async () => {
    input.value = 'Hello /email world';
    input.selectionStart = 12; // immediately after /email
    input.selectionEnd = 12;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe('Hello test@example.com world'));
    expect(input.selectionStart).toBe(22);
  });

  it('allows default Ctrl+Space behavior when no trigger matches', () => {
    input.value = 'Hello email world';
    input.selectionStart = 11;
    input.selectionEnd = 11;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(false);
    expect(input.value).toBe('Hello email world');
  });

  it('allows default Ctrl+Space behavior when trigger is not immediately before cursor', () => {
    input.value = '/email ';
    input.selectionStart = 7;
    input.selectionEnd = 7;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(false);
  });

  it('handles empty replacement content properly', async () => {
    input.value = '/empty';
    input.selectionStart = 6;
    input.selectionEnd = 6;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(input.selectionStart).toBe(0);
  });

  it('ignores invalid triggers', () => {
    input.value = '/unknown';
    input.selectionStart = 8;
    input.selectionEnd = 8;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(false);
    expect(input.value).toBe('/unknown');
  });

  it('handles multiple identical triggers correctly (replaces the one before cursor)', async () => {
    input.value = '/email /email';
    input.selectionStart = 13;
    input.selectionEnd = 13;

    const event = triggerExpansion();

    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(input.value).toBe('/email test@example.com'));
  });

  it('ignores other keys', () => {
    input.value = '/email';
    input.selectionStart = 6;
    input.selectionEnd = 6;

    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    handleKeyDown(event);

    expect(event.defaultPrevented).toBe(false);
    expect(input.value).toBe('/email');
  });

  describe('Shadow DOM & Web Components Support (e.g. YouTube Search Bar)', () => {
    it('pierces shadow DOM to find the active element', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      
      const shadowRoot = host.attachShadow({ mode: 'open' });
      const shadowInput = document.createElement('input');
      shadowInput.type = 'text';
      shadowRoot.appendChild(shadowInput);
      
      shadowInput.focus();
      
      expect(getDeepActiveElement()).toBe(shadowInput);
    });

    it('falls back to host element if shadow root has no activeElement', () => {
      const host = document.createElement('button');
      document.body.appendChild(host);
      host.attachShadow({ mode: 'open' });
      host.focus();

      expect(getDeepActiveElement()).toBe(host);
    });

    it('resolves target element from composedPath', () => {
      const host = document.createElement('div');
      const shadowRoot = host.attachShadow({ mode: 'open' });
      const shadowInput = document.createElement('input');
      shadowRoot.appendChild(shadowInput);

      const fakeEvent = {
        composedPath: () => [shadowInput, shadowRoot, host, document.body, document, window],
      } as unknown as KeyboardEvent;

      expect(getTargetElement(fakeEvent)).toBe(shadowInput);
    });

    it('successfully expands snippet inside a custom Web Component search bar using composedPath', async () => {
      const ytdSearchbox = document.createElement('div');
      document.body.appendChild(ytdSearchbox);
      const shadowRoot = ytdSearchbox.attachShadow({ mode: 'open' });
      const innerInput = document.createElement('input');
      innerInput.type = 'text';
      innerInput.value = '/email';
      innerInput.selectionStart = 6;
      innerInput.selectionEnd = 6;
      shadowRoot.appendChild(innerInput);

      // Simulate keyboard event with composedPath pointing to innerInput
      const event = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        ctrlKey: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'composedPath', {
        value: () => [innerInput, shadowRoot, ytdSearchbox, document.body, document, window],
      });

      handleKeyDown(event);

      expect(event.defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(innerInput.value).toBe('test@example.com'));
      expect(innerInput.selectionStart).toBe(16);
    });
  });

  describe('Command Palette Shortcut', () => {
    it('ignores scripted media keystrokes without erasing the trigger', () => {
      updateCache([{
        kind: 'media', mediaVersion: 1, id: 'media', trigger: '/media', content: '',
        assetId: 'a'.repeat(64), mime: 'image/png', byteSize: 100, width: 1, height: 1, frameCount: 1,
        originalFilename: 'example.png', caption: '', alt: '', createdAt: 1, updatedAt: 1,
      }]);
      const input = document.createElement('input'); document.body.appendChild(input);
      input.value = '/media'; input.focus(); input.setSelectionRange(6, 6);
      const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true });
      handleKeyDown(event);
      expect(input.value).toBe('/media'); expect(event.defaultPrevented).toBe(false);
    });
    it('opens command palette on Ctrl+Shift+K', () => {
      const event = new KeyboardEvent('keydown', {
        key: 'k',
        code: 'KeyK',
        ctrlKey: true,
        shiftKey: true,
        cancelable: true,
      });
      handleKeyDown(event);

      expect(event.defaultPrevented).toBe(true);
      const host = document.getElementById('fillin-command-palette-host');
      expect(host).not.toBeNull();
    });
  });
});
