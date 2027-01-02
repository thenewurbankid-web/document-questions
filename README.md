# Document questions

Add files, see what became facts, and ask questions. Everything runs in the browser. There is no server, and files never leave the computer. AI models are optional: nothing is downloaded until you press a button that shows the size.

## Run it

- **GitHub Pages:** push this folder to the `main` branch, then choose Settings, Pages, Source: GitHub Actions. The included workflow tests, builds and publishes the site.
- **On your computer:** `npm install`, then `npm run dev`. The built site is `dist/`. It needs a web server, such as `python3 -m http.server`, because browsers do not start background workers from a file opened directly.

A GitHub Pages site is normally public. Keep your documents, and any facts exported from them, out of this repository.

## How it works

1. Files are read: PDF (pdfplumber under Pyodide), scans and pictures (Tesseract), Excel, CSV, Word, text, zip.
2. Tables and "Label: value" lines become sentences in Attempto Controlled English (ACE). Header names become the properties. A *reading guide* (`public/guides/*.json`, or any `*.guide.json` you add) can describe a family of documents in more detail.
   Plain sentences ("Asha Rao sold plot 12 to Ravi Kumar on 3 March 2024.") become suggested facts, using compromise. They count only after you accept them.
3. Attempto's own parser (APE) reads the sentences inside SWI-Prolog, compiled to WebAssembly. Prolog finds the matching records and the sentences behind each one. Counting and adding up is done on those records in plain code.
4. You ask in the chat. Typing mistakes are repaired with everyday question words and the words your files use. Questions about records (count, total, list, group, look up, compare, what is missing) are answered by the rules. Anything else is looked up in the words of every file, and the chat shows the matching parts with a link to each.
5. The chat can also change things: tell it a fact ("mark order 1002 as delivered"), or a rule ("orders with a price over 3000 are large"). It shows what it would save, and for a rule which records change. It saves only after a yes.

Facts and rules are shown in plain English. "Show the strict ACE sentences" switches to what the reasoner reads.

## The pages

- **Home:** the chat in the middle, files beside it as cards.
- **Chat:** the conversation on its own, with past chats and searches beside it. Files, tagging, facts and tables open inside it.
- **A file:** tag any region or any words, give it a name and facts, and check what the columns of a table mean. Files with the same headings are then read the same way.
- **More:** search with filters, a table, facts as cards with "group by", suggestions and doubts.

Files, facts, chats and searches are kept in the browser's own storage. Add `?space=name` to the address to try something without touching them.

Every form has labelled fields, so a browser assistant such as Claude in Chrome can fill them in. An assistant sends what it reads on the page to its own service.

## Optional AI models

They need a browser with WebGPU (recent Chrome on a computer or a newer Android phone). Without it the buttons are replaced by a note, and everything else works. Model files come from Hugging Face and, for WebLLM, GitHub. They are kept in the browser until you remove them.

- **Numbers on a picture** (Transformers.js, Qwen3.5 0.8B or 2B, 0.7 or 1.8 GB). After "Find shapes", the model reads the number in each outline. Numbers in a row usually go up or down by one, so a row is filled in only when one count clearly fits the readings. Other outlines stay open and show what the model read.
- **Long sentences** (WebLLM, Qwen3.5 2B, 1.1 GB). The model splits a long sentence into short ones. Short sentences with a name or number that is not in the original are dropped. The ordinary sentence reader turns the rest into suggestions to accept, fix or reject.
- **Questions in your own words** (the same WebLLM model). When the chat can't read a question, the model picks the plain question that means the same. You confirm it, and the rules work out the answer.
- **Answers from the files** (the same model). The model reads only the parts the search found. Each line must name its part, and a line with a name or number that is not in that part is dropped.
- **Rules and column names** (the same model). The model picks which records a rule means from a list made of your own fields, or suggests plain names for the columns. You confirm both.

Sizes need no model: type the sizes written on the picture, such as "30 x 40, 40 x 40", and each outline gets the nearest one.

## Areas no file states

Some answers are worked out from other areas, such as "calculate area for roads": roads are what is left of the land once the plots and the parks are taken out. A *need* (`public/needs/*.json`) describes one such sum as data: the whole, the parts and the others, and the record types that hold them.

The chat asks for one missing thing at a time. When it doesn't have the whole, it shows the picture in the chat, open for tagging, with the tag's name and "area" already filled in. You draw a box around where the total is written and type what it says, or type the area in the chat ("4.2 acres") and say yes. Either way it is kept as a fact of that file, so it is asked only once. It then asks which records hold the plot areas, and whether there are parks or open spaces. Those answers are kept too.

The sum is done in code, in the unit most parts use, with acres, square yards, square feet, cents, guntas, hectares and square metres converted. A plot that appears in several deeds is counted once. Deeds that name no plot are counted on their own, and the answer says so. Each line of the answer links to the facts behind it. No model reads or guesses a number.

## Conversations

Messages can go on from the last answer: "how many of those are delivered", "who bought them", "what about Ravi", "only in April", "open the second one", "what is its price". The reply always says how it was read, and "I meant a new question" asks it on its own. On the Chat page, "What I understand" shows what is being asked, what "those" means, which filters count and what is unclear. Changing a line there asks the question again. All of it is worked out from the chat itself, so it still works after reopening an old one.

When a figure is missing, the chat asks where to find it, opens that picture or page in the conversation, and goes back to the question once you have marked it. You can also just type the figure.

When it doesn't know a describing word, as in "find open orders", it asks how to tell, shows which records your explanation covers, and uses it once or keeps it as a rule.

## Questions your files don't answer

The chat first says that the files don't mention it. You can then ask elsewhere, and the answer is marked as not from your files. With the model on, "Ask the AI anyway" answers from the model's own memory, which is often wrong about names. "Search Wikipedia" shows the words it will send and sends only those, when you press it or ask for it ("search wikipedia for ..."). Neither kind of answer is saved as a fact.

You can also add an `.ace.txt` file with one ACE sentence or rule on each line.

## What it does not do yet

- Without the optional model, long or complicated sentences are not turned into facts. Neither are conditions, negations, duties and sentences about "it" or "she". They stay highlighted, and you can select words and add the fact by hand.
- Tables in scanned pages are read as words, not as tables.
- Without the optional model, handwriting is mostly not read. Areas measured on a picture are estimates.

## Parts

APE (LGPL-3.0, see `public/engine/LICENSE-APE.txt`; its unmodified Prolog source is packed in `public/engine/ape.json`), SWI-Prolog (`swipl-wasm`), Pyodide, pdfplumber, PDF.js, Tesseract.js, OpenCV.js, Annotorious, Effect, React, React Query Builder, Downshift, Tabulator, MiniSearch, compromise, Papa Parse, read-excel-file, mammoth, fflate, idb-keyval, Transformers.js with ONNX Runtime, WebLLM.

Written for this tool: `public/engine/reason.pl` (from APE's output to Prolog facts), `src/core` (tables to sentences, name matching, the question flows) and the screens in `src/ui`.

`scripts/pack-engine.mjs` rebuilds the packed engine after a change to `reason.pl`.
