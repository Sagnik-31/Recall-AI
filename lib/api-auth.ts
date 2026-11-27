import 'server-only';
import { createHash } from 'crypto';
import { db } from './supabase';
export async function authenticate(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i,'');
  if (!token?.startsWith('rcall_')) return null;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data } = await db().from('api_keys').select('user_id').eq('key_hash',hash).is('revoked_at',null).maybeSingle();
  return data?.user_id as string | undefined;
}
