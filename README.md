# Bunpro sentence cards

Build Anki decks for personal study from [Bunpro’s grammar points](https://bunpro.jp/grammar_points). This project is intended for Bunpro members. The English grammar pages currently expose the sentence data publicly, so the script needs no account credentials. Keep the downloaded material and generated decks private.

## Build a deck

Use Node.js 26.1 or newer. From this directory, run

```sh
npm ci
npm run build -- N1
```

Open `dist/Bunpro-N1.apkg` in Anki to import it into `Bunpro::N1`. Anki can stay closed during the build. The script never connects to an Anki collection.

You can select several levels in one run. Each gets its own package.

```sh
npm run build -- N5 N4
npm run build -- Non-JLPT Kansai
npm run build -- all
```

`all` includes N5 through N1, Non-JLPT and Kansai. Start with one level if disk space or bandwidth is limited. The first N1 build downloaded about 600 MB of audio and wrote a roughly 440 MB package. Packaging happens in memory, one level at a time.

## Cards

The script makes one recognition card per selected sentence from **About** and **Examples**. The front shows the Japanese sentence. The back repeats it above the translation, a link to the grammar point and its meaning. All levels use the same two-field note type, `Bunpro Sentence`.

- The front highlights filled blanks, emphasized text and spans marked with the current grammar point’s ID. In **About**, the script skips sentences without any such highlight in Japanese. These usually illustrate a different construction, though this rule can also skip unmarked variants.
- The script skips sentences that Bunpro labels unnatural, ungrammatical or incorrect, even when the target is highlighted.
- The script strips reading annotations such as `語（ご）` and `％（パーセント）` while retaining ordinary parenthetical comments. It prefers Bunpro’s written answers, matches repeated kanji, and uses the heading and rare-kanji warnings to choose kana. These are heuristics.
- Anki plays one recording on the back unless automatic playback is disabled in your deck options. The script tries the female recording first and falls back to the male recording. If Bunpro lists no recording or the media server returns 403, 404 or 410 for every listed voice, the sentence still gets a card. The build reports audio coverage and warns about broken links.
- Each package includes Bunpro’s Japanese typeface, [Noto Sans JP](https://github.com/google/fonts/tree/66a36c8c94b1a5d992ee4e7f392fccfe4945767c/ofl/notosansjp). The repository contains the [font license](fonts/OFL.txt).

## Rebuilds and updates

Run the same command again and import the new package with Anki’s [default update settings](https://docs.ankiweb.net/manual/importing/packaged-decks). Note GUIDs come from Bunpro’s study question IDs. Corrections to the same ID update the existing note and preserve its card. A new source ID creates a new note. Bunpro occasionally assigns different IDs to the same text. Importing does not remove old notes or match cards made independently, even if their Japanese text is identical.

Each build fetches fresh grammar pages and checks cached recordings for updates. The script stores each recording and its ETag in `.cache/media/` so Bunpro can confirm an unchanged recording without sending the audio again. If Bunpro replaces a recording at the same URL, the next build picks up the change automatically.

Persistent network errors, incomplete page data or a whole level without any accessible recordings stop the build before replacing that level’s package. Rerun the command to reuse completed downloads.

Keep `.cache/*.json` between runs. These files track field hashes and modification times so Anki can distinguish a correction from an unchanged card. Deleting them makes all generated notes look newly edited on the next build. The card content, order and IDs are deterministic for the same inputs. Package timestamps can differ.

Run `npm test` for offline tests of extraction, formatting and package updates.
