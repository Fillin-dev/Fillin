import type { Snippet } from '@fillin/shared';
import type { RecentItem } from './RecentService';

export function duplicateTrigger(trigger: string, snippets: Snippet[]): string {
  const occupied = new Set(
    snippets.map((snippet) => snippet.trigger.toLowerCase()),
  );
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? '-copy' : `-copy-${number}`;
    const candidate = trigger.slice(0, 128 - suffix.length) + suffix;
    if (!occupied.has(candidate.toLowerCase())) return candidate;
  }
}
export function orderLibrary(
  snippets: Snippet[],
  pins: Record<string, number>,
  recent: RecentItem[],
  view: 'all' | 'pinned' | 'recent',
): Snippet[] {
  if (view === 'recent') {
    const active = new Map(snippets.map((snippet) => [snippet.id, snippet]));
    return [...recent]
      .sort((a, b) => b.usedAt - a.usedAt || a.id.localeCompare(b.id))
      .flatMap((item) => (active.has(item.id) ? [active.get(item.id)!] : []))
      .slice(0, 20);
  }
  const pinned = snippets
    .filter((snippet) => Object.hasOwn(pins, snippet.id))
    .sort((a, b) => pins[b.id] - pins[a.id] || a.id.localeCompare(b.id));
  return view === 'pinned'
    ? pinned
    : [
        ...pinned,
        ...snippets.filter((snippet) => !Object.hasOwn(pins, snippet.id)),
      ];
}
