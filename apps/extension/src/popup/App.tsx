import React, { useState } from 'react';
import { Snippet, TemplateOptions } from '@fillin/shared';
import { useSnippets } from '../hooks/useSnippets';
import { useStats } from '../hooks/useStats';
import { useBlacklist } from '../hooks/useBlacklist';
import { snippetService } from '../services';
import { SnippetList } from '../components/SnippetList';
import { SnippetForm } from '../components/SnippetForm';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { BlacklistModal } from '../components/BlacklistModal';
import { FirstUseGuide } from '../components/FirstUseGuide';
import { SuggestionToggle } from '../components/SuggestionToggle';
import { Plus, Zap } from 'lucide-react';
import { openMediaEditor } from '../media/openMediaEditor';
import { RecoveryGate } from '../components/RecoveryGate';
import { useLibraryActivity } from '../hooks/useLibraryActivity';
import { duplicateTrigger } from '../services/libraryViews';
import { openRecovery } from '../recovery/openRecovery';
import { UndoDeletion } from '../recovery/UndoDeletion';

export function App() {
  const {
    snippets,
    loading,
    error,
    loadError,
    reload,
    refresh,
    createSnippet,
    updateSnippet,
    deleteSnippet,
    loadStarterPack,
    importSnippets,
  } = useSnippets(snippetService);
  const activity = useLibraryActivity(snippetService);

  const { stats, formattedTimeSaved } = useStats();
  const {
    blacklistedDomains,
    currentDomain,
    isCurrentDomainBlacklisted,
    toggleCurrentDomain,
    addDomain,
    removeDomain,
    error: blacklistError,
  } = useBlacklist();

  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingSnippet, setEditingSnippet] = useState<Snippet | undefined>(undefined);
  const [duplicateSource, setDuplicateSource] = useState<Snippet>();
  const [duplicateDraft, setDuplicateDraft] = useState<Snippet>();
  const [allowCaptured, setAllowCaptured] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingDeleteVersion, setPendingDeleteVersion] = useState<number>();
  const [isBlacklistModalOpen, setIsBlacklistModalOpen] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [undo, setUndo] = useState<Snippet>();
  const showRecovery = (id?: string) => { void openRecovery(id).catch(error => setMediaError(error instanceof Error ? error.message : 'Could not open recovery.')); };

  const openImage = async (id?: string) => {
    setMediaError('');
    try {
      await openMediaEditor(id);
    } catch (error) {
      setMediaError(
        error instanceof Error ? error.message : 'Could not open the image editor. Try again.'
      );
    }
  };

  const pendingDeleteSnippet = snippets.find((s) => s.id === pendingDeleteId);

  const handleNew = () => {
    setDuplicateSource(undefined);
    setEditingSnippet(undefined);
    setView('form');
  };

  const handleEdit = (snippet: Snippet) => {
    setDuplicateSource(undefined);
    if (snippet.kind === 'media') {
      void openImage(snippet.id);
      return;
    }
    setEditingSnippet(snippet);
    setView('form');
  };

  const handleDuplicate = (source: Snippet) => {
    if (source.kind === 'media') {
      void openMediaEditor(source.id, true).catch(error => setMediaError(error instanceof Error ? error.message : 'Could not open duplicate draft.'));
      return;
    }
    setDuplicateSource(source);
    setDuplicateDraft({ ...source, id: crypto.randomUUID(), trigger: duplicateTrigger(source.trigger, snippets) });
    setEditingSnippet(undefined);
    setAllowCaptured(false);
    setView('form');
  };

  const handleDelete = (id: string) => { setPendingDeleteVersion(snippets.find(snippet => snippet.id === id)?.updatedAt); setPendingDeleteId(id); };

  const handleSave = async (
    trigger: string,
    content: string,
    isHtml: boolean,
    tags?: string[],
    template?: TemplateOptions
  ) => {
    if (duplicateSource) {
      try {
        await snippetService.duplicateSnippet(duplicateSource, { trigger, content, isHtml, tags, ...template }, allowCaptured);
        await refresh();
      } catch (error) { await refresh(); throw error; }
    } else if (editingSnippet) {
      await updateSnippet(editingSnippet.id, trigger, content, isHtml, tags, template, editingSnippet.updatedAt);
    } else {
      await createSnippet(trigger, content, isHtml, tags, template);
    }
  };

  const handleConfirmDelete = async () => {
    if (pendingDeleteId) {
      const deleted = pendingDeleteSnippet;
      await deleteSnippet(pendingDeleteId, pendingDeleteVersion);
      if (deleted) setUndo(deleted);
      setPendingDeleteId(null);
    }
  };

  /* ── Loading ── */
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full bg-white">
        <div className="flex flex-col items-center space-y-4 animate-fade-in">
          <img
            src="/icon128.png"
            alt="Fillin Logo"
            className="w-10 h-10 rounded-2xl shadow-[0_4px_16px_-4px_rgba(0,0,0,0.3)]"
          />
          <div className="flex space-x-1.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-gray-300 dot-pulse"
                style={{ animationDelay: `${i * 0.18}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 p-6 bg-white text-center">
        <div role="alert" className="space-y-2">
          <h1 className="font-semibold text-gray-900">Unable to load snippets</h1>
          <p className="text-sm text-gray-600">{loadError}</p>
        </div>
        <button
          onClick={() => void reload()}
          className="px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-semibold focus:outline-none focus:ring-4 focus:ring-gray-200"
        >
          Try again
        </button>
      </div>
    );
  }

  /* ── Main ── */
  return (
    <RecoveryGate><FirstUseGuide snippets={snippets} onClose={reload}>
      <main className="popup-shell">
        {view === 'list' ? (
          <>
            <div className="library-main">
              <SnippetList
                snippets={snippets}
                pins={activity.pins}
                recent={activity.recent}
                activityLoading={activity.loading}
                pinError={activity.pinError}
                recentError={activity.recentError}
                onRetryActivity={activity.reload}
                onPin={activity.setPinned}
                onClearRecent={activity.clearRecent}
                onDuplicate={handleDuplicate}
                onHistory={showRecovery}
                onEdit={handleEdit}
                onDelete={handleDelete}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onLoadStarterPack={loadStarterPack}
                onImport={importSnippets}
                onChanged={reload}
                onOpenBlacklistModal={() => setIsBlacklistModalOpen(true)}
                currentDomain={currentDomain}
                isCurrentDomainBlacklisted={isCurrentDomainBlacklisted}
                onToggleCurrentDomain={toggleCurrentDomain}
              />
            </div>

            {/* Footer Area: Stats + CTA */}
            {undo && <UndoDeletion key={undo.id + ':' + undo.updatedAt} snippet={undo} onDone={() => setUndo(undefined)} onRestored={refresh} />}
            <footer className="library-footer">
              <SuggestionToggle />
              {/* Gamification metric */}
              <div className="library-stats">
                <span>
                  <Zap size={13} aria-hidden="true" />
                  <strong>{stats.keystrokesSaved.toLocaleString()}</strong> keystrokes saved
                </span>
                <span>{formattedTimeSaved} saved</span>
              </div>

              <div className="library-create-actions">
                <button onClick={handleNew} className="popup-primary">
                  <Plus className="w-4 h-4" />
                  <span>Create Snippet</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openImage()}
                  className="popup-secondary media-create-button"
                  aria-label="Create image or GIF"
                >
                  Image or GIF
                </button>
              </div>
              <p className="expansion-hint">
                Type a shortcut, then press <kbd>Ctrl + Space</kbd>
              </p>
            </footer>

            {/* Error toast */}
            {(error || mediaError || (!isBlacklistModalOpen && blacklistError)) && (
              <div role="alert" className="app-error-banner">
                {error || mediaError || blacklistError}
              </div>
            )}

            {/* Confirm delete dialog */}
            {pendingDeleteId && pendingDeleteSnippet && (
              <ConfirmDialog
                trigger={pendingDeleteSnippet.trigger}
                media={pendingDeleteSnippet.kind === 'media'}
                onConfirm={handleConfirmDelete}
                onCancel={() => setPendingDeleteId(null)}
              />
            )}

            {/* Blacklist / Site pause management modal */}
            {isBlacklistModalOpen && (
              <BlacklistModal
                error={blacklistError}
                currentDomain={currentDomain}
                isCurrentDomainBlacklisted={isCurrentDomainBlacklisted}
                blacklistedDomains={blacklistedDomains}
                onToggleCurrentDomain={toggleCurrentDomain}
                onAddDomain={addDomain}
                onRemoveDomain={removeDomain}
                onClose={() => setIsBlacklistModalOpen(false)}
              />
            )}
          </>
        ) : (
          <SnippetForm
            key={duplicateSource ? duplicateDraft?.id : editingSnippet?.id ?? 'new'}
            snippet={duplicateSource ? duplicateDraft : editingSnippet}
            duplicate={!!duplicateSource}
            sourceChanged={!!duplicateSource && snippets.find(snippet => snippet.id === duplicateSource.id)?.updatedAt !== duplicateSource.updatedAt}
            allowCaptured={allowCaptured}
            onAllowCaptured={setAllowCaptured}
            onReloadSource={duplicateSource && snippets.some(snippet => snippet.id === duplicateSource.id) ? () => handleDuplicate(snippets.find(snippet => snippet.id === duplicateSource.id)!) : undefined}
            existingSnippets={snippets}
            onOpenRecovery={() => showRecovery(editingSnippet?.id)}
            onSave={handleSave}
            onCancel={() => setView('list')}
            error={error}
          />
        )}
      </main>
    </FirstUseGuide></RecoveryGate>
  );
}
