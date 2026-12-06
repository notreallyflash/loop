/** Figma icon files (src/assets/icons), resolved to URLs at build time. */
const files = import.meta.glob('../../assets/icons/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

export const iconUrls: Record<string, string> = {}
for (const [path, url] of Object.entries(files)) {
  iconUrls[path.split('/').pop()!.replace('.svg', '')] = url
}

export type IconName =
  | 'add'
  | 'arrow-left'
  | 'arrow-right'
  | 'barcode'
  | 'basket'
  | 'bell'
  | 'calendar'
  | 'chevron-down'
  | 'chicken'
  | 'freezer'
  | 'fridge'
  | 'home'
  | 'insights'
  | 'inventory'
  | 'leaf'
  | 'lightbulb'
  | 'milk'
  | 'more'
  | 'package'
  | 'rice'
  | 'search'
  | 'yogurt'

export function isIconName(value: string): value is IconName {
  return value in iconUrls
}
