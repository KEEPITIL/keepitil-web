# TUITEA web app: never framed (Cloudflare Transform Rule) — NOT APPLIED

**Status: proposal. Merging this PR changes nothing live.** GitHub Pages ignores `_headers`; the headers come from Cloudflare, so KODE applies the rule below after merge (live infrastructure).

Why: `/app/tuitea/app/` shows the OAuth consent screen for AI apps ("Connect an AI app to your TUITEA?"). A page that frames it could trick a person into tapping Allow. Today (curl -I, 2026-12-30) it already sends `X-Frame-Options: SAMEORIGIN` and `frame-ancestors 'self'` from the site-wide rule, so other sites cannot frame it; this tightens it to "no one, not even keepitil.com pages".

## Rule: Rules > Transform Rules > Modify Response Header
- **When:** `(http.host eq "keepitil.com" and starts_with(http.request.uri.path, "/app/tuitea/app/"))`
- **Set static:** `X-Frame-Options` = `DENY`; `Content-Security-Policy` = `frame-ancestors 'none'`
- Put it **below** the site-wide header rule that sets `frame-ancestors 'self'`: Cloudflare runs Transform Rules in order and a later rule overwrites an earlier one, so this path-specific rule must come last to win. (Or make the site-wide rule skip this path.)

## Does anything legitimately frame the TUITEA web app?
Checked 2026-12-30 across this repo: every `<iframe>` / `createElement('iframe')` is a video or audio embed (YouTube, SoundCloud), the community chat, `/dashboard` staging, or `/yt-embed.html`. None points at `/app/tuitea/`. The iOS/Android TUITEA apps are native shells that load their own bundle, not an iframe of this URL. `tests/tuitea-app-frame-guard.test.cjs` fails if a page starts framing it.

## Verify after applying
```
curl -sI https://keepitil.com/app/tuitea/app/ | grep -iE "x-frame-options|content-security-policy"
# x-frame-options: DENY
# content-security-policy: frame-ancestors 'none'
```
## Rollback
Delete the rule; the site-wide `SAMEORIGIN` / `frame-ancestors 'self'` applies again.
