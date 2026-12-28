// Isolated PostgreSQL with synthetic companies, protocols and timestamps.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(process.env.PGLITE_MODULE
  ? pathToFileURL(process.env.PGLITE_MODULE).href : '@electric-sql/pglite');
const migrations = new URL('../supabase/migrations/', import.meta.url);
const source = file => readFile(new URL(file, migrations), 'utf8');
const id = n => n.toString(16).padStart(8, '0') + '-0000-4000-8000-000000000001';

test('STERYA · compras para conferência no LYVRA', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const foundation = await source('20261119125811_cpe_foundation.sql');
  const operations = await source('20261127135015_cpe_material_operations.sql');
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    ${foundation.slice(0, foundation.indexOf('create table if not exists public.laboratories'))}
    alter table public.units add column clinicorp_business_id text;
    create table public.materials (id uuid, tenant_id uuid, unique (id,tenant_id));
    ${operations.slice(operations.indexOf('create table if not exists public.material_orders'),
      operations.indexOf('create table if not exists public.material_stock_events'))}
  `);
  const file = (await readdir(migrations)).find(s => s.endsWith('_lyvra_purchases.sql'));
  assert.ok(file);
  const migration = await source(file);
  await db.exec(migration);

  const key = randomBytes(32).toString('hex');
  const owner = () => db.exec('reset role');
  const header = value => db.query("select set_config('request.headers',$1,false)", [value]);
  const setTestHeader = secret => header(JSON.stringify({ 'x-lyvra-purchases-key':secret }));
  const request = async (company, after) => (await db.query(
    after ? 'select public.lyvra_purchases($1,$2) as result' : 'select public.lyvra_purchases($1) as result',
    after ? [company,after] : [company])).rows[0].result;
  const denied = {code:'PT403'};
  const blocked = {code:'42501'};
  const clinic = randomUUID(), other = randomUUID(), sor = randomUUID(), sal = randomUUID();
  const unauthorized = randomUUID(), external = randomUUID(), duplicate = randomUUID();

  await db.query("insert into tenants(id,slug,name) values ($1,'casal-odonto','Teste'),($2,'outra','Teste 2')", [clinic,other]);
  for (const [unit, tenant, business] of [
    [sor,clinic,'111'], [sal,clinic,'222'], [unauthorized,clinic,'333'],
    [external,other,'444'], [duplicate,other,'111'],
  ]) {
    await db.query('insert into units(id,tenant_id,name,clinicorp_business_id) values ($1,$2,$3,$4)',
      [unit,tenant,'Unidade '+business,business]);
  }
  await db.exec('set role anon');
  await setTestHeader(key);
  await assert.rejects(request('111'), denied);
  await owner();
  await db.query(`insert into private.lyvra_purchases_auth
    select tenant_id,id,clinicorp_business_id,sha256(convert_to($1,'UTF8'))
    from units where id in ($2,$3,$4)`, [key,sor,sal,external]);
  await db.exec(migration);
  for (const role of ['authenticated','service_role','anon']) {
    await db.exec('set role '+role);
    await assert.rejects(db.query('select * from private.lyvra_purchases_auth'),blocked);
    if (role !== 'anon') await assert.rejects(request('111'),blocked);
    await owner();
  }
  await db.exec('set role anon');
  for (const raw of ['', 'not-json', '{}', '{"x-lyvra-purchases-key":null}']) {
    await header(raw);
    await assert.rejects(request('111'),denied);
  }
  for (const invalid of ['k'.repeat(64), randomBytes(32).toString('hex'), key+' ', key.slice(1)]) {
    await setTestHeader(invalid);
    await assert.rejects(request('111'),denied);
  }
  await setTestHeader(key);
  for (const company of [null,'','0111','333','444','999']) await assert.rejects(request(company),denied);
  assert.deepEqual(await request('222'),{business:'222',items:[],more:false});
  await owner();

  async function order(n,unit,tenant,state,reference,purchaseDate) {
    await db.query(`insert into material_orders(id,unit_id,tenant_id,state,purchase_code,requested_by_name,note)
      values($1,$2,$3,$4,$5,'Nome fictício','Dados restritos')`,[id(n),unit,tenant,state,reference]);
    if (purchaseDate) await db.query(`insert into material_order_events(id,tenant_id,order_id,action,actor_name,note,created_at)
      values (gen_random_uuid(),$1,$2,'comprar','Operador fictício','Privado',$3)`, [tenant,id(n),purchaseDate]);
  }
  const before = '2026-12-28 02:59:59+00';
  const after = '2026-12-28 03:00:00+00';
  await order(1,sor,clinic,'comprado','  ABC/7-12.3  ',before);
  await order(2,sor,clinic,'recebido','Texto livre',after);
  await order(3,sor,clinic,'comprado',null,after);
  await order(4,sor,clinic,'comprado','Sem-evento',null);
  await order(5,sal,clinic,'recebido','S-5',after);
  await order(6,duplicate,other,'recebido','Outra',after);
  for (const [i,state] of ['recusado','aprovado','solicitado','cancelado'].entries()) {
    await order(i+7,sor,clinic,state,'Fora',before);
  }
  await db.query(`insert into material_order_events(id,tenant_id,order_id,action,actor_name,created_at)
    select gen_random_uuid(),$1,$2,action,'Fictício',$3 from unnest(array['receber','receber','comprar']) action`,
    [clinic,id(1),after]);
  await db.exec('set role anon');
  const item = (n, reference, date, status) => ({
    id:id(n), code:'PED-'+id(n).replaceAll('-','').slice(0,12).toUpperCase(), reference,date,status,
  });
  const expected = {business:'111',items:[
    item(1,'ABC/7-12.3','2026-12-27','comprado'),
    item(2,null,'2026-12-28','recebido'),
    item(3,null,'2026-12-28','comprado'),
  ],more:false};
  assert.deepEqual(await request('111'),expected);
  assert.deepEqual(await request('111'),expected);
  assert.deepEqual(await request('222'),{business:'222',items:[item(5,'S-5','2026-12-28','recebido')],more:false});
  await owner();
  await db.query("update units set clinicorp_business_id='555' where id=$1",[sal]);
  await db.exec('set role anon');
  await assert.rejects(request('222'),denied);
  await assert.rejects(request('555'),denied);
  await owner();

  await db.query(`with added as (
    insert into material_orders(id,unit_id,tenant_id,state,requested_by_name)
    select (lpad(to_hex(n),8,'0')||'-0000-4000-8000-000000000001')::uuid,$1,$2,'comprado','Equipe'
    from generate_series(11,408) n returning id,tenant_id
  ) insert into material_order_events(id,tenant_id,order_id,action,actor_name,created_at)
    select gen_random_uuid(),tenant_id,id,'comprar','Equipe',$3 from added`,[sor,clinic,after]);
  await db.exec('set role anon');
  const one = await request('111');
  const two = await request('111',one.items.at(-1).id);
  const three = await request('111',two.items.at(-1).id);
  assert.deepEqual([one,two,three].map(p=>[p.items.length,p.more]),[[200,true],[200,true],[1,false]]);
  const ids = [...one.items,...two.items,...three.items].map(row=>row.id);
  assert.deepEqual(ids,[id(1),id(2),id(3),...Array.from({length:398},(_,i)=>id(i+11))]);
  const exact = await request('111',ids[200]);
  assert.equal(exact.items.length,200);
  assert.equal(exact.more,false);
  assert.deepEqual(await request('111',ids.at(-1)),{business:'111',items:[],more:false});
});
