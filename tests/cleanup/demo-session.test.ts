/**
 * Offline checks that E2E runs can never sign the shared demo account out.
 *
 * The app signs out of the current device only (`src/features/auth/sign-out.ts`, scope `local`).
 * The demo account is shared, so E2E still never signs it out at all: a slip back to Supabase's
 * default `global` scope would revoke its sessions on every device, the presenter's included.
 * `tests/e2e/demo-session.ts` blocks any sign-out request for the demo account; these tests check
 * the guard itself (behaviour, with a fake page), that every E2E demo sign-in installs it and no
 * demo test presses a sign-out control, and that the app's one sign-out call uses the local scope
 * (source checks: nothing here starts Playwright).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page, Route } from '@playwright/test'
import { describe, expect, it, vi } from 'vitest'
import { guardDemoSession, isSignOutRequest } from '../e2e/demo-session.ts'

const API = 'http://127.0.0.1:55321'

type Matcher = (url: URL) => boolean
type Handler = (route: Route) => Promise<void>

async function installGuard() {
  let matcher: Matcher | undefined
  let handler: Handler | undefined
  const page = {
    route: vi.fn(async (m: Matcher, h: Handler) => {
      matcher = m
      handler = h
    }),
  }
  const guard = await guardDemoSession(page as unknown as Pick<Page, 'route'>)
  expect(page.route).toHaveBeenCalledTimes(1)
  return { guard, matcher: matcher!, handler: handler! }
}

function fakeRoute(url: string) {
  const route = {
    request: () => ({ url: () => url }),
    abort: vi.fn(async () => {}),
    fulfill: vi.fn(async () => {}),
    continue: vi.fn(async () => {}),
    fallback: vi.fn(async () => {}),
  }
  return { route, asRoute: route as unknown as Route }
}

describe('isSignOutRequest', () => {
  it.each(['global', 'local', 'others'])('matches the sign-out endpoint with scope=%s', (scope) => {
    expect(isSignOutRequest(new URL(`${API}/auth/v1/logout?scope=${scope}`))).toBe(true)
  })

  it('matches without a scope and with a trailing slash', () => {
    expect(isSignOutRequest(new URL(`${API}/auth/v1/logout`))).toBe(true)
    expect(isSignOutRequest(new URL(`${API}/auth/v1/logout/`))).toBe(true)
  })

  it.each([
    '/auth/v1/token?grant_type=password',
    '/auth/v1/user',
    '/auth/v1/logout-later',
    '/rest/v1/logout',
    '/rest/v1/items?select=*',
    '/logout',
  ])('leaves %s alone', (path) => {
    expect(isSignOutRequest(new URL(`${API}${path}`))).toBe(false)
  })
})

describe('guardDemoSession', () => {
  it('blocks a sign-out in the browser and records it, so it never reaches the server', async () => {
    const { guard, matcher, handler } = await installGuard()
    const url = `${API}/auth/v1/logout?scope=global`
    expect(matcher(new URL(url))).toBe(true)

    const { route, asRoute } = fakeRoute(url)
    await handler(asRoute)

    expect(route.abort).toHaveBeenCalledTimes(1)
    expect(route.continue).not.toHaveBeenCalled()
    expect(route.fulfill).not.toHaveBeenCalled()
    expect(route.fallback).not.toHaveBeenCalled()
    expect(guard.blocked).toEqual([url])
  })

  it('records every attempt, so a test can fail on any of them', async () => {
    const { guard, handler } = await installGuard()
    await handler(fakeRoute(`${API}/auth/v1/logout?scope=global`).asRoute)
    await handler(fakeRoute(`${API}/auth/v1/logout?scope=local`).asRoute)
    expect(guard.blocked).toHaveLength(2)
  })

  it('starts empty, and each page gets its own record', async () => {
    const a = await installGuard()
    const b = await installGuard()
    await a.handler(fakeRoute(`${API}/auth/v1/logout`).asRoute)
    expect(a.guard.blocked).toHaveLength(1)
    expect(b.guard.blocked).toEqual([])
  })
})

// ---- Source checks over tests/e2e (tripwires: they read files, they do not run them) ----

const read = (path: string) => readFileSync(path, 'utf8')
const e2eFiles = readdirSync('tests/e2e')
  .filter((f) => f.endsWith('.ts'))
  .map((f) => join('tests/e2e', f).replaceAll('\\', '/'))
const specs = e2eFiles.filter((f) => f.endsWith('.spec.ts'))

/** Each top-level `test(…)` of a spec, with the text up to the next one. */
function testBlocks(source: string) {
  return source.split(/^(?=test(?:\.\w+)?\()/m).filter((block) => /^test(?:\.\w+)?\(/.test(block))
}

const signsInAsDemo = (block: string) => /signInAsDemo\(|DEMO_PASSWORD/.test(block)
const pressesSignOut = (block: string) =>
  /name:\s*['"]Sign out['"][^)]*\)\s*\.click\(|signOutWith\(|\.signOut\(/.test(block)

describe('E2E: the demo account is never signed out', () => {
  it('finds the E2E specs', () => {
    expect(specs.length).toBeGreaterThan(0)
  })

  it('signInAsDemo installs the guard before it opens a page', () => {
    const helpers = read('tests/e2e/helpers.ts')
    const body = helpers.slice(helpers.indexOf('export async function signInAsDemo'))
    const guardAt = body.indexOf('guardDemoSession(page)')
    expect(guardAt).toBeGreaterThan(-1)
    expect(guardAt).toBeLessThan(body.indexOf('page.goto('))
  })

  it.each(specs)('%s: every test that types the demo password installs the guard first', (file) => {
    for (const block of testBlocks(read(file))) {
      const typedAt = block.indexOf('DEMO_PASSWORD')
      if (typedAt === -1) continue
      const guardAt = block.indexOf('guardDemoSession(page)')
      expect(guardAt, `${file}: ${block.split('\n')[0]}`).toBeGreaterThan(-1)
      expect(guardAt, `${file}: ${block.split('\n')[0]}`).toBeLessThan(typedAt)
    }
  })

  it.each(specs)('%s: no test signed in as demo presses a sign-out control', (file) => {
    for (const block of testBlocks(read(file)))
      if (signsInAsDemo(block))
        expect(pressesSignOut(block), `${file}: ${block.split('\n')[0]}`).toBe(false)
  })

  it('the tripwire recognises a sign-out press (so the check above cannot pass vacuously)', () => {
    expect(
      pressesSignOut(
        `await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()`,
      ),
    ).toBe(true)
    expect(pressesSignOut(`await signOutWith(page, click)`)).toBe(true)
    expect(pressesSignOut(`await supabase.auth.signOut()`)).toBe(true)
    expect(
      pressesSignOut(`await expect(main.getByRole('button', { name: 'Sign out' })).toBeVisible()`),
    ).toBe(false)
  })

  it('sign-out is still covered end to end, with run-scoped accounts only', () => {
    const journey = read('tests/e2e/demo-journey.spec.ts')
    const own = testBlocks(journey).filter((b) => /signUpNewUser\(/.test(b))
    expect(own.length).toBeGreaterThanOrEqual(2)
    for (const block of own) {
      expect(signsInAsDemo(block)).toBe(false)
      expect(pressesSignOut(block)).toBe(true)
    }
  })

  it('the E2E sign-out check requires the current-device scope', () => {
    expect(read('tests/e2e/demo-journey.spec.ts')).toMatch(
      /searchParams\.get\('scope'\)[\s\S]{0,60}\.toBe\('local'\)/,
    )
  })
})

// ---- The app itself signs out of the current device only ----

/** Source without comments, so prose that mentions an API is not mistaken for a call. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

const srcFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) return srcFiles(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })

describe('app: sign-out is current-device only', () => {
  const SIGN_OUT_MODULE = 'src/features/auth/sign-out.ts'

  it('calls Supabase sign-out in one place only', () => {
    const callers = srcFiles('src').filter((f) => /\.signOut\(/.test(code(f)))
    expect(callers).toEqual([SIGN_OUT_MODULE])
  })

  it('that place uses the local scope, and never global or the default', () => {
    const source = code(SIGN_OUT_MODULE)
    expect(source).toMatch(/export const SIGN_OUT_SCOPE = 'local'/)
    const calls = source.match(/\.signOut\([^)]*\)/g) ?? []
    expect(calls).toEqual(['.signOut({ scope: SIGN_OUT_SCOPE })'])
    expect(source).not.toMatch(/scope:\s*'(global|others)'/)
  })

  it('both sign-out buttons go through the shared hook', () => {
    for (const file of ['src/features/auth/AccountPage.tsx', 'src/app/layouts/AppShell.tsx']) {
      const source = code(file)
      expect(source, file).toMatch(/useSignOut\(\)/)
      expect(source, file).not.toMatch(/supabase\.auth/)
    }
  })
})
