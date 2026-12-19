import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Collection } from "ankipack";
import { buildDeck } from "../lib/deck.mjs";
import { grammarIndex, grammarPoint, recording } from "../lib/download.mjs";
import { sentences } from "../lib/sentences.mjs";
import * as sqlite from "../lib/sqlite.mjs";

const point = { id: 810, slug: "なら-で", furigana: "なら〜で", meaning: "If", level: "JLPT1" };
const example = {
  id: 9328,
  sentenceable_type: "GrammarPoint",
  sentence_order: 1,
  content: "____必要（ひつよう）<strong>で</strong>。",
  answer: "ひつようなら",
  kanji_answer: "必要（ひつよう）なら",
  translation: "<strong>If</strong> needed."
};

function sentence(changes, pointChanges = {}) {
  return sentences({ reviewable: { ...point, ...pointChanges }, questions: [{ ...example, ...changes }] })[0];
}

test("keep parallel spelling and both halves of the highlighted grammar pattern", () => {
  const card = sentence({});
  assert.equal(card.front, "<p><strong>必要なら</strong>必要<strong>で</strong>。</p>");
  assert.equal(card.back, '<p><strong>If</strong> needed.</p>\n<p><a lang="ja" href="https://bunpro.jp/grammar_points/%E3%81%AA%E3%82%89-%E3%81%A7">なら〜で</a>: If</p>');
});

test("preserve only Bunpro's explicit English highlights, including split phrases", () => {
  const card = sentence({
    translation: `<strong class="accent">If</strong> they sue us, <strong>that's <em>it</em></strong>.`
  });
  assert.equal(card.back.split("\n")[0], "<p><strong>If</strong> they sue us, <strong>that's it</strong>.</p>");

  const plain = sentence({ translation: 'Is it good? (<span data-gp-id="810">なら</span>)' });
  assert.equal(plain.back.split("\n")[0], "<p>Is it good? (なら)</p>");
});

test("strip readings on symbols, digits, letters, kanji, ruby and the grammar link", () => {
  const card = sentence({
    content: "規定（きてい）____、１０（じゅっ）％（パーセント）。<br>Ａ（エー）<ruby>社<rp>(</rp><rt>しゃ</rt><rp>)</rp></ruby>です（たぶん）。",
    answer: "にのっとり",
    kanji_answer: "に則（のっと）り"
  }, { furigana: "に則（のっと）って" });
  assert.equal(card.front, "<p>規定<strong>に則り</strong>、１０％。<br>Ａ社です（たぶん）。</p>");
  assert.match(card.back, />に則って<\/a>/);
});

test("preserve ordinary kanji while avoiding a rare spelling", () => {
  const card = sentence({
    content: "____だ。",
    answer: "はらうべき",
    kanji_answer: "払（はら）う可（べ）き"
  }, { rare_kanji_warning: "可き" });
  assert.equal(card.front, "<p><strong>払うべき</strong>だ。</p>");
});

test("prefer a kana heading unless the rest of the sentence uses kanji for the same word", () => {
  const answer = { content: "____。", answer: "つまり", kanji_answer: "詰（つ）まり" };
  const heading = { furigana: "つまり" };
  assert.equal(sentence(answer, heading).front, "<p><strong>つまり</strong>。</p>");
  const repeated = sentence({ ...answer, content: "詰（つ）まりと____。" }, heading);
  assert.equal(repeated.front, "<p>詰まりと<strong>詰まり</strong>。</p>");
});

test("render every blank in About, with a kana fallback and no nested emphasis", () => {
  const card = sentence({
    sentenceable_type: "Writeup",
    content: "朝（あさ）<strong>____</strong>夜（よる）____。",
    kanji_answer: "",
    answer: "も",
    female_audio_url: "",
    male_audio_url: "male.mp3 "
  });
  assert.equal(card.front, "<p>朝<strong>も</strong>夜<strong>も</strong>。</p>");
  assert.deepEqual(card.audioURLs, ["male.mp3"]);
  assert.throws(() => sentence({ answer: "", kanji_answer: null }), /9328/);
});

test("show all conjugations on separate lines without Bunpro's double brackets", () => {
  const card = sentence({
    content: "[[テレビを<strong>見（み）ない</strong>。<br>]]\nテレビを____。\n[[<br>テレビを<strong>見（み）ません</strong>。]]",
    answer: "みないです",
    kanji_answer: "見（み）ないです"
  });
  assert.equal(card.front, "<p>テレビを<strong>見ない</strong>。<br>テレビを<strong>見ないです</strong>。<br>テレビを<strong>見ません</strong>。</p>");
});

test("keep fully written About sentences and highlight only the relevant spans", () => {
  const card = sentence({
    sentenceable_type: "Writeup",
    content: '<span data-gp-id="3">これ</span><span data-gp-id="810">なら</span>これ<strong>で</strong>。',
    translation: 'A &amp; B<br><img src="bad">C &lt; D<script>bad()</script>',
    answer: null,
    kanji_answer: null
  });
  assert.equal(card.front, "<p>これ<strong>なら</strong>これ<strong>で</strong>。</p>");
  assert.match(card.back, /^<p>A &amp; B<br>C &lt; D<\/p>/);
  assert.deepEqual(card.audioURLs, []);
});

test("omit About comparisons unless the Japanese marks the target", () => {
  const comparison = {
    sentenceable_type: "Writeup",
    content: '先生<span data-gp-id="1810">に</span>話す。',
    translation: "Talk <strong>to</strong> the teacher."
  };
  assert.equal(sentence(comparison), undefined);
  const raw = '先生<span data-gp-id="3,810">と</span>話す。';
  assert.equal(sentence({ ...comparison, raw }), undefined);
  const target = sentence({ ...comparison, content: "先生と話す。", raw });
  assert.equal(target.front, "<p>先生<strong>と</strong>話す。</p>");
  assert.deepEqual(sentence({ ...comparison, content: "先生と話す。", raw: "先生<strong>と</strong>話す。" }), target);
  assert.equal(sentence({ ...comparison, sentenceable_type: "GrammarPoint" }).front, "<p>先生に話す。</p>");
});

test("recover About targets when Bunpro omits a closing quote after the grammar point ID", () => {
  const card = sentence({
    sentenceable_type: "Writeup",
    content: '勉強<span data-gp-id="810 data-vocab-id=">せぇ</span>。'
  });
  assert.equal(card.front, "<p>勉強<strong>せぇ</strong>。</p>");
});

test("omit explicitly labeled counterexamples even when the target is highlighted", () => {
  const about = { sentenceable_type: "Writeup", content: "大きい<strong>だ</strong>。" };
  const notes = [
    "Unnatural Japanese", "Incorrect example", "Incorrect conjugation using あ",
    "Ungrammatical Japanese", "<strong>Incorrect</strong> example"
  ];
  for (const note of notes) {
    assert.equal(sentence({ ...about, translation: `It is big. (${note})` }), undefined);
  }
  assert.equal(sentence({ ...about, content: `${about.content}(Slightly unnatural, as …)` }), undefined);
  assert.equal(sentence({ ...about, extra_info: "Physical action, unnatural Japanese" }), undefined);
});

test("keep translations that discuss unnatural behavior or incorrect assumptions", () => {
  const card = sentence({
    sentenceable_type: "Writeup",
    content: "<strong>おそらく</strong>あいつが犯人だ。",
    translation: "Judging by his unnatural behavior, he's probably the culprit!"
  });
  assert.ok(card);
  assert.ok(sentence({ translation: "The results are incorrect (because of incorrect assumptions)." }));
});

async function useTemporaryCache(t) {
  const cwd = process.cwd();
  const directory = await mkdtempDisposable(join(tmpdir(), "bunpro-"));
  t.after(async () => {
    process.chdir(cwd);
    await directory.remove();
  });
  process.chdir(directory.path);
}

const audioURL = "https://dk3kgylsgq3k1.cloudfront.net/audio/test.mp3";

test("revalidate recordings and replace the audio and ETag when the URL stays the same", async t => {
  await useTemporaryCache(t);
  const card = sentence({ female_audio_url: audioURL });
  const requests = [];
  const responses = [
    new Response("ID3 first take", { headers: { ETag: '"first"' } }),
    new Response(null, { status: 304 }),
    new Response("ID3 second take", { headers: { ETag: 'W/"second"' } }),
    new Response(null, { status: 304 })
  ];
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    requests.push(headers["If-None-Match"]);
    return responses.shift();
  });

  const first = await recording(card);
  assert.equal(first.bytes.toString(), "ID3 first take");
  assert.deepEqual(await recording(card), first);
  const second = await recording(card);
  assert.equal(second.bytes.toString(), "ID3 second take");
  assert.notEqual(second.name, first.name);
  assert.deepEqual(await recording(card), second);
  assert.deepEqual(requests, [undefined, '"first"', '"first"', 'W/"second"']);
});

test("revalidate old MP3-only entries and drop the previous ETag on an untagged replacement", async t => {
  await useTemporaryCache(t);
  const card = sentence({ female_audio_url: audioURL });
  const bytes = Buffer.from("ID3 old cache");
  await mkdir(".cache/media", { recursive: true });
  await writeFile(`.cache/media/${hash("sha256", audioURL)}`, bytes);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    requests.push(headers["If-None-Match"]);
    return requests.length === 1 ? new Response(null, { status: 304 }) : new Response("ID3 replacement");
  });

  assert.deepEqual((await recording(card)).bytes, bytes);
  assert.equal((await recording(card)).bytes.toString(), "ID3 replacement");
  await recording(card);
  const etag = `"${hash("md5", bytes)}"`;
  assert.deepEqual(requests, [etag, etag, undefined]);
});

test("keep the card without audio when neither listed recording exists", async t => {
  await useTemporaryCache(t);
  const base = "https://dk3kgylsgq3k1.cloudfront.net/audio/";
  const card = sentence({ female_audio_url: base + "test-a.mp3", male_audio_url: base + "test-b.mp3" });
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => {
    requests.push(url);
    return new Response(null, { status: requests.length === 1 ? 403 : 404 });
  });
  const warn = t.mock.method(console, "warn", () => {});
  assert.equal(await recording(card), undefined);
  assert.deepEqual(requests, [base + "test-a.mp3", base + "test-b.mp3"]);
  assert.equal(warn.mock.callCount(), 2);
  assert.match(warn.mock.calls[0].arguments[0], /9328.*403/);
});

test("use only referenced About questions and retry if any are missing even after an HTTP 200", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async url => {
    ++requests;
    if (requests === 1) {
      assert.equal(url, "https://bunpro.jp/grammar_points");
      const data = { buildId: "abc", props: { pageProps: { grammarPoints: [point] } } };
      return new Response(`<script id="__NEXT_DATA__">${JSON.stringify(data)}</script>`);
    }
    assert.match(decodeURIComponent(url), /\/abc\/en\/grammar_points\/なら-で\.json\?slug=なら-で$/);
    const studyQuestions = [example, { ...example, id: 41, sentenceable_type: "Writeup" }];
    if (requests > 2) {
      studyQuestions.push({ ...example, id: 42, sentence_order: 0, sentenceable_type: "Writeup" });
    }
    const writeups = [{ body: "<li data-study-question='42'>" }];
    return Response.json({ pageProps: { reviewable: point, included: { writeups, studyQuestions } } });
  });
  const { buildId, grammarPoints } = await grammarIndex();
  const cards = sentences(await grammarPoint(buildId, grammarPoints[0]));
  assert.deepEqual(cards.map(card => card.id), [42, 9328]);
  assert.equal(requests, 3);
});

test("independent builds preserve note and card IDs and use fresh timestamps", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2030, 0, 1) });
  const level = { id: 1, name: "N1" };
  const file = { name: "sound.mp3", bytes: Buffer.from("audio") };
  const a = { ...sentence({}), audio: file };
  const b = { ...sentence({ id: 42 }), audio: file };
  const original = Collection.open(await buildDeck(level, [a, b]), sqlite);
  assert.equal(original.data.col.ver, 18);
  assert.deepEqual(original.deckNames(), ["Bunpro::N1"]);
  assert.deepEqual(original.data.media.map(m => m.name), ["_NotoSansJP.ttf", "sound.mp3"]);
  const font = await readFile(new URL("../fonts/NotoSansJP.ttf", import.meta.url));
  assert.ok(font.equals(original.data.media[0].data));
  assert.equal(original.data.cards.length, 2);
  const one = original.notes().find(note => note.guid === "bunpro-9328");
  const two = original.notes().find(note => note.guid === "bunpro-42");
  assert.deepEqual(one.fields, [a.front, a.back + "\n[sound:sound.mp3]"]);
  assert.notEqual(one.guid, two.guid);

  t.mock.timers.tick(86400000);
  const corrected = { ...a, front: "<p>訂正</p>" };
  const next = Collection.open(await buildDeck(level, [b, corrected]), sqlite);
  const same = next.note(two.id);
  assert.equal(same.guid, two.guid);
  assert.ok(same.row.mod > two.row.mod);
  const changed = next.note(one.id);
  assert.equal(changed.guid, one.guid);
  assert.equal(changed.row.mid, one.row.mid);
  assert.ok(changed.row.mod > one.row.mod);
  assert.equal(changed.field("Front"), "<p>訂正</p>");
  const card = original.data.cards.find(row => row.nid === one.id);
  const reordered = next.data.cards.find(row => row.nid === one.id);
  assert.equal(card.id, reordered.id);
  assert.notEqual(card.due, reordered.due);
});
