import test from 'node:test';
import assert from 'node:assert/strict';
import { accessCode, parseBridgeRequest } from '../supabase/functions/cpe-hub-support/protocol.ts';
import { checkClinicorpBusiness } from '../supabase/functions/cpe-clinicorp-lookup/procedures.ts';

const id = '10000000-0000-4000-8000-000000000001';
const input = { system: 'sterya', unit: 'salto', action: 'account.code', actorId: id, operationId: id, ticketId: id, data: { id } };

test('checks the CPE operation scope and derives a distinct code for each approved operation', () => {
  const raw = JSON.stringify(input);
  const secret = 'fixture-bridge-secret-for-local-tests-only';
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
