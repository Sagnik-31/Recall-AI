import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/auth-path';
import { completeAuthCallback } from '@/lib/auth-callback';

function callbackRedirect(request: NextRequest, failed = false) {
  const destination = failed
    ? new URL('/login', request.url)
    : new URL(safeNextPath(request.nextUrl.searchParams.get('next')), request.url);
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
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    logCallbackFailure(request, 'configuration', new Error('Missing Supabase public configuration'));
    return callbackRedirect(request, true);
  }

  const response = callbackRedirect(request);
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

  const result = await completeAuthCallback(supabase.auth, request.nextUrl.searchParams);
  if (!result.ok) {
    logCallbackFailure(request, result.stage, result.error);
    return callbackRedirect(request, true);
  }
  return response;
}
