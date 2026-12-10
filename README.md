# LOOP

Household inventory and expiry tracking — _Own smarter. Waste less._

## Quick start (local)

Requires Node 22+ and Docker.

```bash
npm install
npm run db:start              # isolated Supabase stack (project id "loop", ports 553xx)
npx supabase status -o env    # copy API_URL / PUBLISHABLE_KEY / SECRET_KEY into .env.local
npm run seed:demo             # dry run: checks the target and prints the plan
npm run seed:demo -- --apply  # creates demo@loop.test with a realistic household
npm run dev                   # http://localhost:5175
```

On Windows, run `scripts/firewall-block-lan.ps1` once from an elevated PowerShell: the
Supabase CLI exposes its ports on all network interfaces, and the rule keeps them
reachable from this machine only.

See `.env.example` for the variables. Demo login: `demo@loop.test` / value of
`DEMO_PASSWORD` (local default `loop-demo-2026`). Re-run `npm run seed:demo -- --apply` before a
demo to refresh dates relative to today. The dry run prints a plan fingerprint; adding
`--expect-plan=<fingerprint>` to `--apply` refuses, writing nothing, if anything has changed since.

To fix only the demo shopping list (inventory, account and household untouched):
`npm run seed:demo -- --shopping-only` shows the plan, and adding `--apply` replaces the list
with the five entries in `scripts/demo-data.ts`. Like the full seed, it targets the local
project only (`http://127.0.0.1:55321`) and refuses anything else.

## Tests

```bash
npm test            # unit (Vitest)
npm run test:guard  # offline safety guards (no database or credentials)
npm run test:rls    # row-level security against local Supabase
npm run test:e2e    # Playwright, mobile 393px + desktop 1280px
```

## Deploy (Vercel)

1. Create a hosted Supabase project and run `npx supabase link` then `npx supabase db push`.
2. Import the repo in Vercel (framework: Vite). Set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. `vercel.json` handles SPA routing.
3. `npm run seed:demo` seeds the local project only and refuses hosted URLs. Seeding a hosted
   demo account needs its own deliberate procedure (not provided); use a strong password.

More: [`CLAUDE.md`](CLAUDE.md) (conventions) · [`docs/`](docs/) (decisions, tokens).
