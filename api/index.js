// API única: /api?r=<rota>
const crypto = require('crypto');
const { comSessao } = require('../lib/db');
const senha = require('../lib/senha');
const { enviarPendentes } = require('../lib/email');
const push = require('../lib/push');
const opcoes = require('../lib/opcoes');
const blob = require('../lib/blob');
const { Readable } = require('node:stream');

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
// Categoria Sankhya: escolhas obrigatórias conforme o tipo de pedido.
function dadosSankhya(v) {
  const o = opcoes.sankhya, s = v && typeof v === 'object' ? v : {};
  const tipo = escolha(s.tipo, o.tipos, 'tipo do pedido (Sankhya)');
  if (tipo === 'Portal') {
    const portal = escolha(s.portal, o.portais, 'portal');
    const problema = escolha(s.problema, [...o.problemas, ...(o.problemasExtra[portal] || [])], 'problema');
    return { detalhes: { tipo, portal, problema }, resumo: `Sankhya · Portal de ${portal}\nProblema: ${problema}` };
  }
  if (tipo === 'Permissão de tela') {
    const tela = texto(s.tela, 'nome exato da tela', 2, 120);
    const modulo = escolha(s.modulo, o.modulos, 'módulo');
    const especiais = [...new Set(Array.isArray(s.especiais) ? s.especiais : [])];
    for (const e of especiais) escolha(e, o.especiais, 'permissões especiais');
    return {
      detalhes: { tipo, tela, modulo, especiais },
      resumo: `Sankhya · Permissão de tela\nTela: ${tela}\nMódulo: ${modulo}\nPermissões especiais: ${especiais.join(', ') || 'nenhuma'}`,
    };
  }
  const pedidas = [...new Set((Array.isArray(s.empresas) ? s.empresas : []).map(String))];
  if (!pedidas.length || pedidas.length > o.empresas.length) throw new Erro(400, 'Selecione ao menos uma empresa.');
  const empresas = pedidas.map((c) => {
    const e = o.empresas.find(([codigo]) => codigo === c);
    if (!e) throw new Erro(400, 'Selecione uma empresa válida.');
    return e;
  });
  return {
    detalhes: { tipo, empresas: empresas.map(([c]) => c) },
    resumo: `Sankhya · Acesso a empresa\n${empresas.map(([c, n]) => `Empresa: ${c} - ${n}`).join('\n')}`,
  };
}
const ANEXO_MAX = 3 * 1024 * 1024;
// o tipo vem do conteúdo do arquivo, nunca do nome ou do que o navegador informa
function tipoPeloConteudo(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}
function limparNome(v) {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '').trim().slice(-120);
  if (!s) throw new Erro(400, 'Nome do arquivo inválido.');
  return s;
}
function email(v) {
  const s = normalizar(v);
  if (s.length > 120 || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(s)) throw new Erro(400, 'Informe um e-mail válido.');
  return s;
}
// Cadastro público e e-mail do próprio colaborador: tem de ser o e-mail da empresa.
// DOMINIO_EMAIL (ex.: intercoffee.com.br; aceita vários, separados por vírgula) liga a verificação do domínio.
const dominios = () => String(process.env.DOMINIO_EMAIL || '').split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
function emailEmpresa(v) {
  const s = email(v), lista = dominios();
  if (lista.length && !lista.includes(s.split('@')[1])) {
    throw new Erro(400, `Use o e-mail da empresa (${lista.map((d) => '@' + d).join(' ou ')}). E-mails pessoais não são aceitos.`);
  }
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
const dadosPessoa = (b, publico = false) => [
  texto(b.nome, 'nome', 1, 60), texto(b.sobrenome, 'sobrenome', 1, 80), ramal(b.ramal),
  escolha(b.setor, opcoes.setores, 'setor'), escolha(b.filial, opcoes.filiais, 'filial'),
  nomeUsuario(b.usuario), publico ? emailEmpresa(b.email) : email(b.email),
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
  'GET opcoes': async () => ({ ...opcoes, exigeCodigo: Boolean(process.env.CODIGO_EMPRESA), dominiosEmail: dominios() }),

  'POST cadastrar': async ({ body, res }) => {
    const codigo = process.env.CODIGO_EMPRESA;
    if (codigo && body.codigo !== codigo) throw new Erro(403, 'Código da empresa incorreto.');
    const pessoa = dadosPessoa(body, true); // "perfil" enviado pelo navegador é ignorado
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

  // aparelho deixa de receber avisos (chamado também ao sair da conta)
  'POST push-remover': async ({ q, body }) => {
    await q('select push_remover($1)', [texto(body.endpoint, 'aparelho', 10, 1000)]);
    return {};
  },

  'POST meu-email': async ({ q, body }) => {
    await q('select auth_definir_email($1)', [emailEmpresa(body.email)]);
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
    const anexos = await q(
      'select id, nome, tipo, tamanho, autor_nome, criado_em from anexos where chamado_id = $1 order by id', [id]);
    return { chamado, atualizacoes, anexos };
  },

  // Anexo enviado como JSON (base64): a Vercel limita o corpo a 4,5 MB, por isso o limite de 3 MB por arquivo.
  'POST anexo-enviar': async ({ q, body }) => {
    const id = inteiro(body.chamado);
    const nome = limparNome(body.nome);
    const dados = Buffer.from(String(body.dados ?? ''), 'base64');
    if (dados.length < 1) throw new Erro(400, 'Arquivo vazio.');
    if (dados.length > ANEXO_MAX) throw new Erro(413, 'O arquivo passa de 3 MB.');
    const tipo = tipoPeloConteudo(dados);
    if (!tipo) throw new Erro(400, 'Tipo de arquivo não aceito. Use PNG, JPG, WebP ou PDF.');
    if (!blob.disponivel()) throw new Erro(503, 'Armazenamento de anexos não configurado (Vercel Blob).');
    // confere acesso e limite antes de gravar o arquivo (RLS: colaborador só vê os próprios chamados)
    const [ok] = await q('select (select count(*) from anexos where chamado_id = c.id) as total from chamados c where c.id = $1', [id]);
    if (!ok) throw new Erro(404, 'Chamado não encontrado.');
    if (Number(ok.total) >= 5) throw new Erro(400, 'Cada chamado aceita até 5 anexos.');
    const caminho = `chamados/${id}/${crypto.randomUUID()}.${tipo.ext}`;
    await blob.guardar(caminho, dados, tipo.mime);
    try {
      const [{ anexo }] = await q('select anexo_registrar($1,$2,$3,$4,$5) as anexo', [id, nome, tipo.mime, dados.length, caminho]);
      return { id: anexo };
    } catch (e) { await blob.apagar(caminho).catch(() => {}); throw e; }
  },

  'GET anexo': async ({ q, query }) => {
    const [a] = await q('select nome, tipo, caminho from anexos where id = $1', [inteiro(query.id)]);
    if (!a) throw new Erro(404, 'Anexo não encontrado.');
    return { __arquivo: a };
  },

  'POST abrir': async ({ q, body }) => {
    const categoria = escolha(body.categoria, opcoes.categorias, 'categoria');
    let descricao = texto(body.descricao, 'descrição', 3, 3500), detalhes = null;
    if (categoria === 'Sankhya') {
      const s = dadosSankhya(body.sankhya);
      detalhes = s.detalhes; descricao = `${s.resumo}\n\n${descricao}`;
    }
    const [{ id }] = await q('select chamado_abrir($1,$2,$3,$4) as id', [
      texto(body.titulo, 'título', 3, 120), descricao, categoria, detalhes]);
    return { id };
  },

  // chave pública para o navegador se inscrever; null = avisos push não configurados
  'GET push-chave': async () => ({ chave: await push.chavePublica() }),

  'POST push-inscrever': async ({ q, body }) => {
    const endpoint = String(body.endpoint ?? '');
    if (!push.inscricaoValida(endpoint, body.chaves)) throw new Erro(400, 'Aparelho não aceito para avisos.');
    await q('select push_inscrever($1,$2,$3)', [endpoint, body.chaves.p256dh, body.chaves.auth]);
    return {};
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

async function enviarArquivo(res, a) {
  const fluxo = await blob.ler(a.caminho);
  if (!fluxo) throw new Erro(404, 'Arquivo não encontrado no armazenamento.');
  const imagem = a.tipo.startsWith('image/');
  res.statusCode = 200;
  res.setHeader('Content-Type', a.tipo);
  res.setHeader('Content-Disposition', `${imagem ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  Readable.fromWeb(fluxo).pipe(res);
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
    // depois de gravado no banco, envia os avisos por e-mail e push (juntos, um não espera o outro)
    if (chave === 'POST abrir' || chave === 'POST atualizar') await Promise.all([enviarPendentes(), push.enviarPush()]);
    if (dados?.__arquivo) return enviarArquivo(res, dados.__arquivo);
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
