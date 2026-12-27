import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkEdition, labelHasDay, numbersIn } from './check-edition.mjs';
import { decode, editionPath, findRepeat, listEditions, parseHtml, pathFitsDate, readEdition } from './lib/digest.mjs';

const template = await readFile(new URL('../templates/digest-template.html', import.meta.url), 'utf8');
const DATE = '2027-01-20';
const words = (n, w = 'fact') => Array.from({ length: n }, (_, i) => `${w}${String.fromCharCode(97 + (i % 26))}`).join(' ');

const NAME = ['', 'uno', 'dos', 'tres', 'quatro'];
const deep = (id, extra = '') => `<article class="story" data-kind="deep" data-date="2027-01-19">
<div class="kicker"><span class="tag">Topic</span><span class="when">19 Jan</span></div>
<h3>Alpha${NAME[id]} beta${NAME[id]} gamma${NAME[id]} headline</h3>
<p data-part="happened"><b>What happened:</b> ${words(60)} 85% of 47 firms.</p>
<p data-part="new"><b>What is new:</b> ${words(18)}. ${extra}</p>
<p data-part="matters"><b>Why it matters:</b> ${words(32)}.</p>
<p data-part="other"><b>Other side:</b> ${words(22)}.</p>
<p data-part="watch"><b>Watch:</b> ${words(12)}.</p>
<p class="sources">Sources: <a href="https://one.org/${id}">One: title</a> (primary) &middot; <a href="https://two.com/${id}">Two: title</a></p>
</article>`;
const brief = (id) => `<article class="story" data-kind="brief" data-date="2027-01-18">
<div class="kicker"><span class="tag">Topic</span><span class="when">18 Jan</span></div>
<h3>Delta${NAME[id]} epsilon${NAME[id]} brief</h3>
<p data-part="brief">${words(42)}.</p>
<p class="sources">Source: <a href="https://three.com/${id}">Three: title</a></p>
</article>`;

const thread = (id, extra = '') => `<li><a href="https://news.ycombinator.com/item?id=${id}"><strong>Thread ${NAME[id]}</strong></a>: ${words(22)}. ${extra}412 points, 230 comments. <a href="https://four.com/${id}">Linked page</a></li>`;

function edition({ threads = [1, 2, 3].map((i) => thread(i)), deeps = [1, 2, 3].map((i) => deep(i)), briefs = [1, 2, 3, 4].map(brief) } = {}) {
  const glance = Array.from({ length: 4 }, () => `<li><strong>Lead.</strong> ${words(18)}.</li>`).join('\n');
  return template
    .replace(/1 January 2026/g, '20 January 2027')
    .replace(/content="One-sentence[^"]*"/, 'content="A lab did a thing on 19 January."')
    .replace(/(<ol[^>]*>)[\s\S]*?(<\/ol>)/, `$1${glance}$2`)
    .replace(/<article[^>]*data-kind="deep"[\s\S]*?<\/article>/, deeps.join('\n'))
    .replace(/<article[^>]*data-kind="brief"[\s\S]*?<\/article>/, briefs.join('\n'))
    .replace(/(data-kind="hn">[\s\S]*?<ul>)[\s\S]*?(<\/ul>)/, `$1${threads.join('\n')}$2`)
    .replace(/(<h2 class="section-title">Watch list<\/h2>\s*<ul>)[\s\S]*?(<\/ul>)/, `$1<li><time datetime="2027-01-25">25 January:</time> A court hears the case. <a href="https://one.org/case">Court</a></li>
<li><time datetime="2027-02-01">1 February:</time> The rule starts. <a href="https://one.org/rule">Agency</a></li>$2`);
}
const run = (html, more = {}) => checkEdition({
  html, template, today: DATE, expected: DATE, path: editionPath(DATE),
  editions: [{ date: '2027-01-12', path: 'x' }], ...more,
});
const has = (list, re) => assert.ok(list.some((m) => re.test(m)), `expected ${re} in:\n${list.join('\n') || '(empty)'}`);

test('A complete edition passes', () => {
  const r = run(edition(), { notes: 'It missed 85 percent. The list has 47 firms. 412 points, 230 comments.' });
  assert.deepEqual(r.stop, []);
  assert.deepEqual(r.fix, []);
});

test('The template itself cannot be published', () => {
  has(checkEdition({ html: template, template, today: '2026-01-01', expected: '2026-01-01' }).stop, /example text/);
});

test('A page that a browser shows blank is stopped', () => {
  const blank = [
    (h) => h.replace('</style>', ''),
    (h) => h.replace('</title>', ''),
    (h) => h.replace('<main>', '<!-- <main>'),
    (h) => h.replace(/<main>[\s\S]*<\/main>/, '<main></main>'),
    (h) => h.replace('<main>', '<main hidden>'),
    (h) => h.replace('<main>', '<main style="display:none">'),
    (h) => h.replace('main { max-width', 'main { display: none; max-width'),
  ];
  for (const f of blank) assert.ok(run(f(edition())).stop.length, f.toString());
  for (const f of blank) assert.ok(run(f(edition()), { gate: true }).stop.length, `gate: ${f}`);
});

test('Unexpected code is stopped', () => {
  const code = [
    '<script>alert(1)</script>', '<script src="https://x.com/a.js"></script>', '<iframe src="https://x.com"></iframe>',
    '<img src="https://x.com/a.png">', '<p onclick="x()">a</p>', '<form action="https://x.com"></form>',
    '<a href="javascript:alert(1)">a</a>', '<a href="javascript:alert(1)" href="https://ok.com">a</a>',
    '<!--><script>x()</script>-->', '<!---><script>x()</script>-->', '<!-- a --!><script>x()</script>-->',
    '<title>a</title x><script>x()</script></title>', '<div id="readtime">a</div>', '<a href="data:text/html,a">a</a>',
    '<a href="/other">a</a>', '<meta http-equiv="refresh" content="0;url=https://x.com">', '<link rel="stylesheet" href="https://x.com/a.css">',
    '<svg><script>x</script></svg>', '<base href="https://x.com/">',
  ];
  for (const c of code) assert.ok(run(edition().replace('<footer>', `${c}<footer>`), { gate: true }).stop.length, c);
});

test('Wrong, future and duplicate dates are stopped', () => {
  has(run(edition(), { expected: '2027-01-21', today: '2027-01-21' }).stop, /edition is for 21 January 2027/);
  has(run(edition(), { today: '2027-01-19', gate: true }).stop, /in the future/);
  has(run(edition().replace('<h1>20 January', '<h1>19 January')).stop, /page heading/);
  has(run(edition().replace('<title>AI News Digest', '<title>Digest')).stop, /title must be/);
  has(run(edition(), { path: '2027/January/18 January - 24 January/19 January AI News Digest Report.html' }).stop, /must be saved as/);
  has(run(edition(), { editions: [{ date: DATE, path: 'other.html' }] }).stop, /already has this date/);
});

test('A thin edition needs repair, but can still be published', () => {
  const r = run(edition({ deeps: [deep(1)], briefs: [brief(1), brief(2)] }));
  assert.deepEqual(r.stop, []);
  has(r.fix, /Too short/);
  has(r.fix, /deep stories/);
});

test('A quiet day has a lower limit', () => {
  const html = edition({ deeps: [deep(1), deep(2)], briefs: [brief(1), brief(2), brief(3)] });
  has(run(html).fix, /Too short/);
  assert.deepEqual(run(html.replace('<main>', '<main data-day="quiet">')).fix, []);
});

test('Weak sourcing needs repair', () => {
  has(run(edition().replace('https://two.com/1', 'https://one.org/other')).fix, /links to 1 site/);
  has(run(edition().replace('https://three.com/1', 'https://www.mlq.ai/news')).fix, /aggregator mlq\.ai/);
});

test('Working notes need repair', () => {
  const say = (s) => run(edition().replace('</b> facta', `</b> ${s} facta`)).fix;
  has(say('We could not confirm this.'), /we could not/);
  for (const s of ['Reuters could not verify the claim.', 'The sale was blocked by a court.', 'Ads appear in AI search results.', 'She said: “We found a bug.”']) {
    assert.deepEqual(say(s), [], s);
  }
});

test('A quotation that is not in the research notes needs repair', () => {
  const html = edition().replace('</b> facta', '</b> Ruiz called it “a very bad decision”. facta');
  has(run(html, { notes: '47 a very wrong decision' }).fix, /quotation is not in the research notes: “a very bad decision”/);
  assert.ok(!run(html, { notes: '47 "A very\nbad decision," she said' }).fix.some((f) => /quotation/.test(f)));
});

test('A number that is not in the research notes needs repair', () => {
  has(run(edition(), { notes: 'It missed 85 percent.' }).fix, /number 47/);
  assert.deepEqual(numbersIn('On 22 December 2026, GPT-6.3 cost $1,500.0 and 3.50% of 19–21 Dec'), [1500, 3.5]);
  assert.deepEqual(numbersIn('22 and 23 December, 28 to 30 January, by Jan 10: 331–0, https://x.com/12/a'), [331]);
});

test('A repeat needs a new fact and a link to the earlier edition', () => {
  const published = [{ edition: '2027-01-12', headline: 'Alphauno older words', links: [{ href: 'https://www.one.org/1/' }] }];
  has(run(edition(), { published }).fix, /looks like "Alphauno older words" \(12 January 2027/);
  const link = (d, t = ' target="_top"') => `<a href="../../../?date=${d}"${t}>Earlier edition</a>`;
  const withLink = (a) => run(edition({ deeps: [deep(1, a), deep(2), deep(3)] }), { published });
  assert.deepEqual(withLink(link('2027-01-12')).fix, []);
  assert.deepEqual(withLink(link('2027-01-12')).stop, []);
  has(withLink(link('2027-01-11')).fix, /no 11 January 2027 edition/);
  has(withLink(link('2027-01-12', '')).fix, /_top/);
});

test('Old facts cannot fill the top stories', () => {
  has(run(edition().replaceAll('data-date="2027-01-19"', 'data-date="2027-01-05"').replaceAll('>19 Jan<', '>5 Jan<')).fix, /last 3 days/);
  has(run(edition().replace('>19 Jan<', '>12 Jan<')).fix, /does not match/);
});

test('A shared background source alone does not make a repeat', () => {
  const story = { headline: 'House rejects the defense bill rule', links: [{ href: 'https://sec.gov/10q' }, { href: 'https://youtube.com/watch?v=a' }] };
  const old = (headline, href) => [{ edition: '2027-01-12', headline, links: [{ href }] }];
  assert.equal(findRepeat(story, old('Nvidia filing confirms probes', 'https://sec.gov/10q')).strong, false);
  assert.equal(findRepeat(story, old('Senate sends the defense bill back', 'https://sec.gov/10q')).strong, true);
  assert.equal(findRepeat(story, old('Nvidia filing confirms probes', 'https://youtube.com/watch?v=b')), null);
});

test('A watch item can have a month without a day', () => {
  const at = (d) => run(edition().replace(/<time datetime="[^"]*"/, `<time datetime="${d}"`)).fix;
  assert.deepEqual(at('2027-02'), []);
  assert.deepEqual(at('2027-01'), []);
  has(at('2026-12'), /in the past/);
  has(at('2027-13'), /needs a <time/);
  has(at('soon'), /needs a <time/);
});

test('Named accents are read as letters', () => assert.equal(decode('Cl&eacute;ment &Uuml;n &amp;'), 'Clément Ün &'));

test('A date label can be a range', () => {
  for (const [label, day] of [['19–21 Dec', 20], ['19–21 Dec', 21], ['30 Dec – 2 Jan', 31], ['30 Dec – 2 Jan', 1], ['21 Dec · catch-up', 21]]) assert.ok(labelHasDay(label, day), label);
  for (const [label, day] of [['19–21 Dec', 22], ['19 Dec', 20], ['30 Dec – 2 Jan', 5], ['19 and 25 Dec', 21]]) assert.ok(!labelHasDay(label, day), label);
});

test('The site itself is not a second source', () => {
  has(run(edition().replace('https://two.com/1', 'https://joseph-robert-f.github.io/ai-news-digest/?date=2027-01-12')).fix, /links to 1 site/);
});

test('Every published edition has a file name that fits its date', async () => {
  for (const e of await listEditions()) assert.ok(e.date && pathFitsDate(e.path, e.date), e.path);
  assert.ok(!pathFitsDate(editionPath('2026-12-27'), '2026-12-26'));
  assert.ok(!pathFitsDate(editionPath('2027-01-01'), '2026-01-01'));
  assert.ok(pathFitsDate('2027/January/a/2027-01-01 AI News Digest Report.html', '2027-01-01'));
});

test('The reader reports unclosed tags and keeps correct pages clean', () => {
  assert.deepEqual(parseHtml(template).errors, []);
  assert.ok(parseHtml('<div><p>a</div>').errors.length);
  assert.equal(readEdition(edition()).stories.length, 7);
});

test('Weeks that span two months or years get the right folder', () => {
  assert.equal(editionPath('2027-01-01'), '2027/January/28 December - 3 January/1 January AI News Digest Report.html');
  assert.equal(editionPath('2026-12-26'), '2026/December/21 December - 27 December/26 December AI News Digest Report.html');
});

test('The Hacker News watch has its own rules', () => {
  const fixes = (threads, more) => run(edition({ threads }), more).fix;
  const three = [1, 2, 3].map((i) => thread(i));
  assert.deepEqual(fixes(three), []);
  has(fixes(three.slice(1)), /has 2 threads; use 3 to 5/);
  has(fixes([...three.slice(1), thread(1).replace('item?id=1', 'news')]), /needs a link to/);
  has(fixes([...three.slice(1), thread(1).replace('412 points, ', '')]), /points and comments/);
  has(fixes([...three.slice(1), thread(1, `${words(30)}. `)]), /words; use 20 to 50/);
  has(fixes([...three.slice(1), thread(2)]), /in the list twice/);
  has(fixes([]), /has 0 threads/);
  has(run(edition().replace('<p>What developers debate', '<p>I found junk 99999 points. What developers debate')).fix, /must start with the line from the template/);
  const old = (date, id) => ({ editions: [{ date, path: 'x', html: `<a href="https://news.ycombinator.com/item?id=${id}">` }] });
  has(fixes(three, old('2027-01-19', 1)), /already in the 19 January 2027 edition/);
  assert.deepEqual(fixes(three, old('2027-01-19', 11)), []);
  assert.deepEqual(fixes(three, old('2026-12-19', 1)), []);
});
test('An edition without the Hacker News watch still passes, with a note', () => {
  const r = run(edition().replace(/<div class="group">\s*<section class="watchlist" data-kind="hn">[\s\S]*?<\/section>\s*<\/div>/, ''));
  assert.deepEqual([r.stop, r.fix, r.ed.hn.length, r.ed.watch.length], [[], [], 0, 2]);
  has(r.note, /no Hacker News watch/);
});
test('Example text is stopped, and a real site with a similar name is not', () => {
  has(run(edition().replace(/<strong>Thread uno<\/strong>/, '<strong>Short thread title</strong>')).stop, /example text/);
  assert.deepEqual(run(edition().replace('https://four.com/1', 'https://gobyexample.com/')).stop, []);
});
test('A Hacker News thread cannot be the source of a story', () => {
  has(run(edition().replace('https://three.com/1', 'https://news.ycombinator.com/item?id=9')).fix, /replace the aggregator news\.ycombinator\.com/);
});
