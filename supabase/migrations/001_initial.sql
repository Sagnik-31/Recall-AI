-- RecallAI initial schema for Supabase SQL Editor.
-- Safe to run repeatedly: tables/indexes use IF NOT EXISTS and owned policies
-- are replaced by name. No existing rows or unrelated objects are removed.
-- Supabase Auth owns user records in auth.users; this migration references them
-- instead of creating a duplicate public users table.

begin;

create table if not exists public.study_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  source_text text not null check (char_length(source_text) between 80 and 50000),
  content_type text not null check (content_type in ('flashcards', 'notes', 'quiz')),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  created_at timestamptz not null default now()
);

create index if not exists study_sets_owner_created_idx
  on public.study_sets (user_id, created_at desc);

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  study_set_id uuid not null references public.study_sets (id) on delete cascade,
  question text not null check (char_length(question) > 0),
  answer text not null check (char_length(answer) > 0),
  topic text not null check (char_length(topic) > 0),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  created_at timestamptz not null default now()
);

create index if not exists flashcards_set_created_idx
  on public.flashcards (study_set_id, created_at);

create table if not exists public.revision_notes (
  id uuid primary key default gen_random_uuid(),
  study_set_id uuid not null unique references public.study_sets (id) on delete cascade,
  content jsonb not null check (jsonb_typeof(content) = 'array'),
  summary text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  study_set_id uuid not null unique references public.study_sets (id) on delete cascade,
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  score integer not null check (score >= 0),
  total integer not null check (total > 0),
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  created_at timestamptz not null default now(),
  constraint quiz_attempt_score_within_total check (score <= total)
);

create index if not exists quiz_attempts_owner_created_idx
  on public.quiz_attempts (user_id, created_at desc);
create index if not exists quiz_attempts_quiz_idx
  on public.quiz_attempts (quiz_id, created_at desc);

-- API keys are random bearer secrets in the app; only their SHA-256 hashes are
-- stored here. These records are accessed only by server routes using the
-- service_role key, never directly by browser clients.
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  prefix text not null check (left(prefix, 6) = 'rcall_'),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists api_keys_owner_created_idx
  on public.api_keys (user_id, created_at desc);
-- Webhook secrets are AES-256-GCM encrypted in the app before insertion.
-- The database stores only the versioned ciphertext envelope (v1:...).
-- Access is restricted to server routes that verify owner identity.
create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null check (url ~ '^https://[^[:space:]]+$'),
  events text[] not null check (
    cardinality(events) > 0
    and events <@ array['flashcards.generated', 'notes.generated', 'quiz.generated', 'study_set.created']::text[]
  ),
  secret text not null check (secret like 'v1:%'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists webhooks_owner_created_idx
  on public.webhooks (user_id, created_at desc);
create index if not exists webhooks_active_owner_idx
  on public.webhooks (user_id) where active;

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  event text not null check (event in ('flashcards.generated', 'notes.generated', 'quiz.generated', 'study_set.created')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  status_code integer check (status_code is null or status_code between 100 and 599),
  error text,
  attempt integer not null default 1 check (attempt > 0),
  created_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_recent_idx
  on public.webhook_deliveries (webhook_id, created_at desc);

-- RLS is enabled on every app table. Authenticated browser users can access
-- only their own study data. API keys, webhook subscriptions, and delivery
-- logs have no authenticated-user policies: app routes access them server-side
-- after verifying the signed-in user, using the server-only service role.
alter table public.study_sets enable row level security;
alter table public.flashcards enable row level security;
alter table public.revision_notes enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.api_keys enable row level security;
alter table public.webhooks enable row level security;
alter table public.webhook_deliveries enable row level security;

drop policy if exists "owners manage study sets" on public.study_sets;
drop policy if exists "owners access flashcards" on public.flashcards;
drop policy if exists "owners access notes" on public.revision_notes;
drop policy if exists "owners access quizzes" on public.quizzes;
drop policy if exists "owners access attempts" on public.quiz_attempts;
drop policy if exists "owners access keys" on public.api_keys;
drop policy if exists "owners access webhooks" on public.webhooks;
drop policy if exists "owners access deliveries" on public.webhook_deliveries;
drop policy if exists study_sets_select_own on public.study_sets;
drop policy if exists study_sets_insert_own on public.study_sets;
drop policy if exists study_sets_update_own on public.study_sets;
drop policy if exists study_sets_delete_own on public.study_sets;
drop policy if exists flashcards_owner_access on public.flashcards;
drop policy if exists revision_notes_owner_access on public.revision_notes;
drop policy if exists quizzes_owner_access on public.quizzes;
drop policy if exists quiz_attempts_owner_access on public.quiz_attempts;

create policy study_sets_select_own
  on public.study_sets for select to authenticated
  using (user_id = (select auth.uid()));
create policy study_sets_insert_own
  on public.study_sets for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy study_sets_update_own
  on public.study_sets for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy study_sets_delete_own
  on public.study_sets for delete to authenticated
  using (user_id = (select auth.uid()));

create policy flashcards_owner_access
  on public.flashcards for all to authenticated
  using (exists (
    select 1 from public.study_sets s
    where s.id = flashcards.study_set_id and s.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.study_sets s
    where s.id = flashcards.study_set_id and s.user_id = (select auth.uid())
  ));

create policy revision_notes_owner_access
  on public.revision_notes for all to authenticated
  using (exists (
    select 1 from public.study_sets s
    where s.id = revision_notes.study_set_id and s.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.study_sets s
    where s.id = revision_notes.study_set_id and s.user_id = (select auth.uid())
  ));

create policy quizzes_owner_access
  on public.quizzes for all to authenticated
  using (exists (
    select 1 from public.study_sets s
    where s.id = quizzes.study_set_id and s.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.study_sets s
    where s.id = quizzes.study_set_id and s.user_id = (select auth.uid())
  ));

create policy quiz_attempts_owner_access
  on public.quiz_attempts for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.quizzes q
      join public.study_sets s on s.id = q.study_set_id
      where q.id = quiz_attempts.quiz_id and s.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.quizzes q
      join public.study_sets s on s.id = q.study_set_id
      where q.id = quiz_attempts.quiz_id and s.user_id = (select auth.uid())
    )
  );

-- Do not grant direct table access to browser roles for API keys, webhook
-- secrets/subscriptions, or delivery logs. Server routes use service_role.
revoke all on table public.api_keys, public.webhooks, public.webhook_deliveries
  from public, anon, authenticated;
grant all on table public.api_keys, public.webhooks, public.webhook_deliveries
  to service_role;

revoke all on table public.study_sets, public.flashcards, public.revision_notes,
  public.quizzes, public.quiz_attempts from anon;
grant select, insert, update, delete
  on table public.study_sets, public.flashcards, public.revision_notes,
  public.quizzes, public.quiz_attempts
  to authenticated;
grant all on table public.study_sets, public.flashcards, public.revision_notes,
  public.quizzes, public.quiz_attempts, public.api_keys, public.webhooks,
  public.webhook_deliveries to service_role;

commit;
