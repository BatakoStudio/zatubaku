import assert from 'node:assert/strict'
import { test } from 'node:test'
import { configuredOrigins, requestOrigin } from '../worker/origins.ts'

const primary = 'http://localhost:5173'
const alternate = 'https://ipad.example.invalid'
const config = { APP_ORIGINS: primary + ', ' + alternate + '/', APP_ORIGIN: 'https://old.example.invalid' }

test('APP_ORIGINS takes precedence, and the old setting and default still work', () => {
  assert.equal(configuredOrigins(config)[0].origin, primary)
  assert.equal(configuredOrigins({ APP_ORIGIN: config.APP_ORIGIN })[0].origin, config.APP_ORIGIN)
  assert.equal(configuredOrigins({})[0].origin, primary)
})

test('only development accepts multiple origins and matches the exact requested origin', () => {
  const development = configuredOrigins(config, true)
  assert.deepEqual(development.map(url => url.origin), [primary, alternate])
  assert.equal(requestOrigin(development, primary + '/api/me')?.origin, primary)
  assert.equal(requestOrigin(development, alternate + '/api/me')?.origin, alternate)
  for (const url of ['https://other.example.invalid', 'http://ipad.example.invalid', 'https://ipad.example.invalid:8443']) {
    assert.equal(requestOrigin(development, url), undefined)
  }
  assert.deepEqual(configuredOrigins(config).map(url => url.origin), [primary])
  assert.equal(requestOrigin(configuredOrigins(config), alternate)?.origin, primary)
})

test('new configuration rejects non-loopback HTTP and URLs that are not explicit origins', () => {
  for (const value of ['http://unsafe.invalid', 'https://*.invalid', 'https://site.invalid/path',
    'https://site.invalid/?query', 'https://user@site.invalid', 'not a url']) {
    assert.throws(() => configuredOrigins({ APP_ORIGINS: value }), /APP_ORIGINS/)
    assert.throws(() => configuredOrigins({ APP_ORIGINS: primary + ',' + value }, true), /APP_ORIGINS/)
  }
})
