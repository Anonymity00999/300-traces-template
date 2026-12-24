# 300 Traces / 300条痕迹

> **Updated 24 December 2026 — AI-compiled project record.** Start with the [current handoff and reproduction status](../../docs/current-status.md). Older dated passages are historical evidence, not claims that every early feature or test is current.
## Public-safe architecture · 2026-08-30

This is a shareable description of the current release. It intentionally omits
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
  shows the group once and places its Zhihu, Notion or other channel links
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
scoped to the current device and its anonymous reading pass. It never includes
the pass itself, private review records or another participant's data.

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

**Implemented baseline:** Static-first React/Vite with separately loaded same-origin API and optional private Blob. Local history, responsive cover, cached/offline repeat reading, bilingual controls, separate media, floating captions and text-only fallback. Chinese is the initial locale; explicit English is remembered. Main and both bonus films have Bilibili/Vimeo links. Native reviewer has contribution and inbox views. Eligible recent local feedback links automatically; manual linking and old-submission scan UI are retired.

**Next architecture, not deployed:** Static/CDN delivery + local-first browser state + optional Workers/D1 service, batched sync, indexed/idempotent submissions, private review, cached approved public snapshots, independent backup and human-controlled management. Target at least 10,000 monthly visitors with zero added service fees where feasible, not guaranteed. Count actual provider quotas, traffic, CPU, rows, space, peak and regional reachability. Shared viewing is intended to stay dormant; legacy manual requests still exist, the default-off gate is a candidate. The original project remains in testing with no real reader records. Use your own accounts, domain, rights and credentials; test independent deployment.
