# Document questions

Add files, see what became facts, and ask questions. Everything runs in the browser. There is no server and no AI model, and files never leave the computer.

## Run it

- **GitHub Pages:** push this folder to the `main` branch, then choose Settings, Pages, Source: GitHub Actions. The included workflow tests, builds and publishes the site.
- **On your computer:** `npm install`, then `npm run dev`. The built site is `dist/`. It needs a web server, such as `python3 -m http.server`, because browsers do not start background workers from a file opened directly.

A GitHub Pages site is normally public. Keep your documents, and any facts exported from them, out of this repository.

## How it works

1. Files are read: PDF (pdfplumber under Pyodide), scans and pictures (Tesseract), Excel, CSV, Word, text, zip.
2. Tables and "Label: value" lines become sentences in Attempto Controlled English (ACE). Header names become the properties. A *reading guide* (`public/guides/*.json`, or any `*.guide.json` you add) can describe a family of documents in more detail.
   Plain sentences ("Asha Rao sold plot 12 to Ravi Kumar on 3 March 2024.") become suggested facts, using compromise. They count only after you accept them.
3. Attempto's own parser (APE) reads the sentences inside SWI-Prolog, compiled to WebAssembly. Prolog finds the matching records and the sentences behind each one. Counting and adding up is done on those records in plain code.
4. The chat follows a fixed menu: count, total, list, look up, compare, gaps, add or fix a fact.

You can also add an `.ace.txt` file with one ACE sentence or rule on each line.

## What it does not do yet

- Long or complicated sentences are not turned into facts. Neither are conditions, negations, duties and sentences about "it" or "she". They stay highlighted, and you can select words and add the fact by hand.
- Tables in scanned pages are read as words, not as tables.
- Handwriting is mostly not read. Areas measured on a picture are estimates.

## Parts

APE (LGPL-3.0, see `public/engine/LICENSE-APE.txt`; its unmodified Prolog source is packed in `public/engine/ape.json`), SWI-Prolog (`swipl-wasm`), Pyodide, pdfplumber, PDF.js, Tesseract.js, OpenCV.js, Annotorious, Effect, React, React Query Builder, Downshift, Tabulator, MiniSearch, compromise, Papa Parse, read-excel-file, mammoth, fflate, idb-keyval.

Written for this tool: `public/engine/reason.pl` (from APE's output to Prolog facts), `src/core` (tables to sentences, name matching, the question flows) and the screens in `src/ui`.

`scripts/pack-engine.mjs` rebuilds the packed engine after a change to `reason.pl`.
