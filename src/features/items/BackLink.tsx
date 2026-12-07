import { Link, useLocation } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { backTarget, type ItemNavState } from './navigation'

/** UI-04 "◀ Inventory" back link; returns to Today or the filtered Inventory. */
export function BackLink() {
  const location = useLocation()
  const { to, label } = backTarget(location.state as ItemNavState)
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center gap-2 self-start text-label font-semibold text-forest hover:underline"
    >
      <Icon name="arrow-left" size={18} />
      {label}
    </Link>
  )
}
