import { parseFragment } from "parse5";

// Besides kanji, Bunpro annotates letters, numbers and symbols like ％（パーセント）.
// Keep ordinary parentheticals, including optional words like （だ） after a reading.
function stripReadings(text) {
  return text.normalize("NFC").replace(
    /(?<=[\p{Script=Han}\p{Script=Latin}\p{Number}々〆ヶヵ％%℃．＆＠〜⇒]|一つ)（[\p{Script=Hiragana}\p{Script=Katakana}ー]+）/gu,
    ""
  );
}

function escapeHTML(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function chooseAnswer(question, point) {
  const kana = question.answer?.trim();
  const written = question.kanji_answer?.trim();
  if (!written) {
    return kana;
  }

  // Match repeated words (e.g. 必要なら in ____必要で). Otherwise follow
  // the display heading for a kana-only point, and avoid spellings Bunpro
  // marks as rare without losing kanji elsewhere, as in 払うべき.
  const rare = point.rare_kanji_warning?.split("・").filter(Boolean) ?? [];
  const plain = stripReadings(written);
  const kanaHeading = point.furigana?.trim().split("・").includes(kana);
  return written.replace(/([\p{Script=Han}々]+)（([^）]+)）/gu, (match, base, reading) => {
    if (question.content.includes(match)) {
      return base;
    }
    if (kanaHeading || rare.some(word => word.includes(base) && plain.includes(word))) {
      return reading;
    }
    return base;
  });
}

// Rebuild only the markup used on the cards. Both sections can have several
// blanks, extra highlighted words, or a fully written sentence with no blank.
function render(html, { pointId, answer, keepStrong = pointId !== undefined } = {}) {
  function visit(node, highlighted = false) {
    switch (node.nodeName) {
      case "#text": {
        const text = escapeHTML(stripReadings(node.value));
        if (!answer) {
          return text;
        }
        return text.replaceAll("____", () => highlighted ? answer : `<strong>${answer}</strong>`);
      }
      case "br":
        return "<br>";
      case "rt":
      case "rp":
      case "script":
      case "style":
        return "";
    }
    // A missing closing quote sometimes leaves `data-vocab-id=` after the ID.
    const pointIds = node.attrs?.find(attr => attr.name === "data-gp-id")?.value;
    const highlight = !highlighted && (
      (keepStrong && node.tagName === "strong") ||
      (pointId !== undefined && pointIds?.split(/[,\s]+/u).includes(String(pointId)))
    );
    const content = node.childNodes?.map(child => visit(child, highlighted || highlight)).join("") ?? "";
    return highlight && content ? `<strong>${content}</strong>` : content;
  }
  return visit(parseFragment(html)).replace(/\s+/gu, " ").trim();
}

// Look for usage notes, since a translation can itself discuss “unnatural behavior”.
function isCounterexample(japanese, english, extraInfo) {
  function isWarning(note) {
    return /^incorrect(?:[,.!]|$| (?:example|conjugation|Japanese)\b)/iu.test(note) ||
      /\b(?:unnatural|ungrammatical)(?: Japanese| sentence| kanji choice)?(?:[,.!]|$)/iu.test(note);
  }

  const notes = `${japanese} ${english}`.replace(/<\/?strong>/gu, "").matchAll(/[(（]([^()（）]+)[)）]/gu);
  return isWarning(extraInfo?.trim() ?? "") || notes.some(([, note]) => isWarning(note.trim()));
}

export function sentences({ reviewable: point, questions }) {
  const label = render(point.furigana || point.title);
  const meaning = render(point.meaning);
  if (!label || !meaning || !point.slug) {
    throw new Error(`Incomplete grammar point ${point.id}`);
  }
  const url = `https://bunpro.jp/grammar_points/${encodeURIComponent(point.slug)}`;
  const link = `<a lang="ja" href="${url}">${label}</a>: ${meaning}`;

  return questions.toSorted((a, b) => a.sentence_order - b.sentence_order || a.id - b.id).flatMap(question => {
    const { id, content, translation } = question;
    if (!Number.isSafeInteger(id) || !["GrammarPoint", "Writeup"].includes(question.sentenceable_type) ||
        !content?.trim() || !translation?.trim()) {
      throw new Error(`Invalid study question ${id} on ${url}`);
    }
    const answer = content.includes("____") ? chooseAnswer(question, point) : undefined;
    let japanese = render(content, { pointId: point.id, answer: answer && render(answer) });
    if (!japanese.includes("<strong>") && question.raw && render(question.raw) === japanese) {
      japanese = render(question.raw, { pointId: point.id });
    }
    // Bunpro displays the conjugations inside `[[…]]` alongside the answer.
    japanese = japanese.replace(/\s*\[\[(.*?)\]\]\s*/gu, "$1");
    const english = render(translation, { keepStrong: true });
    if (!japanese || !english || japanese.includes("____")) {
      throw new Error(`Incomplete study question ${id} on ${url}`);
    }
    // About often pairs a target sentence with one illustrating a different construction.
    if (question.sentenceable_type === "Writeup" && !japanese.includes("<strong>")) {
      return [];
    }
    if (isCounterexample(japanese, english, question.extra_info)) {
      return [];
    }
    return [{
      id,
      front: `<p>${japanese}</p>`,
      back: `<p>${english}</p>\n<p>${link}</p>`,
      audioURLs: [question.female_audio_url?.trim(), question.male_audio_url?.trim()].filter(Boolean)
    }];
  });
}
