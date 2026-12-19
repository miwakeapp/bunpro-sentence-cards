import { mkdir, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildDeck } from "./deck.mjs";
import { grammarIndex, grammarPoint, mapLimited, recording, writeAtomic } from "./download.mjs";
import { sentences } from "./sentences.mjs";

const levels = [
  { id: 5, name: "N5", source: "JLPT5" },
  { id: 4, name: "N4", source: "JLPT4" },
  { id: 3, name: "N3", source: "JLPT3" },
  { id: 2, name: "N2", source: "JLPT2" },
  { id: 1, name: "N1", source: "JLPT1" },
  { id: 6, name: "Non-JLPT", source: "Non-JLPT" },
  { id: 7, name: "Kansai", source: "関西弁" }
];

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { help: { type: "boolean", short: "h" } }
});
const selected = levels.filter(level => positionals.includes(level.name) || positionals.includes("all"));
if (values.help || !positionals.length ||
    positionals.some(arg => arg !== "all" && !levels.some(level => level.name === arg))) {
  console.log("Usage: npm run build -- LEVEL [LEVEL ...]\nLevels: N5 N4 N3 N2 N1 Non-JLPT Kansai all");
  process.exit(values.help ? 0 : 1);
}

const { buildId, grammarPoints } = await grammarIndex();
if (positionals.includes("all")) {
  const unknown = grammarPoints.find(point => !levels.some(level => level.source === point.level));
  if (unknown) {
    throw new Error(`Unrecognized Bunpro level ${unknown.level}`);
  }
}
await mkdir("dist", { recursive: true });
const seen = new Set();
for (const level of selected) {
  const points = grammarPoints.filter(point => point.level === level.source)
    .sort((a, b) => a.grammar_order - b.grammar_order || a.id - b.id);
  if (!points.length) {
    throw new Error(`No grammar points found for ${level.name}`);
  }
  console.log(`${level.name} — reading ${points.length} grammar points`);
  const cards = (await mapLimited(points, async point => sentences(await grammarPoint(buildId, point)))).flat();
  for (const card of cards) {
    if (seen.has(card.id)) {
      throw new Error(`Duplicate study question ${card.id}`);
    }
    seen.add(card.id);
  }
  const withAudio = cards.filter(card => card.audioURLs.length);
  console.log(`Found ${cards.length} sentences. Bunpro lists no audio for ${cards.length - withAudio.length}.`);
  let done = 0;
  await mapLimited(withAudio, async card => {
    card.audio = await recording(card);
    if (++done % 250 === 0 || done === withAudio.length) {
      console.log(`  Audio ${done}/${withAudio.length}`);
    }
  });
  const recorded = withAudio.filter(card => card.audio).length;
  if (!recorded) {
    throw new Error(`No audio available for ${level.name}. Check Bunpro’s public data and media access.`);
  }

  const path = `dist/Bunpro-${level.name}.apkg`;
  const history = `.cache/${level.name}.json`;
  let previous;
  try {
    previous = JSON.parse(await readFile(history, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
  console.log(`Writing ${path} with ${recorded} recorded sentences`);
  const { bytes, revisions } = await buildDeck(level, cards, previous);
  await writeAtomic(path, bytes);
  await writeAtomic(history, JSON.stringify(revisions));
}
