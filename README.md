# Bunpro Sentence Cards

A scraper that builds [Anki](https://apps.ankiweb.net/) decks full of Japanese sentence cards from [Bunpro](https://bunpro.jp/)'s corpus.

## The cards

For every grammar point, e.g., [からする](https://bunpro.jp/grammar_points/%E3%81%8B%E3%82%89%E3%81%99%E3%82%8B), the front of the card contains one of Bunpro's example sentences, e.g.,

> <span lang="ja">その靴買ったの？それって１５万**からする**やつでしょ？やばいね。</span>

and the back contains the English translation plus a link to the grammar point, e.g.:

> You bought those shoes? Those are the ones that cost 150,000 yen **or more**, aren't they? That's nuts.
>
> [からする](https://bunpro.jp/grammar_points/%E3%81%8B%E3%82%89%E3%81%99%E3%82%8B): About, Or more, Over, Starts at

Unlike Bunpro's default production-based-on-English-hints goal, these cards are meant to test understanding of the grammar points in the context of Japanese sentences, in the same way you would encounter them while reading.

## Recommended usage

This is not meant as a way to learn Japanese grammar points. You need to do that the hard way first: whether that's in class, from a textbook, or from Bunpro.

But once you've done so, you need some way to reinforce the grammar points, and spaced repetition via Anki is the ideal tool. Using Anki is [way more effective](https://community.bunpro.jp/t/bunpros-bad-srs-algorithm-is-discouraging/90066) than trying to use Bunpro's shitty spaced repetition system.

How, and in what order, to introduce new cards is up to you.

- The default deck order is by grammar point in [Bunpro's lesson order](https://bunpro.jp/grammar_points), so you'll see many sentences hitting the same point in a row. This might be what you want, with the caveat that you'll probably end up using "Easy" on sentences after the first few, and thus not see them as often.

- Or maybe you'd prefer to set the deck's [New Card Gather Order](https://docs.ankiweb.net/manual/deck-options#new-card-gather-order) to "Random cards", so that you get different grammar points every day.

- If you want to introduce cards for grammar points as you learn them, I suggest moving cards from an inactive silo deck into an active study deck, or mass-suspending everything at first, and unsuspending the cards you want to study.

If you're studying for the JLPT in particular, note that grammar points from previous levels are important too: e.g., [the N1 historically tests N2 and N3 grammar points more than "N1" grammar points](https://community.bunpro.jp/t/jlpt-n1-past-grammar-points-sorted-by-frequency/198100).

Note that there are roughly 2,000–4,000 cards per JLPT level, so if you're targeting a particular date, calibrate your [New cards/day](https://docs.ankiweb.net/manual/deck-options#new-cardsday) setting appropriately. For example, at 20 new cards per day, the N1 deck alone would take five months to completely drain. However, in my experience you can set "New cards/day" pretty high on these decks, as long as you've already learned the grammar points and are using "Easy" for any sentences that feel easy.

This tool is meant for the private use of Bunpro members, who appreciate the work the Bunpro team has done in creating the example sentence corpus, but want to review those sentences in Anki. Do not distribute the generated decks to others.

## How to build the decks

Install a recent [Node.js](https://nodejs.org/en/download) version. (The exact minimum supported is listed in [`package.json`](./package.json).) Then, from the terminal, run

```sh
npx bunpro-sentence-cards N1
```

You can then import `dist/Bunpro-N1.apkg` into Anki.

The available levels are `N5`, `N4`, `N3`, `N2`, `N1`, `Non-JLPT`, and `Kansai`. You can pass multiple levels in one run, or pass `all`; doing so will generate one package per level. Note that downloading and storing audio files can take significant disk space and bandwidth, up to 1 GiB per level.

## Details

Every sentence in Bunpro's corpus that targets a specific grammar point is included. This includes the ones from the "About" section of a grammar point, as well as the "Examples" that are used in Bunpro's shitty SRS mode.

All furigana is stripped, as this is aimed at more advanced learners.

The cards also include audio when available, which will automatically play when the back of the card is shown by default. You can disable autoplaying audio in your Anki deck settings. The female recording is prioritized when choosing what to download.

The cards bundle the [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) font, the same one that Bunpro uses. Otherwise, the card styling is very simple. You should feel free to customize the template's CSS to your liking.

## Rebuilds and updates

You can run the build command to regenerate the packages. This will pick up any changes by the Bunpro team since last time, including corrections to existing sentences or the addition of new sentences.

The cards have stable IDs corresponding to their Bunpro-provided sentence IDs, so re-importing a package over your current deck should update the cards without touching your review data. (Although, manual edits to the cards' contents can be overwritten.) This won't delete cards corresponding to sentences the Bunpro team has deleted.

If you customized the CSS, set [Update note types](https://docs.ankiweb.net/manual/importing/packaged-decks#updating) to "Never" during the import process to avoid having your customizations reset.

A rebuild will use already-downloaded data in `.cache/`, but will [check](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-None-Match) that it's up to date, so the cache can never cause you to get old results.
