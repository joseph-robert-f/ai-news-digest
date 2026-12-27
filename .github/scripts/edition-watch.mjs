// Opens one issue when today's edition is not on the live site after 07:00 US
// Eastern. See .github/workflows/edition-watch.yml.

import { pathToFileURL } from 'node:url';
import { easternNow, longDate, readEdition, wordCount, textOf, find } from '../../scripts/lib/digest.mjs';

export const EARLIEST = 7 * 60; // minutes after midnight, US Eastern

// Returns null when today's edition is live, or one sentence that says what is wrong.
export async function findProblem(site, date, get = fetch) {
  const bust = `?check=${Date.now()}`;
  try {
    const res = await get(new URL(`digests.json${bust}`, site));
    if (!res.ok) {
      console.log(`${res.url} answered ${res.status}, server "${res.headers?.get('server')}", type "${res.headers?.get('content-type')}": ${textOf(readEdition(await res.text()).root).slice(0, 300)}`);
      return `The site did not answer correctly (HTTP ${res.status} for digests.json).`;
    }
    const entry = ((await res.json()).digests || []).find((d) => d.date === date);
    if (!entry) return 'The site has no edition with today\'s date.';
    const page = await get(new URL(entry.path.split('/').map(encodeURIComponent).join('/') + bust, site));
    if (!page.ok) return `The site lists today's edition, but the page does not open (HTTP ${page.status}).`;
    const ed = readEdition(await page.text());
    const main = find(ed.root, (n) => n.tag === 'main');
    if (ed.date !== date || !main || wordCount(textOf(main)) < 150) return 'The page for today\'s edition is blank or has the wrong date.';
    return null;
  } catch (e) {
    return `The site could not be read (${e.cause?.code || e.message}).`;
  }
}

export function issueFor(date, problem, { owner, repo, server = 'https://github.com' }) {
  const base = `${server}/${repo}`;
  return {
    title: `No AI News Digest on the site for ${longDate(date)}`,
    body: [
      `@${owner} ${problem}`, '',
      'Check these three places, in this order:', '',
      `1. [Commits on main](${base}/commits/main). If there is no commit for today, the scheduled task did not finish. Open the task at https://claude.ai/code/routines and read its last run.`,
      `2. [Build and deploy site](${base}/actions/workflows/build.yml). If today's run says that the edition did not pass the check, its summary gives the reason.`,
      '3. If the deploy itself failed, run that workflow again.', '',
      'This is the only message for today. Close this issue when you do not need it.',
    ].join('\n'),
  };
}

async function main() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_OWNER: owner, GITHUB_API_URL, GITHUB_SERVER_URL, SITE_URL, GITHUB_REF_NAME } = process.env;
  const testRun = GITHUB_REF_NAME !== 'main'; // a run on another branch never opens an issue
  const now = easternNow();
  if (now.minutes < EARLIEST) { console.log('It is before 07:00 US Eastern. Nothing to check yet.'); return; }

  let problem = await findProblem(SITE_URL, now.date);
  for (let i = 0; problem && !testRun && i < 2; i++) { // a deploy can still be in progress
    console.log(`${problem} Trying again in 90 seconds.`);
    await new Promise((r) => { setTimeout(r, 90_000); });
    problem = await findProblem(SITE_URL, now.date);
  }
  if (!problem) { console.log(`The ${longDate(now.date)} edition is live.`); return; }

  if (testRun) { console.log(`Test run, so no issue: ${problem}`); return; }

  const api = async (path, init = {}) => {
    const res = await fetch(`${GITHUB_API_URL}/repos/${repo}/${path}`, {
      ...init, headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`GitHub API ${path}: HTTP ${res.status}`);
    return res.json();
  };
  const issue = issueFor(now.date, problem, { owner, repo, server: GITHUB_SERVER_URL });
  const recent = await api('issues?state=all&creator=github-actions%5Bbot%5D&per_page=30');
  if (recent.some((i) => i.title === issue.title)) { console.log('The issue for today already exists.'); return; }
  const made = await api('issues', { method: 'POST', body: JSON.stringify(issue) });
  console.log(`${problem} Opened ${made.html_url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
