# 300 Traces / 300条痕迹

> **Updated 24 December 2026 — AI-compiled project record.** Start with the [current handoff and reproduction status](https://github.com/Anonymity00999/300-traces-template/blob/improvement/reader-review-20261224/docs/current-status.md). Older dated passages are historical evidence, not claims that every early feature or test is current.
## Public-safe architecture · 2026-08-30

The August sections describe the original prototype. See the current comparison below. It intentionally omits
private credentials and private operational records.

## Startup and graceful fallback

The entry HTML includes a minimal static opening. In normal use the application
replaces it immediately; if WeChat or an older in-app browser delays or blocks
the application script, visitors still see a clear way into the archive rather
than only the background. Optional copy cleanup also has an empty-value guard,
so one missing field cannot stop the page during startup.

## The core idea

300 Traces is a mobile-first reading archive. The first screen offers one quiet
encounter. A visitor can open the original source, mark a trace as read, move
through the dated 16–22 March 2026 layer, and optionally offer one reference
link for private review.

The language is organised around traces, encounters and receiving—not tasks,
rankings, social profiles or completion pressure.

## Three layers

### 1. Public reading layer

- Static React/Vite reader and bundled archive data.
- Bilingual Chinese/English interface, type filters and unread-first random
  encounter.
- Local reading state in `localStorage`.
- A bilingual “Messages / witnesses” footprint category points back to the
  live received area and keeps its participation count separate from the
  overall total, avoiding duplicate counting.
- Dated image, article and sound layers loaded as secondary material.
- The first readable trace does not wait for a database or community request.

### 2. Private studio layer

- Review queue, editable copy, link grouping and ordering, media management,
  backup and restore.
- Administrator-only access.
- Pending submissions, reading passes and private records never belong in the
  public build or public export.

### 3. Optional shared layer

- Public participation is submitted as a single link-based witness with a
  stable record ID.
- A submission is stored locally before the first network attempt, then retried
  in a controlled way when the network is temporarily unavailable.
- A reviewer must approve a record before it enters the small public index.
- The public index is sanitised and uses conditional refreshes to reduce repeat
  transfer.
- The storage provider is behind a provider-neutral API boundary so the reader
  can move from one regional service to another without changing the archive
  contract.

### Related encounters

- Earlier works and community-made projects live under one collapsed public
  “Related links” entrance.
- Links with the same `activityId` form one encounter group. The public reader
  shows the group once and places its different channel links
  beneath it as second-level entries.
- The private workspace can move an entire group, move a link within its group,
  change its Chinese/English title, change its category, or hide it without
  deleting the underlying record.

## Deployment shape

- The public reader is served from the root of your own domain.
- This is the address to use in invitations, QR codes and exhibition material;
  it is also the address currently used by the WeChat-accessible version.
- Vercel’s default project host, CloudBase’s default host and EdgeOne or other
  regional deployment addresses are infrastructure, migration or diagnostic
  endpoints. They are not separate public websites and should not be handed to
  visitors as alternate entrances.
- The static-first reader and reviewed archive data remain portable underneath
  this single public address. If the delivery provider changes later, the
  public URL should remain stable.
- A dynamic API must be explicitly bound before public submissions are
  described as active. If it is not bound, reading remains available as a
  reliable fallback.

## Data contract

Archive traces keep a stable `sourceId` and use `type: idea | article | answer`.
Each record can carry a title, excerpt, source label, source URL, author and
creation date. The current public contribution surface uses `witness`; older
`event`, `guestbook` and `media` records remain readable in the private library
and backup for compatibility, but are not presented as current public entry
forms.

Personal reading export uses schema version 2. It preserves the original
progress IDs and also materialises the encountered records: archive traces,
date-layer articles and images, approved events and sound, the moving-image
entrance, and related links. Each material includes a direct source URL where
one exists; local image/audio derivatives are included only as absolute asset,
playback or download URLs. The export is generated in the browser and remains
scoped to the current device and its anonymous reading pass. The early format excluded the pass. **Current personal exports contain the receipt code. Keep them private.**

Adding fields should be backwards-compatible. Display numbering is allowed to
change; reading history follows stable source identity instead.

## Growth boundary

The next safe scale steps are:

1. Keep the reader static-first and keep media out of the first-screen critical
   path.
2. Keep all contributions private until review, with duplicate-link checks and
   a lightweight abuse filter.
3. Add durable reading-pass backup only as an explicit opt-in.
4. Before inviting a large volume of photographs or audio, add quotas,
   thumbnails, dedicated object storage and a retention policy.
5. If regional and global public records are synchronised later, synchronise
   approved public records—not raw private queues.

## Download boundary

- The complete archive data package contains `trace-data-0.json`,
  `trace-data-1.json`, `trace-data-2.json`, title translations and the public
  data manifest. These are the article records used by the reader.
- The source snapshot contains the current reader, API boundary, data and
  public-safe materials, but no review key, private queue, reading pass or
  original upload.

## Release checks

The repository includes checks for TypeScript compilation, rendered markers,
content metadata, local image references and source-level network dependencies.
These checks are evidence of the built structure; they are not a substitute for
testing several real mobile networks in mainland China.

## Current architecture · 2026-12-24

The original runs the static React/Vite reader alongside a same-origin service backed by Workers and D1. It batches reading updates, keeps private feedback separate from approved contributions and lets its owner pause new submissions and feedback at `/review#manage`. Shared viewing is dormant.

The public template keeps the reader and optional private Blob service. Run it with your own domain, storage and review access. It provides contribution review and a private inbox. The intake panel and D1 service belong to the original. Shared viewing is off by default in both the template client and server.

### Sound and public media

The template lists 37 sound entries. Eight use local recordings and 21 point to streams hosted by their publishers. The remaining eight offer text and source links. Five CCTV editions and one programme from the National Gallery of Australia have new summaries. The SBS episode about welcoming a cat and the Chilean news programme keep their earlier text and sources. There is no audio download button in the reader. The original artwork keeps its two replacement recordings and its cat and dog artwork separate from the template.

The browser may cache 21 individually listed public files for a year. Each URL has a recorded content hash. Give changed files new URLs and update their references. Keep reader records, private messages and API responses outside this cache policy. A cached recording tells you nothing about whether reading history has synced.

### Reader records

Keep stable IDs across edits. Opening a media item records an encounter. Confirmed playback requires the player’s end event and played intervals covering the recording. This applies to the Vimeo main film and native audio. Bilibili, external navigation, seek-to-end and historical opening records cannot establish playback completion.

The receipt dialog puts the copy button beside the code. Restoring a saved code switches histories and keeps them separate. Under “Backup and import”, a reader can save a local JSON history backup without the code. Personal exports in TXT, HTML, CSV, Markdown or JSON include the code and may include submissions linked to it. An offline export can only draw on available local records. Import offers a preview and merges recognised history into the active code. It cannot transfer ownership of a submission or letter. No cloud recovery period has been confirmed.

### Operational checks

Test retries after interrupted submissions, approval, withdrawal and isolation between readers. Check audio on the networks the audience will use. Record the results for each release. Size the service using actual request counts, storage operations and peaks. Verify backup and restoration before promising continuity.
