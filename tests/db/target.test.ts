/** The target guard refuses everything except a loopback verify_loop URL on port 55326. */
import { afterEach, describe, expect, it } from 'vitest'
import { TargetRefused, describeTarget, targetUrl } from './target.ts'

const original = process.env.VERIFY_LOOP_DB_URL
afterEach(() => {
  process.env.VERIFY_LOOP_DB_URL = original
})

const withUrl = (value: string | undefined) => {
  if (value === undefined) delete process.env.VERIFY_LOOP_DB_URL
  else process.env.VERIFY_LOOP_DB_URL = value
  return () => targetUrl()
}

describe('target guard', () => {
  it.each([
    ['unset', undefined],
    ['not a URL', 'nonsense'],
    ['another protocol', 'http://127.0.0.1:55326/postgres'],
    ['the LOOP database port', 'postgresql://u:p@127.0.0.1:55322/postgres'],
    ['any other port', 'postgresql://u:p@127.0.0.1:5432/postgres'],
    ['a non-loopback host', 'postgresql://u:p@192.168.1.10:55326/postgres'],
    ['another database', 'postgresql://u:p@127.0.0.1:55326/other'],
  ])('refuses %s', (_name, value) => {
    expect(withUrl(value)).toThrow(TargetRefused)
  })

  it('accepts verify_loop and never prints credentials', () => {
    const url = withUrl('postgresql://user:secret@127.0.0.1:55326/postgres')()
    expect(describeTarget(url)).toBe('127.0.0.1:55326/postgres')
  })
})
