# LOOP

Household inventory and expiry tracking — _Own smarter. Waste less._

## Quick start (local)

Requires Node 22+ and Docker.

```bash
npm install
npm run db:start              # isolated Supabase stack (project id "loop", ports 553xx)
npx supabase status -o env    # copy API_URL / PUBLISHABLE_KEY / SECRET_KEY into .env.local
npm run seed:demo             # creates demo@loop.test with a realistic household
npm run dev                   # http://127.0.0.1:5175
```

On Windows, run `scripts/firewall-block-lan.ps1` once from an elevated PowerShell: the
Supabase CLI exposes its ports on all network interfaces, and the rule keeps them
reachable from this machine only.

See `.env.example` for the variables. Demo login: `demo@loop.test` / value of
`DEMO_PASSWORD` (local default `loop-demo-2026`). Re-run `npm run seed:demo` before a demo
to refresh dates relative to today.

## Tests

```bash
npm test            # unit (Vitest)
npm run test:rls    # row-level security against local Supabase
npm run test:e2e    # Playwright, mobile 393px + desktop 1280px
```

## Deploy (Vercel)

1. Create a hosted Supabase project and run `npx supabase link` then `npx supabase db push`.
2. Import the repo in Vercel (framework: Vite). Set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. `vercel.json` handles SPA routing.
3. Seed the hosted demo account locally with the hosted URL + secret key:
   `npm run seed:demo` (use a strong `DEMO_PASSWORD`).

More: [`CLAUDE.md`](CLAUDE.md) (conventions) · [`docs/`](docs/) (decisions, tokens).
