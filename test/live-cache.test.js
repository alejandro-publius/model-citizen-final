import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { cacheKey, readCache, writeCache } from "../server/cache.js";
import { analyzeIntersection } from "../server/pipeline.js";

async function fixture(t) {
  const cacheDirectory = await mkdtemp(path.join(tmpdir(), "model-citizen-live-cache-"));
  t.after(() => rm(cacheDirectory, { recursive: true, force: true }));
  let geocodes = 0;
  const options = {
    cacheDirectory,
    openaiApiKey: "offline",
    openaiClient: {
      responses: {
        create: async () => ({
          model: "offline",
          output_text: JSON.stringify({ findingId: null, followUp: "timeline" }),
        }),
      },
    },
    fetchImpl: async (url) => {
      if (new URL(url).hostname === "nominatim.openstreetmap.org") {
        geocodes++;
        return Response.json([{ display_name: "Example", lat: "37.77", lon: "-122.42" }]);
      }
      return new Response(null, { status: 503 });
    },
  };
  return { options, geocodes: () => geocodes };
}

const query = "Example & Market";
for (const [example, version, storedQuery, demo] of [
  ["earlier free-form letters", 3, query, false],
  ["a different location", 4, "Other & Market", false],
  ["a sample response", 4, query, true],
  ["an unknown analysis mode", 4, query, undefined],
]) {
  test(`a fuller entry containing ${example} cannot supply the resident draft`, async (t) => {
    const { options, geocodes } = await fixture(t);
    const seeded = await writeCache(query, {
      location: { query: storedQuery },
      meta: { schemaVersion: version, demo },
      findings: [{ id: "extra" }],
      advocacy: { letter: "Unchecked draft" },
    }, options.cacheDirectory);
    assert.equal(seeded, true);

    const fresh = await analyzeIntersection(query, options);
    assert.equal(fresh.meta.cached, false);
    assert.equal(fresh.meta.schemaVersion, 4);
    assert.equal(fresh.location.query, query);
    assert.match(fresh.advocacy.letter, /Crash records were unavailable/);
    const stored = await readCache(query, options.cacheDirectory);
    assert.equal(stored.advocacy.letter, fresh.advocacy.letter);
    const again = await analyzeIntersection(`  ${query}  `, options);
    assert.equal(again.meta.cached, true);
    assert.equal(again.advocacy.letter, fresh.advocacy.letter);
    assert.equal(geocodes(), 1);
  });
}

test("distinct queries with the same first 80 characters keep separate results", async (t) => {
  const { options, geocodes } = await fixture(t);
  const prefix = "Example Boulevard near the east entrance of the municipal transit station at the corner of ";
  const first = prefix + "First Street";
  const second = prefix + "Second Street";
  assert.ok(second.length <= 120);
  assert.equal(first.slice(0, 80), second.slice(0, 80));
  for (const name of [first, second, first, second]) {
    const payload = await analyzeIntersection(name, options);
    assert.equal(payload.location.query, name);
    assert.ok(payload.advocacy.letter.includes(name));
  }
  assert.equal(geocodes(), 2);
  assert.notEqual(cacheKey("Example-Place & Market"), cacheKey("Example Place & Market"));
});
