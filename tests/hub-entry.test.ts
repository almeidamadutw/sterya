import assert from 'node:assert/strict';
import { test } from 'node:test';
import { challenge, flowFrom, flowValue, identity, seal, unseal } from '../supabase/functions/_shared/cpe-hub-protocol.ts';

const account = '00000001-1111-4111-a111-111111111111';
const profile = '00000002-1111-4111-a111-111111111111';
const clinic = '00000003-1111-4111-a111-111111111111';

test('accepts a Hub callback only for the current PKCE flow', () => {
  const state = flowValue();
  const verifier = flowValue();
  const flow = { state, verifier, expiresAt: Date.now() + 1_000 };
  assert.equal(challenge(verifier).length, 43);
  assert.deepEqual(flowFrom(flow, state), { state, verifier });
  assert.equal(flowFrom(flow, flowValue()), null);
  assert.equal(flowFrom({ ...flow, expiresAt: 0 }, state), null);
});

test('checks the Hub app, native UUID, role and new laboratory scope', () => {
  const user = { id: account, displayName: 'Teste' };
  const grant = { app: 'sterya', subject: profile, role: 'equipe', units: ['sorocaba', 'salto', 'salto'], provision: null };
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  assert.deepEqual(identity({ user, grant, expiresAt })?.grant.units, ['salto', 'sorocaba']);
  assert.equal(identity({ user, grant: { ...grant, app: 'avera' }, expiresAt }), null);
  assert.equal(identity({ user, grant: { ...grant, subject: 'teste' }, expiresAt }), null);
  assert.equal(identity({ user, grant: { ...grant, role: 'laboratorio', provision: { kind: 'new', tenantId: clinic } }, expiresAt }), null);
  assert.equal(identity({ user, grant: { ...grant, role: 'gestor', units: [] }, expiresAt }), null);
});

test('does not read a stored native token using a different key or modified ciphertext', () => {
  const key = 'a'.repeat(32);
  const ciphertext = seal('native-token', key);
  const modified = (ciphertext[0] === 'a' ? 'b' : 'a') + ciphertext.slice(1);
  assert.equal(unseal(ciphertext, key), 'native-token');
  assert.equal(unseal(ciphertext, 'b'.repeat(32)), null);
  assert.equal(unseal(modified, key), null);
});
