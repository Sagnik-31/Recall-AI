import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptSecret,encryptSecret } from '../lib/secrets';

test('encrypts webhook secrets and decrypts only with the correct authentication tag',()=>{
 process.env.WEBHOOK_SECRET_ENCRYPTION_KEY='a'.repeat(64);
 const secret='whsec_test_secret',encrypted=encryptSecret(secret);
 assert.notEqual(encrypted,secret);assert.equal(decryptSecret(encrypted),secret);
 const parts=encrypted.split(':');parts[3]=`${parts[3].slice(0,-2)}ff`;
 assert.throws(()=>decryptSecret(parts.join(':')));
});
