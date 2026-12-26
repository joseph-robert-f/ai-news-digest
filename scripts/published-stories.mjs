#!/usr/bin/env node
// Lists the stories of the last 14 days and the open items on the last watch list,
// so a run does not repeat or forget one by accident.
//
//   node scripts/published-stories.mjs [--days 14] [--before YYYY-MM-DD] [--find "text"]

import { join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { ROOT, easternNow, isIsoDate, listEditions, publishedStories, readEdition } from './lib/digest.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const { memoryDays } = JSON.parse(await readFile(join(ROOT, 'scripts/edition-rules.json'), 'utf8'));
const before = opt('--before', easternNow().date);
if (!isIsoDate(before)) { console.error('--before needs a date as YYYY-MM-DD'); process.exit(1); }
const text = opt('--find', '').toLowerCase();
const root = resolve(opt('--root', ROOT));
const stories = (await publishedStories({ root, before, days: Number(opt('--days', memoryDays)) }))
  .filter((s) => `${s.headline} ${s.body}`.toLowerCase().includes(text));

let day = '';
for (const s of stories.reverse()) {
  if (s.edition !== day) { day = s.edition; console.log(`\n## ${day} edition`); }
  console.log(`- [${s.when}] ${s.headline}`);
  if (text) console.log(`  ${s.body.slice(0, 900)}`);
}
if (!stories.length) console.log('No story found.');

const last = (await listEditions(root)).filter((e) => e.date && e.date < before).at(-1);
const open = last ? readEdition(last.html).watch : [];
if (open.length && !text) console.log(`\n## Watch list of the ${last.date} edition\n${open.map((w) => `- ${w.text}`).join('\n')}`);
