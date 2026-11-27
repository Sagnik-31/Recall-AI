import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, parsePublicHttpsUrl, signWebhookPayload, verifyWebhookSignature } from '../lib/webhook-security';

test('accepts globally routable IPs and rejects private, local, and reserved ranges',()=>{
  assert.equal(isPublicAddress('8.8.8.8'),true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'),true);
  for(const address of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.2','100.64.0.1','224.0.0.1','::1','fc00::1','fe80::1','::ffff:7f00:1']) {
    assert.equal(isPublicAddress(address),false,address);
  }
});

test('accepts only HTTPS DNS webhook URLs without credentials or fragments',()=>{
  assert.equal(parsePublicHttpsUrl('https://hooks.example.com/path').hostname,'hooks.example.com');
  for(const url of ['http://hooks.example.com','https://127.0.0.1/hook','https://localhost/hook','https://user:pass@hooks.example.com','https://hooks.example.com/#fragment']) {
    assert.throws(()=>parsePublicHttpsUrl(url));
  }
});

test('signs webhook bodies and verifies signatures in constant time',()=>{
  const signature=signWebhookPayload('test-secret','1730000000','{"event":"study_set.created"}');
  assert.match(signature,/^sha256=[a-f0-9]{64}$/);
  assert.equal(verifyWebhookSignature('test-secret','1730000000','{"event":"study_set.created"}',signature),true);
  assert.equal(verifyWebhookSignature('wrong-secret','1730000000','{"event":"study_set.created"}',signature),false);
  assert.equal(verifyWebhookSignature('test-secret','1730000000','{}',signature),false);
});
