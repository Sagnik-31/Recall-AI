import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

type CallbackOtpType = 'email' | 'magiclink' | 'signup' | 'invite' | 'recovery' | 'email_change';

const allowedOtpTypes = new Set<CallbackOtpType>([
  'email', 'magiclink', 'signup', 'invite', 'recovery', 'email_change',
]);

function dashboardRedirect(request: NextRequest, failed = false) {
  const destination = new URL('/dashboard', request.url);
  if (failed) destination.searchParams.set('auth_error', 'callback');
  return NextResponse.redirect(destination);
}

function logCallbackFailure(
  request: NextRequest,
  stage: string,
  error: unknown,
) {
  const authError = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  console.error('[auth/callback] Sign-in callback failed', {
    stage,
    errorName: typeof authError.name === 'string' ? authError.name : 'UnknownError',
    errorCode: typeof authError.code === 'string' ? authError.code : undefined,
    status: typeof authError.status === 'number' ? authError.status : undefined,
    hasCode: request.nextUrl.searchParams.has('code'),
    hasTokenHash: request.nextUrl.searchParams.has('token_hash'),
    hasToken: request.nextUrl.searchParams.has('token'),
    hasProviderError: request.nextUrl.searchParams.has('error'),
  });
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const token = request.nextUrl.searchParams.get('token');
  const email = request.nextUrl.searchParams.get('email');
  const otpType = request.nextUrl.searchParams.get('type');
  const providerError = request.nextUrl.searchParams.get('error');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    logCallbackFailure(request, 'configuration', new Error('Missing Supabase public configuration'));
    return dashboardRedirect(request, true);
  }

  if (providerError) {
    logCallbackFailure(request, 'provider_redirect', { code: request.nextUrl.searchParams.get('error_code') ?? 'provider_error' });
    return dashboardRedirect(request, true);
  }

  if (!code && !(otpType && allowedOtpTypes.has(otpType as CallbackOtpType) && (tokenHash || (token && email)))) {
    logCallbackFailure(request, 'missing_or_invalid_parameters', new Error('No supported authentication parameters'));
    return dashboardRedirect(request, true);
  }

  const response = dashboardRedirect(request);
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        logCallbackFailure(request, 'exchange_code', error);
        return dashboardRedirect(request, true);
      }
      return response;
    }

    const { error } = tokenHash
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType as CallbackOtpType })
      : await supabase.auth.verifyOtp({ email: email!, token: token!, type: otpType as CallbackOtpType });
    if (error) {
      logCallbackFailure(request, 'verify_token_hash', error);
      return dashboardRedirect(request, true);
    }

    return response;
  } catch (error) {
    logCallbackFailure(request, code ? 'exchange_code' : 'verify_token', error);
    return dashboardRedirect(request, true);
  }
}
