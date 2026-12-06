import { Icon } from '@/components/icons/Icon'
import { isIconName } from '@/components/icons/registry'

/** Item icon from its category (icon names are stored in the categories table). */
export function CategoryIcon({
  icon,
  size = 22,
}: {
  icon: string | null | undefined
  size?: number
}) {
  const name = icon && isIconName(icon) ? icon : 'package'
  return <Icon name={name} size={size} className="text-forest" />
}
