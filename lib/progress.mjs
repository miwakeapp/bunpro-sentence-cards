import { mapLimited } from "./download.mjs";

export async function mapWithProgress(label, items, fn, output = process.stdout) {
  const total = items.length;
  if (!total) {
    return [];
  }

  const start = performance.now();
  const seconds = () => (performance.now() - start) / 1000;
  let done = 0;

  function draw() {
    const percent = String(Math.floor(100 * done / total)).padStart(3);
    const elapsed = String(Math.floor(seconds())).padStart(3);
    const count = String(done).padStart(String(total).length);
    const stats = `${percent}% | ${elapsed} s | ${count}/${total}`;
    // Stay short of the last column so the terminal never wraps the bar.
    const space = (output.columns || 80) - 1;
    const width = Math.min(30, space - label.length - stats.length - 4);
    if (width < 1) {
      output.write(`\r${stats.slice(0, space)}`);
      return;
    }
    const bar = "█".repeat(Math.floor(width * done / total)).padEnd(width, "░");
    output.write(`\r  ${label} ${bar} ${stats}`);
  }

  function clear() {
    if (output.isTTY) {
      output.cursorTo(0);
      output.clearLine(0);
    }
  }

  function warn(message) {
    clear();
    console.warn(message);
  }

  if (output.isTTY) {
    draw();
  }
  using timer = output.isTTY ? setInterval(draw, 100) : undefined;
  const results = await mapLimited(items, async item => {
    const result = await fn(item, warn);
    ++done;
    if (!output.isTTY && done % 250 === 0 && done < total) {
      output.write(`  ${label} ${done}/${total}\n`);
    }
    return result;
  }).finally(clear);
  output.write(`  ${label} ${done}/${total} in ${seconds().toFixed(1)} s\n`);
  return results;
}
