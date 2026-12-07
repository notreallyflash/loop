import type { Run } from './harness.ts'

/** Ledger invariants over every item of a run. Returns the names of the violated ones. */
export async function checkInvariants(run: Run): Promise<string[]> {
  const checks: Record<string, string> = {
    'item matches its latest event (or genesis)': `
      select count(*) from __S__.items i
      left join lateral (select * from __S__.events e where e.item_id = i.id order by seq desc limit 1) l on true
      where (l.id is null and (i.qty <> 0 or i.version <> 0))
         or (l.id is not null and (i.qty <> l.qty_after or i.version <> l.seq))`,
    'no negative quantity': `
      select (select count(*) from __S__.items where qty < 0) + (select count(*) from __S__.events where qty_after < 0)`,
    'seq contiguous per item': `
      select count(*) from (select seq, row_number() over (partition by item_id order by seq) rn from __S__.events) s
      where seq <> rn`,
    'snapshot = previous + delta': `
      select count(*) from (select qty_after, delta,
        lag(qty_after, 1, 0::numeric) over (partition by item_id order by seq) prev from __S__.events) s
      where qty_after <> prev + delta`,
    'at most one event per request': `
      select count(*) from (select request_id from __S__.events group by 1 having count(*) > 1) d`,
    'no event reversed twice': `
      select count(*) from (select reverses_event_id from __S__.events
        where reverses_event_id is not null group by 1 having count(*) > 1) d`,
    'every event has a request': `
      select count(*) from __S__.events e
      where not exists (select 1 from __P__.mutation_requests r where r.request_id = e.request_id)`,
  }
  const failed: string[] = []
  for (const [name, text] of Object.entries(checks)) {
    const { rows } = await run.admin.query<{ n: string }>(`select (${run.sql(text)})::text as n`)
    if (rows[0]?.n !== '0') failed.push(`${name} (${rows[0]?.n})`)
  }
  return failed
}
