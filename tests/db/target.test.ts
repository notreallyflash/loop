/** The target guard refuses everything except a loopback verify_loop URL on port 55326. */
import { afterEach, describe, expect, it } from 'vitest'
import { TargetRefused, connectionConfig, describeTarget, targetUrl } from './target.ts'

/** Puts a variable back as it was. Assigning undefined to process.env stores "undefined". */
const restoreVariable = (name: string, previous: string | undefined) => {
  if (previous === undefined) delete process.env[name]
  else process.env[name] = previous
}

const original = process.env.VERIFY_LOOP_DB_URL
afterEach(() => restoreVariable('VERIFY_LOOP_DB_URL', original))

const VALID = 'postgresql://u:p@127.0.0.1:55326/postgres'

/** Runs `check` with one environment variable set, then restores it. */
const withEnvironment = (name: string, value: string, check: () => void) => {
  const previous = process.env[name]
  process.env[name] = value
  try {
    check()
  } finally {
    restoreVariable(name, previous)
  }
}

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
    // The URL parser reports these as "no query" / "no fragment" or silently drops them.
    ['an empty query', `${VALID}?`],
    ['an empty fragment', `${VALID}#`],
    ['a newline inside the URL', 'postgresql://u:p@127.0.0.1:55326/post\ngres'],
    ['surrounding spaces', ` ${VALID} `],
    // pg would fill these from the OS user name or a pgpass file.
    ['no user name or password', 'postgresql://127.0.0.1:55326/postgres'],
    ['no password', 'postgresql://u@127.0.0.1:55326/postgres'],
    ['a password without a user name', 'postgresql://:p@127.0.0.1:55326/postgres'],
  ])('refuses %s', (_name, value) => {
    expect(withUrl(value)).toThrow(TargetRefused)
  })

  it.each([
    ['password', 'postgresql://u:s3cret%zz@127.0.0.1:55326/postgres'],
    ['user name', 'postgresql://s3cret%zz:p@127.0.0.1:55326/postgres'],
  ])('refuses a malformed percent-escape in the %s without printing it', (field, value) => {
    expect(withUrl(value)).toThrow(`${field} in VERIFY_LOOP_DB_URL has a malformed percent-escape`)
    expect(withUrl(value)).not.toThrow(/s3cret/)
  })

  // Lower case too: Windows environment names are case-insensitive, and pg's lookup of PGHOST
  // would find a variable named pghost there.
  it.each(['PGOPTIONS', 'PGPASSFILE', 'NODE_PG_FORCE_NATIVE', 'pgoptions'])(
    'refuses while %s is set, naming it but not its value',
    (name) => {
      withEnvironment(name, '-c session_replication_role=replica', () => {
        expect(withUrl(VALID)).toThrow(new RegExp(`unset ${name}:`))
        expect(withUrl(VALID)).not.toThrow(/replica/)
      })
    },
  )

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

  it('gives settings only for a URL that targetUrl() accepted', () => {
    const unchecked = new URL('postgresql://u:p@127.0.0.1:55322/postgres')
    expect(() => connectionConfig(unchecked)).toThrow(TargetRefused)
    expect(() => describeTarget(unchecked)).toThrow(TargetRefused)
  })

  it('ignores changes made to an accepted URL afterwards', () => {
    const url = withUrl(VALID)()
    url.port = '55322'
    url.hostname = '192.168.1.10'
    expect(connectionConfig(url)).toMatchObject({ host: '127.0.0.1', port: 55326 })
    expect(describeTarget(url)).toBe('127.0.0.1:55326/postgres')
  })

  it('refuses to build settings once a PG variable appears after the check', () => {
    const url = withUrl(VALID)()
    withEnvironment('PGHOST', '192.168.1.10', () => {
      expect(() => connectionConfig(url)).toThrow(/unset PGHOST:/)
    })
  })
})

describe('environment restoration used by these tests', () => {
  const NAME = 'LOOP_TARGET_TEST_RESTORE'
  afterEach(() => {
    delete process.env[NAME]
  })

  it('removes a variable that was originally absent instead of storing "undefined"', () => {
    process.env[NAME] = 'changed'
    restoreVariable(NAME, undefined)
    expect(Object.keys(process.env)).not.toContain(NAME)
  })

  it('puts back a variable that was originally set', () => {
    process.env[NAME] = 'changed'
    restoreVariable(NAME, 'before')
    expect(process.env[NAME]).toBe('before')
  })

  it('withEnvironment restores the previous value rather than deleting it', () => {
    process.env[NAME] = 'before'
    withEnvironment(NAME, 'during', () => expect(process.env[NAME]).toBe('during'))
    expect(process.env[NAME]).toBe('before')
  })
})
