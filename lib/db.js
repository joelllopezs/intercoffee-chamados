const { Pool } = require('pg');

// "require" já é tratado como "verify-full" pelo driver; explicitar evita o aviso no terminal.
const ajustarSsl = (url) => url.replace(/sslmode=(require|prefer|verify-ca)\b/, 'sslmode=verify-full');

let pool;
// Cada requisição roda em uma transação; o hash da sessão vale só dentro dela (usado pelo RLS).
async function comSessao(tokenHash, fn) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada no .env');
  if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL)) {
    throw new Error('DATABASE_URL inválida: deve começar com postgresql:// (rode npm run instalar -- --nova-senha-app)');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: ajustarSsl(process.env.DATABASE_URL), max: 3,
      idleTimeoutMillis: 10000,       // o Neon fecha conexões ociosas: não guardar por muito tempo
      connectionTimeoutMillis: 8000, keepAlive: true,
    });
    pool.on('error', (e) => console.warn('Conexão ociosa encerrada pelo banco:', e.message));
  }
  // Se a conexão reaproveitada já estiver morta, descarta e tenta de novo (ainda sem ter gravado nada).
  let client;
  for (let tentativa = 1; ; tentativa++) {
    client = await pool.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('app.sessao', $1, true)", [tokenHash || '']);
      break;
    } catch (e) {
      client.release(true);
      if (tentativa >= 3) throw e;
    }
  }
  try {
    const q = async (sql, params) => (await client.query(sql, params)).rows;
    const resultado = await fn(q);
    await client.query('commit');
    return resultado;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const encerrar = () => pool?.end();
module.exports = { comSessao, encerrar, ajustarSsl };
