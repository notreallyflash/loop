import { describe, expect, it } from 'vitest'
// Raw text only: vite.config.ts lets exactly this file through Vitest's CSS stub.
import stylesheet from '@/styles/index.css?raw'

/**
 * Keyboard focus is one system: the global `:focus-visible` rule in index.css (2px forest outline,
 * 2px offset) for buttons, links and form fields alike. jsdom cannot match `:focus-visible`, so
 * this checks the source instead: the rule exists, and no component switches the outline off.
 */
const sources = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Declarations of the first top-level `:focus-visible { … }` block. */
const focusVisibleRule = (css: string) =>
  css.match(/(?:^|[\s,}])\s*:focus-visible\s*\{([^}]*)\}/)?.[1] ?? ''

describe('focus indicators', () => {
  it('reads the real stylesheet, not a stub', () => {
    expect(stylesheet).toContain('--color-forest')
    expect(stylesheet.length).toBeGreaterThan(1000)
  })

  it('defines one global 2px forest outline, offset 2px, for :focus-visible', () => {
    const rule = focusVisibleRule(stylesheet)
    expect(rule).toMatch(/(^|;)\s*outline:\s*2px\s+solid\s+var\(--color-forest\)\s*;/)
    expect(rule).toMatch(/(^|;)\s*outline-offset:\s*2px\s*;/)
  })

  it('catches a weakened rule (self-check of the matcher)', () => {
    const weak = ':focus-visible { outline: 1px solid var(--color-forest); outline-offset: 0; }'
    expect(focusVisibleRule(weak)).not.toMatch(/outline:\s*2px/)
    expect(focusVisibleRule('a { color: red; }')).toBe('')
  })

  it('is never switched off by a component', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    const offenders = Object.entries(sources)
      .filter(([, code]) => /\boutline-(none|hidden|0)\b/.test(code))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('applies to the form fields (no 1px focus ring in its place)', () => {
    for (const file of [
      '/src/components/ui/TextField.tsx',
      '/src/components/ui/SelectField.tsx',
      '/src/components/ui/SearchField.tsx',
      '/src/components/ui/InlineSelect.tsx',
      '/src/features/items/ItemForm.tsx',
    ]) {
      expect(sources[file], file).toBeDefined()
      expect(sources[file], file).not.toMatch(/focus:ring/)
    }
    // Invalid fields keep their danger ring alongside the outline. Never both rings at once: in the
    // generated CSS the transparent one comes later and would win.
    const INVALID_RING = /error \? 'ring-danger-ink' : 'ring-transparent'/
    expect(sources['/src/components/ui/TextField.tsx']).toMatch(INVALID_RING)
    expect(sources['/src/components/ui/SelectField.tsx']).toMatch(INVALID_RING)
    expect(sources['/src/features/items/ItemForm.tsx']).toMatch(INVALID_RING)
  })
})
