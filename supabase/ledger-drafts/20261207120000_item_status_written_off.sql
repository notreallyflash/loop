-- Inventory ledger, part 0 of 3: new terminal status for a stock count to zero.
--
-- DRAFT. Not in supabase/migrations/ until the whole rollout (parts 1-3 and the app switch)
-- is ready. See supabase/ledger-drafts/README.md.
--
-- Own file and own transaction: a value added with ALTER TYPE ... ADD VALUE cannot be used
-- until it commits. Part 1 never uses it; part 2 (state machine) does, at run time.
-- IF NOT EXISTS: Postgres cannot drop an enum value, so re-applying after an incomplete
-- revert must succeed. (The revert script rebuilds the type instead; see its header.)
alter type public.item_status add value if not exists 'written_off' after 'discarded';
