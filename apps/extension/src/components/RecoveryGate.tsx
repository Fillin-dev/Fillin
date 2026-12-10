import React, { useEffect, useState } from 'react';
import { snippetRepository } from '../storage/repository';
import { exportFullBackup } from '../backup';

/** Upgrade consent is explicit. Merely opening a library never migrates it. */
export function RecoveryGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<{ legacy: boolean; warning: string }>();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const refresh = () => {
    void snippetRepository
      .getRecoveryStatus()
      .then(setStatus)
      .catch((error) =>
        setError(error instanceof Error ? error.message : 'Could not check recovery storage.')
      );
  };
  useEffect(() => {
    refresh();
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && 'fillin_snippets' in changes) refresh();
    };
    if (typeof chrome !== 'undefined') chrome.storage?.onChanged?.addListener(changed);
    window.addEventListener('fillin-recovery-status', refresh);
    return () => {
      if (typeof chrome !== 'undefined') chrome.storage?.onChanged?.removeListener(changed);
      window.removeEventListener('fillin-recovery-status', refresh);
    };
  }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Recovery action failed.');
    } finally {
      setBusy(false);
    }
  };
  if (status?.legacy)
    return (
      <div className="p-5 space-y-4 overflow-y-auto h-full">
        <h1 className="text-lg font-semibold">Enable recovery storage</h1>
        <p className="text-sm">
          Export a full library backup before upgrading. The upgraded format prepares your library
          for edit history and recently deleted snippets. Older Fillin versions cannot edit it.
        </p>
        <p className="text-sm">
          Backups contain current snippets and original files. Local recovery history and trash are
          excluded.
        </p>
        <button
          className="popup-secondary"
          disabled={busy}
          onClick={() => void run(() => exportFullBackup())}
        >
          Export current library backup
        </button>
        <button
          className="popup-primary"
          disabled={busy}
          onClick={() => void run(() => snippetRepository.migrate())}
        >
          Enable recovery storage
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <>
      {(status?.warning || error) && (
        <div role="alert" className="app-error-banner">
          {error || status?.warning}
          <button disabled={busy} onClick={() => void run(() => snippetRepository.retryRecovery())}>
            Retry recovery maintenance
          </button>
        </div>
      )}
      {children}
    </>
  );
}
