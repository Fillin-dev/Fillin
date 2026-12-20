# Daily use and recovery

Fillin 0.3.0 adds local library controls and recovery. Existing libraries first show **Enable recovery storage**. Export a current-library backup before enabling it: older Fillin versions cannot edit the upgraded format. The upgrade is explicit; opening Fillin does not perform it automatically.

- Use a snippet's actions menu to **Duplicate** it. Edit the new shortcut and save; cancelling creates nothing. Visual duplicates share the saved original until one copy is replaced.
- Pin frequently used snippets, or choose **Pinned** to filter the library. **Recent** shows confirmed website insertions. Trying a snippet in practice, previewing, copying or downloading it does not add recent activity.
- After deletion, use **Undo** within ten seconds. Later, open **History & recovery** and **Recently deleted** to review and restore a saved snippet. If its shortcut is taken, choose another shortcut before restoring.
- Use a snippet's history action to review an earlier version. Restoring protects newer edits from other windows and keeps the replaced version available within the retention limits.
- History is bounded to 20 versions per snippet and 30 days. Recently deleted is bounded to 100 records and 30 days. Storage limits can require recovery cleanup; review the recovery screen before permanently removing records.

Full ZIP backups contain current snippets, pins and original images/GIFs. They **exclude local history and Recently deleted**. Back up the current library regularly; recovery storage is not a portable backup. JSON remains available for text-only libraries without pins.

Gmail's observed English compose body has a dedicated text-editing path, with local browser undo/redo checks. Live Gmail media persistence and delivery have not been established. For images and GIFs, use the explicit copy/download options and Gmail's normal paste or attachment controls. Copying a GIF produces a still image; download the original to retain animation. Do not treat a visible preview as evidence of saving or delivery.
