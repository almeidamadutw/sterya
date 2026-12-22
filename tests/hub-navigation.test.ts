import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hubDestination } from '../src/lib/hub-navigation.ts';

test('direct access goes to STERYA in the Hub even with a previous session', () => {
  for (const path of ['/', '/login', '/painel', '/painel/pecas/123', '/etiquetas/123']) {
    assert.equal(hubDestination(path, 'GET', 'document', true), '/espaco/?app=sterya');
    assert.equal(hubDestination(path, 'HEAD', null, false), '/espaco/?app=sterya');
  }
  assert.match(hubDestination('/ativar', 'GET', null, false)!, /modo=ativar/);
  assert.match(hubDestination('/recuperar', 'GET', null, false)!, /modo=senha/);
});

test('preserves the embedded panel, client navigation, actions and downloads', () => {
  for (const dest of ['iframe', 'empty', null]) {
    assert.equal(hubDestination('/painel', 'GET', dest, true), null);
  }
  assert.equal(hubDestination('/painel', 'POST', 'document', true), null);
  assert.equal(hubDestination('/painel/relatorios/pecas', 'GET', 'document', true), null);
});
