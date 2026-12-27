import test from "node:test";
import assert from "node:assert/strict";
import { requestBrief } from "../web/src/analysis.js";

const query = "Example & Market";
const live = { location: { query }, meta: { demo: false } };
const other = { location: { query: "Other & Market" }, meta: { demo: false } };

function pending(fallback) {
  const stream = new EventTarget();
  const state = { events: [], closed: 0, posts: 0 };
  stream.close = () => { state.closed++; };
  const result = requestBrief(query, {
    open: (url) => {
      assert.equal(new URL(url, "http://localhost").searchParams.get("query"), query);
      return stream;
    },
    onEvent: (type, event) => state.events.push([type, event]),
    post: async (url, options) => {
      assert.equal(url, "/api/analyze");
      assert.deepEqual(JSON.parse(options.body), { query });
      state.posts++;
      return Response.json(fallback);
    },
  });
  const send = (name, value) => stream.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(value) }));
  return { stream, send, state, result };
}

test("the stream returns only the matching brief and ignores late progress", async () => {
  const { stream, send, state, result } = pending();
  send("stage", { stage: "LOOK" });
  send("warning", { message: "No image" });
  send("result", live);
  send("stage", { stage: "ACT" });
  stream.onerror();
  assert.deepEqual(await result, live);
  assert.deepEqual(state.events, [["stage", { stage: "LOOK" }], ["warning", { message: "No image" }]]);
  assert.equal(state.closed, 1);
  assert.equal(state.posts, 0);
});

test("a different live intersection or unknown mode cannot replace the review", async () => {
  for (const response of [other, { location: { query } }, {}, null]) {
    const { send, result } = pending();
    send("result", response);
    await assert.rejects(result, /could not be matched/);
  }
});

test("an explicit demo is permitted for a different search", async () => {
  const { send, result } = pending();
  const demo = { ...other, meta: { demo: true } };
  send("result", demo);
  assert.deepEqual(await result, demo);
});

test("a transport failure before any event tries the checked POST path once", async () => {
  for (const response of [live, other]) {
    const { stream, state, result } = pending(response);
    stream.onerror();
    stream.onerror();
    if (response === live) assert.deepEqual(await result, live);
    else await assert.rejects(result, /could not be matched/);
    assert.equal(state.posts, 1);
  }
});

test("an interrupted or unreadable stream cannot silently restart the analysis", async () => {
  for (const failure of ["network", "invalid", "server"]) {
    const { stream, send, state, result } = pending(live);
    send("stage", { stage: "ACT", progress: 4 });
    if (failure === "network") stream.onerror();
    if (failure === "invalid") stream.dispatchEvent(new MessageEvent("result", { data: "{" }));
    if (failure === "server") send("analysis-error", { message: "Cannot finish" });
    await assert.rejects(result, /stream ended|unreadable data|Cannot finish/);
    assert.equal(state.closed, 1);
    assert.equal(state.posts, 0);
  }
});
