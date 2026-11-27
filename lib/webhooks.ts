import 'server-only';
import https from 'node:https';
import { db } from './supabase';
import { decryptSecret } from './secrets';
import { resolvePublicHttpsUrl, signWebhookPayload } from './webhook-security';

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 3000;

function postToPinnedAddress(input: {
  hostname: string;
  path: string;
  address: string;
  family: number;
  body: string;
  timestamp: string;
  signature: string;
}): Promise<number> {
  return new Promise((resolve, reject) => {
    const pinnedLookup: NonNullable<https.RequestOptions['lookup']> = (_hostname, _options, callback) => {
      callback(null, input.address, input.family);
    };
    const request = https.request({
      protocol: 'https:',
      hostname: input.hostname,
      servername: input.hostname,
      port: 443,
      path: input.path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(input.body),
        'X-RecallAI-Timestamp': input.timestamp,
        'X-RecallAI-Signature': input.signature,
      },
      lookup: pinnedLookup,
    }, response => {
      response.resume();
      resolve(response.statusCode || 0);
    });
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('Webhook request timed out.')));
    request.once('error', reject);
    request.end(input.body);
  });
}

export async function dispatch(userId: string, event: string, payload: unknown) {
  const client = db();
  const { data: hooks, error } = await client.from('webhooks').select('*')
    .eq('user_id', userId).eq('active', true).contains('events', [event]);
  if (error || !hooks?.length) return;

  await Promise.all(hooks.map(async hook => {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const body = JSON.stringify({ id: crypto.randomUUID(), event, created_at: new Date().toISOString(), data: payload });
    let attempts = 0;
    let lastStatus: number | null = null;
    let failure = 'Delivery failed.';

    try {
      const secret = decryptSecret(hook.secret);
      const { url, address } = await resolvePublicHttpsUrl(hook.url);
      const signature = signWebhookPayload(secret, timestamp, body);

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        attempts = attempt;
        try {
          lastStatus = await postToPinnedAddress({
            hostname: url.hostname.replace(/^\[|\]$/g, ''),
            path: `${url.pathname}${url.search}`,
            address: address.address,
            family: address.family,
            body,
            timestamp,
            signature,
          });
          if (lastStatus >= 200 && lastStatus < 300) {
            await client.from('webhook_deliveries').insert({
              webhook_id: hook.id, event, payload: JSON.parse(body), status_code: lastStatus, attempt,
            });
            return;
          }
          failure = `Endpoint returned HTTP ${lastStatus}.`;
          // Do not retry client errors or redirects. Redirects are deliberately
          // not followed, preventing a receiver from redirecting into private networks.
          if (lastStatus < 500 && lastStatus !== 429) break;
        } catch (error) {
          failure = error instanceof Error ? error.message : 'Webhook request failed.';
        }
        if (attempt < MAX_ATTEMPTS) await new Promise(resolve => setTimeout(resolve, attempt * 250));
      }
    } catch (error) {
      attempts = 1;
      failure = error instanceof Error ? error.message : 'Webhook delivery setup failed.';
    }

    await client.from('webhook_deliveries').insert({
      webhook_id: hook.id,
      event,
      payload: JSON.parse(body),
      status_code: lastStatus,
      error: failure,
      attempt: attempts,
    });
  }));
}
