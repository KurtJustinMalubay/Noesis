import { getDb } from "../client";
import { serializeDbWrite } from "../writeQueue";

export const WEB_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface CachedWebSourceRow {
  cache_key: string;
  query: string;
  source_api: string;
  url: string;
  title: string;
  domain: string;
  content: string;
  fetched_at: number;
  expires_at: number;
}

export function normalizeWebCacheKey(query: string, scope = "open"): string {
  const normalized = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${scope}:${normalized.slice(0, 180)}`;
}

export async function getCachedWebSources(
  query: string,
  scope = "open",
  now: number = Date.now()
): Promise<CachedWebSourceRow[]> {
  const keyPrefix = `${normalizeWebCacheKey(query, scope)}#`;
  const db = await getDb();
  const rows = await db.select<CachedWebSourceRow[]>(
    `SELECT cache_key, query, source_api, url, title, domain, content, fetched_at, expires_at
     FROM web_source_cache
     WHERE cache_key LIKE $1 AND expires_at > $2
     ORDER BY fetched_at DESC
     LIMIT 12`,
    [`${keyPrefix}%`, now]
  );
  return rows;
}

export async function saveCachedWebSources(
  query: string,
  scope: string,
  entries: Array<{
    source_api: string;
    url: string;
    title: string;
    domain: string;
    content: string;
  }>,
  ttlMs: number = WEB_CACHE_TTL_MS,
  now: number = Date.now()
): Promise<void> {
  if (entries.length === 0) return;
  const baseKey = normalizeWebCacheKey(query, scope);
  const expiresAt = now + ttlMs;
  const db = await getDb();

  await serializeDbWrite(async () => {
    await db.execute("DELETE FROM web_source_cache WHERE expires_at <= $1", [now]);
    await db.execute("DELETE FROM web_source_cache WHERE cache_key LIKE $1", [
      `${baseKey}#%`,
    ]);
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const cacheKey = `${baseKey}#${index}`;
      await db.execute(
        `INSERT OR REPLACE INTO web_source_cache
           (cache_key, query, source_api, url, title, domain, content, fetched_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          cacheKey,
          query.slice(0, 240),
          entry.source_api,
          entry.url,
          entry.title.slice(0, 240),
          entry.domain.slice(0, 120),
          entry.content.slice(0, 8000),
          now,
          expiresAt,
        ]
      );
    }
  });
}

export async function pruneExpiredWebSources(now: number = Date.now()): Promise<void> {
  const db = await getDb();
  await serializeDbWrite(() =>
    db.execute("DELETE FROM web_source_cache WHERE expires_at <= $1", [now])
  );
}
