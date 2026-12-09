import { type CacheRecord, isFresh } from "./ttl";

export interface CacheStore {
  get<T>(key: string, ttlMs: number, now: number): Promise<T | undefined>;
  set<T>(key: string, value: T, now: number): Promise<void>;
}

export class MemoryCache implements CacheStore {
  private readonly records = new Map<string, CacheRecord<unknown>>();

  constructor(private readonly persist?: (records: Record<string, CacheRecord<unknown>>) => Promise<void>) {}

  async get<T>(key: string, ttlMs: number, now: number): Promise<T | undefined> {
    const record = this.records.get(key) as CacheRecord<T> | undefined;
    if (!record) return undefined;
    if (!isFresh(record.storedAt, ttlMs, now)) {
      this.records.delete(key);
      return undefined;
    }
    return record.value;
  }

  async set<T>(key: string, value: T, now: number): Promise<void> {
    this.records.set(key, { storedAt: now, value });
    if (this.persist) await this.persist(this.snapshot());
  }

  load(records: Record<string, CacheRecord<unknown>> | undefined): void {
    this.records.clear();
    if (!records) return;
    for (const [key, record] of Object.entries(records)) {
      if (record && typeof record.storedAt === "number") this.records.set(key, record);
    }
  }

  snapshot(): Record<string, CacheRecord<unknown>> {
    return Object.fromEntries(this.records.entries());
  }
}

export interface VaultFileApi {
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
}

/**
 * Optional vault-folder cache. Uses the Obsidian vault adapter (mobile-safe),
 * never Node `fs`. Each entry is one JSON file so a phone and a desktop vault
 * that syncs the folder share the same TTL behavior.
 */
export class VaultFolderCache implements CacheStore {
  constructor(
    private readonly files: VaultFileApi,
    private readonly folder: string,
  ) {}

  private pathFor(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
    return `${this.folder}/${safe}.json`;
  }

  async get<T>(key: string, ttlMs: number, now: number): Promise<T | undefined> {
    try {
      const raw = await this.files.read(this.pathFor(key));
      const record = JSON.parse(raw) as CacheRecord<T>;
      if (!record || typeof record.storedAt !== "number") return undefined;
      if (!isFresh(record.storedAt, ttlMs, now)) return undefined;
      return record.value;
    } catch {
      return undefined;
    }
  }

  async set<T>(key: string, value: T, now: number): Promise<void> {
    const record: CacheRecord<T> = { storedAt: now, value };
    await this.files.write(this.pathFor(key), JSON.stringify(record));
  }
}
