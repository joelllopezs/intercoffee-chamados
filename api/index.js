// API única: /api?r=<rota>
const crypto = require('crypto');
const { comSessao } = require('../lib/db');
const senha = require('../lib/senha');
const { enviarPendentes } = require('../lib/email');
const opcoes = require('../lib/opcoes');

class Erro extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
// hash usado quando o usuário não existe, para o tempo de resposta ser parecido
const HASH_FALSO = '$2b$11$O9336zlGyXfaoKK4z7aPZej2Abkeqeeiz/XbaPsJErb4ultxaVRgu';
const SENHA_CURTA = 'A senha precisa ter de 8 a 72 caracteres.';

function texto(v, campo, min, max) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new Erro(400, `Preencha o campo ${campo} (${min} a ${max} caracteres).`);
  return s;
}
function escolha(v, lista, campo) {
  if (!lista.includes(v)) throw new Erro(400, `Selecione um valor válido em ${campo}.`);
  return v;
}
function ramal(v) {
  const s = String(v ?? '').trim();
  if (!/^[0-9]{2,6}$/.test(s)) throw new Erro(400, 'O ramal deve ter de 2 a 6 números.');
  return s;
}
const normalizar = (v) => String(v ?? '').trim().toLowerCase();
function nomeUsuario(v) {
  const s = normalizar(v);
  if (!/^[a-z0-9._-]{3,30}$/.test(s)) {
    throw new Erro(400, 'O usuário deve ter de 3 a 30 caracteres: letras sem acento, números, ponto, hífen ou _.');
  }
  return s;
}
function email(v) {
  const s = normalizar(v);
  if (s.length > 120 || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(s)) throw new Erro(400, 'Informe um e-mail válido.');
  return s;
}
const uuid = (v) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(v))) throw new Erro(400, 'Identificador inválido.');
  return v;
};
const inteiro = (v) => {
  if (!/^\d{1,12}$/.test(String(v))) throw new Erro(400, 'Número de chamado inválido.');
  return v;
};
const dadosPessoa = (b) => [
  texto(b.nome, 'nome', 1, 60), texto(b.sobrenome, 'sobrenome', 1, 80), ramal(b.ramal),
  escolha(b.setor, opcoes.setores, 'setor'), escolha(b.filial, opcoes.filiais, 'filial'),
  nomeUsuario(b.usuario), email(b.email),
];

function lerCookie(req) {
  const m = /(?:^|;\s*)lx_sessao=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
  return m ? sha256(m[1]) : '';
}
function gravarCookie(res, token, segundos) {
  const seguro = process.env.COOKIE_INSEGURO === '1' ? '' : '; Secure';
  res.setHeader('Set-Cookie', `lx_sessao=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${segundos}${seguro}`);
}

const SQL_EU = `select id, usuario, email, nome, sobrenome, ramal, setor, filial, perfil, trocar_senha
                from usuarios where id = app_usuario_id()`;

async function entrar(res, usuarioId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = sha256(token);
  const eu = await comSessao(hash, async (q) => {
    await q('select auth_abrir_sessao($1, $2)', [usuarioId, hash]);
    return (await q(SQL_EU))[0];
  });
  gravarCookie(res, token, 12 * 3600);
  return { usuario: eu };
}

// ---------- rotas públicas
const publicas = {
  'GET opcoes': async () => ({ ...opcoes, exigeCodigo: Boolean(process.env.CODIGO_EMPRESA) }),

  'POST cadastrar': async ({ body, res }) => {
    const codigo = process.env.CODIGO_EMPRESA;
    if (codigo && body.codigo !== codigo) throw new Erro(403, 'Código da empresa incorreto.');
    const pessoa = dadosPessoa(body); // "perfil" enviado pelo navegador é ignorado
    if (!senha.validar(body.senha)) throw new Erro(400, SENHA_CURTA);
    if (body.senha !== body.confirmacao) throw new Erro(400, 'As senhas não conferem.');
    const hash = await senha.gerarHash(body.senha);
    const [{ id }] = await comSessao('', (q) =>
      q('select auth_cadastrar($1,$2,$3,$4,$5,$6,$7,$8) as id', [...pessoa, hash]));
    return entrar(res, id);
  },

  'POST login': async ({ body, res }) => {
    const nome = normalizar(body.usuario);
    const [c] = await comSessao('', (q) => q('select * from auth_tentativa($1)', [nome]));
    const ok = await senha.conferir(String(body.senha ?? ''), c?.senha_hash || HASH_FALSO);
    if (c?.bloqueado) throw new Erro(429, 'Muitas tentativas. Aguarde 15 minutos ou fale com o TI.');
    if (!c || !ok) throw new Erro(401, 'Usuário ou senha incorretos.');
    return entrar(res, c.usuario_id);
  },
};

// ---------- rotas que exigem login (q = consultas já dentro da sessão)
const logadas = {
  'GET eu': async ({ eu }) => ({ usuario: eu }),

  'POST sair': async ({ q, res }) => {
    await q('select auth_sair()');
    gravarCookie(res, '', 0);
    return {};
  },

  'POST meu-email': async ({ q, body }) => {
    await q('select auth_definir_email($1)', [email(body.email)]);
    return {};
  },

  'POST trocar-senha': async ({ q, body }) => {
    const [{ h }] = await q('select auth_meu_hash() as h');
    if (!(await senha.conferir(String(body.atual ?? ''), h))) throw new Erro(400, 'Senha atual incorreta.');
    if (!senha.validar(body.nova)) throw new Erro(400, SENHA_CURTA);
    if (body.nova !== body.confirmacao) throw new Erro(400, 'As senhas não conferem.');
    if (body.nova === body.atual) throw new Erro(400, 'A nova senha deve ser diferente da atual.');
    await q('select auth_trocar_senha($1)', [await senha.gerarHash(body.nova)]);
    return {};
  },
};

// ---------- rotas liberadas só depois de trocar a senha temporária e informar o e-mail
const liberadas = {
  'GET chamados': async ({ q, query, eu }) => {
    const filtros = [], params = [];
    const colunas = { filial: 'c.filial', setor: 'c.setor', categoria: 'c.categoria', status: 'c.status', autor: 'c.autor_id' };
    for (const [nome, coluna] of Object.entries(colunas)) {
      if (!query[nome]) continue;
      if (nome === 'autor') uuid(query[nome]);
      params.push(query[nome]);
      filtros.push(`${coluna} = $${params.length}`);
    }
    // "meus=1": o admin também tem a própria lista
    if (query.meus || eu.perfil !== 'ADMIN') { params.push(eu.id); filtros.push(`c.autor_id = $${params.length}`); }
    const onde = filtros.length ? `where ${filtros.join(' and ')}` : '';
    return { chamados: await q(
      `select c.id, c.titulo, c.categoria, c.status, c.filial, c.setor, c.criado_em, c.atualizado_em,
              u.nome || ' ' || u.sobrenome as autor
       from chamados c join usuarios u on u.id = c.autor_id ${onde}
       order by c.atualizado_em desc limit 500`, params) };
  },

  'GET chamado': async ({ q, query }) => {
    const id = inteiro(query.id);
    const [chamado] = await q(
      `select c.*, u.nome || ' ' || u.sobrenome as autor, u.ramal
       from chamados c join usuarios u on u.id = c.autor_id where c.id = $1`, [id]);
    if (!chamado) throw new Erro(404, 'Chamado não encontrado.');
    const atualizacoes = await q(
      'select id, autor_nome, texto, criado_em from atualizacoes where chamado_id = $1 order by id', [id]);
    return { chamado, atualizacoes };
  },

  'POST abrir': async ({ q, body }) => {
    const [{ id }] = await q('select chamado_abrir($1,$2,$3) as id', [
      texto(body.titulo, 'título', 3, 120), texto(body.descricao, 'descrição', 3, 4000),
      escolha(body.categoria, opcoes.categorias, 'categoria')]);
    return { id };
  },

  'GET notificacoes': async ({ q }) => ({ notificacoes: await q(
    'select id, chamado_id, texto, lida, criado_em from notificacoes order by id desc limit 50') }),

  'POST notificacoes-lidas': async ({ q }) => { await q('select notificacoes_marcar_lidas()'); return {}; },
};

// ---------- rotas do TI
const administrativas = {
  'POST atualizar': async ({ q, body }) => {
    const obs = String(body.texto ?? '').trim();
    if (obs.length > 4000) throw new Erro(400, 'O texto passa de 4000 caracteres.');
    await q('select chamado_atualizar($1,$2,$3,$4)', [
      inteiro(body.id), escolha(body.status, opcoes.status, 'status'),
      escolha(body.categoria, opcoes.categorias, 'categoria'), obs]);
    return {};
  },

  'GET usuarios': async ({ q, query }) => {
    const filtros = [], params = [];
    if (!query.todos) filtros.push('u.excluido_em is null');
    if (query.q) {
      params.push(`%${String(query.q).replace(/[\\%_]/g, '\\$&')}%`);
      filtros.push(`(u.nome || ' ' || u.sobrenome ilike $1 or u.ramal ilike $1 or u.setor ilike $1 or u.usuario ilike $1 or u.email ilike $1)`);
    }
    return { usuarios: await q(
      `select u.id, u.usuario, u.email, u.nome, u.sobrenome, u.ramal, u.setor, u.filial, u.perfil, u.ativo,
              u.trocar_senha, u.excluido_em,
              (select count(*)::int from chamados c where c.autor_id = u.id) as chamados
       from usuarios u ${filtros.length ? 'where ' + filtros.join(' and ') : ''}
       order by u.nome, u.sobrenome`, params) };
  },

  'POST usuario-criar': async ({ q, body }) => {
    const temp = senha.temporaria();
    await q('select admin_criar_usuario($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      ...dadosPessoa(body), escolha(body.perfil, opcoes.perfis, 'perfil'), await senha.gerarHash(temp)]);
    return { senhaTemporaria: temp };
  },

  'POST usuario-editar': async ({ q, body }) => {
    await q('select admin_editar_usuario($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
      uuid(body.id), ...dadosPessoa(body), escolha(body.perfil, opcoes.perfis, 'perfil'), body.ativo === true]);
    return {};
  },

  'POST usuario-senha': async ({ q, body }) => {
    const temp = senha.temporaria();
    await q('select admin_redefinir_senha($1,$2)', [uuid(body.id), await senha.gerarHash(temp)]);
    return { senhaTemporaria: temp };
  },

  'POST usuario-excluir': async ({ q, body }) => {
    const [{ r }] = await q('select admin_excluir_usuario($1) as r', [uuid(body.id)]);
    return { resultado: r };
  },

  'GET auditoria': async ({ q }) => ({ registros: await q(
    'select id, admin_nome, acao, alvo, detalhes, criado_em from auditoria_admin order by id desc limit 200') }),
};

function responder(res, status, dados) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(dados));
}

module.exports = async function handler(req, res) {
  try {
    const query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const chave = `${req.method} ${query.r}`;
    let body = {};
    if (req.method === 'POST') {
      // bloqueia envio por formulários de outros sites (CSRF)
      if (!String(req.headers['content-type']).startsWith('application/json')) throw new Erro(415, 'Formato inválido.');
      try { body = req.body ?? {}; } catch { throw new Erro(400, 'JSON inválido.'); }
    }
    const ctx = { query, body, res };
    const tem = (grupo) => Object.hasOwn(grupo, chave);

    if (tem(publicas)) return responder(res, 200, await publicas[chave](ctx));
    if (![logadas, liberadas, administrativas].some(tem)) throw new Erro(404, 'Rota não encontrada.');

    const dados = await comSessao(lerCookie(req), async (q) => {
      const [eu] = await q(SQL_EU);
      if (!eu) throw new Erro(401, 'Faça login novamente.');
      if (tem(logadas)) return logadas[chave]({ ...ctx, q, eu });
      if (eu.trocar_senha) throw new Erro(403, 'Troque a senha temporária para continuar.');
      if (!eu.email) throw new Erro(403, 'Informe seu e-mail para continuar.');
      if (tem(liberadas)) return liberadas[chave]({ ...ctx, q, eu });
      if (eu.perfil !== 'ADMIN') throw new Erro(403, 'Acesso restrito ao TI.');
      return administrativas[chave]({ ...ctx, q, eu });
    });
    // depois de gravado no banco, envia os avisos por e-mail
    if (chave === 'POST abrir' || chave === 'POST atualizar') await enviarPendentes();
    responder(res, 200, dados);
  } catch (e) {
    if (e instanceof Erro) return responder(res, e.status, { erro: e.message });
    if (e.code === '23505') {
      const campo = e.constraint === 'usuarios_usuario_unico' ? 'nome de usuário' : 'ramal';
      return responder(res, 409, { erro: `Este ${campo} já está cadastrado.` });
    }
    const doBanco = /^LX(\d{3})$/.exec(e.code || '');
    if (doBanco) return responder(res, Number(doBanco[1]), { erro: e.message });
    console.error(e);
    responder(res, 500, { erro: 'Erro interno. Tente novamente.' });
  }
};
