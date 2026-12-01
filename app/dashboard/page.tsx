'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';
import { signOutWithClient } from '@/lib/auth-flow';
import { ArrowUpRight, BookOpen, Brain, ChevronRight, Code2, FileText, KeyRound, LayoutDashboard, LoaderCircle, LogOut, Plus, Webhook } from 'lucide-react';

type SetRow = { id: string; title: string; content_type: string; created_at: string; difficulty: string; flashcards?: { id: string }[] };
const nav = [['Dashboard', '/dashboard', LayoutDashboard], ['New study set', '/create', Plus], ['API keys', '/settings/keys', KeyRound], ['Webhooks', '/settings/webhooks', Webhook], ['API docs', '/docs', Code2]] as const;

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState('');
  const [sets, setSets] = useState<SetRow[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const client = createSupabaseBrowserClient();
    client.auth.getUser().then(async ({ data, error }) => {
      if (!active) return;
      if (error || !data.user) {
        router.replace('/login?next=/dashboard');
        return;
      }
      setUser(data.user.email || '');
      const [setsResult, attemptsResult] = await Promise.all([
        client.from('study_sets').select('id,title,content_type,created_at,difficulty,flashcards(id)').order('created_at', { ascending: false }),
        client.from('quiz_attempts').select('id', { count: 'exact', head: true }),
      ]);
      if (!active) return;
      if (setsResult.error) setMessage('Could not load your study sets. Please refresh to try again.');
      else setSets(setsResult.data || []);
      if (attemptsResult.error) setMessage('Could not load your quiz history.');
      else setAttempts(attemptsResult.count || 0);
      setLoading(false);
    }).catch(() => {
      if (active) router.replace('/login?next=/dashboard');
    });
    return () => { active = false; };
  }, [router]);

  async function signOut() {
    try {
      await signOutWithClient(createSupabaseBrowserClient());
      router.replace('/login');
    } catch {
      setMessage('Could not sign out. Please try again.');
    }
  }

  const cards = sets.reduce((total, set) => total + (set.flashcards?.length || 0), 0);
  return <div className="min-h-screen flex">
    <aside className="w-[250px] border-r border-line bg-white p-5 hidden md:flex flex-col">
      <Link href="/" className="flex items-center gap-2 font-bold text-lg mb-10"><span className="w-9 h-9 bg-ink text-accent rounded-xl grid place-items-center"><Brain size={20}/></span>recall<span className="text-muted">ai</span></Link>
      <div className="text-[10px] uppercase tracking-[.18em] muted font-bold mb-3">Workspace</div>
      <nav className="space-y-1">{nav.map(([label, href, Icon], index) => <Link key={href} href={href} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold ${index === 0 ? 'bg-[#f1f6e8]' : 'hover:bg-paper text-[#596a66]'}`}><Icon size={17}/>{label}</Link>)}</nav>
      <div className="mt-auto bg-paper rounded-2xl p-4"><div className="w-8 h-8 rounded-xl bg-white grid place-items-center mb-3"><BookOpen size={16}/></div><p className="text-sm font-bold">Study, your way</p><p className="text-xs muted mt-1 leading-5">Your materials stay yours. Bring one source and make it memorable.</p></div>
    </aside>
    <main className="flex-1 min-w-0">
      <header className="h-16 px-5 sm:px-8 border-b border-line bg-white flex justify-between items-center"><span className="font-semibold text-sm">Workspace <span className="muted mx-2">/</span> Dashboard</span><div className="flex items-center gap-3"><span className="text-sm muted hidden sm:block">{user}</span><button onClick={signOut} className="text-sm muted" aria-label="Sign out" title="Sign out"><LogOut size={17}/></button></div></header>
      <div className="max-w-6xl mx-auto p-5 sm:p-9">
        <div className="flex flex-wrap justify-between items-end gap-5"><div><p className="text-sm muted">Your learning, in one place</p><h1 className="text-3xl sm:text-4xl mt-1">Good to see you{user ? `, ${user.split('@')[0]}` : ''}.</h1></div><Link href="/create" className="btn primary"><Plus size={17} className="inline mr-2"/>New study set</Link></div>
        {message && <p role="status" className="mt-5 text-sm text-red-700">{message}</p>}
        <div className="grid sm:grid-cols-3 gap-4 mt-8"><Stat label="Study sets" value={sets.length}/><Stat label="Flashcards" value={cards}/><Stat label="Quizzes attempted" value={attempts}/></div>
        <div className="flex justify-between items-center mt-10 mb-4"><div><h2 className="text-xl">Recent study sets</h2><p className="text-sm muted mt-1">Pick up where you left off.</p></div><Link href="/create" className="text-sm font-bold">Create <ChevronRight className="inline" size={16}/></Link></div>
        {loading ? <div className="py-14 text-center muted"><LoaderCircle className="inline animate-spin mr-2"/>Loading your sets…</div> : sets.length === 0 ? <div className="card p-10 text-center"><div className="w-12 h-12 rounded-2xl bg-[#f1f6e8] grid place-items-center mx-auto"><FileText/></div><h3 className="text-xl mt-4">A fresh page</h3><p className="muted text-sm mt-2">Create your first study set from notes, a chapter or a topic.</p><Link href="/create" className="btn lime inline-block mt-5">Create a study set <ArrowUpRight className="inline ml-2" size={16}/></Link></div> : <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">{sets.map(set => <Link href={`/study/${set.id}`} key={set.id} className="card p-5 hover:shadow-soft transition-shadow"><div className="flex justify-between"><span className="text-xs font-bold uppercase tracking-wider text-[#78943b]">{set.content_type}</span><span className="text-xs muted">{new Date(set.created_at).toLocaleDateString()}</span></div><h3 className="text-lg mt-4">{set.title}</h3><p className="text-sm muted mt-2">{set.flashcards?.length || 0} flashcards · {set.difficulty}</p></Link>)}</div>}
      </div>
    </main>
  </div>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return <article className="card p-5"><p className="text-sm muted">{label}</p><p className="display text-3xl mt-2">{value}</p></article>;
}
