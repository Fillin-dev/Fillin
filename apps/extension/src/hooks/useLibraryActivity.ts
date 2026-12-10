import { useCallback, useEffect, useRef, useState } from 'react';
import type { SnippetService } from '../services/SnippetService';
import {
  recentService,
  RECENT_KEY,
  type RecentItem,
} from '../services/RecentService';

export function useLibraryActivity(service: SnippetService) {
  const [pins, setPins] = useState<Record<string, number>>({});
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const [pinError, setPinError] = useState(''),
    [recentError, setRecentError] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    const results = await Promise.allSettled([
      service.getPins(),
      recentService.get(),
    ]);
    if (request.current !== version) return;
    const [pinResult, recentResult] = results;
    if (pinResult.status === 'fulfilled') {
      setPins(pinResult.value);
      setPinError('');
    } else setPinError('Could not read pins. Retry before changing pins.');
    if (recentResult.status === 'fulfilled') {
      setRecent(recentResult.value.items);
      setRecentError('');
    } else
      setRecentError(
        'Could not read recent activity. Your library is still available.',
      );
    setLoading(false);
  }, [service]);
  useEffect(() => {
    void reload();
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (
        area === 'local' &&
        ('fillin_snippets' in changes || RECENT_KEY in changes)
      )
        void reload();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === RECENT_KEY || event.key === 'fillin_snippets')
        void reload();
    };
    if (typeof chrome !== 'undefined')
      chrome.storage?.onChanged?.addListener(changed);
    window.addEventListener('storage', storage);
    window.addEventListener('fillin-activity-changed', reload);
    return () => {
      request.current++;
      if (typeof chrome !== 'undefined')
        chrome.storage?.onChanged?.removeListener(changed);
      window.removeEventListener('storage', storage);
      window.removeEventListener('fillin-activity-changed', reload);
    };
  }, [reload]);
  return {
    pins,
    recent,
    pinError,
    recentError,
    loading,
    reload,
    setPinned: async (id: string, pinned: boolean) => {
      await service.setPinned(id, pinned);
      await reload();
    },
    clearRecent: async () => {
      await recentService.clear();
      await reload();
    },
  };
}
