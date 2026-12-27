// Opens one issue when today's edition is not deployed after 07:00 US Eastern.
// See .github/workflows/edition-watch.yml.
//
// It reads GitHub's own records, not the site. Cloudflare protects the site's
// domain and refuses automated visitors, so a page request from here fails also
// when the site is correct.

import { pathToFileURL } from 'node:url';
import { easternNow, longDate, readEdition, wordCount, textOf, find } from '../../scripts/lib/digest.mjs';

export const EARLIEST = 7 * 60; // minutes after midnight, US Eastern

const enc = (path) => path.split('/').map(encodeURIComponent).join('/');

// Returns null when today's edition is deployed, or one sentence that says what
// is wrong. `api(path)` gets a path in this repository and returns the JSON, or
// null if GitHub answers 404.
export async function findProblem(date, api) {
  const file = async (path, ref) => {
    const f = await api(`contents/${enc(path)}?ref=${ref}`);
    return f && Buffer.from(f.content, 'base64').toString('utf8');
  };
  const entry = JSON.parse(await file('digests.json', 'main') || '{}').digests?.find((d) => d.date === date);
  const html = entry && await file(entry.path, 'main');
  if (!html) return 'The main branch has no edition with today\'s date.';
  const ed = readEdition(html);
  const main = find(ed.root, (n) => n.tag === 'main');
  if (ed.date !== date || !main || wordCount(textOf(main)) < 150) return 'The page for today\'s edition is blank or has the wrong date.';

  // The newest deploy that succeeded is the one that readers see.
  for (const d of await api('deployments?environment=github-pages&per_page=10') || []) {
    const [last] = await api(`deployments/${d.id}/statuses?per_page=1`) || [];
    if (last?.state !== 'success') continue;
    return await api(`contents/${enc(entry.path)}?ref=${d.sha}`) ? null
      : 'Today\'s edition is on the main branch, but the site was not deployed with it.';
  }
  return 'Today\'s edition is on the main branch, but no recent deploy of the site succeeded.';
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
  const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_OWNER: owner, GITHUB_API_URL, GITHUB_SERVER_URL, GITHUB_REF_NAME } = process.env;
  const testRun = GITHUB_REF_NAME !== 'main'; // a run on another branch never opens an issue
  const now = easternNow();
  if (now.minutes < EARLIEST) { console.log('It is before 07:00 US Eastern. Nothing to check yet.'); return; }

  const api = async (path, init = {}) => {
    const res = await fetch(`${GITHUB_API_URL}/repos/${repo}/${path}`, {
      ...init, headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub API ${path}: HTTP ${res.status}`);
    return res.json();
  };

  let problem = await findProblem(now.date, api);
  for (let i = 0; problem && !testRun && i < 2; i++) { // a deploy can still be in progress
    console.log(`${problem} Trying again in 90 seconds.`);
    await new Promise((r) => { setTimeout(r, 90_000); });
    problem = await findProblem(now.date, api);
  }
  if (!problem) { console.log(`The ${longDate(now.date)} edition is live.`); return; }
  if (testRun) { console.log(`Test run, so no issue: ${problem}`); return; }

  const issue = issueFor(now.date, problem, { owner, repo, server: GITHUB_SERVER_URL });
  const recent = await api('issues?state=all&creator=github-actions%5Bbot%5D&per_page=30');
  if ((recent || []).some((i) => i.title === issue.title)) { console.log('The issue for today already exists.'); return; }
  const made = await api('issues', { method: 'POST', body: JSON.stringify(issue) });
  if (!made) throw new Error('GitHub did not open the issue.');
  console.log(`${problem} Opened ${made.html_url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
