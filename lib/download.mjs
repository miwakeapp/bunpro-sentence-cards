import * as crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";

export function mapLimited(items, fn) {
  return Readable.from(items).map(fn, { concurrency: 4 }).toArray();
}

// Bunpro sometimes serves a temporary error inside an HTTP 200 page.
// Parse and check the payload as part of the retryable operation.
async function download(url, parse) {
  for (let attempt = 0; ; ++attempt) {
    let response;
    try {
      response = await fetch(url, {
        headers: { "User-Agent": "bunpro-sentence-cards" },
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      return await parse(response);
    } catch (cause) {
      const status = response?.status;
      if (attempt === 3 || (status >= 400 && status < 500 && status !== 429 && status !== 408)) {
        const error = new Error(`Could not download ${url}`, { cause });
        error.status = status;
        throw error;
      }
      const retryAfter = Number(response?.headers.get("Retry-After")) || 0;
      await setTimeout(1000 * Math.max(retryAfter, 2 ** attempt));
    }
  }
}

export function grammarIndex() {
  return download("https://bunpro.jp/grammar_points", async response => {
    const html = await response.text();
    const match = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>(.*?)<\/script>/is);
    if (!match) {
      throw new Error("Missing Bunpro page data");
    }
    const { buildId, props: { pageProps: { grammarPoints } } } = JSON.parse(match[1]);
    if (!buildId || !Array.isArray(grammarPoints) || !grammarPoints.length) {
      throw new Error("Missing Bunpro grammar index");
    }
    return { buildId, grammarPoints };
  });
}

export function grammarPoint(buildId, point) {
  const slug = encodeURIComponent(point.slug);
  const url = `https://bunpro.jp/_next/data/${encodeURIComponent(buildId)}/en/grammar_points/${slug}.json?slug=${slug}`;
  return download(url, async response => {
    const { pageProps: { reviewable, included } } = await response.json();
    const questions = included?.studyQuestions;
    if (reviewable?.id !== point.id || reviewable.level !== point.level ||
        !Array.isArray(questions) || !questions.some(q => q.sentenceable_type === "GrammarPoint")) {
      throw new Error(`Missing or inconsistent grammar point data for ${point.slug}`);
    }
    // The About text references its examples separately. Catch truncated
    // question lists even when the Examples section is still populated.
    const ids = new Set(questions.map(q => q.id));
    for (const { body } of included.writeups) {
      for (const [, id] of body.matchAll(/data-study-question=["'](\d+)["']/g)) {
        if (!ids.has(Number(id))) {
          throw new Error(`Missing About question ${id} for ${point.slug}`);
        }
      }
    }
    return { reviewable, questions };
  });
}

export async function writeAtomic(path, bytes) {
  const temporary = `${path}.${crypto.randomUUID()}`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
}

function isMP3(data) {
  return data.length > 10 &&
    (data.toString("ascii", 0, 3) === "ID3" || (data.readUInt16BE() & 0xFFE0) === 0xFFE0);
}

async function cachedAudio(url) {
  const path = `.cache/media/${crypto.hash("sha256", url)}`;
  try {
    const bytes = await readFile(path);
    if (isMP3(bytes)) {
      return bytes;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
  const bytes = await download(url, async response => {
    const data = Buffer.from(await response.arrayBuffer());
    if (!isMP3(data)) {
      throw new Error("Unexpected media format");
    }
    return data;
  });
  await mkdir(".cache/media", { recursive: true });
  await writeAtomic(path, bytes);
  return bytes;
}

async function audioFile(url) {
  const { origin, pathname } = new URL(url);
  if (origin !== "https://dk3kgylsgq3k1.cloudfront.net" || !pathname.startsWith("/audio/")) {
    throw new Error(`Unexpected Bunpro audio URL ${url}`);
  }
  const bytes = await cachedAudio(url);
  return { name: `bunpro-${crypto.hash("sha256", bytes).slice(0, 24)}.mp3`, bytes };
}

export async function recording({ id, audioURLs }) {
  for (const url of audioURLs) {
    try {
      return await audioFile(url);
    } catch (error) {
      if (![403, 404, 410].includes(error.status)) {
        throw error;
      }
      console.warn(`Question ${id} audio returned HTTP ${error.status} at ${url}`);
    }
  }
}
