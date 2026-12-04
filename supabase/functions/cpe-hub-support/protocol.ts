import { createHmac } from 'node:crypto';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const actions = ['accounts.list', 'integrations.list', 'account.create', 'account.update', 'account.code', 'integration.update', 'integration.check'] as const;
type Action = typeof actions[number];

export type BridgeRequest = {
  system: 'sterya';
  unit: 'sorocaba' | 'salto';
  action: Action;
  actorId: string;
  ticketId?: string;
  operationId: string;
  data: Record<string, unknown>;
};

export function asRecord(input: unknown): Record<string, unknown> | null {
  return input !== null && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown> : null;
}

export function parseBridgeRequest(raw: string): BridgeRequest | null {
  let body: Record<string, unknown> | null;
  try { body = asRecord(JSON.parse(raw)); } catch { return null; }
  if (!body || body.system !== 'sterya' || (body.unit !== 'sorocaba' && body.unit !== 'salto') ||
      !actions.includes(body.action as Action) || typeof body.actorId !== 'string' || !uuid.test(body.actorId) ||
      typeof body.operationId !== 'string' || !uuid.test(body.operationId)) return null;
  const write = body.action !== 'accounts.list' && body.action !== 'integrations.list';
  if (write && (typeof body.ticketId !== 'string' || !uuid.test(body.ticketId))) return null;
  const data = asRecord(body.data);
  if (write && !data) return null;
  return { system: body.system, unit: body.unit, action: body.action as Action, actorId: body.actorId,
    operationId: body.operationId, ticketId: write ? body.ticketId as string : undefined, data: data ?? {} };
}

export function accessCode(request: BridgeRequest, secret: string) {
  return createHmac('sha256', secret)
    .update(`cpe-access-code:v1:${request.unit}:${request.action}:${request.actorId}:${request.ticketId}:${request.operationId}`)
    .digest('hex').slice(0, 32).toUpperCase();
}

export function isId(id: unknown): id is string {
  return typeof id === 'string' && uuid.test(id);
}
