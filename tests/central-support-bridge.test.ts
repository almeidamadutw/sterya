import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { accessCode, parseBridgeRequest, validateBridgeSignature } from '../src/lib/central-support-bridge.ts';
import { checkClinicorpBusiness } from '../supabase/functions/cpe-clinicorp-lookup/procedures.ts';

const id = '10000000-0000-4000-8000-000000000001';
const input = { system: 'sterya', unit: 'salto', action: 'account.code', actorId: id, operationId: id, ticketId: id, data: { id } };

test('verifies the exact signed body and freshness of support requests', () => {
  const raw = JSON.stringify(input);
  const secret = 'fixture-bridge-secret-for-local-tests-only';
  const timestamp = '1796140800';
  const signature = createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex');
  const headers = new Headers({ 'x-ceo-support-timestamp': timestamp, 'x-ceo-support-signature': signature });
  assert.equal(validateBridgeSignature(raw, headers, secret, 1796140800000), true);
  assert.equal(validateBridgeSignature(`${raw}\n`, headers, secret, 1796140800000), false);
  assert.equal(validateBridgeSignature(raw, headers, secret, 1796140861000), false);
  assert.equal(parseBridgeRequest(JSON.stringify({ ...input, system: 're-human' })), null);
  assert.equal(parseBridgeRequest(JSON.stringify({ ...input, unit: 'outra' })), null);
  assert.equal(parseBridgeRequest(JSON.stringify({ ...input, ticketId: null })), null);
  const parsed = parseBridgeRequest(raw);
  assert.ok(parsed);
  assert.match(accessCode(parsed, secret), /^[A-F0-9]{32}$/);
  assert.equal(accessCode(parsed, secret), accessCode(parsed, secret));
  assert.notEqual(accessCode(parsed, secret), accessCode({ ...parsed, unit: 'sorocaba' }, secret));
});

test('confirms the exact configured Clinicorp unit without an upstream write', async () => {
  const credentials = { username: 'fixture', token: 'fixture', subscriberId: 'fixture' };
  const provider: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/rest/v1/business/list');
    assert.equal(url.searchParams.get('subscriber_id'), 'fixture');
    assert.equal(init?.method, undefined);
    return new Response(JSON.stringify({ data: [{ id: '12345' }, { id: '67890' }] }));
  };
  assert.equal(await checkClinicorpBusiness('12345', credentials, provider), null);
  assert.equal(await checkClinicorpBusiness('10', credentials, provider), 'unit_unmapped');
  assert.equal(await checkClinicorpBusiness('12345', credentials, async () => new Response(null, { status: 401 })), 'credentials_rejected');
});
