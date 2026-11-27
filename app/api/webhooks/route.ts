import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { currentUser } from '@/lib/session';
import { db } from '@/lib/supabase';
import { encryptSecret } from '@/lib/secrets';
import { resolvePublicHttpsUrl } from '@/lib/webhook-security';
import { readJson, RequestBodyError } from '@/lib/request';

const events = ['flashcards.generated', 'notes.generated', 'quiz.generated', 'study_set.created'] as const;
const createSchema = z.object({ url: z.string().url().max(2048), events: z.array(z.enum(events)).min(1).max(events.length) });
const idSchema = z.object({ id: z.string().uuid() });

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { data, error } = await db().from('webhooks')
      .select('id,url,events,active,created_at').eq('user_id', user.id).order('created_at', { ascending: false });
    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not load webhooks.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const parsed = createSchema.safeParse(await readJson(request, 16_384));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid webhook.' }, { status: 400 });

    let url: URL;
    try {
      ({ url } = await resolvePublicHttpsUrl(parsed.data.url));
    } catch {
      return NextResponse.json({ error: 'Webhook URL must resolve only to public IP addresses over HTTPS.' }, { status: 400 });
    }

    const secret = `whsec_${randomBytes(32).toString('base64url')}`;
    const encrypted = encryptSecret(secret);
    const selectedEvents = [...new Set(parsed.data.events)];
    const { data, error } = await db().from('webhooks').insert({
      user_id: user.id, url: url.toString(), events: selectedEvents, secret: encrypted,
    }).select('id,url,events,active,created_at').single();
    if (error) throw error;
    return NextResponse.json({ data: { ...data, secret } }, { status: 201 });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not register webhook.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const parsed = idSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) return NextResponse.json({ error: 'A valid webhook ID is required.' }, { status: 400 });
    const { data, error } = await db().from('webhooks').delete()
      .eq('user_id', user.id).eq('id', parsed.data.id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Webhook not found.' }, { status: 404 });
    return NextResponse.json({ data: { deleted: true } });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not delete webhook.' }, { status: 500 });
  }
}
