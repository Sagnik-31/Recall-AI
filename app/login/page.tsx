'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Brain, LoaderCircle } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';
import { authErrorMessage, resendSignupOtp, runAuthFlow } from '@/lib/auth-flow';

type Mode = 'login' | 'register' | 'verify';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const inFlight = useRef(false);
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('auth_error')) {
      setMessage('That verification link could not be verified or has expired. Request a new code or verification email.');
      setIsError(true);
    }
  }, []);

  function setNotice(text: string, error = false) {
    setMessage(text);
    setIsError(error);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    setNotice('');
    if (!configured) {
      setNotice('Authentication is not configured. Add the public Supabase URL and key to the deployment environment.', true);
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    inFlight.current = true;
    setBusy(true);
    try {
      const client = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
      const result = await runAuthFlow(client, mode, { email: normalizedEmail, password, otp }, redirectTo);
      if (result === 'verification-required') {
        setEmail(normalizedEmail);
        setPassword('');
        setOtp('');
        setMode('verify');
        setNotice(`A 6-digit verification code was sent to ${normalizedEmail}. Enter it below to finish creating your account.`);
        return;
      }
      if (result === 'verified') setNotice('Email verified. You are signed in.');
      router.replace('/dashboard');
      router.refresh();
    } catch (error) {
      if (mode === 'login' && error instanceof Error && /not confirmed|email not confirmed/i.test(error.message)) {
        setEmail(normalizedEmail);
        setMode('verify');
        setNotice('Verify your email first. Enter the code sent to your inbox, or use its verification link.', true);
        return;
      }
      setNotice(authErrorMessage(error, mode), true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function resendCode() {
    if (inFlight.current || mode !== 'verify') return;
    inFlight.current = true;
    setResending(true);
    setNotice('');
    try {
      await resendSignupOtp(
        createSupabaseBrowserClient(),
        email,
        `${window.location.origin}/auth/callback?next=/dashboard`,
      );
      setOtp('');
      setNotice(`A new 6-digit code was sent to ${email}. Use the newest code.`);
    } catch (error) {
      setNotice(authErrorMessage(error, 'verify'), true);
    } finally {
      inFlight.current = false;
      setResending(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-5">
      <section className="card w-full max-w-md p-6 sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft size={16} />RecallAI</Link>
        <div className="mt-7 flex items-center gap-3">
          <span className="w-11 h-11 bg-ink text-accent rounded-xl grid place-items-center"><Brain size={21} /></span>
          <div>
            <h1 className="text-2xl">{mode === 'register' ? 'Create your account' : mode === 'verify' ? 'Verify your email' : 'Welcome back'}</h1>
            <p className="muted text-sm mt-1">{mode === 'register' ? 'Sign up with email and password.' : mode === 'verify' ? `Enter the 6-digit code sent to ${email}.` : 'Sign in with your email and password.'}</p>
          </div>
        </div>

        {!configured && <p className="mt-5 text-sm text-red-700">Supabase public environment variables are missing.</p>}
        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode !== 'verify' ? <>
            <div>
              <label className="block text-sm font-bold mb-2" htmlFor="email">Email</label>
              <input id="email" className="field" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" />
            </div>
            <div>
              <label className="block text-sm font-bold mb-2" htmlFor="password">Password</label>
              <input id="password" className="field" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={mode === 'register' ? 8 : 1} value={password} onChange={event => setPassword(event.target.value)} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} />
            </div>
          </> : <div>
            <label className="block text-sm font-bold mb-2" htmlFor="otp">6-digit email verification code</label>
            <input id="otp" className="field tracking-[0.35em]" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus required minLength={6} maxLength={6} pattern="[0-9]{6}" disabled={busy || resending} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" aria-describedby="otp-help" />
            <p id="otp-help" className="text-xs muted mt-2">Enter the code from your Confirm signup email.</p>
          </div>}

          <button className="btn primary w-full" disabled={busy || resending || !configured}>
            {busy ? <><LoaderCircle className="inline animate-spin mr-2" size={16} />Please wait…</> : mode === 'register' ? 'Create account' : mode === 'verify' ? 'Verify email' : 'Sign in'}
          </button>
        </form>

        {mode === 'verify' && <button type="button" className="w-full mt-4 text-sm font-bold underline disabled:opacity-50" disabled={busy || resending || !configured} onClick={resendCode}>
          {resending ? <><LoaderCircle className="inline animate-spin mr-2" size={15} />Sending a new code…</> : 'Resend 6-digit code'}
        </button>}

        {message && <p role={isError ? 'alert' : 'status'} className={`text-sm mt-4 ${isError ? 'text-red-700' : 'text-[#526d21]'}`}>{message}</p>}

        <div className="mt-5 text-sm muted">
          {mode === 'login' && <>New to RecallAI? <button disabled={busy || resending} className="font-bold text-ink underline disabled:opacity-50" onClick={() => { setMode('register'); setNotice(''); }}>Create an account</button></>}
          {mode === 'register' && <>Already registered? <button disabled={busy || resending} className="font-bold text-ink underline disabled:opacity-50" onClick={() => { setMode('login'); setNotice(''); }}>Sign in</button></>}
          {mode === 'verify' && <><button disabled={busy || resending} className="font-bold text-ink underline disabled:opacity-50" onClick={() => { setMode('register'); setOtp(''); setNotice(''); }}>Back to registration</button><button disabled={busy || resending} className="font-bold text-ink underline ml-4 disabled:opacity-50" onClick={() => { setMode('login'); setOtp(''); setNotice(''); }}>Go to sign in</button></>}
        </div>
      </section>
    </main>
  );
}
