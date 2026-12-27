#!/usr/bin/env node
// Writes feed.xml (RSS, for feed readers) and search.json (for the search on
// archive.html). Only the deploy runs this. The two files are not in git, so a
// daily run does not have to know about them.
//
// Zero dependencies.

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, find, findAll, listEditions, longDate, readEdition, textOf } from './lib/digest.mjs';

export const SITE = 'https://cup-of-joe.net/';
const ITEMS = 30;

// XML 1.0 does not allow most control characters, also not as an entity.
const xml = (s) => String(s).replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The morning run starts at 05:30 US Eastern. In UTC, this is never later than the deploy.
const published = (date) => new Date(`${date}T09:30:00Z`).toUTCString();

// The oldest editions do not mark their stories, so take their headings. Their topic is a tag
// in the heading, without a space after it.
const heading = (h) => {
  const [tag, ...rest] = h.children;
  return tag?.attrs?.class === 'tag' ? `${textOf(tag)}: ${textOf({ children: rest })}` : textOf(h);
};
function read(edition) {
  const r = readEdition(edition.html);
  const headlines = r.stories.map((s) => s.headline).filter(Boolean);
  if (!headlines.length) headlines.push(...findAll(r.root, (n) => n.tag === 'h3').map(heading).filter(Boolean));
  const lede = textOf(find(r.root, (n) => (n.attrs.class || '') === 'lede')).replace(/^Top-line:\s*/i, '');
  return { date: edition.date, headlines, glance: r.glance, summary: r.description.replace(/\s+/g, ' ').trim() || lede };
}

export function buildFeed(editions) {
  const newest = editions.filter((e) => e.date).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, ITEMS).map(read);
  const list = (tag, items) => (items.length ? `<${tag}>${items.map((s) => `<li>${xml(s)}</li>`).join('')}</${tag}>` : '');
  const item = (e) => {
    const url = `${SITE}?date=${e.date}`;
    const content = `<p>${xml(e.summary)}</p>` + (e.glance.length ? `<h3>At a glance</h3>${list('ol', e.glance)}` : '')
      + (e.headlines.length ? `<h3>In this edition</h3>${list('ul', e.headlines)}` : '') + `<p><a href="${xml(url)}">Read the full brief</a></p>`;
    return `    <item>
      <title>${xml(longDate(e.date) + (e.headlines[0] ? `: ${e.headlines[0]}` : ''))}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="true">${xml(url)}</guid>
      <pubDate>${published(e.date)}</pubDate>
      <description>${xml(e.summary.replace(/</g, '&lt;'))}</description>
      <content:encoded>${xml(content)}</content:encoded>
    </item>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>AI News Digest</title>
    <link>${SITE}</link>
    <atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml"/>
    <description>A daily AI executive brief: what happened, why it matters and what to watch.</description>
    <language>en</language>
${newest.length ? `    <lastBuildDate>${published(newest[0].date)}</lastBuildDate>\n` : ''}${newest.map(item).join('\n')}
  </channel>
</rss>
`;
}

// { "2026-12-27": ["a headline", "a point from At a glance", ...] }
export function buildSearch(editions) {
  return Object.fromEntries(editions.filter((e) => e.date).map(read).map((e) => [e.date, [...new Set([...e.headlines, ...e.glance])]]));
}

async function main() {
  const editions = await listEditions();
  await writeFile(join(ROOT, 'feed.xml'), buildFeed(editions));
  await writeFile(join(ROOT, 'search.json'), JSON.stringify(buildSearch(editions)));
  console.log(`Wrote feed.xml and search.json from ${editions.length} editions.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
