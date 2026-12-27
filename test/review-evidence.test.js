import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { draftEmail, prepareReview } from "../web/src/evidence.js";

const sample = JSON.parse(readFileSync(new URL("../sample/16th-and-mission.json", import.meta.url)));
const live = { ...sample, meta: { demo: false }, availability: { crashes: true, reports311: true, vision: true } };

test("the dashboard and postcard can share the checked rows without changing the recorded data", () => {
  const data = prepareReview(sample);
  assert.equal(data.summary.confirmedCount, 2);
  assert.equal(data.fixes[2].cost, null);
  assert.equal(data.fixes[2].grant, null);
  assert.equal(sample.fixes[2].cost, "$120k/block");
  assert.deepEqual(prepareReview(data), data);
});

test("unavailable sources remove stale counts, rings, record cards and suggested funding", () => {
  const data = prepareReview({ ...live, availability: { vision: true } });
  assert.equal(data.summary.fatalCount, null);
  assert.equal(data.summary.crashCount, null);
  assert.equal(data.summary.confirmedCount, null);
  assert.deepEqual(data.reported, []);
  assert.ok(data.findings.every((entry) => entry.status === "CANDIDATE"));
  assert.ok(data.fixes.every((entry) => !entry.cost && !entry.grant));
  const empty = prepareReview({ ...live, crashes: [], reports311: [] });
  assert.equal(empty.summary.fatalCount, 0);
  assert.equal(empty.summary.confirmedCount, 0);
  assert.deepEqual(empty.reported, []);
});

test("duplicate finding IDs cannot supply ambiguous rings or proposals", () => {
  const data = prepareReview({ ...live, findings: [live.findings[0], live.findings[0]] });
  assert.equal(data.findings, null);
  assert.equal(data.fixes, null);
});

test("sample email previews have no recipient and live email uses the resident's edited words", () => {
  const text = "Reviewed & edited — 56%\nA personal note.";
  const title = "First & Second";
  const preview = new URL(draftEmail(sample, title, text));
  assert.equal(preview.pathname, "");
  assert.match(preview.searchParams.get("subject"), /Historical sample/);
  assert.equal(preview.searchParams.get("body"), text);
  const message = new URL(draftEmail(live, title, text));
  assert.equal(message.pathname, live.civic.email);
  assert.equal(message.searchParams.get("subject"), "Street safety request: First & Second");
  assert.equal(message.searchParams.get("body"), text);
  assert.equal(draftEmail({ ...live, civic: null }, title, text), "");
  assert.equal(draftEmail({ ...live, meta: {} }, title, text), "");
  assert.equal(draftEmail(live, title, "   "), "");
});
