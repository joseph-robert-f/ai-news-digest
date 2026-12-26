#!/usr/bin/env node
// Lists the stories of the last 14 days, so a run does not repeat one by accident.
//
//   node scripts/published-stories.mjs [--days 14] [--before YYYY-MM-DD] [--find "text"]

import { join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { ROOT, easternNow, hostOf, isIsoDate, publishedStories } from './lib/digest.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const { memoryDays } = JSON.parse(await readFile(join(ROOT, 'scripts/edition-rules.json'), 'utf8'));
const before = opt('--before', easternNow().date);
if (!isIsoDate(before)) { console.error('--before needs a date as YYYY-MM-DD'); process.exit(1); }
const text = opt('--find', '').toLowerCase();
const stories = (await publishedStories({ root: resolve(opt('--root', ROOT)), before, days: Number(opt('--days', memoryDays)) }))
  .filter((s) => `${s.headline} ${s.body}`.toLowerCase().includes(text));

let day = '';
for (const s of stories.reverse()) {
  if (s.edition !== day) { day = s.edition; console.log(`\n## ${day} edition`); }
  console.log(`- [${s.when}] ${s.headline} (${[...new Set(s.links.map((l) => hostOf(l.href)).filter(Boolean))].slice(0, 4).join(', ')})`);
  if (text) console.log(`  ${s.body.slice(0, 900)}`);
}
if (!stories.length) console.log('No story found.');
