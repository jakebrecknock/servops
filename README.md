# ServOps

Game-day operations for arena bar crews: counts, restocks, a warehouse queue and an ops assistant on every crew phone.

- `docs/`: the website (GitHub Pages, no build step). `index.html` is the landing page, `app.html` the app, plus Terms, Privacy and Security.
- `worker/`: the API (Cloudflare Worker + D1 + one Durable Object per venue for live updates).
- `docs/core.js`: the shared rules. The browser demo and the server run the same code.

The demo at `app.html#demo` runs fully in the browser with sample data, so it works even if the API is down.

## Run locally

```sh
npm test                                  # core + worker tests
cd worker && npm install
cp .dev.vars.example .dev.vars            # dev only: sign-in codes shown on screen
npx wrangler d1 migrations apply servops --local
npm run dev                               # API on :8787
cd ../docs && python3 -m http.server 8080 # site on :8080
```

## Deploy

1. `cd worker && npx wrangler d1 create servops`, then paste the `database_id` into `wrangler.toml`.
2. `npx wrangler d1 migrations apply servops --remote`
3. `npx wrangler secret put RESEND_API_KEY` (verify the servops.com domain in Resend so codes come from sign-in@servops.com).
4. `npm run deploy`. If the Worker URL differs from `servops-api.jakebrecknock.workers.dev`, update `docs/config.js` and the `connect-src` line in `docs/app.html`.
5. GitHub Pages: serve from the `docs/` folder. Add the site's origin to `ALLOWED_ORIGINS` in `wrangler.toml` if it isn't already there.

## AI assistant (off by default)

Clear requests ("out of limes", "which bar am I on") are handled by rules in `core.js` at no cost. To send everything else to Claude Haiku 5.5, run `npx wrangler secret put ANTHROPIC_API_KEY`. Daily calls are capped by `AI_DAILY_LIMIT`. Without a key, those questions go to the manager.

## Before a real pilot

- Have a lawyer review `terms.html` and `privacy.html`. They are a solid draft, not legal advice.
- Set up the helpdesk@servops.com mailbox.
