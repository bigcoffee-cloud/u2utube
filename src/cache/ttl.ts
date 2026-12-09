/** Shared by desktop and Android. Values are milliseconds. */
export const CACHE_TTL = {
  metadataMs: 24 * 60 * 60 * 1000,
  searchMs: 60 * 60 * 1000,
  transcriptMs: 7 * 24 * 60 * 60 * 1000,
} as const;

export interface CacheRecord<T> {
  storedAt: number;
  value: T;
}

export function isFresh(storedAt: number, ttlMs: number, now: number): boolean {
  return now - storedAt < ttlMs;
}
