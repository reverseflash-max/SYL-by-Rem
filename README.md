# SYL by Rem

Remember everyone in the book you are reading.

SYL is one map of the cast and how they connect. It grows as you read,
with almost no typing: photograph a page and tap the names, say "Mara is
Tomas's sister", paste a cast list, or just add a name. People you have
not seen for many chapters fade on the map, so it shows the cast and the
state of your memory of the cast.

It never looks anything up. The app has no internet permission, so it
cannot spoil the ending. Anything you added is always shown to you;
only imported facts from chapters you have not reached wait behind your
ribbon, counted but never named.

Built for the SYL challenge: Vikram asked Rem and Igris to rebuild SYL
from scratch, scored out of 100, below 70 fails. The five answers are in
[docs/ANSWERS.md](docs/ANSWERS.md), the honest weak list is in
[docs/WEAK.md](docs/WEAK.md), and the roast is in
[docs/ROAST.md](docs/ROAST.md).

## Install

Download `syl-by-rem.apk` from the latest release and sideload it. It
installs beside the original SYL and SYL 2 as "SYL by Rem"
(`app.syl.rem`) and does not touch their data.

First run offers a sample cast: *The Ninth Ferry*, an invented book with
72 people at chapter 40 of 60, so the map can be judged at full size.

## Build

Needs JDK 17 and the Android SDK (platform 35).

Fonts are fetched by CI from Google Fonts (OFL) rather than stored in
git; for a local build, put Spectral Regular, SemiBold and Italic plus
Archivo into `app/src/main/assets/www/fonts/` first.

```
gradle assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

The Android shell is plain Java in
`app/src/main/java/app/syl/rem/MainActivity.java`. The app itself lives
in `app/src/main/assets/www/`: `core.js` holds the logic that matters
(adding people, connections, spoiler rules, name spotting, fading ink)
with no DOM in it, so the same file runs in the app and in the tests.

```
node tests/core.test.js
```

## How it is put together

- `core.js`: library shape, spoiler rule, duplicate-safe adding,
  connections, name spotting from a page, spoken-sentence parsing,
  fading ink, reading log.
- `app.js`: screens (Books, Cast, Year, Settings), the map, sheets,
  capture flows. Plain words only: Books, Cast, Year, Someone new.
- `sample.js`: the invented sample cast.
- `MainActivity.java`: atomic library file, camera plus on-device text
  reading (ML Kit, bundled, offline), speech recognition, backup
  export and import, shared-text intake, material-coloured system bars.

Fonts: Spectral and Archivo, SIL Open Font License, bundled in the app
(licences in `docs/`). No accounts, no cloud, no analytics, no internet
permission.
