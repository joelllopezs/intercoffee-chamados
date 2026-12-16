// Cria as tabelas, o usuário restrito da aplicação e o primeiro administrador.
// Uso: DATABASE_URL_DONO no .env  →  npm run instalar
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
const { perguntar, fechar } = require('./perguntar');
const senha = require('../lib/senha');
const { ajustarSsl } = require('../lib/db');
const opcoes = require('../lib/opcoes');

(async () => {
  const urlDono = process.env.DATABASE_URL_DONO;
  if (!urlDono) throw new Error('Defina DATABASE_URL_DONO no arquivo .env');
  const db = new Client({ connectionString: ajustarSsl(urlDono) });
  await db.connect();

  let senhaApp;
  const existe = (await db.query("select 1 from pg_roles where rolname = 'lopex_app'")).rowCount;
  if (!existe || process.argv.includes('--nova-senha-app')) {
    senhaApp = crypto.randomBytes(24).toString('base64url') + 'Aa1-';
    const verbo = existe ? 'alter' : 'create';
    await db.query(`${verbo} role lopex_app login password ${db.escapeLiteral(senhaApp)}`);
  }
  await db.query('begin');
  await db.query(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  await db.query('commit');
  console.log('Banco atualizado.');

  if (senhaApp) {
    const url = new URL(urlDono);
    url.username = 'lopex_app';
    url.password = senhaApp;
    console.log('\nCopie para o .env e para as variáveis da Vercel (aparece só agora):');
    console.log(`DATABASE_URL=${ajustarSsl(url.toString())}`);
  }

  const admins = await db.query("select 1 from usuarios where perfil = 'ADMIN' and ativo and excluido_em is null");
  if (!admins.rowCount) {
    console.log('\nPrimeiro administrador (TI)');
    const nome = await perguntar('Nome: ', 'ADMIN_NOME');
    const sobrenome = await perguntar('Sobrenome: ', 'ADMIN_SOBRENOME');
    const ramal = await perguntar('Ramal: ', 'ADMIN_RAMAL');
    const usuario = (await perguntar('Nome de usuário (para o login): ', 'ADMIN_USUARIO')).toLowerCase();
    const email = (await perguntar('E-mail: ', 'ADMIN_EMAIL')).toLowerCase();
    const filial = await perguntar(`Filial (${opcoes.filiais.join(' / ')}): `, 'ADMIN_FILIAL');
    const s = await perguntar('Senha (mín. 8): ', 'ADMIN_SENHA', true);
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new Error('Usuário inválido: 3 a 30 letras sem acento, números, ponto, hífen ou _. Rode novamente.');
    if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email)) throw new Error('E-mail inválido. Rode novamente.');
    if (!opcoes.filiais.includes(filial)) throw new Error('Filial inválida. Rode novamente.');
    if (!senha.validar(s)) throw new Error('Senha inválida. Rode novamente.');
    await db.query('begin');
    const { rows } = await db.query(
      `insert into usuarios (nome, sobrenome, ramal, setor, filial, usuario, email, perfil)
       values ($1,$2,$3,'TI',$4,$5,$6,'ADMIN') returning id`, [nome, sobrenome, ramal, filial, usuario, email]);
    await db.query('insert into priv.credenciais (usuario_id, senha_hash) values ($1,$2)',
      [rows[0].id, await senha.gerarHash(s)]);
    await db.query('commit');
    console.log('Administrador criado.');
  }

  await db.end();
  fechar();
})().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
