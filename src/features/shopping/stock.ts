/**
 * "Already in stock" hints for the shopping list (WF-07): does the household already have
 * something matching a list entry? Pure functions, so the rules are unit-tested.
 *
 * The data it compares is the household's own active inventory, as RLS returns it; this only
 * decides which of those items a list entry refers to. A wrong "in stock" could stop someone
 * buying what they need, so when in doubt it does not match.
 */
import type { ItemWithUrgency } from '@/features/items/api'
import { URGENCY_RANK } from '@/lib/expiry'

/** Lower-case words without accents, each reduced to a simple singular. */
export function nameWords(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(singular)
}

/** Enough for grocery names ("tomatoes", "berries", "oats"); not a full stemmer. */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 4 && word.endsWith('oes')) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/** Pack sizes and counts say how much, not what: "Milk 2 L", "Eggs x 12", "Oats (1 pack)". */
// prettier-ignore
const AMOUNT_WORDS = new Set(['g', 'kg', 'mg', 'ml', 'cl', 'l', 'oz', 'lb', 'pc', 'pcs', 'pack', 'x'])

/**
 * Words that describe a product without making it a different one: "Basmati rice" is rice, and
 * "Full-fat milk" is milk. An item whose name adds any other word is treated as a different
 * product: "Coconut milk", "Peanut butter", "Ice cream", "Black pepper". Compared after
 * nameWords(), so lower case without accents. Add a word only if it can never change what a
 * product is.
 */
// prettier-ignore
const DESCRIBING_WORDS = new Set([
  // Freshness, storage, origin
  'fresh', 'frozen', 'chilled', 'organic', 'local',
  // Size and preparation
  'large', 'medium', 'small', 'whole', 'sliced', 'diced', 'chopped', 'boneless', 'skinless',
  'plain', 'natural', 'salted', 'unsalted',
  // Fat content and grade
  'full', 'fat', 'low', 'free', 'semi', 'skim', 'skimmed', 'light', 'extra', 'virgin', 'range',
  // Varieties sold as the same product
  'basmati', 'jasmine', 'greek', 'arabic', 'cherry', 'medjool',
  // Arabic: Arabic, fresh, frozen, local, full, low, fat
  'عربي', 'طازج', 'طازة', 'مجمد', 'بلدي', 'كامل', 'قليل', 'الدسم',
])

export type ProductName = {
  /** The words that say what the product is. */
  words: string[]
  /** Its main noun: "rice" in "Basmati rice", "chocolate" in "Milk chocolate". */
  head: string | undefined
}

/**
 * What a name is about. Notes in brackets or after a comma or spaced dash ("Tomatoes, cherry",
 * "Milk - full fat") and amounts are left out. The main noun is the last word in English
 * ("Lemon juice" is juice) and the first in Arabic, where the noun comes before its describing
 * words ("خبز عربي" is bread).
 */
export function productName(name: string): ProductName {
  const core = name.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/,|\s[-–—]\s/)[0] ?? ''
  const words = nameWords(core).filter((w) => !/\p{N}/u.test(w) && !AMOUNT_WORDS.has(w))
  const headFirst = /\p{Script=Arabic}/u.test(core)
  return { words, head: headFirst ? words[0] : words.at(-1) }
}

/**
 * The active item a list entry refers to, if any. Both must name the same kind of product:
 * - the same main noun ("Rice" does not find "Rice cakes");
 * - every word of the entry in the item's name ("Low-fat milk" does not find "Milk");
 * - any other word in the item's name only describes it ("Rice" finds "Basmati rice", but
 *   "Milk" does not find "Coconut milk").
 * Items whose date has passed are never counted as stock. When several match, the most urgent
 * one, so the hint points at what to use first.
 */
export function findInStock(
  entryName: string,
  active: readonly ItemWithUrgency[],
): ItemWithUrgency | undefined {
  const wanted = productName(entryName)
  if (!wanted.head) return undefined
  return active
    .filter((item) => {
      if (item.urgency === 'passed') return false
      const have = productName(item.name)
      return (
        have.head === wanted.head &&
        wanted.words.every((word) => have.words.includes(word)) &&
        have.words.every((word) => wanted.words.includes(word) || DESCRIBING_WORDS.has(word))
      )
    })
    .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency])[0]
}
