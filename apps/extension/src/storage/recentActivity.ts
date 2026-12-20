export const RECENT_KEY = 'fillin_recent_activity';
export type RecentItem = { id: string; updatedAt: number; usedAt: number };
export type RecentState = {
  version: 1;
  generation: string;
  items: RecentItem[];
  eventIds: string[];
};
export type RecentEvent = {
  id: string;
  updatedAt: number;
  generation: string;
  eventId: string;
};
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200;
const time = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
export function isRecentEvent(value: unknown): value is RecentEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as RecentEvent;
  return (
    text(event.id) &&
    time(event.updatedAt) &&
    text(event.generation) &&
    text(event.eventId) &&
    Object.keys(event).every((key) =>
      ['id', 'updatedAt', 'generation', 'eventId'].includes(key),
    )
  );
}
export function parseRecent(value: unknown): RecentState {
  if (value === undefined)
    return { version: 1, generation: 'initial', items: [], eventIds: [] };
  const state = value as RecentState;
  if (
    !state ||
    state.version !== 1 ||
    !text(state.generation) ||
    !Array.isArray(state.items) ||
    state.items.length > 50 ||
    !Array.isArray(state.eventIds) ||
    state.eventIds.length > 200 ||
    !state.eventIds.every(text) ||
    new Set(state.eventIds).size !== state.eventIds.length ||
    !state.items.every(
      (item) =>
        item &&
        text(item.id) &&
        time(item.updatedAt) &&
        time(item.usedAt) &&
        Object.keys(item).every((key) =>
          ['id', 'updatedAt', 'usedAt'].includes(key),
        ),
    ) ||
    new Set(state.items.map((item) => item.id)).size !== state.items.length ||
    !Object.keys(state).every((key) =>
      ['version', 'generation', 'items', 'eventIds'].includes(key),
    )
  )
    throw new Error(
      'Recent activity could not be read. Your library is still available. Retry to read activity again.',
    );
  return state;
}
