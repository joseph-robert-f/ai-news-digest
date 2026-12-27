#!/usr/bin/env node
// Checks one edition before it goes live.
//
//   node scripts/check-edition.mjs                      newest edition, dated today (US Eastern)
//   node scripts/check-edition.mjs <file> --date D      a given file and date
//     --notes <file>   every number in the edition must also be in the research notes
//     --changed        only the edition, digests.json and changes.json may differ from
//                      origin/main, and changes.json must keep its earlier entries
//     --gate           deploy gate: only the STOP problems, for the edition that
//                      digests.json puts on the front page
//
// STOP problems mean the edition must not go live (exit 1).
// FIX problems mean repair it, at most twice, then publish anyway (exit 2).
// Limits and word lists are in scripts/edition-rules.json. A problem in changes.json is
// a FIX, because the front page leaves out an entry that it cannot read.

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ROOT, daysBetween, easternNow, editionPath, findAll, findRepeat, hostOf, isIsoDate,
  listEditions, longDate, pathFitsDate, publishedStories, rawText, readEdition, wordCount,
} from './lib/digest.mjs';
import { checkChanges, rewordedNow } from './lib/changes.mjs';

export const rules = JSON.parse(await readFile(join(ROOT, 'scripts/edition-rules.json'), 'utf8'));

const PARTS = { happened: 'What happened', new: 'What is new', matters: 'Why it matters', other: 'Other side', watch: 'Watch' };
const TAGS = new Set(['html', 'head', 'meta', 'title', 'style', 'body', 'main', 'header', 'footer', 'section',
  'article', 'div', 'span', 'h1', 'h2', 'h3', 'p', 'ol', 'ul', 'li', 'a', 'b', 'strong', 'em', 'i', 'time', 'br', 'script']);
const ATTRS = new Set(['class', 'id', 'lang', 'charset', 'name', 'content', 'href', 'target', 'rel', 'datetime',
  'data-summary', 'data-kind', 'data-date', 'data-part', 'data-day']);
const PLACEHOLDER = /(?<![\w-])example\.com|Short thread title|what the linked page says, then what|Sharp, specific headline|One-sentence summary of the single most|\bWho did what, with a number or date\b/i;
const THREAD = /^https:\/\/news\.ycombinator\.com\/item\?id=(\d+)$/;
const EARLIER = /^\.\.\/\.\.\/\.\.\/\?date=(\d{4}-\d{2}-\d{2})$/;

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const inRange = (n, [lo, hi]) => n >= lo && n <= hi;
const code = (root, tag) => findAll(root, (n) => n.tag === tag).map((n) => rawText(n).replace(/\s+/g, ' ').trim());
const proseOf = (story) => Object.values(story.parts).join(' ');

// The Hacker News watch has its own limits, so it is not in this count.
export function visibleWords(ed) {
  return wordCount([...ed.glance, ...ed.stories.map((s) => `${s.headline} ${proseOf(s)}`),
    ...ed.watch.map((w) => w.text)].join(' '));
}

// Numbers a reader could rely on, without links, dates and hyphenated model names.
export function numbersIn(text) {
  const months = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
  const clean = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(new RegExp(`\\b(?:\\d{1,2}\\s*(?:[–-]|to|and|or)\\s*)?\\d{1,2}\\s+${months}\\b(?:\\s+\\d{4})?`, 'g'), ' ')
    .replace(new RegExp(`\\b${months}\\.?\\s+(?:\\d{4}|\\d{1,2})\\b`, 'g'), ' ')
    .replace(/\b20[2-3]\d\b/g, ' ');
  return [...new Set([...clean.matchAll(/(?<![\p{L}\d.\u2010-\u2013-])\d[\d,]*(?:\.\d+)?/gu)]
    .map((m) => Number(m[0].replace(/,/g, ''))))];
}

// "19–21 Dec" holds the 20th, and "30 Dec – 2 Jan" holds the 31st and the 1st.
export function labelHasDay(label, day) {
  const days = [...label.matchAll(/\b\d{1,2}\b/g)].map((m) => Number(m[0]));
  if (days.includes(day)) return true;
  const [a, b] = days;
  if (days.length < 2 || !/\d[^\d]*(?:[–-]|\bto\b)[^\d]*\d/.test(label)) return false;
  return a <= b ? day > a && day < b : day > a || day < b;
}

export function checkEdition({ html, path, template, today, expected, editions = [], published = [], notes, gate = false }) {
  const stop = [];
  const fix = [];
  const note = [];
  const ed = readEdition(html);
  const tpl = readEdition(template);

  // ------------------------------------------------ must not go live
  stop.push(...ed.errors);
  if (!/^AI News Digest — \d{1,2} [A-Z][a-z]+ \d{4}$/.test(ed.title) || !ed.date) {
    stop.push(`The title must be "AI News Digest — D Month YYYY", not "${ed.title}"`);
  } else {
    if (expected && ed.date !== expected) stop.push(`The title says ${longDate(ed.date)}, but the edition is for ${longDate(expected)}`);
    if (ed.date > today) stop.push(`The date ${longDate(ed.date)} is in the future`);
    if (ed.heading !== longDate(ed.date)) stop.push(`The page heading "${ed.heading}" does not match the title date`);
    if (path && !pathFitsDate(path, ed.date)) stop.push(`The file must be saved as "${editionPath(ed.date)}"`);
    const same = editions.filter((e) => e.date === ed.date && e.path !== path);
    if (same.length) stop.push(`Another edition already has this date: ${same[0].path}`);
  }
  for (const tag of ['title', 'style', 'script']) {
    if (tag === 'title') { if (code(ed.root, tag).length > 1) stop.push('There is more than one <title>'); continue; }
    if (JSON.stringify(code(ed.root, tag)) !== JSON.stringify(code(tpl.root, tag))) stop.push(`The <${tag}> code differs from the template`);
  }
  for (const n of findAll(ed.root, () => true)) {
    if (!TAGS.has(n.tag)) stop.push(`<${n.tag}> is not allowed in an edition`);
    for (const a of Object.keys(n.attrs)) if (!ATTRS.has(a) || (a === 'id' && n.tag !== 'span')) stop.push(`The attribute "${a}" on <${n.tag}> is not allowed`);
  }
  for (const l of ed.links) if (!/^https?:\/\/[^/\s]+\.[^/\s]+/.test(l.href) && !EARLIER.test(l.href)) stop.push(`This link is not a full https address: ${l.href}`);
  const example = PLACEHOLDER.exec(html.replace(/<!--[\s\S]*?-->/g, ''));
  if (example) stop.push(`Template example text is still in the edition: "${example[0]}"`);
  const words = visibleWords(ed);
  if (!ed.stories.length || !ed.glance.length || words < 150) stop.push(`The page is blank or almost blank (${plural(words, 'visible word')})`);
  if (gate) return { stop: [...new Set(stop)], fix, note, words, ed };

  // ------------------------------------------------ repair, then publish
  const v = rules.visibleWords;
  const min = ed.quiet ? v.quietMin : v.min;
  for (const l of ed.links) if (l.href.startsWith('http:')) fix.push(`Use the https address: ${l.href}`);
  if (words < min) fix.push(`Too short: ${words} visible words, minimum ${min}${ed.quiet ? ' on a quiet day' : ''}. Add facts, not filler`);
  if (words > v.max) fix.push(`Too long: ${words} visible words, maximum ${v.max}`);
  const bullets = ed.quiet ? rules.glance.quietCount : rules.glance.count;
  if (!inRange(ed.glance.length, bullets)) fix.push(`At a glance has ${plural(ed.glance.length, 'bullet')}; use ${bullets.join(' to ')}`);
  ed.glance.forEach((g, i) => { if (!inRange(wordCount(g), rules.glance.words)) fix.push(`Glance bullet ${i + 1} has ${wordCount(g)} words; use ${rules.glance.words.join(' to ')}`); });
  if (!ed.description) fix.push('The description is empty');
  if (ed.description.length > rules.descriptionMaxChars) fix.push(`The description has ${ed.description.length} characters; the archive cuts it at ${rules.descriptionMaxChars}`);
  if (!ed.footer.includes(ed.date ? longDate(ed.date) : '')) fix.push('The footer date does not match the title');

  const deep = ed.stories.filter((s) => s.kind === 'deep');
  const brief = ed.stories.filter((s) => s.kind === 'brief');
  if (deep.length + brief.length !== ed.stories.length) fix.push('Every story needs data-kind="deep" or data-kind="brief"');
  for (const [name, list, r] of [['deep stories', deep, rules.deep], ['briefs', brief, rules.brief]]) {
    const range = ed.quiet ? r.quietCount : r.count;
    if (!inRange(list.length, range)) fix.push(`There are ${list.length} ${name}; use ${range[0] === range[1] ? range[0] : range.join(' to ')}`);
  }
  if (!inRange(ed.watch.length, rules.watch.count)) fix.push(`The watch list has ${plural(ed.watch.length, 'item')}; use ${rules.watch.count.join(' to ')}`);
  for (const w of ed.watch) {
    const month = /^\d{4}-\d{2}$/.test(w.date) && isIsoDate(`${w.date}-01`);
    if (!month && !isIsoDate(w.date)) fix.push(`This watch item needs a <time datetime="YYYY-MM-DD">, or "YYYY-MM" if only the month is known: ${w.text.slice(0, 60)}`);
    else if (ed.date && w.date < ed.date.slice(0, w.date.length)) fix.push(`This watch item is in the past: ${w.text.slice(0, 60)}`);
    if (!w.links.some((l) => l.href.startsWith('https:'))) fix.push(`This watch item needs a source link: ${w.text.slice(0, 60)}`);
  }

  if (ed.hnIntro === undefined) note.push('There is no Hacker News watch. Say in your report why');
  else if (!inRange(ed.hn.length, rules.hn.count)) fix.push(`The Hacker News watch has ${plural(ed.hn.length, 'thread')}; use ${rules.hn.count.join(' to ')}`);
  if (ed.hnIntro !== undefined && ed.hnIntro !== tpl.hnIntro) fix.push('The Hacker News watch must start with the line from the template, and hold only that line and the list');
  const ids = new Set();
  const recent = editions.filter((e) => ed.date && e.date && e.date < ed.date && daysBetween(e.date, ed.date) <= rules.memoryDays);
  for (const t of ed.hn) {
    const at = `Hacker News thread "${t.text.slice(0, 50)}"`;
    const id = t.links.map((l) => THREAD.exec(l.href)?.[1]).find(Boolean);
    if (!id) fix.push(`${at} needs a link to https://news.ycombinator.com/item?id=...`);
    if (id && ids.size === ids.add(id).size) fix.push(`${at} is in the list twice`);
    if (!inRange(wordCount(t.text), rules.hn.words)) fix.push(`${at} has ${wordCount(t.text)} words; use ${rules.hn.words.join(' to ')}`);
    if (!/\d point/.test(t.text) || !/\d comment/.test(t.text)) fix.push(`${at} needs its points and comments`);
    const shown = id && recent.find((e) => new RegExp(`item\\?id=${id}\\b`).test(e.html || ''));
    if (shown) fix.push(`${at} was already in the ${longDate(shown.date)} edition; use a different thread`);
  }

  let fresh = 0;
  for (const s of ed.stories) {
    const at = `"${s.headline.slice(0, 60)}"`;
    const size = wordCount(`${s.headline} ${proseOf(s)}`);
    const range = (s.kind === 'deep' ? rules.deep : rules.brief).words;
    if (!inRange(size, range)) fix.push(`${at} has ${size} words; use ${range.join(' to ')}`);
    if (wordCount(s.headline) > rules.headlineMaxWords) fix.push(`${at}: the headline has more than ${rules.headlineMaxWords} words`);
    if (s.kind === 'deep') for (const [p, label] of Object.entries(PARTS)) if (wordCount(s.parts[p] || '') < wordCount(label) + 3) fix.push(`${at}: the part "${label}" is missing or empty`);
    if (s.kind === 'brief' && !s.parts.brief) fix.push(`${at}: the text needs data-part="brief"`);

    if (!s.when) fix.push(`${at}: no visible date`);
    if (!isIsoDate(s.date)) fix.push(`${at}: data-date must be the date of the newest fact, YYYY-MM-DD`);
    else if (ed.date) {
      const d = Number(s.date.slice(8));
      if (s.date > ed.date) fix.push(`${at}: data-date is after the edition date`);
      if (!/ongoing/i.test(s.when) && !labelHasDay(s.when, d)) fix.push(`${at}: the visible date "${s.when}" does not match data-date ${s.date}`);
      if (s.kind === 'deep' && daysBetween(s.date, ed.date) <= rules.freshDays) fresh++;
    }

    const out = s.links.filter((l) => l.href.startsWith('https:'));
    const sites = new Set(out.map((l) => hostOf(l.href)).filter((h) => !rules.ownSites.includes(h)));
    const need = s.kind === 'deep' ? rules.deep.minSites : 1;
    if (sites.size < need) fix.push(`${at} links to ${plural(sites.size, 'site')}; use at least ${need}`);
    for (const h of sites) if (rules.weakSources.some((w) => h === w || h.endsWith(`.${w}`))) fix.push(`${at}: replace the aggregator ${h} with the original report`);

    const back = s.links.map((l) => EARLIER.exec(l.href)?.[1]).filter(Boolean);
    for (const b of back) if (editions.length && !editions.some((e) => e.date === b)) fix.push(`${at}: there is no ${longDate(b)} edition to link to`);
    if (s.links.some((l) => EARLIER.test(l.href) && l.target !== '_top')) fix.push(`${at}: add target="_top" to the link to the earlier edition`);
    const repeat = back.length ? null : findRepeat(s, published);
    if (repeat) {
      const msg = `${at} looks like "${repeat.story.headline.slice(0, 60)}" (${longDate(repeat.story.edition)}; ${repeat.why})`;
      if (repeat.strong) fix.push(`${msg}. Drop it, or state the new fact and link to ?date=${repeat.story.edition}. If it is a different story, leave it and say so in your report`);
      else note.push(`${msg}. Check that it is a different story`);
    }
  }
  const needFresh = Math.min(2, deep.length);
  if (deep.length && fresh < needFresh) fix.push(`Only ${fresh} of ${deep.length} deep stories have a fact from the last ${rules.freshDays} days; use at least ${needFresh}`);

  // Source titles and quotes can hold these words for good reasons, so they are not scanned.
  const prose = [ed.description, ...ed.glance, ...ed.stories.map((s) => `${s.headline} ${proseOf(s)}`), ...ed.watch.map((w) => w.text), ...ed.hn.map((t) => t.text)].join('\n');
  const lower = prose.replace(/“[^”]*”|"[^"]*"/g, ' ').toLowerCase().replace(/’/g, "'");
  for (const p of rules.workingNotes) if (new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(lower)) fix.push(`Working note in the text: "${p}". Attribute the claim or drop it`);
  if (notes !== undefined) {
    const known = new Set(numbersIn(notes));
    for (const n of numbersIn(prose)) if (!known.has(n)) fix.push(`The number ${n} is not in the research notes. Correct it from the source, or remove it`);
    const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const noted = plain(notes);
    for (const [, quote] of prose.matchAll(/“([^”]+)”/g)) {
      if (plain(quote).split(' ').length > 2 && !noted.includes(plain(quote))) fix.push(`This quotation is not in the research notes: “${quote.slice(0, 60)}”. Say it in your own words`);
    }
  }
  return { stop: [...new Set(stop)], fix: [...new Set(fix)], note, words, ed };
}

function changedFiles(path) {
  const git = (...a) => execFileSync('git', ['-C', ROOT, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const files = new Set([...git('diff', '--name-only', 'origin/main'), ...git('ls-files', '--others', '--exclude-standard')]);
  return [...files].filter((f) => f !== path && f !== 'digests.json' && f !== 'changes.json');
}

async function changesProblems(editions, today, changed) {
  let data;
  let old;
  try { data = JSON.parse(await readFile(join(ROOT, 'changes.json'), 'utf8')); } catch (e) { return { fix: [`changes.json cannot be read: ${e.message}`], note: [] }; }
  if (changed) {
    // The newest version on main that can be read, so that a broken file does not turn off the comparison.
    const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let revs = [];
    try { revs = git('log', '--format=%H', 'origin/main', '--', 'changes.json').split('\n').filter(Boolean); } catch { /* no main here */ }
    for (const rev of revs) {
      try { old = JSON.parse(git('show', `${rev}:changes.json`)); break; } catch { /* try the one before it */ }
    }
  }
  return { fix: checkChanges({ data, editions, today, rules, old }), note: rewordedNow(data, old) };
}

async function gateCheck(template, today, editions) {
  // Read the manifest that the site uses, so this checks exactly what the front page will show.
  const { digests } = JSON.parse(await readFile(join(ROOT, 'digests.json'), 'utf8'));
  const newest = digests.map((d) => d.date).sort().at(-1);
  const problems = [];
  for (const d of digests) {
    const e = editions.find((x) => x.path === d.path);
    if (!e) problems.push(`digests.json lists a file that is not there: ${d.path}`);
    else if (!e.date || !pathFitsDate(e.path, e.date)) problems.push(`The title date and the file name do not agree: ${d.path}`);
    else if (d.date === newest && newest > rules.checkAfter) {
      problems.push(...checkEdition({ html: e.html, path: e.path, template, today, editions, gate: true }).stop.map((m) => `${d.path}: ${m}`));
    }
  }
  console.log(problems.length ? `The ${newest} edition must not go live.` : `The ${newest} edition can go live.`);
  for (const p of problems) console.log(`STOP  ${p}`);
  return problems.length ? 1 : 0;
}

async function main(argv) {
  const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
  const flag = (name) => { const i = argv.indexOf(name); return i >= 0 && !!argv.splice(i, 1); };
  const notesFile = opt('--notes');
  const today = opt('--date') || easternNow().date;
  const gate = flag('--gate');
  const changed = flag('--changed');
  const editions = await listEditions();
  const template = await readFile(join(ROOT, 'templates/digest-template.html'), 'utf8');
  if (gate) return gateCheck(template, today, editions);

  // Prefer the file for today, so that a wrong title cannot send the check to yesterday's page.
  const path = argv[0] ? relative(ROOT, resolve(argv[0])).split('\\').join('/')
    : (editions.find((e) => e.path === editionPath(today)) || editions.at(-1)).path;
  const html = editions.find((e) => e.path === path)?.html ?? await readFile(join(ROOT, path), 'utf8');
  const result = checkEdition({
    html, path, template, today, editions, expected: today,
    published: await publishedStories({ before: today, days: rules.memoryDays }),
    notes: notesFile ? await readFile(notesFile, 'utf8') : undefined,
  });
  if (changed) for (const f of changedFiles(path)) result.stop.push(`This file must not change in a daily run: ${f}`);
  const problems = await changesProblems(editions, [today, easternNow().date].sort().at(-1), changed);
  result.fix.push(...problems.fix);
  result.note.push(...problems.note);
  console.log(`${path}: ${result.words} visible words, ${plural(result.ed.stories.length, 'story').replace('storys', 'stories')}`);
  for (const [label, list] of [['STOP', result.stop], ['FIX', result.fix], ['NOTE', result.note]]) for (const m of list) console.log(`${label}  ${m}`);
  if (!result.stop.length && !result.fix.length) console.log('OK');
  return result.stop.length ? 1 : result.fix.length ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`STOP  ${e.message}`); process.exitCode = 1; });
}
