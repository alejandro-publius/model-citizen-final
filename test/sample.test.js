import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { replaySample } from "../server/pipeline.js";

test("judge-mode sample contains a complete reproducible story", async () => {
  const sample = JSON.parse(await readFile(new URL("../sample/16th-and-mission.json", import.meta.url), "utf8"));
  assert.ok(sample.geometry.elements.length >= 15);
  assert.ok(sample.crashes.some((record) => record.collision_severity === "Fatal"));
  assert.ok(sample.findings.some((finding) => finding.status === "CONFIRMED"));
  assert.ok(sample.fixes.length >= 3);
  assert.equal(sample.civic.supervisor, "Jackie Fielder");
  assert.ok(sample.leaderboard.intersections.length >= 10);
  assert.ok(sample.legislative.records.some((record) => record.file === "180066"));
  assert.equal(sample.meta.schemaVersion, 2);
  assert.equal(sample.meta.telemetry.length, 4);
  assert.match(sample.advocacy.letter, /SS4A/);
  assert.match(sample.advocacy.letter, /Supervisor Fielder/);
  assert.equal(sample.meta.model, "gpt-5.6");
});

test("the demo replays recorded inputs without trusting old conclusions", async () => {
  const archive = JSON.parse(await readFile(new URL("../sample/16th-and-mission.json", import.meta.url), "utf8"));
  const expected = replaySample(archive);
  const edited = replaySample({
    ...archive,
    summary: { fatalCount: 200 },
    findings: [],
    reported: [],
    fixes: [],
    advocacy: { letter: "Invented testimony", post: "Invented post" },
  });
  assert.deepEqual(edited, expected);
  assert.equal(edited.findings.length, 3);
  assert.deepEqual(edited.findings[0].evidence.reportIndices, [2, 3]);
  assert.equal(edited.summary.fatalCount, 1);
  assert.equal(edited.summary.pedestrianCrashCount, 11);
  assert.equal(archive.summary.pedestrianCrashCount, 10);
  assert.notEqual(edited.advocacy.letter, archive.advocacy.letter);
});
