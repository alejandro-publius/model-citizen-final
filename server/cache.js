import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const queues = new Map();

export function cacheKey(query) {
  // Use all of the text sent to the geocoder. Truncating it or dropping
  // punctuation can give two different streets the same file.
  return createHash("sha256").update(String(query ?? "").trim()).digest("hex");
}

export function payloadScore(payload) {
  if (!payload || typeof payload !== "object") return 0;
  return (
    (payload.findings?.length || 0) * 20 +
    (payload.fixes?.length || 0) * 10 +
    (payload.geometry?.elements?.length || 0) * 2 +
    (payload.crashes?.length || 0) +
    (payload.reports311?.length || 0) +
    (payload.location ? 5 : 0)
  );
}

export async function readCache(query, directory = path.resolve(".cache")) {
  try {
    return JSON.parse(await readFile(path.join(directory, `${cacheKey(query)}.json`), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function writeCache(query, payload, directory = path.resolve(".cache")) {
  const key = cacheKey(query);
  const previous = queues.get(key) || Promise.resolve(false);
  const current = previous.then(async () => {
    if (payloadScore(payload) === 0) return false;
    await mkdir(directory, { recursive: true });
    const existing = await readCache(query, directory);
    // A rejected draft must not win the next write just because it has more rows.
    const oldVersion = existing?.meta?.schemaVersion ?? 0;
    const newVersion = payload.meta?.schemaVersion ?? 0;
    const sameContext = existing?.location?.query === payload.location?.query &&
      existing?.meta?.demo === payload.meta?.demo;
    if (existing && (oldVersion > newVersion ||
        (oldVersion === newVersion && sameContext && payloadScore(existing) >= payloadScore(payload)))) return false;

    const destination = path.join(directory, `${key}.json`);
    const temporary = path.join(directory, `.${key}-${process.pid}-${Date.now()}.tmp`);
    await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    await rename(temporary, destination);
    return true;
  });
  queues.set(key, current.catch(() => false));
  return current;
}
