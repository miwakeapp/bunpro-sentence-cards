import * as crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import { Collection, Deck, Note, Notetype, Package } from "ankipack";
import * as sqlite from "./sqlite.mjs";

const font = await readFile(new URL("../fonts/NotoSansJP.ttf", import.meta.url));

// Keep this ID and the note GUIDs stable across levels, edits and rebuilds.
const notetype = new Notetype({
  id: 1797577412000,
  name: "Bunpro Sentence",
  fields: [{ name: "Front" }, { name: "Back" }],
  templates: [{
    name: "Japanese Recognition",
    questionFormat: '<div class="front" lang="ja">{{Front}}</div>',
    answerFormat: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}"
  }],
  css: `@font-face {
  font-family: "Noto Sans JP";
  src: url("_NotoSansJP.ttf");
}

.card {
  font-family: Arial, sans-serif;
  font-size: 26px;
  text-align: center;
  color: black;
  background-color: white;
}

[lang="ja"] {
  font-family: "Noto Sans JP", sans-serif;
}

.front strong {
  font-weight: normal;
  color: #990000;
}

.night_mode .front strong,
.nightMode .front strong {
  color: red;
}`
});

export async function buildDeck(level, sentences, previous = {}) {
  const deck = new Deck({ id: 1797577412100 + level.id, name: `Bunpro::${level.name}`, config: null });
  const pkg = new Package();
  pkg.addDeck(deck);
  const media = new Map([["_NotoSansJP.ttf", font]]);
  for (const { id, front, back, audio } of sentences) {
    if (audio) {
      media.set(audio.name, audio.bytes);
    }
    deck.addNote(new Note({
      notetype,
      guid: `bunpro-${id}`,
      fields: [front, audio ? `${back}\n[sound:${audio.name}]` : back]
    }));
  }
  for (const [name, bytes] of media) {
    pkg.addMedia(name, bytes);
  }
  const data = await pkg.toCollection();
  // Anki imports newer notes by default. Rebuilding an unchanged sentence
  // shouldn't make it newer than a learner's edits.
  const revisions = {};
  function modified(key, content) {
    const hash = crypto.hash("sha256", content);
    const last = previous[key];
    const time = last?.hash === hash ? last.time : Math.max(data.col.crt, (last?.time ?? 0) + 1);
    revisions[key] = { hash, time };
    return time;
  }

  const templateTime = modified("template", JSON.stringify(notetype));
  data.notetypes[0].mtimeSecs = templateTime;
  data.templates[0].mtimeSecs = templateTime;
  // Anki matches notes by GUID. Give the package's numeric note and card IDs
  // a fixed millisecond base so they don't depend on insertion order either.
  for (const [index, sentence] of sentences.entries()) {
    const id = 1797577500000 + sentence.id;
    const note = data.notes[index];
    note.id = id;
    note.mod = modified(note.guid, note.flds);
    Object.assign(data.cards[index], { id, nid: id, mod: note.mod });
  }
  const bytes = await Collection.fromData(data).toUint8Array(sqlite);
  return { bytes, revisions };
}
