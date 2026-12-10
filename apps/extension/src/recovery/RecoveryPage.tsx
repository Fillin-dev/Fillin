import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RECOVERY_LIMITS,
  type RecoveryEntry,
  type Snippet,
} from '@fillin/shared';
import { recoveryService } from './service';
import type { RecoverySnapshot } from './RecoveryService';
import { Dialog } from '../components/Dialog';
import { MediaThumbnail } from '../components/MediaThumbnail';
import { exportFullBackup } from '../backup';
import { formatMediaSize } from '../media/formatMediaSize';

const date = (time: number) => new Date(time).toLocaleString();
const reasons = {
  edited: 'Edited',
  deleted: 'Deleted',
  imported: 'Replaced by import',
  restored: 'Restored version',
};
const fieldLabels: Record<string, string> = {
  trigger: 'Shortcut',
  content: 'Expanded text',
  tags: 'Tags',
  isHtml: 'Text format',
  templateVersion: 'Template values',
  dateFormat: 'Date format',
  editAfterInsert: 'Editable fields',
  assetId: 'Original image',
  caption: 'Caption',
  alt: 'Image description',
  originalFilename: 'Filename',
};
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Could not complete recovery. Try again.';
function safeText(snippet: Snippet) {
  if (snippet.kind === 'media')
    return snippet.caption || snippet.originalFilename;
  if (!snippet.isHtml) return snippet.content;
  const template = document.createElement('template');
  template.innerHTML = snippet.content.replace(
    /<br\s*\/?>|<\/(?:div|p|li)>/gi,
    '\n',
  );
  template.content
    .querySelectorAll('script,style,noscript')
    .forEach((node) => node.remove());
  return template.content.textContent || '';
}
function Preview({ snippet, label }: { snippet?: Snippet; label: string }) {
  return (
    <section className="recovery-preview" aria-label={label}>
      <h3>{label}</h3>
      {snippet ? (
        <>
          <code>{snippet.trigger}</code>
          {snippet.kind === 'media' && (
            <>
              <MediaThumbnail snippet={snippet} />
              <p>
                {snippet.originalFilename} ·{' '}
                {snippet.mime === 'image/gif' ? 'GIF · still preview' : 'Image'}
              </p>
            </>
          )}
          <pre>{safeText(snippet)}</pre>
          <p>{snippet.tags?.map((tag) => '#' + tag).join(' ') || 'No tags'}</p>
          {snippet.kind === 'media' ? (
            <p>Description: {snippet.alt || 'None'}</p>
          ) : (
            <p>
              {snippet.isHtml ? 'HTML' : 'Plain text'}
              {snippet.templateVersion ? ' · Template' : ''}
              {snippet.editAfterInsert ? ' · Editable placeholders' : ''}
              {snippet.dateFormat ? ` · ${snippet.dateFormat} dates` : ''}
            </p>
          )}
          {snippet.isHtml && (
            <details>
              <summary>View saved HTML as text</summary>
              <pre>{snippet.content}</pre>
            </details>
          )}
        </>
      ) : (
        <p>This snippet is no longer in your library.</p>
      )}
    </section>
  );
}
type Review = { entry: RecoveryEntry; current?: Snippet };
export function RecoveryPage() {
  const params = new URLSearchParams(location.search);
  const [view, setView] = useState<'trash' | 'history' | 'storage'>(
    params.get('view') === 'history'
      ? 'history'
      : params.get('view') === 'storage'
        ? 'storage'
        : 'trash',
  );
  const [filter, setFilter] = useState(params.get('snippet') ?? '');
  const [state, setState] = useState<RecoverySnapshot>();
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review>();
  const [trigger, setTrigger] = useState(''),
    [newIdentity, setNewIdentity] = useState(false);
  const [replacement, setReplacement] = useState<File>();
  const [confirm, setConfirm] = useState<{
    title: string;
    ids: string[];
    explanation: string;
  }>();
  const guard = useRef(false),
    read = useRef(0),
    controller = useRef<AbortController>();
  const refresh = useCallback(async () => {
    const request = ++read.current;
    try {
      const next = await recoveryService.list();
      if (request === read.current) {
        setState(next);
        setLoadError('');
      }
    } catch (error) {
      if (request === read.current) setLoadError(message(error));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && 'fillin_snippets' in changes) void refresh();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === 'fillin_snippets') void refresh();
    };
    if (typeof chrome !== 'undefined')
      chrome.storage?.onChanged?.addListener(changed);
    window.addEventListener('storage', storage);
    window.addEventListener('fillin-recovery-status', refresh);
    const timer = setInterval(() => void refresh(), 30_000);
    return () => {
      read.current++;
      controller.current?.abort();
      clearInterval(timer);
      if (typeof chrome !== 'undefined')
        chrome.storage?.onChanged?.removeListener(changed);
      window.removeEventListener('storage', storage);
      window.removeEventListener('fillin-recovery-status', refresh);
    };
  }, [refresh]);
  const run = async (action: () => Promise<void>) => {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await refresh();
    } catch (error) {
      await refresh();
      setError(message(error));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  };
  const openReview = (entry: RecoveryEntry) => {
    setReview({
      entry,
      current: state?.snippets.find(
        (snippet) => snippet.id === entry.snippet.id,
      ),
    });
    setTrigger(entry.snippet.trigger);
    setNewIdentity(false);
    setReplacement(undefined);
    setError('');
  };
  const records =
    state?.entries
      .filter(
        (entry) =>
          entry.kind === (view === 'trash' ? 'trash' : 'history') &&
          (!filter || entry.snippet.id === filter),
      )
      .sort((a, b) => b.recordedAt - a.recordedAt) ?? [];
  const allTrash =
    state?.entries.filter((entry) => entry.kind === 'trash') ?? [];
  const allHistory =
    state?.entries.filter((entry) => entry.kind === 'history') ?? [];
  const choices = new Map(
    [
      ...(state?.snippets ?? []),
      ...(state?.entries.map((entry) => entry.snippet) ?? []),
    ].map((snippet) => [snippet.id, snippet.trigger]),
  );
  const latestCurrent =
    review &&
    state?.snippets.find((snippet) => snippet.id === review.entry.snippet.id);
  const stale =
    !!review &&
    review.entry.kind === 'history' &&
    latestCurrent?.updatedAt !== review.current?.updatedAt;
  const unavailable =
    !!review && !state?.entries.some((entry) => entry.id === review.entry.id);
  const conflict =
    !!review &&
    !!state?.snippets.some(
      (snippet) =>
        snippet.trigger.toLowerCase() === trigger.toLowerCase() &&
        (review.entry.kind === 'trash' ||
          snippet.id !== review.entry.snippet.id),
    );
  const purgeTrash = (entries: RecoveryEntry[]) => {
    const deleted = new Set(entries.map((entry) => entry.snippet.id));
    const active = new Set(state?.snippets.map((snippet) => snippet.id));
    const associated = allHistory.filter(
      (entry) => deleted.has(entry.snippet.id) && !active.has(entry.snippet.id),
    );
    setConfirm({
      title: entries.length === 1 ? 'Delete permanently?' : 'Empty trash?',
      ids: [...entries, ...associated].map((entry) => entry.id),
      explanation: `${entries.length} deleted snippet${entries.length === 1 ? '' : 's'} and ${associated.length} associated saved version${associated.length === 1 ? '' : 's'} will become unrecoverable on this device. Shared originals still used by your library or other recovery records stay protected.`,
    });
  };
  const clearHistory = (entries: RecoveryEntry[]) =>
    setConfirm({
      title: 'Clear edit history?',
      ids: entries.map((entry) => entry.id),
      explanation: `${entries.length} saved version${entries.length === 1 ? '' : 's'} will become unrecoverable on this device. Current snippets and Recently deleted stay unchanged.`,
    });
  const changedFields = review?.current
    ? [
        'trigger',
        'content',
        'tags',
        'isHtml',
        'templateVersion',
        'dateFormat',
        'editAfterInsert',
        'assetId',
        'caption',
        'alt',
        'originalFilename',
      ].filter(
        (key) =>
          JSON.stringify(review.current![key as keyof Snippet]) !==
          JSON.stringify(review.entry.snippet[key as keyof Snippet]),
      )
    : [];
  return (
    <main className="recovery-workspace">
      <header className="recovery-top">
        <a href="#top" className="recovery-brand">
          <img src="/icon48.png" alt="" />
          Fillin
        </a>
        <button type="button" disabled={busy} onClick={() => window.close()}>
          Close recovery
        </button>
      </header>
      <section id="top" className="recovery-intro">
        <span>YOUR LOCAL SAFETY NET</span>
        <h1>History & recovery</h1>
        <p>
          Bring back a deleted shortcut or return to an earlier saved version.
        </p>
        <p>
          Keep up to 20 versions per snippet for 30 days. The shared 2 MiB
          metadata budget can remove older history earlier. Up to 100 deleted
          snippets are retained for 30 days.
        </p>
        <p className="recovery-backup-note">
          Library backups include current snippets, pins and original files.
          They exclude history, trash and recent activity.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await exportFullBackup();
              setNotice(
                'Current library backup download requested. History and trash are excluded.',
              );
            })
          }
        >
          Export current library
        </button>
      </section>
      <nav className="recovery-tabs" aria-label="Recovery views">
        {(['trash', 'history', 'storage'] as const).map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={view === value}
            onClick={() => {
              setView(value);
              setFilter('');
            }}
          >
            {value === 'trash'
              ? 'Recently deleted'
              : value === 'history'
                ? 'Edit history'
                : 'Storage'}
          </button>
        ))}
      </nav>
      {(loadError || error) && !review && !confirm && (
        <div role="alert" className="recovery-error">
          {loadError || error}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError('');
              void refresh();
            }}
          >
            Retry loading recovery
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="recovery-notice">
          {notice}
        </p>
      )}
      {!state && !error && !loadError && <p role="status">Opening recovery…</p>}
      {state && view !== 'storage' && (
        <>
          <div className="recovery-list-tools">
            <label>
              Filter by snippet
              <select
                value={filter}
                disabled={busy}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="">All snippets</option>
                {[...choices].map(([id, trigger]) => (
                  <option key={id} value={id}>
                    {trigger}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !!loadError || !records.length}
              onClick={() =>
                view === 'trash' ? purgeTrash(records) : clearHistory(records)
              }
            >
              {view === 'trash' ? 'Empty trash' : 'Clear edit history'}
            </button>
          </div>
          {!records.length && (
            <section className="recovery-empty">
              <h2>
                {view === 'trash'
                  ? 'Nothing in Recently deleted'
                  : 'No saved versions here yet'}
              </h2>
              <p>
                {view === 'trash'
                  ? 'Deleted snippets appear here until their expiration date.'
                  : 'Versions are saved when content changes. History starts when recovery storage is enabled.'}
              </p>
            </section>
          )}
          <div className="recovery-records">
            {records.map((entry) => (
              <article
                key={entry.id}
                className="recovery-record"
                data-entry-id={entry.id}
              >
                <div>
                  <code>{entry.snippet.trigger}</code>
                  <span>{reasons[entry.reason]}</span>
                  <p>
                    {date(entry.recordedAt)} · Expires {date(entry.expiresAt)}
                  </p>
                </div>
                <Preview
                  snippet={entry.snippet}
                  label={view === 'trash' ? 'Deleted snippet' : 'Saved version'}
                />
                <div className="recovery-actions">
                  <button
                    type="button"
                    disabled={busy || !!loadError}
                    onClick={() => openReview(entry)}
                  >
                    {view === 'trash' ? 'Restore snippet' : 'Review version'}
                  </button>
                  {view === 'trash' && (
                    <button
                      type="button"
                      disabled={busy || !!loadError}
                      onClick={() => purgeTrash([entry])}
                    >
                      Delete permanently
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {state && view === 'storage' && (
        <section className="recovery-storage">
          <h2>Recovery storage</h2>
          <dl>
            <div>
              <dt>Recovery metadata</dt>
              <dd>{formatMediaSize(state.metadataBytes)} / 2 MiB</dd>
            </div>
            <div>
              <dt>Retained recovery originals</dt>
              <dd>{formatMediaSize(state.recoveryMediaBytes)} / 50 MiB</dd>
            </div>
            <div>
              <dt>Active library originals</dt>
              <dd>{formatMediaSize(state.activeMediaBytes)} / 50 MiB</dd>
            </div>
            <div>
              <dt>Recently deleted</dt>
              <dd>
                {allTrash.length} / {RECOVERY_LIMITS.trash}
              </dd>
            </div>
            <div>
              <dt>Expired records</dt>
              <dd>{state.expiredIds.length}</dd>
            </div>
          </dl>
          <p>
            Media is counted once per unique original. Permanent removal
            releases references first. Unused files are collected only after the
            24-hour grace period and any active preview or export lease.
          </p>
          <div className="recovery-actions">
            <button
              type="button"
              disabled={busy || !!loadError}
              onClick={() =>
                void run(async () => {
                  const count = await recoveryService.maintain();
                  setNotice(
                    `Storage maintenance finished. ${count} unused original file${count === 1 ? '' : 's'} removed.`,
                  );
                })
              }
            >
              Remove expired records & collect unused files
            </button>
            <button
              type="button"
              disabled={busy || !!loadError || !allHistory.length}
              onClick={() => clearHistory(allHistory)}
            >
              Clear edit history
            </button>
            <button
              type="button"
              disabled={busy || !!loadError || !allTrash.length}
              onClick={() => purgeTrash(allTrash)}
            >
              Empty trash
            </button>
          </div>
        </section>
      )}
      {review && (
        <Dialog
          titleId="restore-heading"
          onClose={() => {
            if (!busy) {
              setReview(undefined);
              setError('');
            }
          }}
        >
          <div className="recovery-dialog">
            <h2 id="restore-heading">
              {review.entry.kind === 'trash'
                ? 'Restore deleted snippet'
                : 'Restore this version'}
            </h2>
            {loadError && (
              <div role="alert" className="recovery-error">
                {loadError}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  Retry loading recovery
                </button>
              </div>
            )}
            <p>
              Review the saved content and shortcut before restoring.{' '}
              {review.entry.kind === 'history'
                ? 'The current version will be saved in history, so this restoration can be reversed.'
                : 'Your other snippets will stay unchanged.'}
            </p>
            <div className="recovery-comparison">
              <Preview snippet={review.current} label="Current" />
              <Preview
                snippet={review.entry.snippet}
                label="Version to restore"
              />
            </div>
            {!!changedFields.length && (
              <p>
                Changes:{' '}
                {changedFields.map((key) => fieldLabels[key]).join(', ')}.
              </p>
            )}
            {stale && (
              <div role="alert" className="recovery-error">
                The current snippet changed in another window. Review it again.
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setReview({ ...review, current: latestCurrent })
                  }
                >
                  Review latest current version
                </button>
              </div>
            )}
            {unavailable && (
              <p role="alert" className="recovery-error">
                This recovery record expired or was removed. Close this review
                and reload.
              </p>
            )}
            <label>
              Shortcut to restore
              <input
                autoComplete="off"
                value={trigger}
                disabled={busy}
                onChange={(event) => setTrigger(event.target.value)}
              />
            </label>
            {review.entry.kind === 'trash' &&
              review.entry.pinnedAt !== undefined && (
                <p>This snippet’s saved pin will be restored too.</p>
              )}
            {conflict && (
              <p role="alert" className="recovery-error">
                This shortcut is already in use. Choose a different shortcut.
              </p>
            )}
            {review.entry.kind === 'trash' && (
              <label className="recovery-check">
                <input
                  type="checkbox"
                  checked={newIdentity}
                  disabled={busy}
                  onChange={(event) => setNewIdentity(event.target.checked)}
                />
                Restore as a separate snippet
              </label>
            )}
            {review.entry.kind === 'trash' && latestCurrent && !newIdentity && (
              <p role="alert" className="recovery-error">
                Another snippet is using this saved record. Restore a separate
                copy with a free shortcut; earlier history stays with the old
                record.
              </p>
            )}
            {review.entry.snippet.kind === 'media' && (
              <label>
                Replacement file (only if needed)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif"
                  disabled={busy}
                  onChange={(event) => setReplacement(event.target.files?.[0])}
                />
                <small>
                  Missing or damaged originals block restoration. Choose a
                  replacement or repair the original using a verified full ZIP
                  backup.
                </small>
              </label>
            )}
            {error && (
              <p role="alert" className="recovery-error">
                {error}
              </p>
            )}
            <div className="recovery-actions">
              <button
                type="button"
                data-dialog-initial
                disabled={busy}
                onClick={() => {
                  setReview(undefined);
                  setError('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="recovery-primary"
                disabled={
                  busy ||
                  !!loadError ||
                  stale ||
                  unavailable ||
                  conflict ||
                  !/^\/[a-zA-Z0-9_-]+$/.test(trigger) ||
                  (review.entry.kind === 'history' && !review.current) ||
                  (review.entry.kind === 'trash' &&
                    !!latestCurrent &&
                    !newIdentity)
                }
                onClick={() =>
                  void run(async () => {
                    controller.current = new AbortController();
                    await recoveryService.restore(review.entry.id, {
                      trigger,
                      expectedUpdatedAt: review.current?.updatedAt,
                      newIdentity,
                      replacement,
                      signal: controller.current.signal,
                    });
                    setReview(undefined);
                    setNotice('Restored. Your library has been updated.');
                  })
                }
              >
                {busy ? 'Restoring…' : 'Confirm restoration'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Dialog
          titleId="purge-heading"
          onClose={() => {
            if (!busy) {
              setConfirm(undefined);
              setError('');
            }
          }}
        >
          <div className="recovery-dialog">
            <h2 id="purge-heading">{confirm.title}</h2>
            {loadError && (
              <div role="alert" className="recovery-error">
                {loadError}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  Retry loading recovery
                </button>
              </div>
            )}
            <p>{confirm.explanation}</p>
            <p>
              History and trash are excluded from current-library backups. This
              action cannot be undone.
            </p>
            {error && (
              <p role="alert" className="recovery-error">
                {error}
              </p>
            )}
            <div className="recovery-actions">
              <button
                type="button"
                data-dialog-initial
                disabled={busy}
                onClick={() => {
                  setConfirm(undefined);
                  setError('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="recovery-danger"
                disabled={busy || !!loadError}
                onClick={() =>
                  void run(async () => {
                    await recoveryService.remove(confirm.ids);
                    setConfirm(undefined);
                    setNotice(
                      'Reviewed recovery records permanently removed. Current snippets are unchanged.',
                    );
                  })
                }
              >
                {busy ? 'Removing…' : 'Permanently remove reviewed records'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </main>
  );
}
