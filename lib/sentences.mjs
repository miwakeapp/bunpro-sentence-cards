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

const annotatedKanji = /([\p{Script=Han}々]+)（([^）]+)）/gu;

function answerHints(point, questions) {
  const blanks = questions.filter(q => q.content.includes("____") && q.answer?.trim() && q.kanji_answer?.trim());

  // About can use different kanji for the same reading (型 and 形 for がた).
  // Use it to decide whether to use kanji, leaving the choice to each sentence.
  const about = new Map();
  for (const question of blanks) {
    if (question.sentenceable_type === "Writeup") {
      const script = /\p{Script=Han}/u.test(question.kanji_answer) ? "kanji" : "kana";
      about.getOrInsertComputed(question.answer.trim(), () => new Set()).add(script);
    }
  }

  // If About uses ことができる, an Example with 事（こと）が出来（でき）る
  // tells us which kanji to avoid in other forms like 事が出来ます.
  const kanaTerms = new Set();
  const kanjiTerms = new Set();
  for (const question of blanks) {
    const scripts = about.get(question.answer.trim());
    if (scripts?.size === 1) {
      const terms = scripts.has("kana") ? kanaTerms : kanjiTerms;
      for (const term of question.kanji_answer.match(annotatedKanji) ?? []) {
        terms.add(term);
      }
    }
  }

  // Join the parts of patterns like 必要 + が + ある, keeping line breaks
  // between patterns. Parentheses mark optional parts or numbered footnotes.
  const pattern = render(point.casual_structure ?? "", { keepStrong: true }).replace(/\(\d+\)|[\s+＋()（）]/gu, "");
  const structure = pattern.replace(/<\/?strong>/gu, "");
  const highlighted = Array.from(pattern.matchAll(/<strong>(.*?)<\/strong>/gu), match => match[1]);
  const rare = point.rare_kanji_warning?.split("・").filter(Boolean) ?? [];
  return { about, structure, highlighted, rare, kanaTerms: kanaTerms.difference(kanjiTerms) };
}

function chooseAnswer(question, { about, structure, highlighted, rare, kanaTerms }) {
  const kana = question.answer?.trim();
  const written = question.kanji_answer?.trim();
  if (!written || written === kana) {
    return kana;
  }

  // In `おおき<strong>い</strong>`, only the ending is part of the grammar
  // pattern. The example doesn't tell us to spell 大きい in kana.
  const plain = stripReadings(written);
  const scripts = about.get(kana);
  const kanaInStructure = kana && structure.includes(kana);
  const kanjiInStructure = structure.includes(plain);
  const useKana = scripts?.size === 1 ? scripts.has("kana") :
    kanaInStructure && !kanjiInStructure &&
    written.matchAll(annotatedKanji).every(([, , reading]) => highlighted.some(text => text.includes(reading)));
  if (useKana) {
    return kana;
  }

  // Only infer from another form when neither source covers the whole answer.
  const inferKana = !scripts && !kanaInStructure && !kanjiInStructure;
  return written.replace(annotatedKanji, (match, base, reading) => {
    if ((inferKana && kanaTerms.has(match)) || rare.some(word => word.includes(base) && plain.includes(word))) {
      return reading;
    }
    return base;
  });
}

// Rebuild only the markup used on the cards. Both sections can have several
// blanks, extra highlighted words, or a fully written sentence with no blank.
function render(html, { pointId, answer, keepStrong = pointId !== undefined, keepFormatting = pointId !== undefined } = {}) {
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
    const classes = node.tagName === "span" ?
      node.attrs.find(attr => attr.name === "class")?.value.split(/\s+/u) ?? [] : [];
    const highlight = !highlighted && (
      (keepStrong && (node.tagName === "strong" || classes.includes("highlight"))) ||
      (pointId !== undefined && pointIds?.split(/[,\s]+/u).includes(String(pointId)))
    );
    const content = node.childNodes?.map(child => visit(child, highlighted || highlight)).join("") ?? "";
    if (highlight && content) {
      return `<strong>${content}</strong>`;
    }
    if (keepFormatting && node.tagName === "small" && content) {
      return `<small>${content}</small>`;
    }
    // In some N5 dialogues the curly quotes are part of the class name.
    if (keepFormatting && !highlighted && content &&
        (classes.includes("name-highlight") || classes.includes("‘name-highlight’") || classes.includes("midlight"))) {
      return `<span class="speaker">${content}</span>`;
    }
    return content;
  }
  return visit(parseFragment(html)).replace(/\s+/gu, " ").trim();
}

// Look for usage notes, since a translation can itself discuss “unnatural behavior”.
function isCounterexample(question) {
  function isWarning(note) {
    return /^incorrect(?:[,.!]|$| (?:example|conjugation|Japanese)\b)/iu.test(note) ||
      /\b(?:unnatural|ungrammatical)(?: Japanese| sentence| kanji choice)?(?:[,.!]|$)/iu.test(note);
  }

  const text = render(`${question.content} ${question.translation}`);
  const notes = text.matchAll(/[(（]([^()（）]+)[)）]/gu);
  return isWarning(question.extra_info?.trim() ?? "") || notes.some(([, note]) => isWarning(note.trim()));
}

export function sentences({ reviewable: point, questions }) {
  const label = render(point.furigana || point.title);
  const meaning = render(point.meaning);
  if (!label || !meaning || !point.slug) {
    throw new Error(`Incomplete grammar point ${point.id}`);
  }
  const url = `https://bunpro.jp/grammar_points/${encodeURIComponent(point.slug)}`;
  const link = `<a lang="ja" href="${url}">${label}</a>: ${meaning}`;

  const included = questions.filter(question => {
    const { id, content, translation } = question;
    if (!Number.isSafeInteger(id) || !["GrammarPoint", "Writeup"].includes(question.sentenceable_type) ||
        !content?.trim() || !translation?.trim()) {
      throw new Error(`Invalid study question ${id} on ${url}`);
    }
    return !isCounterexample(question);
  });
  const hints = answerHints(point, included);
  return included.sort((a, b) => a.sentence_order - b.sentence_order || a.id - b.id).flatMap(question => {
    const { id, content, translation } = question;
    const answer = content.includes("____") ? chooseAnswer(question, hints) : undefined;
    let japanese = render(content, { pointId: point.id, answer: answer && render(answer) });
    if (!japanese.includes("<strong>") && question.raw && render(question.raw) === render(content)) {
      japanese = render(question.raw, { pointId: point.id });
    }
    // Bunpro displays the conjugations inside `[[…]]` alongside the answer.
    japanese = japanese.replace(/\s*\[\[(.*?)\]\]\s*/gu, "$1");
    const english = render(translation, { keepStrong: true, keepFormatting: true });
    if (!japanese || !english || japanese.includes("____")) {
      throw new Error(`Incomplete study question ${id} on ${url}`);
    }
    // About often pairs a target sentence with one illustrating a different construction.
    if (question.sentenceable_type === "Writeup" && !japanese.includes("<strong>")) {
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
