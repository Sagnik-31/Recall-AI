export function safeNextPath(value: string | null) {
  const pathOnly = value?.split(/[?#]/, 1)[0];
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') && pathOnly !== '/login' && !pathOnly?.startsWith('/auth/')
    ? value
    : '/dashboard';
}

export type PageAccessDecision = { kind: 'allow' } | { kind: 'redirect'; destination: string };

export function decidePageAccess(pathname: string, isAuthenticated: boolean, next: string | null = null, search = ''): PageAccessDecision {
  const isPublic = pathname === '/login' || pathname.startsWith('/auth/');
  if (pathname === '/login' && isAuthenticated) return { kind: 'redirect', destination: safeNextPath(next) };
  if (pathname === '/' && isAuthenticated) return { kind: 'redirect', destination: '/dashboard' };
  if (!isPublic && !isAuthenticated) {
    const requested = `${pathname}${search}`;
    return { kind: 'redirect', destination: `/login?next=${encodeURIComponent(requested)}` };
  }
  return { kind: 'allow' };
}

export function shouldRedirectForAuthEvent(event: string, hasSession: boolean, pathname: string) {
  const isPublic = pathname === '/login' || pathname.startsWith('/auth/');
  return !isPublic && !hasSession && (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION');
}
