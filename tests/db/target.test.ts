/** The target guard refuses everything except a loopback verify_loop URL on port 55326. */
import { afterEach, describe, expect, it } from 'vitest'
import { TargetRefused, connectionConfig, describeTarget, targetUrl } from './target.ts'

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
    // pg would let these query parameters override the validated host and port.
    ['a ?port= override to LOOP', 'postgresql://u:p@127.0.0.1:55326/postgres?port=55322'],
    ['a ?host= override', 'postgresql://u:p@127.0.0.1:55326/postgres?host=192.168.1.10'],
    ['a ?host= socket override', 'postgresql://u:p@127.0.0.1:55326/postgres?host=%2Ftmp'],
    [
      'host and port overrides',
      'postgresql://u:p@localhost:55326/postgres?host=localhost&port=55322',
    ],
    ['a ?dbname= style override', 'postgresql://u:p@127.0.0.1:55326/postgres?database=other'],
    ['any other parameter', 'postgresql://u:p@127.0.0.1:55326/postgres?sslmode=disable'],
    ['a fragment', 'postgresql://u:p@127.0.0.1:55326/postgres#port=55322'],
    ['the LOOP port over IPv6', 'postgresql://u:p@[::1]:55322/postgres'],
  ])('refuses %s', (_name, value) => {
    expect(withUrl(value)).toThrow(TargetRefused)
  })

  it('accepts verify_loop and never prints credentials', () => {
    const url = withUrl('postgresql://user:secret@127.0.0.1:55326/postgres')()
    expect(describeTarget(url)).toBe('127.0.0.1:55326/postgres')
  })

  it('builds the pg settings from the validated parts only', () => {
    expect(
      connectionConfig(withUrl('postgresql://us%40er:p%3Ass@127.0.0.1:55326/postgres')()),
    ).toEqual({
      host: '127.0.0.1',
      port: 55326,
      database: 'postgres',
      user: 'us@er',
      password: 'p:ss',
    })
    expect(connectionConfig(withUrl('postgresql://u:p@[::1]:55326/postgres')()).host).toBe('::1')
  })
})
