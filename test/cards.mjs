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

  const span = sentence({ translation: 'Trains come at <span class="highlight">every gap of</span> 3 minutes.' });
  assert.equal(span.back.split("\n")[0], "<p>Trains come at <strong>every gap of</strong> 3 minutes.</p>");

  const plain = sentence({ translation: 'Is it good? (<span data-gp-id="810">なら</span>)' });
  assert.equal(plain.back.split("\n")[0], "<p>Is it good? (なら)</p>");
});

test("preserve small annotations and their highlights without copying source styles", () => {
  const card = sentence({
    translation: 'Do you know where I am?<br><small style="color:blue">(<strong>question within a larger sentence</strong>)</small>'
  });
  assert.equal(card.back.split("\n")[0], "<p>Do you know where I am?<br><small>(<strong>question within a larger sentence</strong>)</small></p>");
});

test("style only marked speaker labels in Japanese and English", () => {
  const card = sentence({
    content: '娘：「明日だよ。」<br><span class="name-highlight extra" style="color:blue">母（はは）</span>：「____？」',
    answer: "ほんとう",
    kanji_answer: "本当（ほんとう）",
    translation: 'Daughter: “It’s tomorrow.”<br><span class="midlight">Mother</span>: “<strong>Really</strong>?”'
  });
  assert.equal(card.front, '<p>娘：「明日だよ。」<br><span class="speaker">母</span>：「<strong>本当</strong>？」</p>');
  assert.equal(card.back.split("\n")[0], '<p>Daughter: “It’s tomorrow.”<br><span class="speaker">Mother</span>: “<strong>Really</strong>?”</p>');
});

test("recognize speaker labels with curly quotes in the class name", () => {
  const card = sentence({
    content: '<span class="‘name-highlight’">先生（せんせい）</span>：「____休むんですか？」',
    answer: "なぜ",
    kanji_answer: null,
    translation: '<span class=‘name-highlight’>Teacher</span>: “<strong>Why</strong> are you taking the day off?”'
  });
  assert.equal(card.front, '<p><span class="speaker">先生</span>：「<strong>なぜ</strong>休むんですか？」</p>');
  assert.equal(card.back.split("\n")[0], '<p><span class="speaker">Teacher</span>: “<strong>Why</strong> are you taking the day off?”</p>');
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
  }, { rare_kanji_warning: "可き", casual_structure: "払う可き" });
  assert.equal(card.front, "<p><strong>払うべき</strong>だ。</p>");
});

test("use unanimous About kana for the same reading, ignoring counterexamples", () => {
  const tv = { ...example, content: "テレビを見る____見ていた。", answer: "ともなく", kanji_answer: "とも無（な）く" };
  const about = { ...tv, sentenceable_type: "Writeup", content: "聞く____聞いていた。", kanji_answer: "ともなく" };
  const cards = sentences({
    reviewable: { ...point, furigana: "とも無（な）く", casual_structure: "Verb + とも無く" },
    questions: [
      tv,
      { ...about, id: 9329 },
      { ...about, id: 9330, answer: "ともなしに", kanji_answer: "ともなしに" },
      { ...about, id: 9331, kanji_answer: tv.kanji_answer, extra_info: "Incorrect example" }
    ]
  });
  assert.equal(cards[0].front, "<p>テレビを見る<strong>ともなく</strong>見ていた。</p>");
  assert.equal(cards.length, 3);
});

test("keep unanimous About kanji even when the structure uses kana", () => {
  const price = { ...example, content: "２０００万円____です。", answer: "いか", kanji_answer: "以下（いか）" };
  const cards = sentences({
    reviewable: { ...point, casual_structure: "Amount + <strong>いか</strong>" },
    questions: [price, { ...price, id: 9329, sentenceable_type: "Writeup", content: "３人____。" }]
  });
  assert.equal(cards[0].front, "<p>２０００万円<strong>以下</strong>です。</p>");
});

test("keep each sentence's own kanji when About uses different kanji for the same reading", () => {
  const data = { ...example, content: "整数はデータ____の一つである。", answer: "がた", kanji_answer: "型（がた）" };
  const about = { ...data, sentenceable_type: "Writeup" };
  const cards = sentences({
    reviewable: { ...point, casual_structure: "Noun + <strong>がた</strong>" },
    questions: [
      data,
      { ...about, id: 9329, content: "犬____のロボット。" },
      { ...about, id: 9330, content: "星____に切ってください。", kanji_answer: "形（がた）" }
    ]
  });
  assert.equal(cards[0].front, "<p>整数はデータ<strong>型</strong>の一つである。</p>");
  assert.equal(cards[2].front, "<p>星<strong>形</strong>に切ってください。</p>");
});

test("use the structure when About mixes kana and kanji, even with a majority", () => {
  const answer = { ...example, content: "風邪____休んだ。", answer: "にかこつけて", kanji_answer: "に託（かこつ）けて" };
  const about = { ...answer, sentenceable_type: "Writeup" };
  const cards = sentences({
    reviewable: { ...point, casual_structure: "Noun + <strong>に<span>かこつけて</span></strong>" },
    questions: [
      answer,
      { ...about, id: 9329 },
      { ...about, id: 9330 },
      { ...about, id: 9331, kanji_answer: "にかこつけて" }
    ]
  });
  assert.equal(cards[0].front, "<p>風邪<strong>にかこつけて</strong>休んだ。</p>");
});

test("recognize a spelling split across markup and footnotes in the structure", () => {
  const card = sentence({
    content: "泳ぐ____。",
    answer: "ことができる",
    kanji_answer: "事（こと）が出来（でき）る"
  }, {
    casual_structure: "Verb + <strong>こと</strong><sup>(1)</sup> + が ＋ <strong>できる</strong>"
  });
  assert.equal(card.front, "<p>泳ぐ<strong>ことができる</strong>。</p>");
});

test("ignore incidental kana in example words and footnotes", () => {
  const dog = sentence({
    content: "犬は____。",
    answer: "おおきい",
    kanji_answer: "大（おお）きい"
  }, { casual_structure: "おおき<strong>い</strong>, おいし<strong>い</strong>" });
  assert.equal(dog.front, "<p>犬は<strong>大きい</strong>。</p>");

  const pattern = sentence({
    content: "この文____を使う。",
    answer: "けい",
    kanji_answer: "型（けい）"
  }, { casual_structure: "Noun + <strong>がた</strong><sup>(1)</sup><br><sup>(1)</sup> けい" });
  assert.equal(pattern.front, "<p>この文<strong>型</strong>を使う。</p>");
});

test("use the supplied kana answer for optional parts even without an annotated reading", () => {
  const card = sentence({
    content: "若さ____失敗した。",
    answer: "ゆえに",
    kanji_answer: "故に"
  }, { casual_structure: "Noun + <strong>ゆえ</strong> + （に）" });
  assert.equal(card.front, "<p>若さ<strong>ゆえに</strong>失敗した。</p>");
});

test("keep kanji when the structure lists both spellings, regardless of the heading", () => {
  const card = sentence({ content: "３人____。", answer: "いか", kanji_answer: "以下（いか）" }, {
    furigana: "いか",
    casual_structure: "Amount + <strong>以下（いか）</strong><br>Amount + <strong>いか</strong>"
  });
  assert.equal(card.front, "<p>３人<strong>以下</strong>。</p>");
});

test("ignore the same kanji in an unrelated word", () => {
  const card = sentence({
    content: "それは理由____言（い）い訳ですよね？",
    answer: "というより",
    kanji_answer: "と言（い）うより"
  }, { casual_structure: "Noun + <strong>というより</strong>" });
  assert.equal(card.front, "<p>それは理由<strong>というより</strong>言い訳ですよね？</p>");
});

test("carry About kana across conjugations without changing unrelated kanji", () => {
  const basic = { ...example, content: "泳ぐ____。", answer: "ことができる", kanji_answer: "事（こと）が出来（でき）る" };
  const polite = {
    ...example,
    id: 9329,
    content: "____か？",
    answer: "およぐことができます",
    kanji_answer: "泳（およ）ぐ事（こと）が出来（でき）ます"
  };
  const about = { ...basic, id: 9330, sentenceable_type: "Writeup", kanji_answer: "ことができる" };
  const cards = sentences({ reviewable: point, questions: [polite, basic, about] });
  assert.equal(cards[1].front, "<p><strong>泳ぐことができます</strong>か？</p>");
});

test("let explicit kanji in the structure or another About form block inferred kana", () => {
  const basic = { ...example, content: "彼は「行く」____。", answer: "という", kanji_answer: "と言（い）う" };
  const about = { ...basic, id: 9329, sentenceable_type: "Writeup", kanji_answer: "という" };
  const past = { ...basic, id: 9330, answer: "といった", kanji_answer: "と言（い）った" };
  const questions = [basic, about, past];
  const reviewable = { ...point, casual_structure: "Phrase + <strong>と言った</strong>" };
  const expected = "<p>彼は「行く」<strong>と言った</strong>。</p>";
  assert.equal(sentences({ reviewable: point, questions })[2].front, "<p>彼は「行く」<strong>といった</strong>。</p>");
  assert.equal(sentences({ reviewable, questions })[2].front, expected);

  const other = { ...about, id: 9331, content: "春____桜だ。", answer: "といえば", kanji_answer: "と言（い）えば" };
  const cards = sentences({ reviewable: point, questions: [...questions, other] });
  assert.equal(cards[2].front, expected);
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

test("recover About targets even when only one version marks the speaker", () => {
  const about = {
    sentenceable_type: "Writeup",
    content: "先生：「本当だ。」",
    raw: '<span class="midlight">先生</span>：「本当<span data-gp-id="810">だ</span>。」',
    translation: '<span class="name-highlight">Teacher</span>: “It’s true.”'
  };
  const card = sentence(about);
  assert.equal(card.front, '<p><span class="speaker">先生</span>：「本当<strong>だ</strong>。」</p>');
  assert.equal(card.back.split("\n")[0], '<p><span class="speaker">Teacher</span>: “It’s true.”</p>');

  const other = sentence({
    ...about,
    content: '<span class="midlight">先生</span>：「本当だ。」',
    raw: '先生：「本当<span data-gp-id="810">だ</span>。」'
  });
  assert.equal(other.front, "<p>先生：「本当<strong>だ</strong>。」</p>");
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
