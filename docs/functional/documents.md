# Documents

## Uploads

The api checks an upload in this order, so a file gets the first refusal that applies: validation, script detection and removal, supported Markdown, the Fingerprint and Duplicate ([Duplicates](#duplicates); refused before asking about scripts), same-name conflict, then the Pending Upload or the insert. The same-name check is part of the [Document lifecycle](#document-lifecycle); the steps are under [Upload flow](../non-functional/rag-pipeline.md#upload-flow).

### Validation

| Rule | Message |
|---|---|
| Extension is `.md` or `.markdown` (case-insensitive) | "Not a Markdown file" |
| Size ≤ 5 MB | "File exceeds 5 MB" |
| Not empty (after removing a BOM and whitespace) | "File is empty" |
| No NUL bytes | "File contains binary data" |
| Decodes as strict UTF-8 (a UTF-8 BOM is allowed) | "File is not UTF-8 encoded" |

Caddy refuses request bodies over 6 MB on `/api` before they reach the api.

**Why:** invalid input is refused with a message the user can act on, and each rule maps to one failure-mode test.

### Scripts

* The api parses the file with `markdown-it-py` (CommonMark) and finds `<script>` elements in raw HTML only, not in code blocks or inline code. Matching is case-insensitive and covers attributes and self-closing forms.
* A file with scripts becomes a **Pending Upload**, and nothing is indexed. The response asks: "This file contains N `<script>` elements (lines …). They will be removed before upload. Continue?". An unclosed `<script>` extends to the end of the file under CommonMark rules, so the dialog states how many lines will be removed.
* **Continue** stores only the sanitized text. **Cancel**, or no answer within one hour, discards the Pending Upload; confirming an expired one is refused, and the scheduler purges them ([Maintenance](../non-functional/services.md#maintenance)).
* The document view shows raw HTML as text, never rendered, in both its views ([Document view](../non-functional/frontend.md#document-view)), which also neutralises `onerror` attributes and `<iframe>`; a link to a `javascript:` URL stays text.

**Why:** executable content has no use in the product and never reaches storage, documentation examples in code stay untouched, and the user knows what is removed before it happens. The text-only viewer is defence in depth.

### Supported Markdown

The text without front matter is parsed with markdown-it-py (CommonMark, tables enabled) and split as at ingestion ([Ingestion](../non-functional/rag-pipeline.md#ingestion)).

* **Supported:** paragraphs, ATX headings outside block quotes and lists, block quotes, lists whose items hold one block at most, thematic breaks, and any inline Markdown. Syntax outside CommonMark (footnotes, math, admonitions) is read as the paragraph text it is.
* **Unsupported**, everything else: code blocks, tables, HTML blocks and comments, setext headings, headings inside block quotes or lists, nested lists, list items with several blocks, link reference definitions, and any character that is not printable but the line break. This is a list of what is allowed, so an element nobody thought of is refused too.
* **Check of the split.** The Chunks must hold, in order, every character of the text that is neither whitespace nor part of a heading line. A split that would lose, add or move text is refused, naming the line where the text first differs.
* Unsupported Markdown refuses the file with code `unsupported_markdown` and a message naming each kind of element with its lines, for example: "This file contains Markdown that is not supported yet: fenced code block (line 5), table (lines 12, 30). Remove or rewrite these parts and upload the file again." Nothing is kept: neither a Document nor a Pending Upload.

These limits are FM-36 to FM-50 in the [Failure-mode catalogue](failure-modes.md).

**Why:** LangChain's `MarkdownHeaderTextSplitter` reads the text line by line without parsing Markdown: it strips every line, also inside code blocks, takes any line starting with `#` and a space for a heading, also inside a code block or comment, and misses setext headings and headings inside block quotes or lists. A false heading files every following Chunk under a wrong heading path. Refusing what it cannot handle keeps the splitting to library code and turns silent damage into a clear message. The cost: many technical documents are refused, a Chunk's text is not an exact passage of the Document, and a refused file must be uploaded again once its Markdown is supported.

### Duplicates

The Fingerprint is computed on the sanitized text, front matter included:

1. Decode as strict UTF-8.
2. Remove a leading BOM.
3. Replace `\r\n` with `\n`.
4. Strip spaces and tabs at the end of every line.
5. Apply Unicode NFC normalization.
6. SHA-256 of the UTF-8 bytes.

It is stored in a `UNIQUE` column with a `fingerprint_version`. A unique-constraint violation means Duplicate, refused with "Same content as *X*, uploaded on *date*". Deleting a Document frees its Fingerprint. Near-duplicates (a small edit) are not detected.

**Why:** the same content saved by different editors differs only in BOM, line endings, trailing whitespace or Unicode form; an exact hash of the normalized text is deterministic and explainable, the database constraint settles concurrent identical uploads (FM-07), and `fingerprint_version` allows changing the rules and recomputing. No library does this normalization and hashing in one step, so it is the standard library plus a few lines.

### Front matter

* A valid YAML block (`---` … `---`) at the very start of the file is parsed and stored apart from the indexed text.
* A string `title` in it is the Document's display title; otherwise the file name is.
* The document view shows the front matter.
* Invalid YAML is ordinary text: it stays in the indexed content and the upload proceeds.

**Why:** metadata keys and values rarely answer Questions but often match queries spuriously, while a title helps users recognise Documents. Questions about front-matter values (for example tags) cannot be answered.

## Document lifecycle

Upload, list, delete and a guided replace; Documents have no versions.

* **Upload** creates a Document `pending`; the worker moves it to `processing`, then `indexed`, or `failed` with a reason ([Ingestion](../non-functional/rag-pipeline.md#ingestion)).
* **List** shows every Document with its status and failure reason; failed or stuck Documents offer **Retry**, and the list offers **Retry all failed**.
* **Same name.** Uploading a file named like a Document asks "A document named X already exists. Replace it?" with **Replace** and **Keep both**.
* **Replace** explains in a dialog that the current Document is deleted, the new file indexed, and past Answers will show it as deleted; then it deletes and uploads in one transaction.
* **Delete** asks for confirmation, stating how many Answers cite the Document, and removes in one transaction its text, Chunks and vectors, record-manager entries and the excerpts stored with past Citations.
* Past Answers keep their text. A Citation of a deleted Document shows a "Deleted document" label whose popover gives the deletion date, and a Conversation that cites one shows an alert with **Ask again with current documents**.
* The Documents page has a help panel explaining that there are no versions and how to update a Document.

**Why:** a small, explainable set of operations covers updating a Document without version history; deleted content can no longer be retrieved or quoted from stored excerpts, while Conversations stay readable and the UI explains consequences before they happen. Past Answer text may still paraphrase deleted content; the label makes that visible.
