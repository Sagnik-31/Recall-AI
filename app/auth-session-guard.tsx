'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';
import { shouldRedirectForAuthEvent } from '@/lib/auth-path';

const publicPaths = ['/login'];

export function AuthSessionGuard() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!pathname || publicPaths.includes(pathname) || pathname.startsWith('/auth/')) return;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;

    const client = createSupabaseBrowserClient();
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (shouldRedirectForAuthEvent(event, Boolean(session), pathname)) {
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      }
    });
    return () => subscription.unsubscribe();
  }, [pathname, router]);

  return null;
}
