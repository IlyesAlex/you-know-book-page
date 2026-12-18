import assert from 'node:assert/strict'
import test from 'node:test'
import { recoveryLocation } from '../src/api/recovery.js'

test('a recovery callback at login or the site root keeps its parameters on the reset route', () => {
  const fragment = '#access_token=example&refresh_token=example&type=recovery'
  for (const path of ['/', '/login']) {
    assert.equal(recoveryLocation('https://club.example' + path + fragment, '/'), '/reset-password' + fragment)
  }
  assert.equal(recoveryLocation('https://club.example/club/?type=recovery&code=example', '/club/'),
    '/club/reset-password?type=recovery&code=example')
})

test('ordinary login, unrelated auth links and direct recovery links keep their routes', () => {
  for (const path of ['/login', '/#access_token=example&type=signup', '/reset-password#type=recovery']) {
    assert.equal(recoveryLocation('https://club.example' + path, '/'), null)
  }
})
