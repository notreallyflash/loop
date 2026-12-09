/** What the user was doing when a list change failed. */
export type ShoppingAction = 'add' | 'change'

/** Plain-language message for a failed list change. Never shows raw database text. */
export function shoppingErrorMessage(error: unknown, action: ShoppingAction = 'change'): string {
  const code = (error as { code?: string } | null)?.code
  if (code === '42501' || code === 'PGRST116')
    return action === 'add'
      ? 'We couldn’t add this: you no longer have access to this list. Reload and try again.'
      : 'That entry is no longer on your list. Reload and try again.'
  if (code === '23514' || code === '22P02' || code === '22001')
    return 'That entry wasn’t accepted. Check the name and try again.'
  if (error instanceof TypeError)
    return 'We couldn’t reach LOOP. Check your connection and try again.'
  return action === 'add'
    ? 'We couldn’t add this to your list. Please try again.'
    : 'We couldn’t update your list. Please try again.'
}
