import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { decidePageAccess } from './lib/auth-path';

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const pathname = request.nextUrl.pathname;
  let isAuthenticated = false;
  if (!url || !anonKey) {
    const decision = decidePageAccess(pathname, false, request.nextUrl.searchParams.get('next'), request.nextUrl.search);
    return decision.kind === 'allow' ? NextResponse.next({ request }) : NextResponse.redirect(new URL(decision.destination, request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  try {
    const { data } = await supabase.auth.getUser();
    isAuthenticated = Boolean(data.user);
  } catch {
    // Fail closed: private pages require a verified Supabase user.
  }

  const decision = decidePageAccess(pathname, isAuthenticated, request.nextUrl.searchParams.get('next'), request.nextUrl.search);
  if (decision.kind === 'redirect') {
    const redirect = NextResponse.redirect(new URL(decision.destination, request.url));
    copySetCookies(response, redirect);
    return redirect;
  }
  return response;
}

function copySetCookies(from: NextResponse, to: NextResponse) {
  for (const cookie of from.headers.getSetCookie()) to.headers.append('set-cookie', cookie);
}

export const config = {
  matcher: ['/((?!api(?:/|$)|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
