import test from 'node:test';
import assert from 'node:assert/strict';
import { decidePageAccess, safeNextPath, shouldRedirectForAuthEvent } from '../lib/auth-path';

test('accepts local post-auth destinations and rejects open redirects', () => {
  assert.equal(safeNextPath('/study/123?view=quiz'), '/study/123?view=quiz');
  assert.equal(safeNextPath(null), '/dashboard');
  assert.equal(safeNextPath('https://attacker.example'), '/dashboard');
  assert.equal(safeNextPath('//attacker.example'), '/dashboard');
  assert.equal(safeNextPath('/\\attacker.example'), '/dashboard');
  assert.equal(safeNextPath('/login?next=%2Fstudy'), '/dashboard');
  assert.equal(safeNextPath('/auth/callback'), '/dashboard');
});

test('protects all private pages, allows only login and callback pages, and avoids login loops', () => {
  for (const route of ['/dashboard', '/create', '/study/abc', '/settings/keys', '/settings/webhooks', '/docs']) {
    assert.deepEqual(decidePageAccess(route, false), { kind: 'redirect', destination: `/login?next=${encodeURIComponent(route)}` });
    assert.deepEqual(decidePageAccess(route, true), { kind: 'allow' });
  }
  assert.deepEqual(decidePageAccess('/login', false), { kind: 'allow' });
  assert.deepEqual(decidePageAccess('/login', true), { kind: 'redirect', destination: '/dashboard' });
  assert.deepEqual(decidePageAccess('/auth/callback', false), { kind: 'allow' });
  assert.deepEqual(decidePageAccess('/', false), { kind: 'redirect', destination: '/login?next=%2F' });
  assert.deepEqual(decidePageAccess('/', true), { kind: 'redirect', destination: '/dashboard' });
});

test('preserves local return routes and redirects expired sessions only on private pages', () => {
  assert.deepEqual(decidePageAccess('/study/abc', false, null, '?tab=quiz'), { kind: 'redirect', destination: '/login?next=%2Fstudy%2Fabc%3Ftab%3Dquiz' });
  assert.equal(shouldRedirectForAuthEvent('SIGNED_OUT', false, '/study/abc'), true);
  assert.equal(shouldRedirectForAuthEvent('TOKEN_REFRESHED', true, '/study/abc'), false);
  assert.equal(shouldRedirectForAuthEvent('SIGNED_OUT', false, '/login'), false);
});
