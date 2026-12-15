# assie-agent-relay

Cloudflare Worker for fukuoka.website. One Worker, two jobs:

- `GET /check?url=<target>` — サイト保守チェック (site maintenance check) engine.
  Returns JSON `{ ok, url, finalUrl, score, summary, checkedAt, items[] }` with 13 items.
  Called by the checker on https://www.fukuoka.website/pwa .
  No secret required.
- `POST /` — assie, Agent chat relay. Forwards the visitor's message to an AI
  provider and returns `{ text, via }`.
  Requires the `GEMINI_API_KEY` secret, set in the Cloudflare dashboard
  (Worker → Settings → Variables and Secrets). Never put keys in code.

Production URL: https://assie-agent-relay.asi-tomoa.workers.dev/
(the original `apfj` subdomain could not be restored — Cloudflare reported
it as not available on 2026-12-15 — so callers on fukuoka.website were
updated to the `asi-tomoa` subdomain)

## History

- 2026-11-03: created as the assie, Agent Gemini relay.
- 2026-11-09: `/check` endpoint added for the site maintenance checker.
- 2026-11-28: check engine rebuilt and redeployed after the Worker was found missing.
- 2026-12-15: Worker was found missing again (host did not resolve in DNS,
  account subdomain had changed from `apfj` to `asi-tomoa`). Recreated and
  redeployed with this merged code (check + chat relay), and the code was
  saved here in GitHub so it survives outside Cloudflare.

## Redeploy

Cloudflare dashboard → Workers & Pages → `assie-agent-relay` → Edit code →
replace all of `worker.js` with this repository's `worker.js` → Deploy.
Then verify:

- `https://assie-agent-relay.asi-tomoa.workers.dev/check?url=https%3A%2F%2Fwww.fukuoka.website`
  returns JSON with `ok: true`, a score, and 13 items
  (verified 2026-12-15: score 88).
- https://www.fukuoka.website/pwa checker shows a score for
  `https://www.fukuoka.website`.

If the account's workers.dev subdomain changes again, update the callers on
fukuoka.website (the `/pwa` checker and the chat widget) to the actual
subdomain.
