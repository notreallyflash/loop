/**
 * Icons exported unchanged from the LOOP Figma file (src/assets/icons) and
 * drawn as CSS masks so they inherit `currentColor`. Size defaults to 24px.
 */
import clsx from 'clsx'
import type { CSSProperties } from 'react'
import { iconUrls, type IconName } from './registry'

export type { IconName } from './registry'

/** Icons that point somewhere and must mirror in right-to-left layouts. */
const DIRECTIONAL = new Set<IconName>(['arrow-left', 'arrow-right'])

type IconProps = {
  name: IconName
  size?: number
  className?: string
  /** Accessible label; omit for decorative icons. */
  label?: string
}

export function Icon({ name, size = 24, className, label }: IconProps) {
  const url = iconUrls[name]
  const style: CSSProperties = {
    width: size,
    height: size,
    maskImage: url ? `url("${url}")` : undefined,
    WebkitMaskImage: url ? `url("${url}")` : undefined,
  }
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={clsx('icon-mask', DIRECTIONAL.has(name) && 'rtl-flip', className)}
      style={style}
    />
  )
}
