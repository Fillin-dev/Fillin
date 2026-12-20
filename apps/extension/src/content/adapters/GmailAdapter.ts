import { ContentEditableAdapter } from "./ContentEditableAdapter";
import type { CursorInsertionResult } from "./InputAdapter";

type ExpansionUndo = { before: string; after: string; undone: boolean };
let pendingUndo = new WeakMap<HTMLElement, ExpansionUndo>();

/** Never carry an undo candidate across a site-policy change. */
export function clearGmailUndo() {
  pendingUndo = new WeakMap();
}

// Gmail handles Cmd/Ctrl+Z itself, independently of the browser edit history.
// Only route the exact, most recent Fillin result to browser history. Ordinary
// typing, changed markup, another compose and older undo steps remain Gmail's.
if (location.hostname === "mail.google.com") {
  window.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      const redo =
        (key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey);
      if (
        !event.isTrusted ||
        event.isComposing ||
        event.altKey ||
        (!event.metaKey && !event.ctrlKey) ||
        (key !== "z" && !redo)
      )
        return;
      const body = gmailBody(
        event.target instanceof Element ? event.target : null,
      );
      if (!body) return;
      const candidate = pendingUndo.get(body);
      if (!candidate) return;
      if (candidate.undone !== redo) {
        pendingUndo.delete(body);
        return;
      }
      if (body.innerHTML !== (redo ? candidate.before : candidate.after))
        return;
      const selection = getSelection();
      if (
        !selection ||
        (!redo && !selection.isCollapsed) ||
        !selection.anchorNode ||
        !selection.focusNode ||
        !body.contains(selection.anchorNode) ||
        !body.contains(selection.focusNode)
      )
        return;
      const command = redo ? "redo" : "undo";
      if (!document.queryCommandEnabled(command)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      let accepted = false;
      try {
        accepted = document.execCommand(command);
      } catch {
        /* Keep Gmail's hotkey from running after an attempted edit. */
      }
      const expected = redo ? candidate.after : candidate.before;
      if (accepted && gmailBody(body) === body && body.innerHTML === expected) {
        candidate.undone = !candidate.undone;
        return;
      }
      // Refuse a browser history entry that doesn't belong to this expansion.
      // Reverse only the command just issued, never reconstruct the draft's DOM.
      if (body.innerHTML !== (redo ? candidate.before : candidate.after)) {
        try {
          document.execCommand(redo ? "undo" : "redo");
        } catch {
          /* No direct DOM fallback. */
        }
      }
      pendingUndo.delete(body);
      const notice = document.createElement("div");
      notice.setAttribute("role", "alert");
      notice.textContent =
        "Fillin could not verify Gmail undo. Check your draft before continuing.";
      notice.style.cssText =
        "position:fixed;right:20px;bottom:20px;z-index:2147483647;max-width:340px;padding:14px;border-radius:12px;background:#172033;color:white;font:14px/1.5 sans-serif;pointer-events:none";
      document.documentElement.append(notice);
      window.setTimeout(() => notice.remove(), 8000);
    },
    true,
  );
}

/** Only the English desktop compose body observed during live verification. */
export function gmailBody(element: Element | null): HTMLElement | null {
  if (
    location.hostname !== "mail.google.com" ||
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
      body.closest("[autocomplete]")?.getAttribute("autocomplete") ?? "",
    )
  )
    return null;
  return body;
}

/** Use browser editing commands; live Gmail hotkey routing needs separate verification. */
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
      ? (node.textContent ?? "")
      : "";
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
    return { result: "failed" };
  }
  replaceText(
    start: number,
    end: number,
    content: string,
    isHtml = false,
  ): "inserted" | "failed" {
    // Keep only one bounded, transient history candidate per live compose.
    const beforeHTML = this.body.innerHTML;
    if (beforeHTML.length + content.length > 1_000_000) return "failed";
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
      return "failed";
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const prefix = document.createRange();
    prefix.selectNodeContents(this.body);
    prefix.setEnd(node, start);
    const suffix = document.createRange();
    suffix.selectNodeContents(this.body);
    suffix.setStart(node, end);
    const text = content.replace(/\r\n?/g, "\n");
    const expected = (prefix.toString() + text + suffix.toString()).replace(
      /[\r\n]/g,
      "",
    );
    this.body.focus({ preventScroll: true });
    if (!this.canCopyTemplate() || !node.isConnected) return "failed";
    selection.removeAllRanges();
    selection.addRange(range);
    let input = false;
    const observed = (event: Event) => {
      if (event.isTrusted) input = true;
    };
    this.body.addEventListener("input", observed);
    let accepted = false;
    try {
      accepted = document.execCommand("insertText", false, text);
    } finally {
      this.body.removeEventListener("input", observed);
    }
    const inserted =
      accepted &&
      input &&
      this.canCopyTemplate() &&
      selection.isCollapsed &&
      !!selection.anchorNode &&
      this.body.contains(selection.anchorNode) &&
      (this.body.textContent ?? "").replace(/[\r\n]/g, "") === expected;
    if (inserted) {
      const body = this.body;
      const candidate: ExpansionUndo = {
        before: beforeHTML,
        after: body.innerHTML,
        undone: false,
      };
      pendingUndo.set(body, candidate);
    }
    return inserted ? "inserted" : "failed";
  }
}
