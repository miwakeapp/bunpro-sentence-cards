import * as crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";

export function mapLimited(items, fn) {
  return Readable.from(items).map(fn, { concurrency: 4 }).toArray();
}

// Bunpro sometimes serves a temporary error inside an HTTP 200 page.
// Parse and check the payload as part of the retryable operation.
async function download(url, parse, etag) {
  const headers = { "User-Agent": "bunpro-sentence-cards" };
  if (etag) {
    headers["If-None-Match"] = etag;
  }
  for (let attempt = 0; ; ++attempt) {
    let response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
      if (etag && response.status === 304) {
        return;
      }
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
    // The About text determines which questions are current. Bunpro can
    // return obsolete questions or omit ones the text still references.
    const ids = new Set(questions.map(q => q.id));
    const aboutIds = new Set();
    for (const { body } of included.writeups) {
      for (const [, value] of body.matchAll(/data-study-question=["'](\d+)["']/g)) {
        const id = Number(value);
        if (!ids.has(id)) {
          throw new Error(`Missing About question ${id} for ${point.slug}`);
        }
        aboutIds.add(id);
      }
    }
    return {
      reviewable,
      questions: questions.filter(q => q.sentenceable_type !== "Writeup" || aboutIds.has(q.id))
    };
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

async function readCachedAudio(path) {
  let data;
  try {
    data = await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    return;
  }

  // Older entries contain only the MP3. Try S3's common single-part ETag
  // and let the server confirm it before reusing the recording.
  if (isMP3(data)) {
    return { bytes: data, etag: `"${crypto.hash("md5", data)}"`, legacy: true };
  }

  const newline = data.indexOf("\n");
  if (newline < 1) {
    return;
  }
  const bytes = data.subarray(newline + 1);
  const etag = data.toString("latin1", 0, newline);
  // Only send a single quoted entity tag. A wildcard would match any recording.
  if (isMP3(bytes) && /^(?:W\/)?"[\x21\x23-\x7E\x80-\xFF]*"$/u.test(etag)) {
    return { bytes, etag };
  }
}

async function cachedAudio(url) {
  const path = `.cache/media/${crypto.hash("sha256", url)}`;
  const cached = await readCachedAudio(path);
  const update = await download(url, async response => {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!isMP3(bytes)) {
      throw new Error("Unexpected media format");
    }
    return { bytes, etag: response.headers.get("ETag") ?? "" };
  }, cached?.etag);
  const { bytes, etag } = update ?? cached;
  if (update || cached.legacy) {
    // Replace the ETag and the MP3 together, even if a build is interrupted.
    await mkdir(".cache/media", { recursive: true });
    await writeAtomic(path, Buffer.concat([Buffer.from(`${etag}\n`, "latin1"), bytes]));
  }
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

export async function recording({ id, audioURLs }, warn = console.warn) {
  for (const url of audioURLs) {
    try {
      return await audioFile(url);
    } catch (error) {
      if (![403, 404, 410].includes(error.status)) {
        throw error;
      }
      warn(`Question ${id} audio returned HTTP ${error.status} at ${url}`);
    }
  }
}
