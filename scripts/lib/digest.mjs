// Shared helpers for the edition scripts: a small strict HTML reader, date
// helpers, and a reader for published editions (old and new format).
// Zero dependencies.

import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// ---------------------------------------------------------------- dates

export function parseLongDate(text) {
  const m = String(text).match(/\b(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\b/);
  if (!m) return null;
  const month = MONTHS.findIndex((n) => n.toLowerCase() === m[2].toLowerCase());
  return month < 0 ? null : toIso(+m[3], month + 1, +m[1]);
}

// Returns null for a date that does not exist, such as 31 February.
export function toIso(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

export const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') &&
  toIso(...s.split('-').map(Number)) === s;

export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export const addDays = (iso, n) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);

export function easternNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}

// "2026/December/21 December - 27 December/22 December AI News Digest Report.html"
export function editionPath(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const label = (s) => { const [, mm, dd] = s.split('-').map(Number); return `${dd} ${MONTHS[mm - 1]}`; };
  const start = addDays(iso, -weekday);
  return `${y}/${MONTHS[m - 1]}/${label(start)} - ${label(addDays(start, 6))}/` +
    `${d} ${MONTHS[m - 1]} AI News Digest Report.html`;
}

// The year folder and the file name must agree with the date in the title. The
// file name starts with "D Month" or with the ISO date.
export function pathFitsDate(path, iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const parts = path.split('/');
  return parts[0] === String(y) && (parts.at(-1).startsWith(`${d} ${MONTHS[m - 1]} `) || parts.at(-1).startsWith(`${iso} `));
}

// ---------------------------------------------------------------- HTML

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
  'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'title', 'textarea']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—',
  ndash: '–', middot: '·', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  euro: '€', pound: '£', yen: '¥', times: '×', deg: '°', rarr: '→', bull: '•',
  minus: '−', asymp: '≈', ge: '≥', le: '≤', plusmn: '±', delta: 'δ' };

export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, e) => {
    const accent = /^([a-z])(acute|grave|circ|uml|tilde|cedil)$/i.exec(e);
    if (accent) return (accent[1] + { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327' }[accent[2]]).normalize('NFC');
    if (e[0] !== '#') return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

// Strict on purpose. Browsers forgive an unclosed <style> or comment by hiding
// the rest of the page, so every unclosed or misplaced tag is an error here.
export function parseHtml(html) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const errors = [];
  const top = () => stack[stack.length - 1];
  const addText = (s) => { if (s) top().children.push({ text: s }); };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { addText(html.slice(i)); break; }
    addText(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end < 0) { errors.push('A comment is not closed'); break; }
      // Browsers end these comments earlier than "-->", so text can escape from them.
      if (/^<!--(?:-?>)|--!>/.test(html.slice(lt, end + 3))) errors.push('A comment has a form that browsers read differently');
      i = end + 3;
      continue;
    }
    const doctype = /^<!doctype[^>]*>/i.exec(html.slice(lt, lt + 200));
    if (doctype) { i = lt + doctype[0].length; continue; }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>\/"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/
      .exec(html.slice(lt));
    if (!m) { errors.push(`Unreadable markup near "${html.slice(lt, lt + 40).replace(/\s+/g, ' ')}"`); addText('<'); i = lt + 1; continue; }
    i = lt + m[0].length;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at < 1) { errors.push(`</${tag}> has no opening tag`); continue; }
      for (const n of stack.splice(at).slice(1)) errors.push(`<${n.tag}> is not closed`);
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([^\s=>\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      attrs[a[1].toLowerCase()] ??= decode(a[2] ?? a[3] ?? a[4] ?? '');
    }
    const node = { tag, attrs, children: [] };
    top().children.push(node);
    if (VOID.has(tag)) continue;
    if (RAW.has(tag)) {
      const rest = html.slice(i);
      const end = rest.search(new RegExp(`</${tag}(?=[\\s/>])`, 'i'));
      if (end < 0) { errors.push(`<${tag}> is not closed`); node.children.push({ text: rest }); break; }
      node.children.push({ text: rest.slice(0, end) });
      i += end + rest.slice(end).indexOf('>') + 1;
      continue;
    }
    stack.push(node);
  }
  for (const n of stack.slice(1)) errors.push(`<${n.tag}> is not closed`);
  return { root, errors: [...new Set(errors)] };
}

export function* walk(node) {
  for (const c of node.children || []) if (c.tag) { yield c; yield* walk(c); }
}
export const findAll = (node, test) => [...walk(node)].filter(test);
export const find = (node, test) => findAll(node, test)[0];
export const hasClass = (n, c) => (n.attrs.class || '').split(/\s+/).includes(c);
export const rawText = (n) => (n.text ?? (n.children || []).map(rawText).join(''));
const INLINE = new Set(['a', 'abbr', 'b', 'cite', 'code', 'em', 'i', 'q', 'small', 'span', 'strong', 'sub', 'sup', 'time']);
const joined = (n) => (n.text !== undefined ? n.text
  : ['script', 'style'].includes(n.tag) ? ''
    : INLINE.has(n.tag) ? n.children.map(joined).join('') : ` ${n.children.map(joined).join('')} `);
export const textOf = (n) => (n ? decode(joined(n)).replace(/\s+/g, ' ').trim() : '');
export const wordCount = (s) => (s.match(/\S*[\p{L}\p{N}]\S*/gu) || []).length;

// ---------------------------------------------------------------- editions

const links = (node) => findAll(node, (n) => n.tag === 'a' && n.attrs.href)
  .map((n) => ({ href: n.attrs.href, text: textOf(n), target: n.attrs.target }));

export function readEdition(html) {
  const { root, errors } = parseHtml(html);
  const title = textOf(find(root, (n) => n.tag === 'title'));
  const main = find(root, (n) => n.tag === 'main');
  const stories = findAll(root, (n) => n.tag === 'article' && hasClass(n, 'story')).map((n) => {
    const parts = {};
    for (const p of findAll(n, (x) => x.attrs['data-part'])) parts[p.attrs['data-part']] = textOf(p);
    return {
      kind: n.attrs['data-kind'] || 'card',
      date: n.attrs['data-date'] || '',
      when: textOf(find(n, (x) => hasClass(x, 'when'))),
      headline: textOf(find(n, (x) => x.tag === 'h3')),
      parts,
      body: textOf(n),
      links: links(n),
    };
  });
  const list = find(root, (n) => n.tag === 'ol' && 'data-summary' in n.attrs);
  const watch = find(root, (n) => hasClass(n, 'watchlist') && n.attrs['data-kind'] !== 'hn');
  const hn = find(root, (n) => hasClass(n, 'watchlist') && n.attrs['data-kind'] === 'hn');
  const items = (n) => (n ? findAll(n, (x) => x.tag === 'li') : []);
  return {
    root, errors, title, stories,
    date: parseLongDate(title),
    heading: textOf(find(root, (n) => n.tag === 'h1')),
    footer: textOf(find(root, (n) => n.tag === 'footer')),
    description: find(root, (n) => n.tag === 'meta' && n.attrs.name === 'description')?.attrs.content || '',
    quiet: main?.attrs['data-day'] === 'quiet',
    glance: items(list).map(textOf),
    watch: items(watch).map((n) => ({
      text: textOf(n), date: find(n, (x) => x.tag === 'time')?.attrs.datetime || '', links: links(n),
    })),
    hnIntro: hn && findAll(hn, (n) => n.tag === 'p').map(textOf).join(' '), // undefined if there is no section
    hn: items(hn).map((n) => ({ text: textOf(n), links: links(n) })),
    links: links(root),
  };
}

async function htmlFiles(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...await htmlFiles(join(dir, e.name)));
    else if (e.name.toLowerCase().endsWith('.html')) out.push(join(dir, e.name));
  }
  return out;
}

// Every edition, oldest first, as { path, date, html }. The date comes from <title>.
export async function listEditions(root = ROOT) {
  const out = [];
  for (const e of await readdir(root, { withFileTypes: true })) {
    if (!e.isDirectory() || !/^\d{4}$/.test(e.name)) continue;
    for (const file of await htmlFiles(join(root, e.name))) {
      const html = await readFile(file, 'utf8');
      const date = parseLongDate(decode(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] || ''));
      out.push({ path: file.slice(root.length + 1).split('\\').join('/'), date, html });
    }
  }
  return out.sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : 1));
}

// Stories published in the `days` before `before` (that day is not included).
export async function publishedStories({ root = ROOT, before, days }) {
  const from = addDays(before, -days);
  const out = [];
  for (const e of await listEditions(root)) {
    if (!e.date || e.date < from || e.date >= before) continue;
    for (const s of readEdition(e.html).stories) out.push({ edition: e.date, ...s });
  }
  return out;
}

// ---------------------------------------------------------------- repeats

export function normalUrl(href) {
  try {
    const u = new URL(href);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|source$)/.test(k)) u.searchParams.delete(k);
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
  } catch { return ''; }
}
export const hostOf = (href) => { try { return new URL(href).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

const STOP = new Set(('the a an and or of to in on for with from by as at its it is are was be will says say said new '
  + 'now over into after before than more most their his her that this up out off not no but has have had can could '
  + 'may might about against under first year years week day days month ai model models company companies launches '
  + 'launch ships ship releases release adds add gets get makes make puts put takes take opens open plans plan').split(' '));
export const keyTerms = (s) => new Set(s.toLowerCase().replace(/[’']s\b/g, '')
  .replace(/[^\p{L}\p{N}.$%+-]+/gu, ' ').split(' ')
  .map((w) => w.replace(/^[.\-+]+|[.\-+]+$/g, '')).filter((w) => w.length > 1 && !STOP.has(w)));

// Which published story, if any, does this one look like?
export function findRepeat(story, published) {
  const terms = keyTerms(story.headline);
  // Changelog and feed pages carry many stories, so a shared one proves nothing.
  const urls = new Set(story.links.map((l) => normalUrl(l.href))
    .filter((u) => u.includes('/') && !/changelog|release-notes|\/releases|\/updates/.test(u)));
  let best = null;
  for (const p of published) {
    const shared = p.links.map((l) => normalUrl(l.href)).filter((u) => urls.has(u));
    const old = keyTerms(p.headline);
    const both = [...terms].filter((t) => old.has(t));
    const score = both.length / Math.max(1, Math.min(terms.size, old.size));
    if (!shared.length && !(both.length >= 3 && score >= 0.5)) continue;
    const rank = shared.length + score;
    if (!best || rank >= best.rank) best = { rank, strong: shared.length ? both.length > 0 : score >= 0.6, story: p, why: shared.length ? `same source ${shared[0]}` : `same subject: ${both.join(', ')}` };
  }
  return best;
}
