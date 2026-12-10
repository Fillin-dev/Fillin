import { ContentEditableAdapter } from './ContentEditableAdapter';
import type { CursorInsertionResult } from './InputAdapter';

/** Only the English desktop compose body observed during live verification. */
export function gmailBody(element: Element | null): HTMLElement | null {
  if (
    location.hostname !== 'mail.google.com' ||
    !(element instanceof HTMLElement)
  )
    return null;
  const body = element.closest<HTMLElement>(
    '[contenteditable="true"][role="textbox"][aria-label="Message Body"]',
  );
  if (
    !body?.isConnected ||
    !body.isContentEditable ||
    body.closest(
      '[inert],[aria-readonly="true"],[contenteditable="false"],fieldset:disabled',
    ) ||
    /password|one-time-code/i.test(
      body.closest('[autocomplete]')?.getAttribute('autocomplete') ?? '',
    )
  )
    return null;
  return body;
}

/** Browser editing commands preserve native undo; never mutate Gmail text nodes directly. */
export class GmailAdapter extends ContentEditableAdapter {
  constructor(private body: HTMLElement) {
    super(body);
  }
  canCopyTemplate() {
    return gmailBody(this.body) === this.body;
  }
  getText() {
    const node = getSelection()?.anchorNode;
    return node?.nodeType === Node.TEXT_NODE && this.body.contains(node)
      ? (node.textContent ?? '')
      : '';
  }
  getCursorPosition() {
    const selection = getSelection();
    return selection?.anchorNode?.nodeType === Node.TEXT_NODE &&
      this.body.contains(selection.anchorNode)
      ? selection.anchorOffset
      : null;
  }
  canPlaceTemplateCursor() {
    return false;
  }
  replaceTextWithCursor(): CursorInsertionResult {
    return { result: 'failed' };
  }
  replaceText(
    start: number,
    end: number,
    content: string,
    isHtml = false,
  ): 'inserted' | 'failed' {
    const selection = getSelection(),
      node = selection?.anchorNode;
    const emptyBody =
      node === this.body && !this.body.textContent && start === 0 && end === 0;
    if (
      !this.canCopyTemplate() ||
      isHtml ||
      !selection?.isCollapsed ||
      !node ||
      (node.nodeType !== Node.TEXT_NODE && !emptyBody) ||
      !this.body.contains(node) ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > (node.textContent?.length ?? 0)
    )
      return 'failed';
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const prefix = document.createRange();
    prefix.selectNodeContents(this.body);
    prefix.setEnd(node, start);
    const suffix = document.createRange();
    suffix.selectNodeContents(this.body);
    suffix.setStart(node, end);
    const text = content.replace(/\r\n?/g, '\n');
    const expected = (prefix.toString() + text + suffix.toString()).replace(
      /[\r\n]/g,
      '',
    );
    this.body.focus({ preventScroll: true });
    if (!this.canCopyTemplate() || !node.isConnected) return 'failed';
    selection.removeAllRanges();
    selection.addRange(range);
    let input = false;
    const observed = (event: Event) => {
      if (event.isTrusted) input = true;
    };
    this.body.addEventListener('input', observed);
    let accepted = false;
    try {
      accepted = document.execCommand('insertText', false, text);
    } finally {
      this.body.removeEventListener('input', observed);
    }
    return accepted &&
      input &&
      this.canCopyTemplate() &&
      selection.isCollapsed &&
      !!selection.anchorNode &&
      this.body.contains(selection.anchorNode) &&
      (this.body.textContent ?? '').replace(/[\r\n]/g, '') === expected
      ? 'inserted'
      : 'failed';
  }
}
