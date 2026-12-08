/**
 * Offline tests for the rollback-fidelity fingerprint in scripts/verify-ledger.ts: generated
 * RI trigger numbers are ignored, every meaningful catalog difference is still detected.
 * Pure functions only; nothing here connects to a database.
 */
import { describe, expect, it } from 'vitest'
import {
  constraintLine,
  digestLines,
  triggerLine,
  type ConstraintRow,
  type TriggerRow,
} from '../../scripts/verify-ledger.ts'

/** items_household_id_fkey's check trigger on the referencing side, as pg_trigger reports it. */
const ri = (over: Partial<TriggerRow> = {}): TriggerRow => ({
  rel: 'items',
  name: 'RI_ConstraintTrigger_c_17321',
  internal: true,
  def: null,
  constraint_name: 'items_household_id_fkey',
  constraint_rel: 'items',
  other_rel: 'households',
  fn: '"RI_FKey_check_ins"()',
  type: 5,
  enabled: 'O',
  deferrable: false,
  initdeferred: false,
  cols: '',
  nargs: 0,
  ...over,
})

const user = (over: Partial<TriggerRow> = {}): TriggerRow => ({
  ...ri(),
  name: 'items_touch',
  internal: false,
  def: 'CREATE TRIGGER items_touch BEFORE UPDATE ON public.items FOR EACH ROW EXECUTE FUNCTION touch_item()',
  constraint_name: null,
  constraint_rel: null,
  other_rel: null,
  fn: 'touch_item()',
  ...over,
})

const fk = (over: Partial<ConstraintRow> = {}): ConstraintRow => ({
  rel: 'items',
  name: 'items_household_id_fkey',
  type: 'f',
  def: 'FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE',
  deferrable: false,
  deferred: false,
  validated: true,
  ...over,
})

describe('RI trigger normalisation', () => {
  it('ignores only the generated number of a re-created foreign key trigger', () => {
    expect(triggerLine(ri({ name: 'RI_ConstraintTrigger_c_17321' }))).toBe(
      triggerLine(ri({ name: 'RI_ConstraintTrigger_c_29804' })),
    )
    expect(triggerLine(ri({ name: 'RI_ConstraintTrigger_a_5', rel: 'households' }))).toBe(
      triggerLine(ri({ name: 'RI_ConstraintTrigger_a_99999', rel: 'households' })),
    )
    expect(triggerLine(ri())).toContain('RI_ConstraintTrigger_c_<oid>')
  })

  it('keeps the side of the foreign key (a = referenced, c = referencing)', () => {
    expect(triggerLine(ri({ name: 'RI_ConstraintTrigger_a_1' }))).not.toBe(
      triggerLine(ri({ name: 'RI_ConstraintTrigger_c_1' })),
    )
  })

  it.each<[string, Partial<TriggerRow>]>([
    ['table', { rel: 'shopping_list_items' }],
    ['owning constraint', { constraint_name: 'items_unit_fkey' }],
    ['constraint table', { constraint_rel: 'inventory_events' }],
    ['other table', { other_rel: 'units' }],
    ['function (insert vs update check, or the delete action)', { fn: '"RI_FKey_check_upd"()' }],
    ['timing/events', { type: 17 }],
    ['enabled state', { enabled: 'D' }],
    ['deferrability', { deferrable: true }],
    ['initially deferred', { initdeferred: true }],
    ['columns', { cols: '2' }],
    ['argument count', { nargs: 1 }],
  ])('still detects a change of %s', (_name, change) => {
    expect(triggerLine(ri({ name: 'RI_ConstraintTrigger_c_1', ...change }))).not.toBe(
      triggerLine(ri({ name: 'RI_ConstraintTrigger_c_2' })),
    )
  })

  it('normalises nothing that is not a generated RI trigger name', () => {
    // internal, but not tied to a constraint
    expect(triggerLine(ri({ constraint_name: null, name: 'RI_ConstraintTrigger_c_1' }))).not.toBe(
      triggerLine(ri({ constraint_name: null, name: 'RI_ConstraintTrigger_c_2' })),
    )
    // internal, constraint-backed, but another naming scheme
    expect(triggerLine(ri({ name: 'some_internal_7' }))).not.toBe(
      triggerLine(ri({ name: 'some_internal_8' })),
    )
    // a user trigger that merely looks like an RI trigger keeps its exact definition
    const spoof = (n: number) =>
      user({
        name: `RI_ConstraintTrigger_a_${n}`,
        def: `CREATE TRIGGER "RI_ConstraintTrigger_a_${n}" BEFORE UPDATE ON public.items FOR EACH ROW EXECUTE FUNCTION touch_item()`,
      })
    expect(triggerLine(spoof(1))).not.toBe(triggerLine(spoof(2)))
  })
})

describe('user-defined triggers stay strict', () => {
  it.each<[string, Partial<TriggerRow>]>([
    [
      'timing (INSERT OR UPDATE vs UPDATE)',
      { def: user().def!.replace('BEFORE UPDATE', 'BEFORE INSERT OR UPDATE') },
    ],
    ['function', { def: user().def!.replace('touch_item()', 'other_fn()') }],
    ['name', { def: user().def!.replace('items_touch', 'items_touch2') }],
    ['enabled state', { enabled: 'D' }],
  ])('detects a change of %s', (_name, change) => {
    expect(triggerLine(user(change))).not.toBe(triggerLine(user()))
  })
})

describe('foreign keys stay strict', () => {
  it.each<[string, Partial<ConstraintRow>]>([
    ['delete action', { def: fk().def.replace('CASCADE', 'RESTRICT') }],
    ['update action', { def: `${fk().def} ON UPDATE CASCADE` }],
    ['referenced table', { def: fk().def.replace('households(id)', 'profiles(id)') }],
    ['referenced columns', { def: fk().def.replace('households(id)', 'households(owner_id)') }],
    ['referencing columns', { def: fk().def.replace('(household_id)', '(category_id)') }],
    ['match type', { def: `${fk().def} MATCH FULL` }],
    ['deferrability', { deferrable: true }],
    ['initially deferred', { deferred: true }],
    ['validation state', { validated: false }],
    ['name', { name: 'items_household_fkey' }],
    ['table', { rel: 'shopping_list_items' }],
  ])('detects a change of %s', (_name, change) => {
    expect(constraintLine(fk(change))).not.toBe(constraintLine(fk()))
  })
})

describe('fingerprint digest', () => {
  // Baseline vs. revert: the household FK was dropped and re-created, so its four RI triggers
  // have new numbers; nothing else changed.
  const state = (numbers: [number, number, number, number], delete_action = 'CASCADE') => [
    'r public.items r rls=true force=false opts= owner=postgres acl=postgres=arwdDxtm/postgres',
    'f public.touch_item() returns trigger lang=13 volatile=v owner=postgres src=abc definer=false config=search_path="" acl=',
    'rows public.items d41d8cd98f00b204e9800998ecf8427e',
    constraintLine(fk({ def: fk().def.replace('CASCADE', delete_action) })),
    triggerLine(user()),
    triggerLine(ri({ name: `RI_ConstraintTrigger_c_${numbers[0]}` })),
    triggerLine(
      ri({ name: `RI_ConstraintTrigger_c_${numbers[1]}`, fn: '"RI_FKey_check_upd"()', type: 17 }),
    ),
    triggerLine(
      ri({
        name: `RI_ConstraintTrigger_a_${numbers[2]}`,
        rel: 'households',
        fn: '"RI_FKey_cascade_del"()',
        type: 9,
      }),
    ),
    triggerLine(
      ri({
        name: `RI_ConstraintTrigger_a_${numbers[3]}`,
        rel: 'households',
        fn: '"RI_FKey_noaction_upd"()',
        type: 17,
      }),
    ),
  ]

  it('matches across a drop and re-create of the same foreign key', () => {
    expect(digestLines(state([17321, 17322, 17319, 17320])).digest).toBe(
      digestLines(state([29804, 29805, 29802, 29803])).digest,
    )
  })

  it('detects a changed delete action even with new trigger numbers', () => {
    expect(digestLines(state([17321, 17322, 17319, 17320])).digest).not.toBe(
      digestLines(state([29804, 29805, 29802, 29803], 'RESTRICT')).digest,
    )
  })

  it('detects a change to any single line, a missing line and an extra line', () => {
    const base = state([1, 2, 3, 4])
    const digest = digestLines(base).digest
    for (const [i, line] of base.entries()) {
      const changed = [...base]
      changed[i] = `${line} `
      expect(digestLines(changed).digest, `line ${i}`).not.toBe(digest)
      expect(digestLines(base.filter((_, j) => j !== i)).digest, `without line ${i}`).not.toBe(
        digest,
      )
    }
    expect(digestLines([...base, 'p public.items extra']).digest).not.toBe(digest)
    expect(digestLines([...base, base[0]!]).digest).not.toBe(digest) // duplicates count
  })

  it('does not depend on the order of the catalog queries', () => {
    const base = state([1, 2, 3, 4])
    expect(digestLines([...base].reverse()).digest).toBe(digestLines(base).digest)
  })
})
