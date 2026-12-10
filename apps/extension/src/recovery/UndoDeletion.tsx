import React, { useEffect, useRef, useState } from 'react';
import type { Snippet } from '@fillin/shared';
import { recoveryService } from './service';
import { openRecovery } from './openRecovery';

export function UndoDeletion({
  snippet,
  onDone,
  onRestored,
}: {
  snippet: Snippet;
  onDone: () => void;
  onRestored: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const guard = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), 10_000);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (expired && !busy && !error) onDone();
  }, [expired, busy, error, onDone]);
  return (
    <div className="recovery-undo">
      <div role="status">{snippet.trigger} moved to Recently deleted.</div>
      {error && <p role="alert">{error}</p>}
      <div>
        <button
          type="button"
          disabled={busy || expired}
          onClick={async () => {
            if (guard.current) return;
            guard.current = true;
            setBusy(true);
            setError('');
            try {
              await recoveryService.undoDeletion(snippet.id, snippet.updatedAt);
              await onRestored();
              onDone();
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : 'Could not undo. Open recovery to review.',
              );
            } finally {
              guard.current = false;
              setBusy(false);
            }
          }}
        >
          {busy ? 'Restoring…' : 'Undo deletion'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void openRecovery(undefined, 'trash').catch((error) =>
              setError(String(error)),
            )
          }
        >
          Open Recently deleted
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label="Dismiss deletion notice"
          onClick={onDone}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
