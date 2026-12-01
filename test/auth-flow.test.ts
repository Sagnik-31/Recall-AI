import test from 'node:test';
import assert from 'node:assert/strict';
import { authErrorMessage, resendSignupOtp, runAuthFlow, signOutWithClient, validateAuthInput, type AuthFlowClient } from '../lib/auth-flow';

function mockClient(overrides: Record<string, (...args: never[]) => Promise<unknown>> = {}) {
  const calls: { method: string; input?: unknown }[] = [];
  const client = {
    auth: {
      signUp: async (input: unknown) => { calls.push({ method: 'signUp', input }); return { data: { session: null }, error: null }; },
      verifyOtp: async (input: unknown) => { calls.push({ method: 'verifyOtp', input }); return { data: { session: { user: 'verified' } }, error: null }; },
      resend: async (input: unknown) => { calls.push({ method: 'resend', input }); return { error: null }; },
      signInWithPassword: async (input: unknown) => { calls.push({ method: 'signInWithPassword', input }); return { data: { session: { user: 'signed-in' } }, error: null }; },
      signOut: async () => { calls.push({ method: 'signOut' }); return { error: null }; },
      ...overrides,
    },
  } as unknown as AuthFlowClient;
  return { client, calls };
}

test('registration validates credentials, normalizes email and requests email verification', async () => {
  assert.throws(() => validateAuthInput('register', { email: 'bad-email', password: '12345678', otp: '' }), /valid email/);
  assert.throws(() => validateAuthInput('register', { email: 'person@example.com', password: 'short', otp: '' }), /at least 8/);
  const { client, calls } = mockClient();
  const result = await runAuthFlow(client, 'register', { email: ' Person@Example.com ', password: 'long-enough-password', otp: '' }, 'https://recall.test/auth/callback?next=/dashboard');
  assert.equal(result, 'verification-required');
  assert.deepEqual(calls[0], {
    method: 'signUp',
    input: { email: 'person@example.com', password: 'long-enough-password', options: { emailRedirectTo: 'https://recall.test/auth/callback?next=/dashboard' } },
  });
});

test('signup never bypasses OTP when Supabase unexpectedly returns an active session', async () => {
  const { client, calls } = mockClient();
  client.auth.signUp = async () => { calls.push({ method: 'signUp' }); return { data: { session: { user: 'created' } }, error: null }; };
  await assert.rejects(runAuthFlow(client, 'register', { email: 'person@example.com', password: 'long-enough-password', otp: '' }, 'https://recall.test/auth/callback'), /Email confirmation is disabled/);
  assert.deepEqual(calls.map(call => call.method), ['signUp', 'signOut']);
});

test('OTP verification validates format, sends signup type and reports incorrect or expired codes', async () => {
  assert.throws(() => validateAuthInput('verify', { email: 'person@example.com', password: '', otp: 'abc' }), /verification code/);
  assert.throws(() => validateAuthInput('verify', { email: 'person@example.com', password: '', otp: '12345' }), /6-digit/);
  assert.throws(() => validateAuthInput('verify', { email: 'person@example.com', password: '', otp: '1234567' }), /6-digit/);
  const { client, calls } = mockClient();
  assert.equal(await runAuthFlow(client, 'verify', { email: 'person@example.com', password: '', otp: '123456' }, ''), 'verified');
  assert.deepEqual(calls[0], { method: 'verifyOtp', input: { email: 'person@example.com', token: '123456', type: 'email' } });
  assert.equal(calls.length, 1, 'one submitted code produces one Supabase verification request');

  for (const message of ['Invalid token', 'Token has expired']) {
    const failing = mockClient({ verifyOtp: async () => ({ data: { session: null }, error: new Error(message) }) });
    await assert.rejects(runAuthFlow(failing.client, 'verify', { email: 'person@example.com', password: '', otp: '123456' }, ''), new RegExp(message));
  }
});

test('resend uses Supabase signup type and displays request failures to the caller', async () => {
  const { client, calls } = mockClient();
  await resendSignupOtp(client, ' Person@Example.com ', 'https://recall.test/auth/callback?next=/dashboard');
  assert.deepEqual(calls[0], {
    method: 'resend',
    input: { type: 'signup', email: 'person@example.com', options: { emailRedirectTo: 'https://recall.test/auth/callback?next=/dashboard' } },
  });
  const failed = mockClient({ resend: async () => ({ error: new Error('Too many requests') }) });
  await assert.rejects(resendSignupOtp(failed.client, 'person@example.com', 'https://recall.test/auth/callback'), /Too many requests/);
});

test('OTP errors distinguish expired and incorrect codes with useful retry instructions', () => {
  assert.match(authErrorMessage(new Error('Token has expired'), 'verify'), /expired.*Request a new/);
  assert.match(authErrorMessage(new Error('Invalid token'), 'verify'), /incorrect.*request a new code/);
  assert.match(authErrorMessage(new Error('Token has expired or is invalid'), 'verify'), /invalid or expired/);
});

test('development OTP diagnostics include safe request and Supabase error metadata only', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalInfo = console.info;
  const messages: string[] = [];
  Reflect.set(process.env, 'NODE_ENV', 'development');
  console.info = (...args: unknown[]) => { messages.push(JSON.stringify(args)); };
  try {
    let verifyCalls = 0;
    const { client } = mockClient({
      verifyOtp: async () => {
        verifyCalls += 1;
        const error = Object.assign(new Error('Invalid OTP 123456 for person@example.com secret=fakeSecretValue12345678901234567890'), { code: 'bad_otp', status: 400 });
        return { data: { session: null }, error };
      },
    });
    await runAuthFlow(client, 'register', { email: ' Person@Example.com ', password: 'long-enough-password', otp: '' }, 'https://recall.test/auth/callback');
    await assert.rejects(runAuthFlow(client, 'verify', { email: ' Person@Example.com ', password: '', otp: '123456' }, ''));
    assert.equal(verifyCalls, 1, 'verification must make a single request');
    const output = messages.join('\n');
    assert.match(output, /verifyOtp/);
    assert.match(output, /"otpType":"email"/);
    assert.match(output, /"tokenLength":6/);
    assert.match(output, /"emailNormalized":true/);
    assert.match(output, /"code":"bad_otp"/);
    assert.match(output, /"status":400/);
    assert.doesNotMatch(output, /person@example\.com|123456|fakeSecretValue|secret=/);
    const records = messages.map(message => JSON.parse(message)[1]);
    const signupRequest = records.find(record => record.event === 'request' && record.operation === 'signup');
    const verifyRequest = records.find(record => record.event === 'request' && record.operation === 'verifyOtp');
    assert.equal(signupRequest.clientId, verifyRequest.clientId);
    assert.equal(signupRequest.emailContextId, verifyRequest.emailContextId);
  } finally {
    console.info = originalInfo;
    if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else Reflect.set(process.env, 'NODE_ENV', originalNodeEnv);
  }
});

test('does not report OTP or password login success unless Supabase returns a session', async () => {
  const noOtpSession = mockClient({ verifyOtp: async () => ({ data: { session: null }, error: null }) });
  await assert.rejects(runAuthFlow(noOtpSession.client, 'verify', { email: 'person@example.com', password: '', otp: '123456' }, ''), /session was not created/);

  const noLoginSession = mockClient({ signInWithPassword: async () => ({ data: { session: null }, error: null }) });
  await assert.rejects(runAuthFlow(noLoginSession.client, 'login', { email: 'person@example.com', password: 'pw', otp: '' }, ''), /without a session/);
});

test('password login and logout call the existing Supabase Auth methods', async () => {
  const { client, calls } = mockClient();
  assert.equal(await runAuthFlow(client, 'login', { email: 'person@example.com', password: 'correct-horse', otp: '' }, ''), 'authenticated');
  await signOutWithClient(client);
  assert.deepEqual(calls.map(call => call.method), ['signInWithPassword', 'signOut']);

  const failing = mockClient({ signInWithPassword: async () => ({ data: { session: null }, error: new Error('Invalid login credentials') }) });
  await assert.rejects(runAuthFlow(failing.client, 'login', { email: 'person@example.com', password: 'wrong', otp: '' }, ''), /Invalid login credentials/);
});
