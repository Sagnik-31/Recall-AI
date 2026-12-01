export type CallbackOtpType = 'email' | 'magiclink' | 'signup' | 'invite' | 'recovery' | 'email_change';
const allowedOtpTypes = new Set<CallbackOtpType>(['email', 'magiclink', 'signup', 'invite', 'recovery', 'email_change']);

export type AuthCallbackClient = {
  exchangeCodeForSession: (code: string) => Promise<{ error: Error | null }>;
  verifyOtp: (input:
    | { token_hash: string; type: CallbackOtpType }
    | { email: string; token: string; type: CallbackOtpType }
  ) => Promise<{ error: Error | null }>;
};

export type AuthCallbackResult = { ok: true } | { ok: false; stage: string; error: Error };

function currentEmailOtpType(type: CallbackOtpType): CallbackOtpType {
  return type === 'signup' || type === 'magiclink' ? 'email' : type;
}

export async function completeAuthCallback(client: AuthCallbackClient, params: URLSearchParams): Promise<AuthCallbackResult> {
  const code = params.get('code');
  const tokenHash = params.get('token_hash');
  const token = params.get('token');
  const email = params.get('email');
  const otpType = params.get('type');

  if (params.has('error')) return { ok: false, stage: 'provider_redirect', error: new Error('Provider returned an authentication error.') };
  if (!code && !(otpType && allowedOtpTypes.has(otpType as CallbackOtpType) && (tokenHash || (token && email)))) {
    return { ok: false, stage: 'missing_or_invalid_parameters', error: new Error('No supported authentication parameters.') };
  }

  try {
    if (code) {
      const { error } = await client.exchangeCodeForSession(code);
      return error ? { ok: false, stage: 'exchange_code', error } : { ok: true };
    }
    const type = currentEmailOtpType(otpType as CallbackOtpType);
    const { error } = tokenHash
      ? await client.verifyOtp({ token_hash: tokenHash, type })
      : await client.verifyOtp({ email: email!, token: token!, type });
    return error ? { ok: false, stage: tokenHash ? 'verify_token_hash' : 'verify_token', error } : { ok: true };
  } catch (error) {
    return {
      ok: false,
      stage: code ? 'exchange_code' : tokenHash ? 'verify_token_hash' : 'verify_token',
      error: error instanceof Error ? error : new Error('Authentication callback failed.'),
    };
  }
}
