import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { mapWithProgress } from "../lib/progress.mjs";

function terminal(t) {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  t.mock.method(performance, "now", Date.now);
  const events = [];
  t.mock.method(console, "warn", message => events.push(message));
  const output = {
    isTTY: true,
    columns: 48,
    write: line => events.push(line),
    cursorTo: column => assert.equal(column, 0),
    clearLine: () => events.push("clear")
  };
  return { output, events };
}

test("refresh progress at 10 Hz, make room for warnings and stop on completion", async t => {
  const { output, events } = terminal(t);
  const result = await mapWithProgress("Audio", [1, 2], async (item, warn) => {
    if (item === 2) {
      return item;
    }
    await setImmediate();
    t.mock.timers.tick(99);
    assert.equal(events.length, 1);
    t.mock.timers.tick(1);
    assert.equal(events.length, 2);
    assert.match(events[1], /^\r  Audio █+░+ +50% \| +0 s \| 1\/2$/u);
    assert.ok(events[1].length <= output.columns);
    warn("Missing recording");
    assert.deepEqual(events.slice(-2), ["clear", "Missing recording"]);
    t.mock.timers.tick(1000);
    assert.match(events.at(-1), /1 s \| 1\/2$/u);
    return item;
  }, output);
  assert.deepEqual(result, [1, 2]);
  t.mock.timers.tick(500);
  assert.deepEqual(events.slice(-2), ["clear", "  Audio 2/2 in 1.1 s\n"]);
});

test("clear the bar on failure without printing a success summary", async t => {
  const { output, events } = terminal(t);
  await assert.rejects(mapWithProgress("Grammar", [1], () => {
    throw new Error("Download failed");
  }, output), /Download failed/);
  t.mock.timers.tick(500);
  assert.equal(events.at(-1), "clear");
});

test("use plain milestones and one final count for redirected output", async () => {
  const lines = [];
  const output = { write: line => lines.push(line) };
  await mapWithProgress("Audio", Array.from({ length: 500 }, (_, i) => i), i => i, output);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "  Audio 250/500\n");
  assert.match(lines[1], /^  Audio 500\/500 in \d+\.\d s\n$/u);
});
