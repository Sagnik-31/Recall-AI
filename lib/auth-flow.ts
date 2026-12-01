export type AuthMode = 'login' | 'register' | 'verify';
export type AuthFlowClient = {
  auth: {
    signUp: (input: { email: string; password: string; options: { emailRedirectTo: string } }) => Promise<{ data: { session: unknown }; error: Error | null }>;
    verifyOtp: (input: { email: string; token: string; type: 'email' }) => Promise<{ data: { session: unknown }; error: Error | null }>;
    resend: (input: { type: 'signup'; email: string; options?: { emailRedirectTo?: string } }) => Promise<{ error: Error | null }>;
    signInWithPassword: (input: { email: string; password: string }) => Promise<{ data: { session: unknown }; error: Error | null }>;
    signOut: () => Promise<{ error: Error | null }>;
  };
};

export type AuthFlowInput = { email: string; password: string; otp: string };
export type AuthFlowResult = 'authenticated' | 'verification-required' | 'verified';

let authRequestSequence = 0;
let authClientSequence = 0;
let authEmailContextSequence = 0;
const authClientIds = new WeakMap<object, number>();
const authEmailContexts = new WeakMap<object, { email: string; id: number }>();

function authClientId(client: AuthFlowClient) {
  let id = authClientIds.get(client);
  if (!id) {
    id = ++authClientSequence;
    authClientIds.set(client, id);
  }
  return id;
}

function authEmailContextId(client: AuthFlowClient, email: string) {
  const context = authEmailContexts.get(client);
  if (context?.email === email) return context.id;
  const id = ++authEmailContextSequence;
  authEmailContexts.set(client, { email, id });
  return id;
}

function safeAuthError(error: unknown) {
  const candidate = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const rawMessage = typeof candidate.message === 'string' ? candidate.message : 'Unknown authentication error';
  const message = rawMessage
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?\b/g, '[token]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [token]')
    .replace(/\b(?:sb_(?:publishable|secret)_|AIza)[A-Za-z0-9_-]+/g, '[key]')
    .replace(/([?&](?:token|code|key|secret|password|access_token|refresh_token)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\b\d{6,}\b/g, '[number]')
    .replace(/\b(access|refresh|api|secret|password|token|authorization)[-_ ]?(key)?\s*[:=]\s*[^\s,;]+/gi, '[credential]')
    .slice(0, 240);
  const code = typeof candidate.code === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(candidate.code)
    ? candidate.code
    : undefined;
  const status = typeof candidate.status === 'number' ? candidate.status
    : typeof candidate.statusCode === 'number' ? candidate.statusCode
      : undefined;
  return {
    name: typeof candidate.name === 'string' ? candidate.name.slice(0, 80) : 'UnknownError',
    code,
    status,
    message,
  };
}

async function authRequest<T extends { error?: unknown }>(
  operation: 'signup' | 'verifyOtp' | 'resend',
  client: AuthFlowClient,
  email: string,
  details: Record<string, string | number | boolean>,
  request: () => Promise<T>,
): Promise<T> {
  const requestId = ++authRequestSequence;
  const metadata = {
    requestId,
    operation,
    clientId: authClientId(client),
    emailContextId: authEmailContextId(client, email),
    emailNormalized: email === email.trim().toLowerCase(),
    ...details,
  };
  const log = (event: 'request' | 'response' | 'failure', extra: Record<string, unknown> = {}) => {
    if (process.env.NODE_ENV === 'development') {
      console.info('[RecallAI auth diagnostic]', { event, ...metadata, ...extra });
    }
  };

  log('request');
  try {
    const result = await request();
    log('response', result.error ? { outcome: 'error', error: safeAuthError(result.error) } : { outcome: 'success' });
    return result;
  } catch (error) {
    log('failure', { error: safeAuthError(error) });
    throw error;
  }
}

function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid email address.');
  }
  return email;
}

export function validateAuthInput(mode: AuthMode, input: AuthFlowInput) {
  const email = normalizeEmail(input.email);
  if (mode === 'verify') {
    if (!/^\d{6}$/.test(input.otp.trim())) throw new Error('Enter the 6-digit verification code from your email.');
  } else if (!input.password) {
    throw new Error('Enter your password.');
  } else if (mode === 'register' && input.password.length < 8) {
    throw new Error('Use a password with at least 8 characters.');
  }
  return email;
}

export async function resendSignupOtp(client: AuthFlowClient, inputEmail: string, emailRedirectTo: string) {
  const email = normalizeEmail(inputEmail);
  const { error } = await authRequest('resend', client, email, { otpType: 'signup' }, () =>
    client.auth.resend({ type: 'signup', email, options: { emailRedirectTo } }),
  );
  if (error) throw error;
}

export function authErrorMessage(error: unknown, mode: AuthMode) {
  const message = error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  if (mode === 'verify' && /expir(?:ed|es).*(?:invalid)|invalid.*expir(?:ed|es)/i.test(message)) {
    return 'Supabase did not accept this code. It may be invalid or expired. Check that you are using the newest 6-digit code, or request a new one.';
  }
  if (mode === 'verify' && /expir|expired/i.test(message)) {
    return 'That code has expired. Request a new 6-digit code and try again.';
  }
  if (mode === 'verify' && /invalid|token|otp|code/i.test(message)) {
    return 'That code is incorrect. Check the 6 digits and try again, or request a new code.';
  }
  return message;
}

export async function runAuthFlow(
  client: AuthFlowClient,
  mode: AuthMode,
  input: AuthFlowInput,
  emailRedirectTo: string,
): Promise<AuthFlowResult> {
  const email = validateAuthInput(mode, input);
  if (mode === 'verify') {
    const token = input.otp.trim();
    const { data, error } = await authRequest('verifyOtp', client, email, {
      otpType: 'email',
      tokenLength: token.length,
      tokenIsSixDigits: /^\d{6}$/.test(token),
    }, () => client.auth.verifyOtp({ email, token, type: 'email' }));
    if (error) throw error;
    if (!data.session) throw new Error('Email verified, but a session was not created. Sign in with your password.');
    return 'verified';
  }
  if (mode === 'register') {
    const { data, error } = await authRequest('signup', client, email, { redirectPath: '/auth/callback' }, () => client.auth.signUp({
      email,
      password: input.password,
      options: { emailRedirectTo },
    }));
    if (error) throw error;
    if (data.session) {
      const { error: signOutError } = await client.auth.signOut();
      if (signOutError) throw new Error('Supabase created a session before email verification and it could not be cleared. Sign out, then enable email confirmation in Supabase.');
      throw new Error('Email confirmation is disabled in Supabase. Enable it to require the 6-digit signup code.');
    }
    return 'verification-required';
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password: input.password });
  if (error) throw error;
  if (!data.session) throw new Error('Sign-in succeeded without a session. Please try again.');
  return 'authenticated';
}

export async function signOutWithClient(client: AuthFlowClient) {
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
