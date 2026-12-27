// Checks changes.json, the data for "Changed since you read it" on the front page.
// The rules for the content are in CLAUDE.md.

import { hostOf, isIsoDate, normalUrl, readEdition, textOf, find, wordCount } from './digest.mjs';

const KEYS = { entry: ['topic', 'was', 'now'], was: ['edition', 'says'], now: ['says', 'date', 'edition', 'source'] };
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const numbers = (s) => s.match(/\d+(?:[.,]\d+)*/g) || [];

// `editions` comes from listEditions(). `old` is the file on main, to find lost entries.
export function checkChanges({ data, editions, today, rules, old }) {
  const out = [];
  if (!isObject(data) || !Array.isArray(data.changes)) return ['changes.json must be { "changes": [ ... ] }'];
  const pages = new Map();
  const page = (date) => {
    if (!pages.has(date)) {
      const e = editions.find((x) => x.date === date);
      const ed = e && readEdition(e.html);
      pages.set(date, ed && { text: textOf(find(ed.root, (n) => n.tag === 'body')), links: new Set(ed.links.map((l) => normalUrl(l.href))) });
    }
    return pages.get(date);
  };
  const topics = new Set();
  for (const [i, c] of data.changes.entries()) {
    const at = `changes.json, "${isObject(c) && typeof c.topic === 'string' ? c.topic : `entry ${i + 1}`}"`;
    if (!isObject(c) || !Array.isArray(c.was) || !c.was.length || !c.was.every(isObject) || !isObject(c.now)) { out.push(`${at}: needs "topic", a "was" list and "now"`); continue; }
    for (const [name, o] of [['entry', c], ['now', c.now], ...c.was.map((w) => ['was', w])]) {
      for (const k of Object.keys(o)) if (!KEYS[name].includes(k)) out.push(`${at}: "${k}" is not a field of ${name === 'entry' ? 'an entry' : `"${name}"`}`);
    }
    const says = (s, name) => {
      if (typeof s !== 'string' || wordCount(s) < 2 || wordCount(s) > 14 || s.length > 90) out.push(`${at}: "says" in "${name}" needs 2 to 14 words and at most 90 characters: ${s}`);
      else if (/[<>]|&\w+;|\.$|\s{2}|^\s|\s$/.test(s)) out.push(`${at}: use plain text without a final period: ${s}`);
      else return true;
      return false;
    };
    const inEdition = (s, date) => {
      const p = page(date);
      if (!p) { out.push(`${at}: there is no edition for ${date}`); return; }
      for (const n of numbers(s)) if (!p.text.includes(n)) out.push(`${at}: the number ${n} is not in the ${date} edition`);
    };
    if (typeof c.topic !== 'string' || c.topic.trim() !== c.topic || !wordCount(c.topic) || wordCount(c.topic) > 6) out.push(`${at}: "topic" needs 1 to 6 words`);
    else if (topics.size === topics.add(c.topic.toLowerCase()).size) out.push(`${at}: this topic is in the file twice. Use one entry for each topic`);
    const seen = new Set();
    for (const w of c.was) {
      if (says(w.says, 'was')) inEdition(w.says, w.edition);
      if (seen.size === seen.add(w.edition).size) out.push(`${at}: "was" has the ${w.edition} edition twice`);
      if (w.says === c.now.says) out.push(`${at}: "was" and "now" say the same thing`);
    }
    const { now } = c;
    says(now.says, 'now');
    if (!isIsoDate(now.date) || now.date > today) out.push(`${at}: "date" in "now" must be the day of the event, YYYY-MM-DD, and not in the future`);
    if (typeof now.source !== 'string' || !/^https:\/\/[^/\s]+\.[^/\s]+/.test(now.source)) out.push(`${at}: "source" must be a full https address`);
    else {
      const host = hostOf(now.source);
      if ([...rules.weakSources, ...rules.ownSites].some((w) => host === w || host.endsWith(`.${w}`))) out.push(`${at}: replace the source ${host} with the original report`);
      if (now.edition !== undefined && page(now.edition) && !page(now.edition).links.has(normalUrl(now.source))) out.push(`${at}: the source must be one of the links in the ${now.edition} edition`);
    }
    if (now.edition !== undefined) {
      if (typeof now.says === 'string') inEdition(now.says, now.edition);
      if (now.edition < now.date) out.push(`${at}: the ${now.edition} edition is older than the event`);
      if (seen.has(now.edition)) out.push(`${at}: the ${now.edition} edition cannot be in "was" and in "now"`);
    }
  }
  // What the site said does not change later, so a daily run only adds.
  for (const c of old?.changes || []) {
    const mine = data.changes.find((x) => x?.topic === c.topic);
    if (!mine) { out.push(`changes.json: the topic "${c.topic}" is gone. Put it back`); continue; }
    const said = [...c.was, ...(c.now.edition && c.now.says !== mine.now?.says ? [c.now] : [])];
    for (const w of said) if (!mine.was?.some?.((x) => x?.edition === w.edition)) out.push(`changes.json, "${c.topic}": "was" must hold what the ${w.edition} edition said: ${w.says}`);
  }
  return [...new Set(out)];
}
