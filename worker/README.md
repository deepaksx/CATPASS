# catpass-api (Cloudflare Worker)

Keeps the Gemini API key on the server. The website calls `POST /generate` with
`{ subTestId, difficulty, count }` and gets back `{ text }` (Gemini's JSON output).

## Deploy (once)

```bash
cd worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY     # paste a NEW key (the old one leaked)
npx wrangler deploy                        # prints https://catpass-api.<you>.workers.dev
```

Then in GitHub → repo **Settings → Secrets and variables → Actions → Variables**, add
`VITE_API_URL` = the workers.dev URL, and delete the old `VITE_GEMINI_API_KEY` secret.

## Local dev

```bash
# worker/.dev.vars  (gitignored)
GEMINI_API_KEY=...
```
`npx wrangler dev` (port 8787) and in the app's `.env`: `VITE_API_URL=http://localhost:8787`.

Restrict the new Gemini key in Google Cloud Console to the Generative Language API only.
