# Custom domain — `cup-of-joe.net`

**Repo:** `joseph-robert-f/ai-news-digest`

The site is on **https://cup-of-joe.net/**. GitHub Pages hosts it, and Cloudflare manages
the DNS and is the proxy in front of it. The old address,
`https://joseph-robert-f.github.io/ai-news-digest/`, redirects to the new one.

## Current setup (27 December 2026)

| Setting | Where | Value |
| --- | --- | --- |
| Custom domain | GitHub: Settings → Pages | `cup-of-joe.net` |
| DNS records | Cloudflare | Four `A` records and one `CNAME`, all **Proxied** (orange cloud) |
| Always Use HTTPS | Cloudflare | **On** |
| Certificate for visitors | Cloudflare | Covers `cup-of-joe.net` and `*.cup-of-joe.net`. Cloudflare renews it. |

**Keep the proxy on.** The redirect from `http` to `https` works only while the proxy is on.
An earlier version of this file said to use "DNS only". That is no longer correct.

If you want to turn the proxy off later, do these steps in this order:

1. Set the five records to "DNS only".
2. Wait until **Settings → Pages** in GitHub shows a valid certificate for the domain.
   Until then, visitors can get a certificate warning. If nothing happens after some
   minutes, remove the custom domain on that page, type `cup-of-joe.net` again and save.
3. Turn on **Enforce HTTPS** on the same page. It can take up to 24 hours before GitHub
   offers it.
4. Open `http://cup-of-joe.net/` and make sure that it goes to `https://`.

Do not change the SSL/TLS mode in Cloudflare without a test. With the proxy on, GitHub
cannot always renew its own certificate, and a stricter mode can then stop the site. If
visitors see error 526, set the mode to **Full**.

## DNS records

| Type | Name | Target | Proxy status |
| --- | --- | --- | --- |
| A | `@` | `185.199.108.153` | Proxied |
| A | `@` | `185.199.109.153` | Proxied |
| A | `@` | `185.199.110.153` | Proxied |
| A | `@` | `185.199.111.153` | Proxied |
| CNAME | `www` | `joseph-robert-f.github.io` | Proxied |

The `CNAME` target is the host only, without the `/ai-news-digest/` path.

## What the repo knows about the domain

- Links between pages are relative, so the pages work on any address.
- The deploy uses GitHub Actions, so the repo needs no `CNAME` file. The domain is a setting
  in GitHub Pages.
- The full address is in `scripts/build-feed.mjs` (the feed needs full links), in the
  `og:image` tags of `index.html` and `archive.html`, in `.github/workflows/build.yml`, and in
  the docs. If the domain changes, change these places.
- `scripts/edition-rules.json` lists both addresses, so that an edition cannot use the site
  as its own source.

## Check after a change

- [ ] `https://cup-of-joe.net/` shows the newest edition.
- [ ] `https://cup-of-joe.net/feed.xml` opens.
- [ ] `http://cup-of-joe.net/` goes to `https://`.
- [ ] `https://www.cup-of-joe.net/` goes to `https://cup-of-joe.net/`.
- [ ] The old GitHub address goes to the new one.
