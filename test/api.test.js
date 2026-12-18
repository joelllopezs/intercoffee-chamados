// Testa permissões e fluxos. Use SOMENTE um banco vazio (ex.: um branch de teste no Neon):
//   TESTE_DATABASE_URL_DONO="postgres://..." npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');
const { Client } = require('pg');
const crypto = require('crypto');

const dono = process.env.TESTE_DATABASE_URL_DONO;
let servidor, base, urlApp;

function cliente() {
  let cookie = '';
  const chamar = async (rota, corpo, filtros = {}, tipo = 'application/json') => {
    const resp = await fetch(`${base}/api?${new URLSearchParams({ r: rota, ...filtros })}`, {
      method: corpo ? 'POST' : 'GET',
      headers: { cookie, ...(corpo && { 'Content-Type': tipo }) },
      body: corpo && JSON.stringify(corpo),
    });
    const novo = resp.headers.get('set-cookie');
    if (novo) cookie = novo.split(';')[0];
    return { status: resp.status, ...(await resp.json()) };
  };
  chamar.bruto = (rota, filtros) => fetch(`${base}/api?${new URLSearchParams({ r: rota, ...filtros })}`, { headers: { cookie } });
  chamar.hashSessao = () => crypto.createHash('sha256').update(cookie.split('=')[1]).digest('hex');
  return chamar;
}
const pessoa = (nome, ramal, extra) => ({
  nome, sobrenome: 'Teste', ramal, usuario: `${nome.toLowerCase()}.${ramal}`,
  email: `${nome.toLowerCase()}@empresa.test`, setor: 'Financeiro', filial: 'Marília',
  senha: 'senha-forte-1', confirmacao: 'senha-forte-1', ...extra,
});
const admin = cliente(), ana = cliente(), bia = cliente();
let idAna, idBia, chamadoAna, resendFora = false;
const enviados = [];
const graf = { token: 0, envios: [] };

before(async () => {
  assert.ok(dono, 'Defina TESTE_DATABASE_URL_DONO');
  const db = new Client({ connectionString: dono });
  await db.connect();
  const [{ t }] = (await db.query("select to_regclass('public.usuarios') as t")).rows;
  await db.end();
  assert.equal(t, null, 'O banco de teste precisa estar vazio.');
  const saida = execFileSync('node', [path.join(__dirname, '../scripts/instalar.js'), '--nova-senha-app'], {
    env: { ...process.env, DATABASE_URL_DONO: dono, ADMIN_NOME: 'Ti', ADMIN_SOBRENOME: 'Chefe',
      ADMIN_RAMAL: '100', ADMIN_USUARIO: 'suporte', ADMIN_EMAIL: 'ti@empresa.test', ADMIN_FILIAL: 'Marília', ADMIN_SENHA: 'senha-admin-1' },
  }).toString();
  urlApp = /DATABASE_URL=(\S+)/.exec(saida)[1];
  process.env.DATABASE_URL = urlApp;
  process.env.COOKIE_INSEGURO = '1';
  delete process.env.CODIGO_EMPRESA;
  // Resend simulado: nenhum e-mail sai de verdade
  process.env.RESEND_API_KEY = 'teste';
  process.env.EMAIL_REMETENTE = 'desk@empresa.test';
  const original = global.fetch;
  global.fetch = (url, opcoes) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com')) {
      graf.token++;
      return Promise.resolve(Response.json({ access_token: 'tok', expires_in: 3600 }));
    }
    if (u.startsWith('https://graph.microsoft.com')) {
      graf.envios.push({ url: u, auth: opcoes.headers.Authorization, ...JSON.parse(opcoes.body) });
      return Promise.resolve(new Response(null, { status: 202 }));
    }
    if (!u.startsWith('https://api.resend.com')) return original(url, opcoes);
    if (resendFora) return Promise.resolve(new Response('indisponivel', { status: 500 }));
    enviados.push(JSON.parse(opcoes.body));
    return Promise.resolve(new Response('{}'));
  };
  const api = require('../api');
  servidor = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (p) => (corpo += p));
    req.on('end', () => { req.body = corpo ? JSON.parse(corpo) : {}; api(req, res); });
  });
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://localhost:${servidor.address().port}`;
});
after(async () => { servidor?.close(); await require('../lib/db').encerrar(); });

test('cadastro público nunca cria admin; usuário e ramal são únicos', async () => {
  const r = await ana('cadastrar', pessoa('Ana', '201', { perfil: 'ADMIN' }));
  assert.equal(r.status, 200);
  assert.equal(r.usuario.perfil, 'COLABORADOR');
  idAna = r.usuario.id;
  idBia = (await bia('cadastrar', pessoa('Bia', '202', { filial: 'São Paulo' }))).usuario.id;
  assert.match((await cliente()('cadastrar', pessoa('Outra', '201'))).erro, /ramal/);
  assert.match((await cliente()('cadastrar', pessoa('Outra', '209', { usuario: 'ANA.201' }))).erro, /usuário/);
  assert.equal((await cliente()('cadastrar', pessoa('Outra', '209', { usuario: 'com espaço' }))).status, 400);
  assert.equal((await cliente()('cadastrar', pessoa('Curta', '203', { senha: '123', confirmacao: '123' }))).status, 400);
  assert.equal((await cliente()('cadastrar', pessoa('Dif', '203', { confirmacao: 'outra-senha' }))).status, 400);
});

test('login por nome de usuário e bloqueio após 5 erros', async () => {
  assert.equal((await admin('login', { usuario: 'suporte', senha: 'senha-admin-1' })).usuario.perfil, 'ADMIN');
  await cliente()('cadastrar', pessoa('Bloq', '204'));
  const x = cliente();
  for (let i = 0; i < 5; i++) assert.equal((await x('login', { usuario: 'bloq.204', senha: 'errada-000' })).status, 401);
  assert.equal((await x('login', { usuario: 'bloq.204', senha: 'senha-forte-1' })).status, 429);
  assert.equal((await x('login', { usuario: 'ninguem', senha: 'qualquer-1' })).status, 401);
});

test('colaborador só enxerga os próprios chamados', async () => {
  const novo = { titulo: 'Impressora parada', descricao: 'Não imprime', categoria: 'Impressora' };
  chamadoAna = (await ana('abrir', novo)).id;
  await bia('abrir', { ...novo, titulo: 'Sem internet' });
  assert.equal((await ana('chamados')).chamados.length, 1);
  assert.equal((await ana('chamados', null, { autor: idBia })).chamados.length, 0);
  assert.equal((await bia('chamado', null, { id: chamadoAna })).status, 404);
  assert.equal((await admin('chamados')).chamados.length, 2);
  assert.equal((await admin('chamados', null, { filial: 'São Paulo' })).chamados.length, 1);
  assert.equal((await admin('chamados', null, { autor: idAna, status: 'ABERTO', setor: 'Financeiro', categoria: 'Impressora' })).chamados.length, 1);
});

test('rotas do TI negadas ao colaborador e sem login', async () => {
  for (const [rota, corpo] of [['usuarios'], ['auditoria'], ['atualizar', { id: chamadoAna }],
    ['usuario-criar', {}], ['usuario-editar', { id: idAna }], ['usuario-senha', { id: idBia }], ['usuario-excluir', { id: idBia }]]) {
    assert.equal((await ana(rota, corpo)).status, 403, rota);
    assert.equal((await cliente()(rota, corpo)).status, 401, rota);
  }
  assert.equal((await ana('abrir', { titulo: 'x' }, {}, 'text/plain')).status, 415);
});

test('PostgreSQL barra o acesso mesmo sem passar pela API', async () => {
  const db = new Client({ connectionString: urlApp });
  await db.connect();
  const contar = async (t) => (await db.query(`select count(*)::int n from ${t}`)).rows[0].n;
  assert.equal(await contar('chamados'), 0);
  assert.equal(await contar('usuarios'), 0);
  await db.query("select set_config('app.sessao', $1, false)", [ana.hashSessao()]);
  assert.equal(await contar('chamados'), 1);
  assert.equal(await contar('usuarios'), 1);
  assert.equal(await contar('auditoria_admin'), 0);
  for (const sql of ["update usuarios set perfil = 'ADMIN'", "update usuarios set filial = 'São Paulo'",
    'delete from chamados', "insert into usuarios (nome) values ('x')", 'select * from priv.credenciais',
    'select priv.exigir_admin()', 'alter table chamados disable row level security']) {
    await assert.rejects(db.query(sql), /permission denied|must be owner/, sql);
  }
  await assert.rejects(db.query(`select admin_excluir_usuario('${idBia}')`), { code: 'LX403' });
  await assert.rejects(db.query("select chamado_atualizar(1,'RESOLVIDO','Outros','x')"), { code: 'LX403' });
  await db.end();
});

test('atendimento do TI aparece no histórico e notifica o autor', async () => {
  const r = await admin('atualizar', { id: chamadoAna, status: 'EM_ANDAMENTO', categoria: 'Impressora', texto: 'Vou aí.' });
  assert.equal(r.status, 200);
  const d = await ana('chamado', null, { id: chamadoAna });
  assert.equal(d.chamado.status, 'EM_ANDAMENTO');
  assert.equal(d.atualizacoes.length, 2);
  assert.equal((await ana('notificacoes')).notificacoes.filter((n) => !n.lida).length, 1);
  await ana('notificacoes-lidas', {});
  assert.equal((await ana('notificacoes')).notificacoes.filter((n) => !n.lida).length, 0);
});

test('e-mail é obrigatório; atualizações saem por e-mail, com nova tentativa se falhar', async () => {
  assert.equal((await cliente()('cadastrar', pessoa('Sem', '250', { email: '' }))).status, 400);
  // abertura avisou o TI; atendimento avisou a autora
  assert.equal(enviados.filter((e) => e.to[0] === 'ti@empresa.test').length, 2);
  const paraAna = enviados.filter((e) => e.to[0] === 'ana@empresa.test');
  assert.equal(paraAna.length, 1);
  assert.match(paraAna[0].text, /Status: Aberto → Em andamento\nVou aí\./);

  resendFora = true;
  const falhou = await admin('atualizar', { id: chamadoAna, status: 'AGUARDANDO', categoria: 'Impressora', texto: 'Falta peça.' });
  assert.equal(falhou.status, 200); // o chamado é salvo mesmo sem e-mail
  resendFora = false;
  const db = new Client({ connectionString: dono });
  await db.connect();
  await db.query('update notificacoes set email_reservado_ate = null where email_pendente');
  await ana('abrir', { titulo: 'Outro pedido', descricao: 'Teste', categoria: 'Outros' });
  assert.ok(enviados.some((e) => e.to[0] === 'ana@empresa.test' && e.text.includes('Falta peça.')));
  assert.equal((await db.query('select count(*)::int n from notificacoes where email_pendente')).rows[0].n, 0);

  // conta antiga, sem e-mail: precisa informar antes de usar
  await db.query("update usuarios set email = null where id = $1", [idBia]);
  await db.end();
  assert.equal((await bia('chamados')).status, 403);
  assert.equal((await bia('meu-email', { email: 'Bia@empresa.test' })).status, 200);
  assert.equal((await bia('chamados')).status, 200);
  assert.equal((await bia('meu-email', { email: 'x@y.com' })).status, 403);
});

test('admin cadastra usuário com senha temporária de troca obrigatória', async () => {
  const { senhaTemporaria } = await admin('usuario-criar', pessoa('Caio', '205', { perfil: 'COLABORADOR' }));
  const caio = cliente();
  assert.equal((await caio('login', { usuario: 'caio.205', senha: senhaTemporaria })).usuario.trocar_senha, true);
  assert.equal((await caio('chamados')).status, 403);
  assert.equal((await caio('trocar-senha', { atual: senhaTemporaria, nova: 'nova-senha-1', confirmacao: 'nova-senha-1' })).status, 200);
  assert.equal((await caio('chamados')).status, 200);
});

test('redefinir senha derruba as sessões antigas', async () => {
  const { senhaTemporaria } = await admin('usuario-senha', { id: idBia });
  assert.equal((await bia('chamados')).status, 401);
  assert.equal((await bia('login', { usuario: 'bia.202', senha: 'senha-forte-1' })).status, 401);
  assert.equal((await bia('login', { usuario: 'bia.202', senha: senhaTemporaria })).status, 200);
});

test('desativar bloqueia na hora e preserva o histórico', async () => {
  const dados = { ...pessoa('Ana', '201'), id: idAna, perfil: 'COLABORADOR', ativo: false };
  assert.equal((await admin('usuario-editar', dados)).status, 200);
  assert.equal((await ana('chamados')).status, 401);
  assert.equal((await ana('login', { usuario: 'ana.201', senha: 'senha-forte-1' })).status, 401);
  assert.equal((await admin('chamados', null, { autor: idAna })).chamados.length, 2);
});

test('excluir: apaga quem não tem histórico, arquiva quem tem, libera o ramal', async () => {
  const novo = (await cliente()('cadastrar', pessoa('Semhistorico', '206'))).usuario.id;
  assert.equal((await admin('usuario-excluir', { id: novo })).resultado, 'APAGADO');
  assert.equal((await admin('usuario-excluir', { id: idAna })).resultado, 'ARQUIVADO');
  assert.equal((await admin('chamados', null, { autor: idAna })).chamados[0].autor, 'Ana Teste');
  assert.equal((await cliente()('cadastrar', pessoa('Novo', '201'))).status, 200);
  assert.ok(!(await admin('usuarios')).usuarios.some((u) => u.id === idAna));
});

test('admin não remove o próprio acesso; promoção e auditoria funcionam', async () => {
  const eu = (await admin('eu')).usuario;
  assert.equal((await admin('usuario-excluir', { id: eu.id })).status, 400);
  assert.equal((await admin('usuario-editar', { ...pessoa('Ti', '100'), id: eu.id, perfil: 'COLABORADOR', ativo: true })).status, 400);
  await admin('usuario-editar', { ...pessoa('Bia', '202'), id: idBia, perfil: 'ADMIN', ativo: true });
  const { registros } = await admin('auditoria');
  assert.ok(['CRIAR', 'EDITAR', 'REDEFINIR_SENHA', 'EXCLUIR'].every((a) => registros.some((r) => r.acao === a)));
  assert.ok(!JSON.stringify(registros).includes('$2b$'));
});

test('e-mail central do TI recebe tudo; cada colaborador recebe o seu', async () => {
  process.env.EMAIL_TI = 'equipe@empresa.test, ti2@empresa.test';
  const antes = enviados.length;
  const dora = cliente();
  await dora('cadastrar', pessoa('Dora', '260'));
  const { id } = await dora('abrir', { titulo: 'Monitor piscando', descricao: 'Teste de equipe', categoria: 'Computador / Hardware' });
  await admin('atualizar', { id, status: 'RESOLVIDO', categoria: 'Computador / Hardware', texto: 'Trocado.' });
  const novos = enviados.slice(antes);
  const equipe = novos.filter((e) => e.to.includes('equipe@empresa.test') && e.subject.includes('Monitor piscando'));
  assert.equal(equipe.length, 2);
  assert.deepEqual(equipe[0].to, ['equipe@empresa.test', 'ti2@empresa.test']);
  assert.match(equipe[0].subject, /Novo chamado .* Dora Teste/);
  assert.match(equipe[0].text, /Teste de equipe/);
  assert.match(equipe[1].text, /Status: Aberto → Resolvido\nTrocado\./);
  assert.ok(novos.some((e) => e.to[0] === 'dora@empresa.test' && e.text.includes('Trocado.')));
  assert.ok(novos.every((e) => !['ti@empresa.test', 'bia@empresa.test'].includes(e.to[0])), 'admins sem cópia individual');
  delete process.env.EMAIL_TI;
});

test('envio pelo Microsoft 365 (Graph): cada colaborador no seu e-mail, um remetente só', async () => {
  const resend = { RESEND_API_KEY: process.env.RESEND_API_KEY, EMAIL_REMETENTE: process.env.EMAIL_REMETENTE };
  delete process.env.RESEND_API_KEY; delete process.env.EMAIL_REMETENTE;
  Object.assign(process.env, { MS_TENANT_ID: 'tenant-x', MS_CLIENT_ID: 'app-x', MS_CLIENT_SECRET: 'segredo-x',
    MS_REMETENTE: 'chamados@empresa.test', EMAIL_TI: 'ti-equipe@empresa.test' });
  const antes = enviados.length;
  const eva = cliente();
  await eva('cadastrar', pessoa('Eva', '270'));
  const { id } = await eva('abrir', { titulo: 'Sem acesso ao sistema', descricao: 'Senha recusada', categoria: 'Acessos e senhas' });
  await admin('atualizar', { id, status: 'EM_ANDAMENTO', categoria: 'Acessos e senhas', texto: 'Estou verificando.' });
  assert.equal(enviados.length, antes, 'nada sai pelo Resend');
  assert.equal(graf.token, 1, 'o token é reaproveitado');
  assert.ok(graf.envios.every((e) => e.url === 'https://graph.microsoft.com/v1.0/users/chamados@empresa.test/sendMail'
    && e.auth === 'Bearer tok' && e.saveToSentItems === false));
  const para = (a) => graf.envios.filter((e) => e.message.toRecipients[0].emailAddress.address === a);
  assert.match(para('eva@empresa.test').at(-1).message.body.content, /Estou verificando\./);
  assert.equal(para('ti-equipe@empresa.test').filter((e) => e.message.subject.includes('Sem acesso ao sistema')).length, 2);
  for (const k of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_REMETENTE', 'EMAIL_TI']) delete process.env[k];
  Object.assign(process.env, resend);
});

test('anexos: só o dono e o TI veem; tipo vem do conteúdo; limites', async () => {
  process.env.ANEXOS_PASTA = require('os').tmpdir() + '/lopex-anexos-' + Date.now();
  const gil = cliente(), hugo = cliente();
  await gil('cadastrar', pessoa('Gil', '280'));
  await hugo('cadastrar', pessoa('Hugo', '281'));
  const { id } = await gil('abrir', { titulo: 'Erro na tela', descricao: 'Segue print', categoria: 'Sistemas / Software' });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
  const enviar = (c, dados, nome = 'tela.png') => c('anexo-enviar', { chamado: id, nome, dados: dados.toString('base64') });

  const ok = await enviar(gil, png, '../../etc/passwd<x>.png');
  assert.equal(ok.status, 200);
  assert.equal((await enviar(hugo, png)).status, 404, 'outro colaborador não anexa no chamado alheio');
  assert.equal((await enviar(gil, Buffer.from('MZ executavel'), 'a.png')).status, 400);
  assert.equal((await enviar(gil, Buffer.alloc(3 * 1024 * 1024 + 1, 0x25), 'grande.pdf')).status, 413);

  const { anexos } = await gil('chamado', null, { id });
  assert.equal(anexos.length, 1);
  assert.ok(!/[\/<>]/.test(anexos[0].nome), 'nome higienizado');

  for (const [quem, esperado] of [[gil, 200], [admin, 200], [hugo, 404]]) {
    const r = await quem.bruto('anexo', { id: ok.id });
    assert.equal(r.status, esperado);
    if (esperado === 200) {
      assert.equal(r.headers.get('content-type'), 'image/png');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
    }
  }
  for (let i = 0; i < 4; i++) assert.equal((await enviar(admin, png, `x${i}.png`)).status, 200);
  assert.equal((await enviar(gil, png, 'sexto.png')).status, 400);
  delete process.env.ANEXOS_PASTA;
});

test('categoria Sankhya: escolhas obrigatórias e validadas no servidor', async () => {
  const lia = cliente();
  await lia('cadastrar', pessoa('Lia', '290'));
  const base = { titulo: 'Preciso no Sankhya', descricao: 'Detalhe', categoria: 'Sankhya' };
  const abrir = (sankhya) => lia('abrir', { ...base, sankhya });
  assert.equal((await lia('abrir', base)).status, 400, 'sem escolhas');
  assert.equal((await abrir({ tipo: 'Portal', portal: 'Vendas' })).status, 400, 'falta o problema');
  assert.equal((await abrir({ tipo: 'Portal', portal: 'Vendas', problema: 'Erro ao Enviar ao WMS' })).status, 400, 'WMS só na Movimentação Interna');
  assert.equal((await abrir({ tipo: 'Permissão de tela', tela: 'Pedido de Venda', modulo: 'Inventado' })).status, 400);
  assert.equal((await abrir({ tipo: 'Permissão de tela', tela: 'Pedido de Venda', modulo: 'WMS', especiais: ['Apagar tudo'] })).status, 400);
  assert.equal((await abrir({ tipo: 'Acesso a empresa', empresas: ['123'] })).status, 400);
  assert.equal((await abrir({ tipo: 'Acesso a empresa', empresas: [] })).status, 400, 'ao menos uma empresa');

  const a = await abrir({ tipo: 'Portal', portal: 'Movimentação Interna', problema: 'Erro ao Enviar ao WMS' });
  assert.equal(a.status, 200);
  const b = await abrir({ tipo: 'Permissão de tela', tela: 'Pedido de Venda', modulo: 'Comercial', especiais: ['Impressão', 'Excluir'] });
  const c = await abrir({ tipo: 'Acesso a empresa', empresas: ['999', '106', '999'] });
  assert.ok([b, c].every((r) => r.status === 200));
  const { chamado } = await lia('chamado', null, { id: a.id });
  assert.match(chamado.descricao, /Portal de Movimentação Interna\nProblema: Erro ao Enviar ao WMS\n\nDetalhe/);
  assert.deepEqual(chamado.detalhes, { tipo: 'Portal', portal: 'Movimentação Interna', problema: 'Erro ao Enviar ao WMS' });
  assert.match((await lia('chamado', null, { id: b.id })).chamado.descricao, /Tela: Pedido de Venda\nMódulo: Comercial\nPermissões especiais: Impressão, Excluir/);
  assert.match((await lia('chamado', null, { id: c.id })).chamado.descricao, /Empresa: 999 - CONSOLIDADA 9, 10, 11 E 12 \(12 MATRIZ\)\nEmpresa: 106 - INTERCOFFEE COM E INDUSTRIA LTDA/);
  assert.equal((await lia('abrir', { ...base, categoria: 'Outros', descricao: 'x y z', sankhya: { tipo: 'Portal' } })).status, 200, 'outras categorias ignoram');
});

test('e-mail da empresa: com DOMINIO_EMAIL, cadastro público recusa e-mail pessoal', async () => {
  process.env.DOMINIO_EMAIL = 'empresa.test';
  const z = cliente();
  const p = pessoa('Zeca', '295');
  const r1 = await z('cadastrar', { ...p, email: 'zeca@gmail.com' });
  assert.equal(r1.status, 400); assert.match(r1.erro, /e-mail da empresa/i);
  assert.equal((await z('cadastrar', { ...p, email: 'zeca@empresa.test' })).status, 200);
  assert.equal((await z('opcoes')).dominiosEmail[0], 'empresa.test');
  delete process.env.DOMINIO_EMAIL;
});

test('avisos push: colaborador só recebe atualização do próprio chamado; só admin recebe chamado novo', async () => {
  const webpush = await import('web-push');
  const push = require('../lib/push');
  const chaves = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = chaves.publicKey;
  process.env.VAPID_PRIVATE_KEY = chaves.privateKey;
  process.env.VAPID_ASSUNTO = 'mailto:ti@empresa.test';
  const saidos = [];
  let falha = null;
  push.__trocarEnvio(async (insc, carga) => {
    if (falha) throw falha;
    saidos.push({ endpoint: insc.endpoint, ...JSON.parse(carga) });
  });
  const aparelho = (host, id) => ({ endpoint: `https://${host}/${id}`, chaves: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) } });

  // avisos dos testes anteriores (push ainda desligado) não contam
  const limpo = new Client({ connectionString: dono });
  await limpo.connect();
  await limpo.query('update notificacoes set push_pendente = false');
  await limpo.end();

  const pri = cliente(), outro = cliente();
  assert.equal((await pri('cadastrar', pessoa('Pri', '297'))).status, 200);
  assert.equal((await outro('cadastrar', pessoa('Outro', '298'))).status, 200);
  assert.equal((await pri('push-chave')).chave, chaves.publicKey);

  // só serviços de push reais são aceitos (o servidor nunca chama um endereço qualquer)
  assert.equal((await pri('push-inscrever', aparelho('127.0.0.1', 'x'))).status, 400);
  assert.equal((await pri('push-inscrever', aparelho('evil.example.com', 'x'))).status, 400);
  assert.equal((await pri('push-inscrever', { ...aparelho('fcm.googleapis.com', 'x'), endpoint: 'http://fcm.googleapis.com/x' })).status, 400);
  assert.equal((await cliente()('push-inscrever', aparelho('fcm.googleapis.com', 'x'))).status, 401);

  const dePri = aparelho('fcm.googleapis.com', 'pri'), doAdmin = aparelho('web.push.apple.com', 'adm'), deOutro = aparelho('fcm.googleapis.com', 'outro');
  assert.equal((await pri('push-inscrever', dePri)).status, 200);
  assert.equal((await admin('push-inscrever', doAdmin)).status, 200);
  assert.equal((await outro('push-inscrever', deOutro)).status, 200);

  // chamado novo: só o admin é avisado (quem abriu não recebe, nem outro colaborador)
  const { id } = await pri('abrir', { titulo: 'Teclado falhando', descricao: 'Teclas travam', categoria: 'Impressora' });
  assert.deepEqual(saidos.map((s) => s.endpoint), [doAdmin.endpoint]);
  assert.equal(saidos[0].titulo, `Novo chamado #${id}`);
  assert.equal(saidos[0].corpo, "Pri: Teclado falhando");
  assert.equal(saidos[0].url, `/#/chamado/${id}`);

  // atualização: só quem abriu o chamado é avisado
  saidos.length = 0;
  assert.equal((await admin('atualizar', { id, status: 'EM_ANDAMENTO', categoria: 'Impressora', texto: 'Indo aí' })).status, 200);
  assert.deepEqual(saidos.map((s) => s.endpoint), [dePri.endpoint]);
  assert.equal(saidos[0].titulo, `Chamado #${id} atualizado`);
  assert.match(saidos[0].corpo, /Aberto → Em andamento\nTeclado falhando/);

  // quem saiu da conta deixa de receber
  saidos.length = 0;
  assert.equal((await pri('push-remover', { endpoint: dePri.endpoint })).status, 200);
  await admin('atualizar', { id, status: 'AGUARDANDO', categoria: 'Impressora', texto: 'Peça' });
  assert.equal(saidos.length, 0);

  // aparelho que o serviço de push diz não existir mais é apagado
  await pri('push-inscrever', dePri);
  falha = Object.assign(new Error('gone'), { statusCode: 410 });
  await admin('atualizar', { id, status: 'RESOLVIDO', categoria: 'Impressora', texto: 'Feito' });
  falha = null;
  const db = new Client({ connectionString: dono });
  await db.connect();
  assert.equal((await db.query('select count(*)::int n from push_inscricoes where endpoint = $1', [dePri.endpoint])).rows[0].n, 0);
  // o aparelho do outro colaborador continua e nunca recebeu nada
  assert.equal((await db.query('select count(*)::int n from push_inscricoes where endpoint = $1', [deOutro.endpoint])).rows[0].n, 1);
  await db.end();
  assert.ok(!saidos.some((s) => s.endpoint === deOutro.endpoint));
});


// force deploy