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
  font-family: "Noto Sans JP", sans-serif;
  font-size: 16px;
  line-height: 1.25;
  text-align: center;
}

.front {
  font-size: 22px;
  /* Approximate the extra space Bunpro's furigana adds between lines. */
  line-height: 1.5;

  @media (width < 768px) {
    font-size: 19px;
  }
}

small {
  font-size: 80%;
}

.speaker {
  color: #8a8a8a;

  .nightMode & {
    color: #919191;
  }
}

strong {
  font-weight: normal;
  color: #c74a4a;

  .nightMode & {
    color: #e8585d;
  }
}`
});

export async function buildDeck(level, sentences) {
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

  // Anki matches notes by GUID. Give the package's numeric note and card IDs
  // a fixed millisecond base so they don't depend on insertion order either.
  const data = await pkg.toCollection();
  for (const [index, sentence] of sentences.entries()) {
    const id = 1797577500000 + sentence.id;
    data.notes[index].id = id;
    data.cards[index].id = id;
    data.cards[index].nid = id;
  }
  return Collection.fromData(data).toUint8Array(sqlite);
}
