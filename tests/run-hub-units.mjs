// PostgreSQL local, contas fictícias e migrações reais. Nenhum acesso de rede.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(process.env.PGLITE_MODULE
  ? pathToFileURL(process.env.PGLITE_MODULE).href : '@electric-sql/pglite');
const migrations = new URL('../supabase/migrations/', import.meta.url);
const change = '20261218175908_cpe_hub_team_units.sql';
const auth = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  grant usage on schema auth to authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb);
  create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id),
    created_at timestamptz default now(), not_after timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt()->>'sub')::uuid
  $$;
`;

test('STERYA · autorização do Hub no PostgreSQL', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const migrate = async file => db.exec(await readFile(new URL(file, migrations), 'utf8'));
  await db.exec(auth);
  for (const file of (await readdir(migrations)).sort()) {
    // Dispensa gatilhos do provedor, Vault e as rotinas administrativas externas.
    if (file < change && /^(202611\d+_cpe_|20261207182500_cpe_hub_session)/.test(file)) await migrate(file);
  }

  // Para testar junto ao Hub, aponte a variável ao seu supabase/legacy-directory/sterya.sql.
  const directory = process.env.STERYA_HUB_DIRECTORY_SQL;
  if (directory) await db.exec(await readFile(directory, 'utf8'));
  else await db.exec(`
    create schema hub_legacy_directory;
    create table hub_legacy_directory.credentials(app text primary key, token_hash text not null);
  `);

  const scalar = async (sql, params = []) => (await db.query('select ' + sql + ' as value', params)).rows[0].value;
  const column = async sql => (await db.query(sql)).rows.map(row => Object.values(row)[0]);
  const owner = () => db.exec("reset role; reset request.jwt.claims;");
  const tenant = await scalar("(select id from tenants where slug='casal-odonto')");
  const [salto, sorocaba] = await column('select id from units order by name');
  const [lab, secondLab] = await column('select id from laboratories order by id limit 2');
  const category = await scalar("(select id from material_categories where code='essenciais')");
  const person = (role = 'equipe', laboratory = null) => ({ account: randomUUID(), subject: randomUUID(), role, laboratory });
  const staff = person(), full = person(), external = person('laboratorio', lab);
  const grant = (user, units, clinic = tenant) => [user.account, user.subject, user.role, units, clinic, user.laboratory];
  const validate = (...params) => scalar('public.cpe_hub_validate_identity($1,$2,$3,$4,$5,$6)', grant(...params));

  async function provision(user, units) {
    await owner();
    await db.query(`insert into auth.users values ($1, $2, jsonb_build_object('cpe_hub_account', $3::text))
      on conflict (id) do nothing`, [user.subject, 'hub-' + user.subject + '@acesso.sterya.app', user.account]);
    assert.equal(await scalar("public.cpe_hub_provision_identity($1,$2,$3,$4,$5,$6,'Equipe de teste')", grant(user, units)), true);
  }
  async function enter({ user, session }) {
    await owner();
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user.subject, session_id: session })]);
    await db.exec('set role authenticated');
  }
  async function start(user, units) {
    await owner();
    const session = randomUUID(), token = randomUUID().replaceAll('-', '').repeat(2);
    await db.query('insert into auth.sessions(id,user_id) values ($1,$2)', [session, user.subject]);
    assert.equal(await scalar(`public.cpe_hub_register_session($1,$2,$3,$4,$5,$6,$7,
      now() + interval '60 minutes', $8, repeat('x', 50))`, [...grant(user, units), session, token]), true);
    const login = { user, session, token };
    await enter(login);
    return login;
  }

  // Sessão de equipe de duas unidades iniciada ANTES da atualização.
  const both = ['salto', 'sorocaba'];
  await provision(full, both);
  const oldSession = await start(full, both);
  const save = name => scalar("public.save_material(null,$1,$2,'','caixa',false)", [category, name]);
  const material = await save('Insumo de teste');
  const createPiece = (unit, laboratory = lab) =>
    scalar("public.register_piece('Exemplo','pt',$1,$2)", [unit, laboratory]);
  const move = unit => scalar("public.move_material_stock($1,$2,gen_random_uuid(),'entrada',2,'Teste')", [unit, material]);
  const request = (unit, priority = true) => scalar(
    'public.request_material_order(gen_random_uuid(),$1,null,$2::jsonb' + (priority ? ',2::smallint)' : ')'),
    [unit, JSON.stringify([{ material_id: material, quantity: 1 }])]);
  const purchase = order => scalar("public.advance_material_order($1,gen_random_uuid(),'comprar',null,'QA',null)", [order]);
  const priority = piece => scalar("public.set_piece_priority($1,true,'Exemplo')", [piece]);
  const send = piece => scalar("public.transition_piece($1,'enviar')", [piece]);
  const otherPiece = await createPiece(sorocaba, secondLab);
  await move(sorocaba);
  const otherOrder = await request(sorocaba);
  await owner();
  await db.query("update public.material_orders set state='aprovado' where id=$1", [otherOrder]);
  await db.exec('update private.cpe_hub_cutover set required=true');
  assert.equal(await validate(staff, [salto]), false);
  const foreignTenant = randomUUID(), foreignUnit = randomUUID(), historic = randomUUID();
  await db.query("insert into tenants (id,slug,name) values ($1,'outra-clinica','Outra clínica')", [foreignTenant]);
  await db.query("insert into units (id,tenant_id,name) values ($1,$2,'Salto')", [foreignUnit, foreignTenant]);
  await db.query("insert into pieces(id,tenant_id,patient_name,procedure_type) values($1,$2,'Exemplo antigo','pt')", [historic, tenant]);
  await migrate(change);
  await migrate('20261222144510_cpe_material_creation.sql');

  await t.test('aceita subconjunto de equipe e rejeita unidade estranha, tenant inválido ou perfil privilegiado parcial', async () => {
    await owner();
    for (const units of [[salto], ['salto'], ['Salto de Pirapora'], ['Sorocaba'], both]) {
      assert.equal(await validate(staff, units), true, String(units));
    }
    for (const units of [[], [randomUUID()], [salto, randomUUID()], [''], [null]]) {
      assert.equal(await validate(staff, units), false, String(units));
    }
    assert.equal(await validate(staff, [salto], randomUUID()), false);
    assert.equal(await validate(staff, [foreignUnit]), false);
    assert.equal(await validate(staff, ['salto'], foreignTenant), false);
    assert.equal(await validate(staff, [salto], null), false);
    assert.equal(await validate({ ...full, account: randomUUID() }, both), false);
    for (const profile of [person('gestor'), person('suporte'), external]) {
      assert.equal(await validate(profile, [salto]), false);
      assert.equal(await validate(profile, both), true);
    }
  });

  await provision(staff, [salto]);
  const partial = await start(staff, [salto]);
  const ownPiece = await createPiece(salto);
  const ownOrder = await request(salto, false);
  await move(salto);
  const denied = action => assert.rejects(action, error => error.code === '42501', String(action));
  const visible = async (field, table, expected) =>
    assert.deepEqual(await column('select distinct ' + field + ' from public.' + table), [expected], table);
  async function verifyUnit(unit, piece, order) {
    for (const table of ['units', 'pieces', 'material_stock', 'material_stock_events', 'material_orders']) {
      await visible(table === 'units' ? 'id' : 'unit_id', table, unit);
    }
    await visible('piece_id', 'piece_events', piece);
    await visible('order_id', 'material_order_events', order);
    await visible('order_id', 'material_order_items', order);
    await visible('id', 'materials', material);
  }

  await t.test('RLS restringe a unidade, saldos, eventos, itens de pedido e peças', async () => {
    await verifyUnit(salto, ownPiece, ownOrder);
    assert.equal(await scalar('public.cpe_can_manage_catalog()'), false);
    assert.equal(await scalar('exists(select from units where id=$1)', [sorocaba]), false);
    assert.equal(await scalar('exists(select from pieces where id=$1)', [historic]), false);
    await denied(() => validate(staff, both));
  });

  await t.test('bloqueia alterações por UUID da outra unidade e no catálogo comum', async () => {
    for (const action of [
      () => createPiece(sorocaba), () => send(otherPiece), () => priority(otherPiece), () => priority(historic),
      () => move(sorocaba), () => request(sorocaba), () => request(sorocaba, false),
      () => purchase(otherOrder), () => save('Cadastro geral indevido'),
    ]) await denied(action);
    await priority(ownPiece);
    await send(ownPiece);
    assert.equal(await scalar("exists(select from pieces where id=$1 and priority and status='no_laboratorio')", [ownPiece]), true);
    await owner();
    await db.query("update public.material_orders set state='aprovado' where id=$1", [ownOrder]);
    await enter(partial);
    await purchase(ownOrder);
    assert.equal(await scalar("exists(select from material_orders where id=$1 and state='comprado')", [ownOrder]), true);
  });

  await t.test('preserva equipe completa e limita o laboratório às próprias peças', async () => {
    await enter(oldSession);
    assert.equal(await scalar('public.cpe_can_manage_catalog()'), true);
    assert.equal(await scalar('(select count(*)::int from public.units)'), 2);
    assert.equal(await scalar('(select count(*)::int from public.pieces)'), 3);
    assert.equal(await scalar('exists(select from pieces where id=$1)', [historic]), true);
    assert.equal(await scalar("exists(select from material_orders where id=$1 and state='aprovado')", [otherOrder]), true);
    assert.equal(await scalar("exists(select from pieces where id=$1 and not priority and status='aguardando_envio')", [otherPiece]), true);
    await scalar("public.save_material($1,$2,'Material de teste','','caixa',true)", [material, category]);
    await provision(external, both);
    await start(external, both);
    await visible('id', 'pieces', ownPiece);
    await visible('piece_id', 'piece_events', ownPiece);
    assert.deepEqual(await column('select id from units'), []);
    assert.deepEqual(await column('select id from material_orders'), []);
    await denied(() => priority(ownPiece));
    await scalar("public.transition_piece($1,'receber_laboratorio')", [ownPiece]);
  });

  const legacy = person();
  await t.test('o modo de transição preserva somente o login local de uma conta anterior', async () => {
    await owner();
    const local = { user: legacy, session: randomUUID() };
    await db.query("insert into auth.users (id) values ($1)", [legacy.subject]);
    await db.query(`insert into profiles (id,tenant_id,username,full_name,role)
      values ($1,$2,'legado','Equipe de teste','equipe')`, [legacy.subject, tenant]);
    await db.query('insert into auth.sessions(id,user_id) values ($1,$2)', [local.session, legacy.subject]);
    await db.exec('update private.cpe_hub_cutover set required=false');
    await enter(local);
    assert.equal(await scalar('(select count(*)::int from public.units)'), 2);
    await owner();
    const orphan = { user: staff, session: randomUUID() };
    await db.query('insert into auth.sessions(id,user_id) values ($1,$2)', [orphan.session, staff.subject]);
    await enter(orphan);
    assert.deepEqual(await column('select id from units'), []);
    await owner();
    await db.exec('update private.cpe_hub_cutover set required=true');
    await enter(local);
    assert.deepEqual(await column('select id from units'), []);
  });

  if (directory) await t.test('o diretório legado omite os perfis gerenciados pelo Hub', async () => {
    await owner();
    await db.exec(`insert into hub_legacy_directory.credentials (app,token_hash)
      values ('sterya',encode(sha256(convert_to(repeat('x',43),'UTF8')), 'hex')); set role anon;`);
    const list = await column("select subject from public.hub_search_legacy_profiles('sterya','salto','Equipe',repeat('x',43))");
    assert.deepEqual(list, [legacy.subject]);
    await assert.rejects(column("select subject from public.hub_search_legacy_profiles('sterya','salto','Equipe',repeat('y',43))"),
      error => error.code === 'PT403');
  });

  await t.test('métricas filtram autoria e unidade sem retornar dados operacionais', async () => {
    await owner();
    if (!directory) await db.exec(`insert into hub_legacy_directory.credentials (app,token_hash)
      values ('sterya',encode(sha256(convert_to(repeat('x',43),'UTF8')), 'hex'));`);
    await migrate('20261223142132_hub_team_metrics.sql');
    const migration = '20261228133700_sterya_team_activity_details.sql';
    await migrate(migration);
    await migrate(migration);
    await db.exec("set role anon");
    const report = (units, subjects, token = 'x'.repeat(43)) =>
      scalar("public.hub_team_metrics('sterya',$1,$2,$3,current_date-1,current_date+1)", [token,units,subjects]);
    await assert.rejects(report([salto],[staff.subject],'y'.repeat(43)), { code:'PT403' });
    assert.deepEqual(await report([sorocaba],[staff.subject]), []);
    assert.deepEqual(await report([salto],[full.subject]), []);
    const rows = await report(['salto'],[staff.subject]);
    assert.deepEqual(rows.map(row => row.action).sort(), [
      'Peça cadastrada','Peça enviada','Prioridade registrada','Pedido criado','Compra registrada','Entrada no estoque',
    ].sort());
    assert.deepEqual(await report([salto],[staff.subject]), rows);
    for (const row of rows) {
      const expected = ['action','area','count','day','lastAt','subject','unit'];
      if (row.action === 'Pedido criado') {
        expected.push('outcome');
        assert.equal(row.outcome, 'normal');
      }
      assert.deepEqual(Object.keys(row).sort(), expected.sort());
      assert.equal(row.unit, salto);
      assert.equal(row.subject, staff.subject);
      assert.equal(row.count, 1);
    }
  });

  await t.test('a entrada no laboratório é separada da atividade interna e do cadastro da peça', async () => {
    const laboratoryRows = await scalar(
      "public.hub_team_metrics('sterya',repeat('x',43),$1,$2,current_date-1,current_date+1)", [[salto],[external.subject]]);
    assert.equal(laboratoryRows.length, 1);
    assert.equal(laboratoryRows[0].action, 'Peça recebida no laboratório');
    assert.equal(laboratoryRows[0].area, 'Laboratório');
    await assert.rejects(scalar("public.hub_team_metrics('sterya',repeat('x',43),$1,$2,current_date-1,current_date+31)",
      [[salto],[external.subject]]), { code: '22023' });
    await assert.rejects(db.exec('select * from private.cpe_catalog_activity'), { code:'42501' });
  });

  await t.test('produção, entrega e revisão mantêm autoria e resultado do evento à época', async () => {
    await start(external, both);
    await scalar("public.transition_piece($1,'iniciar_producao')", [ownPiece]);
    await scalar("public.transition_piece($1,'despachar')", [ownPiece]);
    await enter(partial);
    await scalar("public.transition_piece($1,'receber_clinica',null,'Referência protegida')", [ownPiece]);
    await scalar("public.transition_piece($1,'entregar_paciente')", [ownPiece]);
    await scalar("public.transition_piece($1,'solicitar_revisao','Motivo protegido')", [ownPiece]);
    await owner();
    await db.exec('set role anon');
    const rows = await scalar(
      "public.hub_team_metrics('sterya',repeat('x',43),$1,$2,current_date-1,current_date+1)",
      [[salto],[external.subject,staff.subject]]);
    const outcomes = (area,subject) => rows.filter(r => r.area === area && r.subject === subject && r.outcome)
      .map(r => r.outcome).sort();
    assert.deepEqual(outcomes('Laboratório', external.subject), ['despachada','em_producao']);
    assert.deepEqual(outcomes('Entregas', staff.subject), ['entregue','recebida']);
    assert.deepEqual(outcomes('Peças', staff.subject), ['em_revisao']);
    assert.deepEqual(outcomes('Laboratório', staff.subject), []);
    assert.doesNotMatch(JSON.stringify(rows), /protegida|protegido|Exemplo/);
  });

  await t.test('revogar encerra a leitura e a gravação. Nova sessão respeita a troca de unidade', async () => {
    await owner();
    const read = units => scalar('public.cpe_hub_read_session($1,$2,$3,$4,$5,$6,$7)', [...grant(staff, units), partial.token]);
    assert.equal(await read([salto]), 'x'.repeat(50));
    assert.equal(await read([sorocaba]), null);
    await scalar('public.cpe_hub_close_session($1)', [partial.token]);
    assert.equal(await read([salto]), null);
    await enter(partial);
    assert.deepEqual(await column('select id from units'), []);
    assert.deepEqual(await column('select id from pieces'), []);
    await denied(() => createPiece(salto));
    await denied(() => move(salto));
    await provision(staff, [sorocaba]);
    await start(staff, [sorocaba]);
    await verifyUnit(sorocaba, otherPiece, otherOrder);
    await denied(() => priority(ownPiece));
    await priority(otherPiece);
  });

  await t.test('trocar a lotação invalida as sessões anteriores sem derrubar sessões de escopo idêntico', async () => {
    const first = await start(staff, [sorocaba]);
    const second = await start(staff, [sorocaba]);
    await enter(first);
    await visible('id', 'units', sorocaba);
    await provision(staff, [salto]);
    const changed = await start(staff, [salto]);
    for (const old of [first, second]) {
      await enter(old);
      assert.deepEqual(await column('select id from units'), []);
      await denied(() => priority(otherPiece));
    }
    await enter(changed);
    await verifyUnit(salto, ownPiece, ownOrder);
  });

  const buyer = person();
  await provision(buyer, [salto]);
  const buyerSession = await start(buyer, [salto]);
  const canCreate = () => scalar('public.cpe_can_create_material()');
  const fill = (id, measure) => scalar('public.cpe_set_initial_material_measure($1,$2)', [id, measure]);
  const grantCreation = () => db.query(
    'insert into private.material_creators(profile_id,tenant_id,unit_id) values ($1,$2,$3)',
    [buyer.subject, tenant, salto]);
  const missing = randomUUID();
  await owner();
  await db.query(`insert into materials(id,tenant_id,category_id,name,variant,review_note)
    values ($1,$2,$3,'Gaze','Estéril','Conferir tamanho')`, [missing, tenant, category]);
  await grantCreation();

  await t.test('o cadastro é individual e só permite completar a primeira medida, sem editar outros campos', async () => {
    await enter(oldSession);
    assert.equal(await canCreate(), true);
    await start(staff, [salto]);
    assert.equal(await canCreate(), false);
    assert.deepEqual(await column('select profile_id from private.material_creators'), []);
    await denied(grantCreation);
    await denied(() => save('Produto sem permissão'));
    await denied(() => fill(missing, 'pacote'));

    await enter(buyerSession);
    assert.equal(await canCreate(), true);
    assert.equal(await scalar('public.cpe_can_manage_catalog()'), false);
    const details = () => scalar('(select to_jsonb(m) from materials m where id=$1)', [missing]);
    const before = await details();
    assert.equal(before.purchase_unit, null);
    await denied(() => scalar("public.save_material($1,$2,'Renomeado','','caixa',true)", [missing, category]));
    await assert.rejects(() => fill(missing, '  '), { code: 'P0001' });
    assert.equal(await fill(missing, ' pacote '), missing);
    await assert.rejects(() => fill(missing, 'outra'), { code: 'P0001' });
    assert.deepEqual(await details(), { ...before, purchase_unit: 'pacote' });
  });

  await t.test('produto novo aceita pedidos e estoque apenas em Salto, sem edição nem aprovação', async () => {
    await enter(buyerSession);
    await assert.rejects(() => scalar("public.save_material(null,$1,'Sem medida','',null,false)", [category]), { code: 'P0001' });
    const product = await save('Algodão dental');
    await assert.rejects(() => save('algodao  dental'), { code: '23505' });
    await denied(() => scalar("public.save_material($1,$2,'Outro nome','','caixa',false)", [product, category]));
    await assert.rejects(() => fill(product, 'rolo'), { code: 'P0001' });
    const orderFor = unit => scalar('public.request_material_order(gen_random_uuid(),$1,null,$2::jsonb,2::smallint)',
      [unit, JSON.stringify([{ material_id: product, quantity: 1 }, { material_id: missing, quantity: 2 }])]);
    const stock = (unit, kind) => scalar("public.move_material_stock($1,$2,gen_random_uuid(),$3,1,'Teste')", [unit, product, kind]);
    const order = await orderFor(salto);
    await denied(() => scalar("public.advance_material_order($1,gen_random_uuid(),'aprovar',null,null,null)", [order]));
    assert.equal(await scalar('(select state from material_orders where id=$1)', [order]), 'solicitado');
    assert.equal(await scalar('(select count(*)::int from material_order_items where order_id=$1)', [order]), 2);
    await stock(salto, 'inicial');
    await stock(salto, 'entrada');
    assert.equal(await scalar('(select quantity::int from material_stock where material_id=$1)', [product]), 2);
    await stock(salto, 'baixa');
    assert.equal(await scalar('(select quantity::int from material_stock where material_id=$1)', [product]), 1);

    const manager = person('gestor');
    await provision(manager, both);
    await start(manager, both);
    await scalar("public.advance_material_order($1,gen_random_uuid(),'aprovar',null,null,null)", [order]);
    await enter(buyerSession);
    await purchase(order);
    const receive = (id, quantity) => scalar(
      "public.advance_material_order($1,gen_random_uuid(),'receber',null,null,$2::jsonb)",
      [order, JSON.stringify([{ material_id: id, quantity }])]);
    await receive(product, 1);
    assert.equal(await scalar('(select state from material_orders where id=$1)', [order]), 'comprado');
    await receive(missing, 2);
    assert.equal(await scalar('(select state from material_orders where id=$1)', [order]), 'recebido');
    assert.equal(await scalar('(select quantity::int from material_stock where material_id=$1)', [product]), 2);
    assert.equal(await scalar('(select quantity::int from material_stock where material_id=$1)', [missing]), 2);
    assert.equal(await scalar('(select count(*)::int from material_stock_events where actor_id=$1)', [buyer.subject]), 5);
    await denied(() => stock(sorocaba, 'entrada'));
    await denied(() => orderFor(sorocaba));
    await visible('id', 'units', salto);
    await visible('unit_id', 'material_stock', salto);
    await visible('unit_id', 'material_orders', salto);
  });

  await t.test('catálogo, aprovação e entregas parciais respeitam autora e não duplicam o estoque', async () => {
    const report = (unit, subject) =>
      scalar("public.hub_team_metrics('sterya',repeat('x',43),$1,$2,current_date-1,current_date+1)", [[unit],[subject]]);
    await assert.rejects(db.exec('select * from private.cpe_catalog_activity'), { code:'42501' });
    await owner();
    const managerId = await scalar("(select id from profiles where role='gestor' limit 1)");
    await db.exec('set role anon');
    assert.deepEqual(await report(sorocaba, buyer.subject), []);
    const activities = await report(salto, buyer.subject);
    assert.equal(activities.reduce((n,r) => n + r.count, 0),9);
    const labels = area => activities.filter(row => row.area===area).map(r => r.action).sort();
    assert.deepEqual(labels('Catálogo'), ['Produto cadastrado','Unidade de medida preenchida'].sort());
    assert.deepEqual(labels('Estoque'), ['Estoque inicial registrado','Entrada no estoque','Baixa de estoque'].sort());
    assert.equal(activities.find(r=>r.action==='Pedido criado').outcome, 'alta');
    assert.deepEqual(activities.filter(r=>r.action==='Recebimento de pedido').map(r=>r.outcome).sort(), ['completo','parcial']);
    assert.equal(activities.filter(r=>r.area==='Compras').length,3);
    assert.doesNotMatch(JSON.stringify(activities),/Gaze|Algodão|QA|caixa|pacote|Teste/);
    const managerData = await report(salto, managerId);
    assert.equal(managerData.length,1);
    assert.equal(managerData[0].action,'Pedido aprovado');
    assert.equal(managerData[0].area,'Pedidos');
  });

  await t.test('catálogo compartilhado preserva alterações reais sem escolher unidade por suposição', async () => {
    await enter(oldSession);
    const shared = await save('Item de teste comum');
    await scalar("public.save_material($1,$2,'Item de teste comum','','caixa',false)", [shared, category]);
    await scalar("public.save_material($1,$2,'Item atualizado','','caixa',false)", [shared, category]);
    await owner();
    const events = await db.query('select unit_id, kind from private.cpe_catalog_activity where actor_id=$1 order by kind',
      [full.subject]);
    assert.deepEqual(events.rows,[{unit_id:null,kind:'create'},{unit_id:null,kind:'edit'}]);
    await db.exec('set role anon');
    const rows=await scalar("public.hub_team_metrics('sterya',repeat('x',43),$1,$2,current_date-1,current_date+1)",
      [[salto,sorocaba],[full.subject]]);
    assert.ok(!rows.some(row=>row.area==='Catálogo'));
  });

  await t.test('o cadastro não acompanha troca de unidade e a revogação vale na sessão aberta', async () => {
    const cannotCreate = async () => {
      assert.equal(await canCreate(), false);
      await denied(() => save('Cadastro fora do vínculo'));
      await denied(() => fill(missing, 'outra'));
    };
    await provision(buyer, [sorocaba]);
    await start(buyer, [sorocaba]);
    await cannotCreate();
    await enter(buyerSession);
    await cannotCreate();
    await provision(buyer, [salto]);
    const current = await start(buyer, [salto]);
    assert.equal(await canCreate(), true);
    await owner();
    await db.query('delete from private.material_creators where profile_id=$1 and unit_id=$2', [buyer.subject, salto]);
    await enter(current);
    await cannotCreate();
    await visible('id', 'units', salto);
  });
});
