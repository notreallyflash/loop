import { describe, expect, it } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import { addDays, format } from 'date-fns'
import { getUrgency, type Urgency } from '@/lib/expiry'
import { DEMO_ACTIVE, DEMO_SHOPPING, DEMO_SHOPPING_STORY } from '../../../scripts/demo-data.ts'
import { findInStock, nameWords, productName } from './stock'

const item = (name: string, urgency: Urgency = 'later', id = name) =>
  ({ id, name, urgency, storage: 'pantry' }) as ItemWithUrgency

describe('nameWords', () => {
  it.each([
    ['Greek yogurt', ['greek', 'yogurt']],
    ['  Crème  FRAÎCHE ', ['creme', 'fraiche']],
    ['Tomatoes', ['tomato']],
    ['Frozen berries', ['frozen', 'berry']],
    ['Oats', ['oat']],
    ['Chickpeas (2 cans)', ['chickpea', '2', 'can']],
    ['Low-fat milk', ['low', 'fat', 'milk']],
    ['Swiss cheese', ['swiss', 'cheese']], // a double "s" is never a plural
    // Not a real singular, but the same on both sides, which is all matching needs.
    ['Hummus', ['hummu']],
    ['Glass', ['glass']],
    ['Peas', ['pea']],
    ['Gas', ['gas']],
  ])('%s -> %j', (name, words) => {
    expect(nameWords(name)).toEqual(words)
  })
})

describe('findInStock', () => {
  const pantry = [item('Basmati rice'), item('Greek yogurt'), item('Oats'), item('Hummus')]

  it.each([
    ['Oats', 'Oats'],
    ['oat', 'Oats'],
    ['GREEK YOGURT', 'Greek yogurt'],
    ['Rice', 'Basmati rice'],
    ['hummus', 'Hummus'],
  ])('finds %s in %s', (entry, found) => {
    expect(findInStock(entry, pantry)?.name).toBe(found)
  })

  it.each(['Milk', 'Brown rice', 'Yogurt drink', '', '  -  '])('does not find %j', (entry) => {
    expect(findInStock(entry, pantry)).toBeUndefined()
  })

  it('points at the most urgent match when several items match', () => {
    const milks = [
      item('Milk', 'later', 'a'),
      item('Milk', 'today', 'b'),
      item('Milk', 'soon', 'c'),
    ]
    expect(findInStock('Milk', milks)?.id).toBe('b')
  })

  it('finds nothing in an empty inventory', () => {
    expect(findInStock('Milk', [])).toBeUndefined()
  })
})

describe('productName', () => {
  it.each([
    ['Basmati rice', ['basmati', 'rice'], 'rice'],
    ['Milk chocolate', ['milk', 'chocolate'], 'chocolate'],
    ['Low-fat milk', ['low', 'fat', 'milk'], 'milk'],
    // Amounts and notes say how much or which, not what.
    ['Milk 2 L', ['milk'], 'milk'],
    ['Eggs x 12', ['egg'], 'egg'],
    ['Oats (1 pack)', ['oat'], 'oat'],
    ['Water 500ml', ['water'], 'water'],
    ['Tomatoes, cherry', ['tomato'], 'tomato'],
    ['Milk - full fat', ['milk'], 'milk'],
    // Arabic puts the noun first: "خبز عربي" is bread.
    ['خبز عربي', ['خبز', 'عربي'], 'خبز'],
    ['', [], undefined],
    ['(2)', [], undefined],
  ])('%j is about %j, mainly %j', (name, words, head) => {
    expect(productName(name)).toEqual({ words, head })
  })
})

describe('findInStock: same kind of product only (M2)', () => {
  const inventory = [
    item('Milk chocolate'),
    item('Lemon juice'),
    item('Egg noodles'),
    item('Rice cakes'),
    item('Chicken stock'),
    item('Cherry tomatoes'),
    item('Chicken breast'),
    item('Arabic bread'),
    item('خبز عربي'),
    item('Full-fat milk'),
    item('Basmati rice'),
    item('Greek yogurt'),
  ]

  it.each([
    ['Milk', 'Milk chocolate'],
    ['Lemons', 'Lemon juice'],
    ['Eggs', 'Egg noodles'],
    ['Rice', 'Rice cakes'],
    ['Chicken', 'Chicken stock'],
  ])('%s is not stocked by %s alone', (entry, product) => {
    expect(findInStock(entry, [item(product)])).toBeUndefined()
  })

  it.each([
    ['Rice', 'Basmati rice'],
    ['Greek yogurt', 'Greek yogurt'],
    ['Yogurt', 'Greek yogurt'],
    ['Milk', 'Full-fat milk'],
    ['Milk (2 L)', 'Full-fat milk'],
    ['Tomatoes', 'Cherry tomatoes'],
    ['Bread', 'Arabic bread'],
    ['خبز', 'خبز عربي'],
  ])('%s is stocked by %s', (entry, found) => {
    expect(findInStock(entry, inventory)?.name).toBe(found)
  })

  it.each([
    ['Chicken thighs', 'another cut is not the same product'],
    ['Lemons', 'only lemon juice is in stock'],
    ['Brown rice', 'basmati is not brown rice'],
    ['Chocolate milk', 'milk chocolate is not chocolate milk'],
  ])('%s is not in stock: %s', (entry) => {
    expect(findInStock(entry, inventory)).toBeUndefined()
  })
})

describe('findInStock: items whose date has passed (M1)', () => {
  it('never counts them as stock', () => {
    expect(findInStock('Milk', [item('Milk', 'passed')])).toBeUndefined()
  })

  it('points at an in-date item even when a passed one is more urgent', () => {
    const milks = [item('Milk', 'passed', 'old'), item('Milk', 'later', 'fresh')]
    expect(findInStock('Milk', milks)?.id).toBe('fresh')
  })

  it.each(['today', 'soon', 'later', 'none'] as const)('still counts %s items', (urgency) => {
    expect(findInStock('Milk', [item('Milk', urgency)])?.urgency).toBe(urgency)
  })
})

describe('findInStock: the demo story (scripts/demo-data.ts, as seeded)', () => {
  // The seeded inventory, with urgency as the app works it out on the day the seed runs.
  const today = new Date()
  const demoInventory = DEMO_ACTIVE.map(
    ([name, , , , storage, , offset]) =>
      ({
        id: name,
        name,
        storage,
        urgency: getUrgency(
          offset === null ? null : format(addDays(today, offset), 'yyyy-MM-dd'),
          today,
        ),
      }) as ItemWithUrgency,
  )
  const open = DEMO_SHOPPING.filter(([, , checked]) => !checked).map(([name]) => name)
  const completed = DEMO_SHOPPING.filter(([, , checked]) => checked).map(([name]) => name)

  it('has the approved shopping list', () => {
    expect(DEMO_SHOPPING.map(([name, , checked]) => [name, checked])).toEqual([
      ['Lettuce', false],
      ['Chicken thighs', false],
      ['Oats', false],
      ['Greek yogurt', false],
      ['Lemons', true],
    ])
    expect(completed).toEqual([...DEMO_SHOPPING_STORY.completed])
  })

  it('has Hummus past its date, so it is never counted as stock', () => {
    expect(demoInventory.find((i) => i.name === 'Hummus')?.urgency).toBe('passed')
  })

  it('shows exactly two in-stock hints: Oats and Greek yogurt', () => {
    const inStock = open.filter((entry) => findInStock(entry, demoInventory))
    expect(inStock).toEqual(['Oats', 'Greek yogurt'])
    expect(inStock).toEqual([...DEMO_SHOPPING_STORY.inStock])
  })

  it('leaves the genuinely missing entries without a hint', () => {
    const missing = open.filter((entry) => !findInStock(entry, demoInventory))
    expect(missing).toEqual([...DEMO_SHOPPING_STORY.missing])
  })

  it.each([
    ['Oats', 'pantry'],
    ['Greek yogurt', 'fridge'],
  ] as const)('points %s at the item in the %s', (entry, storage) => {
    expect(findInStock(entry, demoInventory)).toMatchObject({ name: entry, storage })
  })
})

describe('findInStock: compound names', () => {
  // Same main noun, but the extra word makes it a different product.
  it.each([
    ['Milk', 'Coconut milk'],
    ['Milk', 'Almond milk'],
    ['Milk', 'Baby milk'],
    ['Milk', 'Condensed milk'],
    ['Butter', 'Peanut butter'],
    ['Cream', 'Ice cream'],
    ['Cheese', 'Cream cheese'],
    ['Peppers', 'Black pepper'],
    ['Pepper', 'Salt & pepper'],
    ['Sauce', 'Soy sauce'],
    ['Cakes', 'Rice cakes'],
    ['Water', 'Rose water'],
    ['Flour', 'Corn flour'],
    ['Sugar', 'Icing sugar'],
    ['Beans', 'Coffee beans'],
    ['Chips', 'Potato chips'],
    ['Bread', 'Gluten free bread'],
    ['حليب', 'حليب جوز الهند'], // coconut milk
  ])('%s is not stocked by %s', (entry, product) => {
    expect(findInStock(entry, [item(product)])).toBeUndefined()
  })

  // Extra words that only describe the same product.
  it.each([
    ['Milk', 'Full fat milk'],
    ['Milk', 'Semi-skimmed milk'],
    ['Milk', 'Fresh milk'],
    ['Eggs', 'Free range eggs'],
    ['Eggs', 'Large eggs'],
    ['Olive oil', 'Extra virgin olive oil'],
    ['Peas', 'Frozen peas'],
    ['Berries', 'Frozen berries'],
    ['Dates', 'Medjool dates'],
    ['Chicken', 'Whole chicken'],
    ['Yogurt', 'Natural yogurt'],
    ['Rice', 'Jasmine rice'],
    ['حليب', 'حليب طازج'], // fresh milk
    ['لبن', 'لبن قليل الدسم'], // low-fat laban
  ])('%s is stocked by %s', (entry, product) => {
    expect(findInStock(entry, [item(product)])?.name).toBe(product)
  })

  it('needs every word of a specific entry, even descriptive ones', () => {
    expect(findInStock('Frozen peas', [item('Peas')])).toBeUndefined()
    expect(findInStock('Free range eggs', [item('Large eggs')])).toBeUndefined()
  })
})

describe('findInStock: amounts, punctuation and plurals', () => {
  it.each([
    ['Eggs', 'Eggs (12)'],
    ['Eggs', 'Eggs x12'],
    ['Milk', 'Milk 1.5L'],
    ['Water', 'Water [6 x 500ml]'],
    ['Rice', 'Basmati rice 5 kg'],
    ['Egg', 'Eggs'],
    ['Tomato', 'Tomatoes'],
    ['Mangos', 'Mangoes'],
    ['Jalapeño', 'Jalapenos'],
    ['crème fraîche', 'Creme Fraiche'],
    ['Semi-skimmed milk', 'Semi skimmed milk'],
    ['Tomatoes', 'Tomatoes, cherry'],
    ['Milk', 'Milk – full fat'],
  ])('%s is stocked by %s', (entry, product) => {
    expect(findInStock(entry, [item(product)])?.name).toBe(product)
  })

  it.each([
    ['Lemons', 'Lemon/lime'],
    ['Chocolate', 'Hershey’s chocolate'],
    ['Salt', 'Salt & pepper'],
    ['🍋', '🍋'],
    ['500 g', 'Flour 500 g'],
  ])('%s is not stocked by %s', (entry, product) => {
    expect(findInStock(entry, [item(product)])).toBeUndefined()
  })
})

describe('findInStock: known limitations (no hint, never a wrong one)', () => {
  it.each([
    ['Yoghurt', 'Greek yogurt', 'spelling variants'],
    ['Leaves', 'Leaf', 'irregular plurals'],
    ['Cookies', 'Cookie', '“-ies” plurals of words ending in “ie”'],
    ['Chicken', 'Chicken breast', 'cuts and parts'],
    ['Milk', 'Almarai milk', 'brand names'],
    ['Rice', 'Brown rice', 'colours, kept out because “black pepper” is not peppers'],
    ['7Up', '7Up', 'names made only of numbers and amounts'],
    ['حليب', 'الحليب', 'the Arabic article ال'],
    ['Eggs', 'Organic - Eggs', 'notes before the name'],
  ])('%s is not matched to %s (%s)', (entry, product) => {
    expect(findInStock(entry, [item(product)])).toBeUndefined()
  })
})
