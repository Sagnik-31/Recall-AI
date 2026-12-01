import test from 'node:test';
import assert from 'node:assert/strict';
import { completeAuthCallback, type AuthCallbackClient } from '../lib/auth-callback';

function mockCallback(overrides: Partial<AuthCallbackClient> = {}) {
  const calls: { method: string; input: unknown }[] = [];
  const client: AuthCallbackClient = {
    exchangeCodeForSession: async code => { calls.push({ method: 'exchangeCodeForSession', input: code }); return { error: null }; },
    verifyOtp: async input => { calls.push({ method: 'verifyOtp', input }); return { error: null }; },
    ...overrides,
  };
  return { client, calls };
}

test('callback exchanges an authorization code and handles both supported OTP URL shapes', async () => {
  const codeClient = mockCallback();
  assert.deepEqual(await completeAuthCallback(codeClient.client, new URLSearchParams('code=one-time-code&next=%2Fdashboard')), { ok: true });
  assert.deepEqual(codeClient.calls[0], { method: 'exchangeCodeForSession', input: 'one-time-code' });

  const hashClient = mockCallback();
  assert.deepEqual(await completeAuthCallback(hashClient.client, new URLSearchParams('token_hash=opaque&type=signup')), { ok: true });
  assert.deepEqual(hashClient.calls[0], { method: 'verifyOtp', input: { token_hash: 'opaque', type: 'email' } });

  const oldMagiclinkClient = mockCallback();
  await completeAuthCallback(oldMagiclinkClient.client, new URLSearchParams('token_hash=opaque&type=magiclink'));
  assert.deepEqual(oldMagiclinkClient.calls[0], { method: 'verifyOtp', input: { token_hash: 'opaque', type: 'email' } });

  const tokenClient = mockCallback();
  assert.deepEqual(await completeAuthCallback(tokenClient.client, new URLSearchParams('token=123456&email=person%40example.com&type=signup')), { ok: true });
  assert.deepEqual(tokenClient.calls[0], { method: 'verifyOtp', input: { email: 'person@example.com', token: '123456', type: 'email' } });
});

test('callback rejects missing parameters, unsupported types, provider errors, and expired credentials', async () => {
  const mock = mockCallback();
  assert.equal((await completeAuthCallback(mock.client, new URLSearchParams())).ok, false);
  assert.equal((await completeAuthCallback(mock.client, new URLSearchParams('token_hash=opaque&type=unsupported'))).ok, false);
  assert.equal((await completeAuthCallback(mock.client, new URLSearchParams('error=access_denied'))).ok, false);

  const codeFailure = mockCallback({ exchangeCodeForSession: async () => ({ error: new Error('Code expired') }) });
  const expired = await completeAuthCallback(codeFailure.client, new URLSearchParams('code=expired'));
  assert.deepEqual(expired, { ok: false, stage: 'exchange_code', error: new Error('Code expired') });

  const otpFailure = mockCallback({ verifyOtp: async () => ({ error: new Error('Token has expired') }) });
  const result = await completeAuthCallback(otpFailure.client, new URLSearchParams('token_hash=expired&type=signup'));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error.message, /expired/);
});
