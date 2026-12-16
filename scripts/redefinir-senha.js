// Socorro: se o único admin esquecer a senha.  npm run senha -- <usuario>
const { Client } = require('pg');
const senha = require('../lib/senha');
const { ajustarSsl } = require('../lib/db');

(async () => {
  const usuario = String(process.argv[2] || '').toLowerCase();
  if (!usuario || !process.env.DATABASE_URL_DONO) throw new Error('Uso: npm run senha -- <usuario> (com DATABASE_URL_DONO no .env)');
  const db = new Client({ connectionString: ajustarSsl(process.env.DATABASE_URL_DONO) });
  await db.connect();
  const { rows } = await db.query('select id from usuarios where usuario = $1 and excluido_em is null', [usuario]);
  if (!rows.length) throw new Error('Usuário não encontrado.');
  const temp = senha.temporaria();
  await db.query('begin');
  await db.query('update priv.credenciais set senha_hash=$2, tentativas=0, bloqueado_ate=null where usuario_id=$1',
    [rows[0].id, await senha.gerarHash(temp)]);
  await db.query('update usuarios set trocar_senha = true where id = $1', [rows[0].id]);
  await db.query('delete from priv.sessoes where usuario_id = $1', [rows[0].id]);
  await db.query('commit');
  console.log(`Senha temporária de ${usuario}: ${temp}`);
  await db.end();
})().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
