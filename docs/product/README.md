# Product Documentation

## Product overview

Fillin is a local-first Chrome extension for text, image, and GIF shortcuts. Type a trigger such as `/email` or `/setup`, then press **Ctrl + Space** (Control on Mac too). Text replaces the trigger in supported fields. For an image or GIF, review the preview and confirm to replace the trigger in a supported native rich-text field.

Managed editors such as Gmail and Notion require application-specific persistence, undo and delivery verification; an editable field alone is not a support guarantee. See the [Gmail feasibility report](../development/gmail-feasibility.md).

## What you can do

- **Save text:** Keep frequently used phrases, links, and replies ready to expand.
- **Save an image or GIF:** Choose **Image / GIF**, add a local PNG, JPEG, or GIF, and assign a shortcut. A caption or image description is optional.
- **Use the right fallback:** Plain-text fields cannot contain images. For managed editors such as Google Docs, Gmail, and Notion, use the copy or download actions instead of direct image insertion. Download the original to keep a GIF animated.
- **Keep a local backup:** Use a full ZIP backup to preserve original media. JSON backups are for text only.

Read the [image and GIF guide](visual-snippets.md) for setup, supported editors, and limits.

Read [daily use and recovery](daily-use-and-recovery.md) for duplication, pins, recent snippets, deletion undo, edit history and backup limits in 0.3.0.
