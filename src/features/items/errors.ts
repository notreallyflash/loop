/** Plain-language messages for failed item saves. Never shows raw database text. */
export function saveErrorMessage(error: unknown): string {
  const code = (error as { code?: string } | null)?.code
  if (code === '42501' || code === 'PGRST116')
    return 'You don’t have access to this item any more. Reload and try again.'
  if (code === '23514' || code === '22P02' || code === '22003')
    return 'Some details weren’t accepted. Check the fields and try again.'
  if (error instanceof TypeError)
    return 'We couldn’t reach LOOP. Check your connection and try again.'
  return 'We couldn’t save this item. Please try again.'
}
