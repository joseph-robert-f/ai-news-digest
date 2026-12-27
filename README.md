# AI News Digest

A small static website that surfaces the **latest AI news digest** on the front
page, with a browsable archive of every past digest.

**Live site:** https://cup-of-joe.net/
(the setup is in [One-time setup](#one-time-setup) and in
[custom-domain-migration.md](custom-domain-migration.md))

## How it works

Each digest is a self-contained HTML file stored under
`YEAR/Month/Week range/…html`. A tiny build step scans those files and writes
`digests.json`, a manifest the website reads to decide what the latest digest is
and to render the archive.

| File | Purpose |
| --- | --- |
| `index.html` | Landing page — loads the **newest** digest in a frame. Supports `?date=YYYY-MM-DD` to deep-link a specific day. |
| `archive.html` | Browse every digest, grouped by month, newest first. Search with the box or with `?q=chip+export`. |
| `digests.json` | Generated manifest (date, title, path, summary for each digest). |
| `changes.json` | Statements on the site that are no longer true, each with what is true now and a source. |
| `scripts/build-manifest.mjs` | Regenerates `digests.json` from the digest HTML files. |
| `scripts/build-feed.mjs` | Makes `feed.xml` (RSS, the newest 30 editions) and `search.json` (for the archive search). Only the deploy runs it. |
| `assets/`, `favicon.ico` | The site icon and the picture that a shared link shows. |
| `scripts/published-stories.mjs` | Lists the stories of the last 14 days, so a run does not repeat one by accident. |
| `scripts/lab-feeds.mjs` | Lists recent posts from the main AI labs (sources in `scripts/feeds.json`). |
| `scripts/hacker-news.mjs` | Lists the AI threads with the most points on Hacker News, and the first comments and replies of a thread. |
| `scripts/check-edition.mjs` | Checks an edition before it goes live (limits in `scripts/edition-rules.json`). |
| `templates/digest-template.html` | Starting point for a new digest. |
| `docs/scheduled-task-prompt.md` | The prompt of the scheduled task that writes the daily digest. |
| `.github/workflows/build.yml` | On every push to `main`: check the newest edition, regenerate the manifest, the feed and the search data, and deploy to GitHub Pages. |
| `.github/workflows/edition-watch.yml` | Opens one issue if today's edition is not deployed by about 07:05 US Eastern. It reads GitHub's deploy records, because Cloudflare refuses automated visitors to the site. |

The date for each digest is read from its `<title>` (`AI News Digest — D Month
YYYY`). The deploy stops if the file name has a different date. The archive
preview comes from each file's `<meta name="description">`.

## Design: a 3 to 5 minute executive read

`templates/digest-template.html` is a minimalist "executive brief" layout:

- **At a glance** — the whole day in about 30 seconds.
- **Top stories** — three deep stories. Each says what happened, what is new, why
  it matters, who disagrees and what to watch.
- **In brief** — four to six short stories.
- **Hacker News watch** — three to five threads, with what developers say in them. The
  section is left out on a day when Hacker News does not answer.
- **Watch list** — the next events, with dates.

All the text is visible, and each story ends with its sources. `CLAUDE.md` holds
the lengths and the rules, so this file does not repeat them.

The masthead reads **"Latest AI news and noteworthy updates"**. Keep story dates
visible, mark continuing stories as "Ongoing", and label older background when
useful.

## Changed since you read it

The front page shows a thin strip above the brief when something that this reader read
here is no longer true: what the site said, what is true now, and the source. An old
edition that is out of date shows the same note when you open it on the site.

- **Data:** `changes.json`. The daily run adds a line only when a new fact makes an earlier
  statement wrong. The fact-checker tests each new line, and `check-edition.mjs` tests the
  dates, the numbers and the links.
- **Reading record:** an edition counts as read after 10 seconds in view. The record stays
  in the reader's browser (`localStorage`, key `digest-reading`). The site does not get it.
- **Without a record** (a new device, or a browser that deleted it), the **Changes** button
  asks for the date of the last visit. A link such as `?since=2026-12-12` does the same.
- **Limit:** the note does not show on a page that you open with "Open full" or "Open
  standalone", because the site does not change published editions.

## Adding a new digest (no PR needed)

1. Copy `templates/digest-template.html` to the right folder, e.g.
   `2026/June/15 June - 21 June/16 June AI News Digest Report.html`.
   (The file name starts with the date, as `16 June …` or `2026-06-16 …`.)
2. Fill in the content. **Make sure the `<title>` has the correct
   `D Month YYYY` date** — that is what the site sorts on.
3. Run `node scripts/check-edition.mjs` and correct what it reports.
4. Commit straight to `main` and push.

The GitHub Action regenerates `digests.json` and redeploys, so the new digest
becomes the front-page "latest" automatically.

## What stops a bad edition

`check-edition.mjs` sorts problems into two groups:

- **STOP:** a wrong or duplicate date, a blank page, or code that is not in the
  template. The deploy uses the same check. If it fails, the live site stays as
  it is. If today's edition is then missing at 07:05 US Eastern,
  `edition-watch.yml` tells you once.
- **FIX:** a short page, too few sources, a repeat, an aggregator link, or a
  number that is not in the research notes. The daily run repairs these at most
  two times, then publishes.

**When you merge a change to the style or script code in the template,** set
`checkAfter` in `scripts/edition-rules.json` to the date of the newest edition on
`main` at that time. The check compares only later editions with the new template.
With an older date, the deploy stops until the next edition.

## One-time setup

1. **Enable GitHub Pages:** repo **Settings → Pages → Build and deployment →
   Source: GitHub Actions**.
2. Push to `main` (or run the workflow manually from the **Actions** tab). The
   site deploys to https://cup-of-joe.net/.

`main` has no branch protection, so direct commits work today — no PR workflow
required.

## Regenerating the manifest locally (optional)

```bash
node scripts/build-manifest.mjs
```

To try the feed and the full search locally, also run `node scripts/build-feed.mjs`. Git
ignores its two files. Without them, the search covers only titles and summaries.

The committed `digests.json` is also rebuilt in CI on every deploy, so editing
it by hand is never necessary.

To run all the tests locally:

```bash
node --test scripts/*.test.mjs .github/scripts/*.test.mjs
```

Pull requests run these tests and the deploy check, without deploying the site.
