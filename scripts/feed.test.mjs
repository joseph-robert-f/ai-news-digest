// Tests the RSS feed, the search data and the search on archive.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFeed, buildSearch, SITE } from './build-feed.mjs';
import { ROOT, find, findAll, listEditions, longDate, parseHtml } from './lib/digest.mjs';

const editions = await listEditions();
const page = async (f) => readFile(join(ROOT, f), 'utf8');
const archive = await page('archive.html');
const { searchEditions, plainText } = new Function(`${/<script id="search-logic">([\s\S]*?)<\/script>/.exec(archive)[1]}; return { searchEditions, plainText };`)();

const edition = (date, headline, more = {}) => ({ date, path: 'x', html: `<html><head><title>AI News Digest — ${longDate(date)}</title><meta name="description" content="${more.summary ?? 'A summary.'}"></head><body><main><ol data-summary><li><strong>Point:</strong> ${more.glance ?? 'a point'}</li></ol><article class="story"><h3>${headline}</h3></article></main></body></html>` });
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const items = (feed) => [...feed.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/<([\w:]+)[^>]*>([\s\S]*?)<\/\1>/g)].map((x) => [x[1], unxml(x[2])])));

test('The feed has the newest 30 editions, with full links and a date', () => {
  const list = items(buildFeed(editions));
  const newest = editions.map((e) => e.date).sort().reverse().slice(0, 30);
  assert.deepEqual(list.map((i) => i.link), newest.map((d) => `${SITE}?date=${d}`));
  for (const [n, i] of list.entries()) {
    assert.ok(i.title.startsWith(`${longDate(newest[n])}: `), i.title);
    assert.equal(new Date(i.pubDate).toISOString(), `${newest[n]}T09:30:00.000Z`);
    assert.equal(i.guid, i.link);
    assert.ok(i.description.length > 20, i.title);
    assert.deepEqual(parseHtml(i['content:encoded']).errors, [], i.title);
    assert.match(i['content:encoded'], /At a glance[\s\S]*In this edition/);
  }
});

test('Text with markup or control characters cannot break the feed', () => {
  const feed = buildFeed([edition('2026-12-27', 'A &lt;b&gt; &amp; "C" ]]&gt;\u0007\uFFFE end', { summary: 'It&#39;s &lt;script&gt;x&lt;/script&gt;', glance: 'R&amp;D 😀' })]);
  assert.doesNotMatch(feed, /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE]/);
  const [i] = items(feed);
  assert.equal(i.title, '27 December 2026: A <b> & "C" ]]> end');
  assert.deepEqual(findAll(parseHtml(i['content:encoded']).root, (n) => n.tag === 'script' || n.tag === 'b'), []);
  assert.match(i['content:encoded'], /R&amp;D 😀/);
});

test('An edition without a date is left out, and no editions give an empty feed', () => {
  assert.equal(items(buildFeed([{ date: null, path: 'x', html: '' }, edition('2026-12-27', 'A')])).length, 1);
  assert.match(buildFeed([]), /<\/channel>\s*<\/rss>\s*$/);
  assert.deepEqual(buildSearch([{ date: null, path: 'x', html: '' }]), {});
});

test('Every edition has lines to search', () => {
  const lines = buildSearch(editions);
  for (const e of editions) assert.ok(lines[e.date].length >= 3, e.path);
});

test('The search finds editions by the start of each word', () => {
  const list = [{ date: '2026-12-27', title: 'AI News Digest — 27 December 2026', month: 'December', summary: 'China’s chips' }, { date: '2026-12-26', title: 'AI News Digest — 26 December 2026', month: 'December', summary: 'Opus 5.6 said' }];
  const lines = { '2026-12-27': ['Nvidia wins $6B deal', 'Café opens', 'Nvidia again'], '2026-12-26': ['GPT-6.3 Astra ships', 'C++ (beta)'] };
  const dates = (q, l = lines) => Object.keys(searchEditions(list, l, q));
  assert.deepEqual(searchEditions(list, lines, 'nvidia $6b'), { '2026-12-27': ['Nvidia wins $6B deal', 'Nvidia again'] });
  assert.deepEqual(dates("china's CHIP"), ['2026-12-27']);
  assert.deepEqual(dates('cafe'), ['2026-12-27']);
  assert.deepEqual(dates('27 december'), ['2026-12-27']);
  assert.deepEqual(dates('gpt-6.3'), ['2026-12-26']);
  assert.deepEqual(dates('5.6'), ['2026-12-26']);
  assert.deepEqual(dates('5x6'), []);
  assert.deepEqual(dates('aid'), [], 'not in the middle of "said"');
  assert.deepEqual(dates('china opus'), [], 'every word must be there');
  assert.deepEqual(dates('chips', {}), ['2026-12-27'], 'without search.json');
  for (const q of ['', '   ', '((', '\\', '[a', '*', '--', 'c++', '\\u{', 'a'.repeat(5000)]) assert.ok(dates(q) !== null, q);
  assert.deepEqual(dates('c++'), ['2026-12-26']);
  for (const q of ['"nvidia deal"', 'Nvidia, deal?', '(Nvidia)', '“nvidia”', '-nvidia', '$6B.', '2026-12-27', 'Dec 27, 2026', 'december 27th', '27 dec']) assert.deepEqual(dates(q), ['2026-12-27'], q);
  assert.deepEqual(dates('2026-12'), ['2026-12-27', '2026-12-26'], 'a month');
  assert.equal(plainText('“É” – x'), '"e" - x');
});

test('A date, a number and a short name do not find other ones', () => {
  const list = editions.map((e) => ({ date: e.date, title: `AI News Digest — ${longDate(e.date)}`, summary: '' }));
  const all = buildSearch(editions);
  for (const d of list) assert.deepEqual(Object.keys(searchEditions(list, all, longDate(d.date).slice(0, -5))), [d.date]);
  const one = (text, q) => Object.keys(searchEditions([{ date: '2026-12-27', title: '', summary: text }], {}, q)).length;
  for (const [text, q, n] of [['about 125 people', '12', 0], ['GPT-6.3 ships', 'GPT-6', 1], ['It used chips', 'US', 0], ['U.S. rule', 'US', 1], ['a US rule', 'U.S.', 1], ['More GPUs', 'GPU', 1],
    ['EUR 21M', 'EU', 0], ['down \u22127% today', '-7%', 1], ['December 2026', 'December 202', 1], ['31 February', '31 February', 1]]) assert.equal(one(text, q), n, `${q} in "${text}"`);
});

test('Old headings and signs are readable', () => {
  const lines = Object.values(buildSearch(editions)).flat();
  assert.deepEqual(lines.filter((s) => /&[a-z]+;/i.test(s)), []);
  assert.ok(lines.some((s) => s.startsWith('Anthropic: Andrej Karpathy joins')));
  const [i] = items(buildFeed([edition('2026-12-27', 'A', { summary: 'It drops &lt;think&gt; tags &amp; costs &lt; $5' })]));
  assert.equal(unxml(i.description), 'It drops <think> tags & costs < $5');
  assert.doesNotMatch(i.description, /</);
});

test('Both pages have a description, a picture, icons and the feed', async () => {
  for (const f of ['index.html', 'archive.html']) {
    const { root, errors } = parseHtml(await page(f));
    assert.deepEqual(errors, [], f);
    const meta = (name) => find(root, (n) => n.tag === 'meta' && (n.attrs.name === name || n.attrs.property === name))?.attrs.content;
    for (const m of ['description', 'og:title', 'og:description', 'twitter:card']) assert.ok(meta(m), `${f}: ${m}`);
    assert.equal(meta('og:image'), `${SITE}assets/preview.png`);
    const files = findAll(root, (n) => n.tag === 'link' && /icon/.test(n.attrs.rel)).map((n) => n.attrs.href);
    assert.equal(files.length, 3, f);
    for (const x of [...files, './assets/preview.png']) assert.ok((await readFile(join(ROOT, x))).length > 100, x);
    assert.equal(find(root, (n) => n.attrs.type === 'application/rss+xml')?.attrs.href, './feed.xml');
  }
});
