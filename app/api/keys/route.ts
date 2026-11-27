import { NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { currentUser } from '@/lib/session';
import { db } from '@/lib/supabase';
import { readJson, RequestBodyError } from '@/lib/request';

const createSchema = z.object({ name: z.string().trim().min(1).max(80).default('New key') });
const idSchema = z.object({ id: z.string().uuid() });

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { data, error } = await db().from('api_keys')
      .select('id,name,prefix,created_at,last_used_at,revoked_at')
      .eq('user_id', user.id).order('created_at', { ascending: false });
    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not load API keys.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const parsed = createSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid API key request.' }, { status: 400 });

    const secret = `rcall_${randomBytes(32).toString('base64url')}`;
    const prefix = secret.slice(0, 14);
    const key_hash = createHash('sha256').update(secret).digest('hex');
    const { data, error } = await db().from('api_keys').insert({
      user_id: user.id, name: parsed.data.name, prefix, key_hash,
    }).select('id,name,prefix,created_at').single();
    if (error) throw error;
    return NextResponse.json({ data: { ...data, secret } }, { status: 201 });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not create API key.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const parsed = idSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) return NextResponse.json({ error: 'A valid API key ID is required.' }, { status: 400 });
    const { data, error } = await db().from('api_keys').update({ revoked_at: new Date().toISOString() })
      .eq('user_id', user.id).eq('id', parsed.data.id).is('revoked_at', null).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Active API key not found.' }, { status: 404 });
    return NextResponse.json({ data: { revoked: true } });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not revoke API key.' }, { status: 500 });
  }
}
