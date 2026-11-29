# RecallAI

RecallAI turns source material into flashcards, revision notes and quizzes. The app uses Next.js 16 App Router, React 19, TypeScript, Tailwind, Supabase Postgres/Auth and the Gemini REST API. Gemini calls and API key verification run server-side.

## Architecture

- Next.js pages provide the landing page, email-link sign-in, dashboard, generator, study mode, API key and webhook settings, and developer docs.
- `/api/studio/generate` serves signed-in users; `/api/v1/*` serves integrations authenticated by bearer API keys.
- Supabase stores study sets and generated content; `supabase/migrations/001_initial.sql` defines tables, indexes and owner-scoped RLS.
- Gemini is called directly at Google’s `generativelanguage.googleapis.com` endpoint. Model defaults to `gemini-3.5-flash-lite` and can be changed via `GEMINI_MODEL`.
- Webhook requests are signed with HMAC-SHA256 and delivery outcomes are logged.

## Local setup

1. Create a Supabase project and run the SQL in `supabase/migrations/001_initial.sql` in its SQL editor.
2. In Supabase Auth, enable email OTP/magic links. Allow `http://localhost:3000/auth/callback` in the redirect URL list (the `http://localhost:3000/**` wildcard also covers it). Set the production Site URL and allow the production `/auth/callback` URL as well.
3. Copy `.env.example` to `.env.local` and fill in the Supabase project URL, anon key, service role key, a Gemini API key, and a 32-byte hex `WEBHOOK_SECRET_ENCRYPTION_KEY`. Keep service and Gemini keys server-side.
4. Install dependencies with `npm install`, then start with `npm run dev`.
5. Sign in at `/dashboard`, create a set, and manage external API keys and webhooks from the dashboard.

`SUPABASE_SERVICE_ROLE_KEY` bypasses RLS and is only used in server route handlers after ownership has been checked. The browser uses the anon key and Supabase Auth RLS policies.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser auth and RLS client |
| `SUPABASE_SERVICE_ROLE_KEY` | Server database operations only |
| `GEMINI_API_KEY` | Server-only Gemini API credential |
| `GEMINI_MODEL` | Gemini model ID, defaults to `gemini-3.5-flash-lite` |
| `WEBHOOK_SECRET_ENCRYPTION_KEY` | 32-byte hex key used to encrypt webhook secrets at rest |

## API

Open `/docs` for integration docs; download the OpenAPI 3.1 document at `/api/docs/openapi.json`. Create an API key in `/settings/keys`; the raw key is displayed once. Pass it as `Authorization: Bearer rcall_…`.

- `POST /api/v1/flashcards/generate`
- `POST /api/v1/notes/generate`
- `POST /api/v1/quizzes/generate`
- `GET /api/v1/study-sets`
- `GET /api/v1/study-sets/{id}`
- `DELETE /api/v1/study-sets/{id}`

Generation JSON requires `title` and `sourceText` (80–50,000 characters); `count` is 1–30 and difficulty is Easy, Medium or Hard. Webhooks can be configured in `/settings/webhooks`; signatures use HMAC-SHA256 over `<timestamp>.<raw body>` and are sent as `X-RecallAI-Signature: sha256=<hex>` alongside `X-RecallAI-Timestamp`.

## Checks

Run `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` before deployment. The unit tests cover request schema defaults/bounds and encrypted webhook secret handling.

## Deploy to Vercel

Import the repository into Vercel, configure the environment variables above for the appropriate environments, and deploy. Apply the Supabase migration before directing users to the app. Add the production host to the Supabase Auth Site URL and allowed redirect URLs. Route handlers use Node crypto and standard fetch; generation requests allow up to 60 seconds.

## Limitations

- The creator accepts up to 3 `.pptx` and `.pdf` files, with text extraction only. Scanned PDFs and text embedded only in images need OCR, which is not implemented.
- Dashboard quiz attempt history is not wired into the UI yet.
- Webhook failure outcomes are logged and transient delivery failures are retried up to three times with a short in-request backoff; persistent scheduled retries are not implemented.
- Webhook secrets are encrypted at rest using AES-256-GCM and `WEBHOOK_SECRET_ENCRYPTION_KEY`; protect this key and keep a secure backup because losing it makes existing webhook secrets unreadable.
- Application-level per-user/IP rate limiting is not yet implemented. Configure provider-level limits before public launch.
- The product has a manual source-text size cap, but no deployment-specific request body limit configuration.
