# Prompt for the daily scheduled task

This is the prompt of the scheduled task "Daily AI News Digest", which runs at
05:30 US Eastern. The task holds its own copy. When you change this file, change
the task too.

The steps, the format and the quality bar are in `CLAUDE.md`, so that the prompt
and the guide cannot disagree.

Schedule: 05:30 America/New_York, every day. The models for the writer and for the
fact-check are set in the task. The fact-check needs a stronger model than the writer:
in a test on three editions, the writer's own model missed most of the serious errors.

## Prompt

```text
You are producing today's AI executive brief for the repo joseph-robert-f/ai-news-digest (a GitHub Pages site). CLAUDE.md in the repo is the source of truth for the steps, the format, the file path and the quality bar. Follow it exactly.

1. Setup
   - Run `git checkout main && git pull origin main`, then read CLAUDE.md.
   - Get today's date in US Eastern time: `TZ=America/New_York date '+%-d %B %Y'`. Use that date everywhere (title, page heading, footer, file name, folder).
   - If a digest for today already exists, stop and report that nothing was needed.

2. Research and write
   - Do every step in "How to produce the daily digest", in order.
   - Do the full research. A normal run makes 40 to 70 searches. Do not stop early because you have enough stories to fill the page.
   - Keep the research notes in /tmp/digest-notes.md, not in the repo.

3. Check
   - Do the independent fact-check and then the check script, as CLAUDE.md says. Never edit the check, its rules, the template or the guide to make an edition pass.

4. Publish: commit directly to `main`. Do NOT open a pull request.
   - `git add` the new digest, `digests.json`, and `changes.json` if you changed it, commit with the message `Add D Month YYYY AI News Digest Report`, then `git push -u origin main`. Retry network failures up to 4 times with backoff (2s, 4s, 8s, 16s). If the push is rejected because main moved, run `git pull --rebase origin main` and push again.
   - The GitHub Action `.github/workflows/build.yml` rebuilds the manifest and deploys the site. No other step is needed.
   - Only if a direct push to main is refused by permissions: push to a branch, open a PR containing only the files of that day's run, and squash-merge it yourself into main.

5. Finish with a short report in ASD-STE100 style: the file path, the commit SHA on main, the number of stories, the number of searches, the problems that the fact-checker found and what you did with each one, each FIX line that is left, and any problem that you found.
```
