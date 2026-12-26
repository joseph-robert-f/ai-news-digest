import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeed } from './lab-feeds.mjs';

test('Reads RSS and Atom items, newest first, as plain text', () => {
  const items = parseFeed(`<rss><channel><title>Feed</title>
    <item><title><![CDATA[Old &amp; <b>bold</b>]]></title><link>https://a.com/1</link><pubDate>Mon, 21 Dec 2026 14:00:00 +0000</pubDate><description>&lt;p&gt;Text&lt;/p&gt;</description></item>
    <item><title>No date</title><link>https://a.com/2</link></item>
    <item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Mon, 21 Dec 2026 14:00:00 +0000</pubDate></item></channel>
    <entry><title>New</title><link rel="alternate" href="https://a.com/3"/><updated>2026-12-22T00:00:00Z</updated></entry></rss>`);
  assert.deepEqual(items.map((i) => [i.date, i.title, i.link, i.text]), [
    ['2026-12-22', 'New', 'https://a.com/3', ''],
    ['2026-12-21', 'Old & bold', 'https://a.com/1', 'Text'],
  ]);
});
