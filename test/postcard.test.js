import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compactMoney, exportPostcard, planningCost, slugify } from "../web/src/postcard.js";

const sample = JSON.parse(readFileSync(new URL("../sample/16th-and-mission.json", import.meta.url), "utf8"));
const available = { crashes: true, reports311: true, vision: true };
const live = { ...sample, meta: { demo: false }, availability: available };

test("postcard totals one unit of each cost and creates a portable filename", () => {
  const total = planningCost([{ cost: "$4k" }, { cost: "$90k" }, { cost: "$120k/block" }]);
  assert.equal(total, 214000);
  assert.equal(compactMoney(total), "$214k");
  assert.equal(slugify("16th St & Mission St"), "16th-st-mission-st");
});

// Record what the exporter draws without loading images or downloading files.
async function card(data, pair = { today: "base", proposed: "ideas" }) {
  const lines = [];
  const images = [];
  const context = {
    fillText: (text) => lines.push(text),
    fillRect() {},
    drawImage: (image) => images.push(image.source),
  };
  const canvas = { getContext: () => context, toBlob: (done) => done(new Blob()) };
  const link = { click() {}, remove() {} };
  globalThis.Image = class {
    set src(source) {
      assert.ok(source, "Only load images used by this card");
      this.source = source;
      this.width = this.height = 1;
      this.onload();
    }
  };
  globalThis.document = { createElement: (tag) => tag === "canvas" ? canvas : link, body: { append() {} } };
  globalThis.window = { setTimeout: (fn) => fn() };
  try {
    await exportPostcard({ pair, data, title: "16th St & Mission St" });
  } finally {
    delete globalThis.Image;
    delete globalThis.document;
    delete globalThis.window;
  }
  assert.deepEqual([canvas.width, canvas.height], [1600, 1000]);
  assert.equal(link.download, "16th-st-mission-st-model-citizen-postcard.png");
  return { text: lines.join("\n"), images };
}

test("the historical sample distinguishes topic links from image-only ideas", async () => {
  const { text, images } = await card(sample);
  assert.deepEqual(images, ["base", "ideas"]);
  assert.match(text, /HISTORICAL SAMPLE.*ILLUSTRATIVE/);
  assert.match(text, /20 crash records.*1 fatal.*5 311 reports.*3 visual findings.*2 with a topic match/);
  assert.match(text, /3 planning ideas/);
  assert.match(text, /crosswalk.*\$4k.*[Cc]heck eligibility.*SS4A/);
  assert.match(text, /bike lane segment.*[Ii]mage-only.*field review/);
  assert.doesNotMatch(text, /TODAY|confirmed findings|grant-matched|funded|\$214k|\$120k|Active Transportation/);
});

test("unavailable sources override stale records and suppress the proposed view", async () => {
  const { text, images } = await card({
    ...live, availability: { crashes: false, reports311: false, vision: false },
  }, { today: "base" });
  assert.deepEqual(images, ["base"]);
  assert.match(text, /Crash records unavailable.*311 reports unavailable.*Image review unavailable/);
  assert.match(text, /Planning ideas unavailable/);
  assert.doesNotMatch(text, /PROPOSED|0 planning|fatal|topic match|\$|SS4A|HISTORICAL SAMPLE/);
});

test("a completed empty search and image review preserve zero counts", async () => {
  const { text, images } = await card({
    ...live, crashes: [], reports311: [], findings: [], fixes: [],
  }, { today: "base" });
  assert.deepEqual(images, ["base"]);
  assert.match(text, /0 crash records.*0 fatal.*0 311 reports.*0 visual findings/);
  assert.match(text, /No visual findings returned/);
  assert.match(text, /0 planning ideas/);
  assert.doesNotMatch(text, /PROPOSED|unavailable|\$/);
});

test("findings without fixes keep the base view and do not imply a zero-dollar project", async () => {
  const { text, images } = await card({ ...live, fixes: [] });
  assert.deepEqual(images, ["base"]);
  assert.match(text, /3 visual findings.*2 with a topic match/);
  assert.match(text, /0 planning ideas/);
  assert.doesNotMatch(text, /PROPOSED|No visual findings|\$/);
});

test("only valid links to available records count, once per finding", async () => {
  const linked = { ...live, availability: { ...available, crashes: false } };
  const { text } = await card({
    ...linked, findings: [
      { ...sample.findings[0], evidence: { crashIndices: [0], reportIndices: ["2", -1, 1.5, 5] } },
      { ...sample.findings[1], evidence: { reportIndices: [2, 2] } },
      sample.findings[2],
    ],
  });
  assert.match(text, /Crash records unavailable.*3 visual findings.*1 with a topic match/);
  assert.match(text, /crosswalk.*[Ii]mage-only/);
  assert.match(text, /bulb-outs.*\$90k/);
  assert.doesNotMatch(text, /\$4k|SS4A Demonstration/);

  const missing = await card({ ...linked, reports311: null });
  assert.match(missing.text, /Topic matches unavailable/);
  assert.doesNotMatch(missing.text, /0 with a topic match|SS4A/);
});

test("missing or malformed inputs never borrow stale totals, costs or grants", async () => {
  const { text, images } = await card({
    ...live, crashes: [null], reports311: {}, fixes: [{ ...live.fixes[0], findingId: "other" }],
  });
  assert.deepEqual(images, ["base"]);
  assert.match(text, /Crash records unavailable.*311 reports unavailable/);
  assert.match(text, /Planning ideas unavailable/);
  assert.doesNotMatch(text, /\$|SS4A|0 planning/);
  const partial = await card({ ...live, crashes: [{ type_of_collision: "Pedestrian" }], findings: null });
  assert.match(partial.text, /1 crash record.*fatal count unavailable.*Image review unavailable/);
});

test("keep price units and omit malformed estimates on matched ideas", async () => {
  const { text } = await card({
    ...live,
    crashes: [{ type_of_collision: "Bicycle", collision_severity: "Injury" }],
    findings: [
      sample.findings[0],
      { ...sample.findings[2], status: "CONFIRMED", evidence: { crashIndices: [0] } },
    ],
    fixes: [{ ...sample.fixes[0], cost: "$4k awarded" }, { ...sample.fixes[2], status: "CONFIRMED" }],
  });
  assert.match(text, /crosswalk.*Estimate unavailable/);
  assert.match(text, /bike lane segment.*\$120k\/block/);
  assert.doesNotMatch(text, /awarded|planning package|\$214k/);
});

test("unknown live availability cannot masquerade as a successful empty query", async () => {
  const { text } = await card({ ...live, availability: undefined, crashes: [], reports311: [], findings: [], fixes: [] });
  assert.match(text, /Crash records unavailable.*311 reports unavailable.*Image review unavailable/);
  const skipped = await card({ ...live, vision: { skipped: true }, fixes: [] });
  assert.match(skipped.text, /Image review unavailable/);
  assert.doesNotMatch(skipped.text, /0 planning ideas/);
});
