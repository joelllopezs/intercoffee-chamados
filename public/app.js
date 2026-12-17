'use strict';
const STATUS = { ABERTO: 'Aberto', EM_ANDAMENTO: 'Em andamento', AGUARDANDO: 'Aguardando', RESOLVIDO: 'Resolvido', CANCELADO: 'Cancelado' };
const PERFIL = { COLABORADOR: 'Colaborador', ADMIN: 'Admin (TI)' };
let eu = null, opcoes = null, naoLidas = 0, vez = 0;

// Monta elementos sempre com texto puro (o conteúdo dos usuários nunca vira HTML).
function h(tag, attrs, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...filhos.flat().filter((f) => f != null && f !== false));
  return el;
}
const $ = (s) => document.querySelector(s);
const data = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const traduzir = (t) => t.replace(/\b(ABERTO|EM_ANDAMENTO|AGUARDANDO|RESOLVIDO|CANCELADO)(?= →|\n|$)/g, (s) => STATUS[s]);
const selo = (s) => h('span', { class: `selo ${s}` }, STATUS[s]);
const ir = (rota) => { if (location.hash === rota) desenhar(); else location.hash = rota; };

async function api(rota, corpo, filtros) {
  const url = '/api?' + new URLSearchParams({ r: rota, ...filtros });
  const resp = await fetch(url, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {})
    .catch(() => { throw new Error('Sem conexão. Verifique a internet e tente novamente.'); });
  const dados = await resp.json().catch(() => ({ erro: 'Servidor indisponível.' }));
  if (!resp.ok) {
    if (resp.status === 401 && rota !== 'login' && rota !== 'eu') { eu = null; ir('#/entrar'); }
    throw new Error(dados.erro || 'Erro inesperado.');
  }
  return dados;
}

// ---------- componentes
function campo(rotulo, nome, attrs = {}) {
  return h('label', {}, rotulo, h('input', { name: nome, required: true, ...attrs }));
}
function campoUsuario(valor) {
  return campo('Nome de usuário (para entrar)', 'usuario', { value: valor, minlength: 3, maxlength: 30,
    pattern: '[A-Za-z0-9._\\-]{3,30}', title: 'Letras sem acento, números, ponto, hífen ou _',
    placeholder: 'ex.: maria.souza', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
}
const campoEmail = (valor) => h('label', {}, 'E-mail da empresa (recebe as atualizações dos chamados)',
  h('input', { name: 'email', required: true, type: 'email', value: valor, maxlength: 120, autocomplete: 'email', placeholder: 'seu.nome@intercoffee.com.br' }),
  h('small', { class: 'dica' }, h('b', {}, 'Use o e-mail da empresa. '), 'Não use e-mail pessoal (Gmail, Hotmail, Outlook...): as atualizações dos chamados são enviadas para ele.'));
function selecao(rotulo, nome, itens, valor, vazio) {
  const pares = itens.map((i) => (Array.isArray(i) ? i : [i, i]));
  return h('label', {}, rotulo, h('select', { name: nome, required: !vazio },
    h('option', { value: '' }, vazio || 'Selecione'),
    pares.map(([v, t]) => h('option', { value: v, selected: v === valor }, t))));
}
function formulario(campos, rotuloBotao, enviar, classeBotao = 'largo') {
  const erro = h('p', { class: 'erro', role: 'alert' });
  const botao = h('button', { class: classeBotao }, rotuloBotao);
  return h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      erro.textContent = ''; botao.disabled = true;
      try { await enviar(Object.fromEntries(new FormData(ev.target)), ev.target); }
      catch (e) { erro.textContent = e.message; }
      finally { botao.disabled = false; }
    },
  }, campos, botao, erro);
}
// ---------- anexos (PNG, JPG, WebP ou PDF; até 3 MB cada; até 5 por chamado)
const ANEXO_MAX = 3 * 1024 * 1024;
const tamanho = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function campoAnexos(rotulo = 'Anexos (opcional: PNG, JPG, WebP ou PDF, até 3 MB cada)') {
  const entrada = h('input', { type: 'file', name: 'anexos', multiple: true, accept: 'image/png,image/jpeg,image/webp,application/pdf' });
  const nomes = h('span', { class: 'upload-nomes' }, 'Nenhum arquivo escolhido');
  entrada.addEventListener('change', () => {
    const f = [...entrada.files];
    nomes.textContent = !f.length ? 'Nenhum arquivo escolhido' : f.length === 1 ? f[0].name : `${f.length} arquivos: ${f.map((x) => x.name).join(', ')}`;
  });
  return h('div', { class: 'campo-upload' }, h('span', { class: 'upload-rotulo' }, rotulo),
    h('label', { class: 'upload' }, entrada,
      h('img', { src: 'grao-cafe.svg', alt: '', width: 34, height: 34 }),
      h('span', { class: 'upload-texto' }, h('b', {}, 'Escolher arquivos'), nomes)));
}
async function paraBase64(arquivo) {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// Envia um a um; devolve as mensagens de erro (o chamado já existe, então um anexo ruim não o derruba).
async function enviarAnexos(chamado, arquivos) {
  const erros = [];
  for (const f of arquivos) {
    if (f.size > ANEXO_MAX) { erros.push(`${f.name}: passa de 3 MB.`); continue; }
    try { await api('anexo-enviar', { chamado, nome: f.name, dados: await paraBase64(f) }); }
    catch (e) { erros.push(`${f.name}: ${e.message}`); }
  }
  return erros;
}
function tabela(colunas, linhas, vazio) {
  if (!linhas.length) return h('p', { class: 'suave' }, vazio);
  return h('div', { class: 'tabela' }, h('table', {},
    h('thead', {}, h('tr', {}, colunas.map((c) => h('th', {}, c)))),
    h('tbody', {}, linhas.map((l) => h('tr', {}, l.map((v) => h('td', {}, v)))))));
}
function dialogo(titulo, corpo, botoes) {
  const d = $('#aviso');
  d.replaceChildren(h('h2', {}, titulo), corpo, h('div', { class: 'acoes' }, botoes));
  d.showModal();
}
const fechar = () => $('#aviso').close();
function confirmar(titulo, texto, rotulo, acao) {
  const erro = h('p', { class: 'erro' });
  dialogo(titulo, h('div', {}, h('p', {}, texto), erro), [
    h('button', { class: 'perigo', onclick: async () => { try { await acao(); } catch (e) { erro.textContent = e.message; } } }, rotulo),
    h('button', { class: 'claro', onclick: fechar }, 'Cancelar')]);
}
function mostrarSenha(senha, depois) {
  dialogo('Senha temporária', h('div', {},
    h('p', {}, 'Anote e entregue à pessoa. Ela não será exibida novamente e deverá ser trocada no próximo acesso.'),
    h('p', { class: 'senha-temp' }, senha)),
  [h('button', { onclick: () => { fechar(); depois?.(); } }, 'Já anotei')]);
}
const cabecalho = (titulo, ...extra) => h('div', { class: 'titulo' }, h('h1', {}, titulo), extra);
const marca = () => h('span', { class: 'marca' }, h('b', {}, 'L'), 'ope', h('b', {}, 'X'), h('small', {}, 'Desk'));
// barra superior: mesmo estilo do LopeX (primeira e última letra em destaque)
const marcaTopo = () => h('span', { class: 'marca' }, h('b', {}, 'I'), 'ntercoffe', h('b', {}, 'e'));
// logo no fundo das telas de acesso (canto superior esquerdo)
const lxCanto = () => h('span', { class: 'lx-canto', 'aria-hidden': 'true' }, 'LX');
const cabecalhoAcesso = () => [h('img', { class: 'logo-cartao', src: 'logo-intercoffee-marrom.png', alt: 'Intercoffee' }),
  h('p', { class: 'subtitulo' }, h('i', {}, 'Chamados'), ' para TI ', h('b', {}, 'INTERCOFFEE'))];

// ---------- telas públicas
const publicas = {
  // a tela inicial já é o login: usuário e senha visíveis, sem precisar clicar em "Entrar" antes
  entrar: () => h('div', { class: 'centro' }, cabecalhoAcesso(), h('div', { class: 'cartao' },
    formulario([
      campo('Usuário', 'usuario', { autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }),
      campo('Senha', 'senha', { type: 'password', autocomplete: 'current-password' }),
    ], 'Entrar', async (d) => { ({ usuario: eu } = await api('login', d)); aposLogin(); }),
    h('p', { class: 'suave' }, 'Esqueceu a senha? Peça ao TI para redefinir.'),
    h('a', { href: '#/cadastro' }, 'Criar minha conta'))),

  cadastro: () => h('div', { class: 'centro' }, cabecalhoAcesso(), h('div', { class: 'cartao' },
    formulario([
      campo('Nome', 'nome', { autocomplete: 'given-name', maxlength: 60 }),
      campo('Sobrenome', 'sobrenome', { autocomplete: 'family-name', maxlength: 80 }),
      campo('Ramal', 'ramal', { inputmode: 'numeric', pattern: '[0-9]{2,6}', title: 'De 2 a 6 números' }),
      selecao('Setor', 'setor', opcoes.setores),
      selecao('Filial', 'filial', opcoes.filiais),
      campoUsuario(),
      campoEmail(),
      campo('Senha (mínimo 8 caracteres)', 'senha', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
      campo('Confirmar senha', 'confirmacao', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
      opcoes.exigeCodigo && campo('Código da empresa', 'codigo'),
    ], 'Criar minha conta', async (d) => { ({ usuario: eu } = await api('cadastrar', d)); aposLogin(); }),
    h('a', { href: '#/entrar' }, 'Já tenho conta'))),
};

function telaSenha() {
  return h('div', { class: 'centro' },
    h('h1', {}, eu.trocar_senha ? 'Crie sua nova senha' : 'Alterar senha'),
    h('div', { class: 'cartao' }, formulario([
      campo(eu.trocar_senha ? 'Senha temporária' : 'Senha atual', 'atual', { type: 'password', autocomplete: 'current-password' }),
      campo('Nova senha (mínimo 8 caracteres)', 'nova', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
      campo('Confirmar nova senha', 'confirmacao', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
    ], 'Salvar senha', async (d) => { await api('trocar-senha', d); eu.trocar_senha = false; aposLogin(); })));
}

function telaEmail() {
  return h('div', { class: 'centro' }, h('h1', {}, 'Informe seu e-mail'),
    h('div', { class: 'cartao' }, formulario([campoEmail()], 'Continuar',
      async (d) => { await api('meu-email', d); ({ usuario: eu } = await api('eu')); aposLogin(); })));
}

// ---------- chamados
function listaChamados(chamados, admin) {
  return tabela(
    ['Nº', 'Chamado', ...(admin ? ['Colaborador', 'Filial / Setor'] : []), 'Status', 'Atualizado'],
    chamados.map((c) => [
      `#${c.id}`,
      h('div', {}, h('a', { href: `#/chamado/${c.id}` }, c.titulo), h('div', { class: 'suave' }, c.categoria)),
      ...(admin ? [c.autor, h('div', {}, c.filial, h('div', { class: 'suave' }, c.setor))] : []),
      selo(c.status), data(c.atualizado_em),
    ]), 'Nenhum chamado encontrado.');
}

const telas = {
  async chamados() {
    const { chamados } = await api('chamados', null, { meus: 1 });
    return [cabecalho('Meus chamados', h('a', { class: 'botao', href: '#/novo' }, 'Abrir chamado')),
      h('div', { class: 'cartao' }, listaChamados(chamados))];
  },

  novo() {
    // Categoria Sankhya: escolhas obrigatórias que mudam conforme o tipo do pedido
    const sk = opcoes.sankhya, extra = h('div', { class: 'sankhya' });
    const trocar = (nome, fn) => {
      const sel = selecao(nome[0], nome[1], nome[2]); sel.querySelector('select').addEventListener('change', (e) => fn(e.target.value));
      return sel;
    };
    const blocoTipo = (t) => {
      const filhos = [];
      if (t === 'Portal') {
        const problemas = h('div', {});
        const mostrar = (p) => problemas.replaceChildren(p ? selecao('Problema', 'sk_problema', [...sk.problemas, ...(sk.problemasExtra[p] || [])]) : '');
        filhos.push(trocar(['Portal', 'sk_portal', sk.portais], mostrar), problemas);
      } else if (t === 'Permissão de tela') {
        filhos.push(
          campo('Nome exato da tela', 'sk_tela', { maxlength: 120, placeholder: 'Como aparece no Sankhya' }),
          selecao('Módulo', 'sk_modulo', sk.modulos),
          h('fieldset', { class: 'especiais' }, h('legend', {}, 'Permissões especiais (marque as que precisa)'),
            sk.especiais.map((e) => h('label', { class: 'marcar' }, h('input', { type: 'checkbox', name: 'sk_especiais', value: e }), e))));
      } else if (t === 'Acesso a empresa') {
        filhos.push(h('fieldset', { class: 'especiais empresas' }, h('legend', {}, 'Empresas (marque todas as que precisa)'),
          sk.empresas.map(([c, n]) => h('label', { class: 'marcar' }, h('input', { type: 'checkbox', name: 'sk_empresas', value: c }), `${c} - ${n}`))));
      }
      return filhos;
    };
    const blocoCategoria = (c) => extra.replaceChildren(...(c === 'Sankhya'
      ? [trocar(['O que você precisa no Sankhya?', 'sk_tipo', sk.tipos], (t) => { tipoArea.replaceChildren(...blocoTipo(t)); }), tipoArea] : []));
    const tipoArea = h('div', {});
    const categoria = selecao('Categoria', 'categoria', opcoes.categorias);
    categoria.querySelector('select').addEventListener('change', (e) => { tipoArea.replaceChildren(); blocoCategoria(e.target.value); });
    return [cabecalho('Novo chamado'), h('div', { class: 'cartao' }, formulario([
    campo('Título', 'titulo', { minlength: 3, maxlength: 120, placeholder: 'Ex.: impressora não imprime' }),
    categoria, extra,
    h('label', {}, 'Descrição', h('textarea', { name: 'descricao', required: true, minlength: 3, maxlength: 3500 })),
    campoAnexos(),
  ], 'Enviar chamado', async (d, form) => {
    const arquivos = [...form.elements.anexos.files];
    if (arquivos.length > 5) throw new Error('Envie no máximo 5 anexos.');
    if (d.categoria === 'Sankhya' && d.sk_tipo === 'Acesso a empresa' && !new FormData(form).getAll('sk_empresas').length) {
      throw new Error('Marque ao menos uma empresa.');
    }
    const corpo = { titulo: d.titulo, categoria: d.categoria, descricao: d.descricao };
    if (d.categoria === 'Sankhya') {
      corpo.sankhya = { tipo: d.sk_tipo, portal: d.sk_portal, problema: d.sk_problema, tela: d.sk_tela, modulo: d.sk_modulo,
        especiais: new FormData(form).getAll('sk_especiais'), empresas: new FormData(form).getAll('sk_empresas') };
    }
    const { id } = await api('abrir', corpo);
    const erros = await enviarAnexos(id, arquivos);
    ir(`#/chamado/${id}`);
    if (erros.length) setTimeout(() => alert(`Chamado aberto, mas alguns anexos não foram enviados:\n${erros.join('\n')}`), 300);
  }, ''))];
  },

  async chamado(id) {
    const { chamado: c, atualizacoes, anexos } = await api('chamado', null, { id });
    return [
      cabecalho(`#${c.id} · ${c.titulo}`, selo(c.status)),
      h('div', { class: 'cartao' },
        h('p', { class: 'suave' }, `${c.autor} · ramal ${c.ramal} · ${c.setor} · ${c.filial} · ${c.categoria} · aberto em ${data(c.criado_em)}`),
        h('p', { class: 'descricao' }, c.descricao)),
      h('div', { class: 'cartao' }, h('h2', {}, 'Anexos'),
        anexos.length ? anexos.map((a) => h('div', { class: 'linha' },
          h('a', { href: `/api?r=anexo&id=${a.id}`, target: '_blank', rel: 'noopener' }, a.nome),
          h('span', { class: 'suave' }, ` · ${tamanho(a.tamanho)} · ${a.autor_nome} · ${data(a.criado_em)}`)))
          : h('p', { class: 'suave' }, 'Nenhum anexo.'),
        anexos.length < 5 && formulario([campoAnexos('Adicionar anexo')], 'Enviar anexo', async (d, form) => {
          const arquivos = [...form.elements.anexos.files];
          if (!arquivos.length) throw new Error('Escolha um arquivo.');
          if (arquivos.length + anexos.length > 5) throw new Error('Cada chamado aceita até 5 anexos.');
          const erros = await enviarAnexos(c.id, arquivos);
          if (erros.length) throw new Error(erros.join(' '));
          desenhar();
        }, 'claro')),
      eu.perfil === 'ADMIN' && h('div', { class: 'cartao' }, h('h2', {}, 'Registrar atendimento'), formulario([
        h('div', { class: 'grade' },
          selecao('Status', 'status', Object.entries(STATUS), c.status),
          selecao('Categoria', 'categoria', opcoes.categorias, c.categoria)),
        h('label', {}, 'Atendimento (o colaborador verá este texto)', h('textarea', { name: 'texto', maxlength: 4000 })),
      ], 'Salvar', async (d) => { await api('atualizar', { id: c.id, ...d }); desenhar(); }, '')),
      h('div', { class: 'cartao' }, h('h2', {}, 'Histórico'),
        atualizacoes.map((a) => h('div', { class: 'linha' },
          h('div', { class: 'suave' }, `${a.autor_nome} · ${data(a.criado_em)}`), traduzir(a.texto)))),
    ];
  },

  async notificacoes() {
    const { notificacoes } = await api('notificacoes');
    if (notificacoes.some((n) => !n.lida)) { await api('notificacoes-lidas', {}); naoLidas = 0; topo(); }
    return [cabecalho('Notificações'), h('div', { class: 'cartao' },
      notificacoes.length ? notificacoes.map((n) => h('div', { class: n.lida ? 'linha' : 'linha nova' },
        h('div', { class: 'suave' }, data(n.criado_em)), h('a', { href: `#/chamado/${n.chamado_id}` }, n.texto)))
        : h('p', { class: 'suave' }, 'Nada por aqui.'))];
  },

  senha: telaSenha,
};

// ---------- telas do TI
let filtros = {};
const telasAdmin = {
  async painel() {
    const { usuarios } = await api('usuarios', null, { todos: 1 });
    const resultado = h('div', { class: 'cartao' });
    const carregar = async () => {
      const ativos = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v));
      const { chamados } = await api('chamados', null, ativos);
      resultado.replaceChildren(h('p', { class: 'suave' }, `${chamados.length} chamado(s)`), listaChamados(chamados, true));
    };
    const barra = h('form', { class: 'cartao grade', onchange: (e) => { filtros[e.target.name] = e.target.value; carregar().catch((x) => resultado.replaceChildren(x.message)); } },
      selecao('Filial', 'filial', opcoes.filiais, filtros.filial, 'Todas'),
      selecao('Setor', 'setor', opcoes.setores, filtros.setor, 'Todos'),
      selecao('Colaborador', 'autor', usuarios.map((u) => [u.id, `${u.nome} ${u.sobrenome}${u.excluido_em ? ' (excluído)' : ''}`]), filtros.autor, 'Todos'),
      selecao('Categoria', 'categoria', opcoes.categorias, filtros.categoria, 'Todas'),
      selecao('Status', 'status', Object.entries(STATUS), filtros.status, 'Todos'));
    await carregar();
    return [cabecalho('Todos os chamados', h('button', { class: 'claro', onclick: () => { filtros = {}; desenhar(); } }, 'Limpar filtros')), barra, resultado];
  },

  async usuarios() {
    const resultado = h('div', { class: 'cartao' });
    let busca = 0;
    const carregar = async (q) => {
      const minha = ++busca;
      const { usuarios } = await api('usuarios', null, q ? { q } : {});
      if (minha !== busca) return;
      resultado.replaceChildren(tabela(['Nome', 'Usuário', 'E-mail', 'Ramal', 'Setor', 'Filial', 'Perfil', 'Situação', 'Chamados', ''],
        usuarios.map((u) => [`${u.nome} ${u.sobrenome}`, u.usuario, u.email || '—', u.ramal, u.setor, u.filial, PERFIL[u.perfil],
          u.ativo ? 'Ativa' : 'Desativada', String(u.chamados), h('a', { href: `#/usuario/${u.id}` }, 'Gerenciar')]),
        'Nenhum usuário encontrado.'));
    };
    await carregar('');
    return [cabecalho('Usuários', h('a', { class: 'botao', href: '#/usuario/novo' }, 'Cadastrar usuário')),
      h('input', { type: 'search', placeholder: 'Pesquisar por nome, usuário, e-mail, ramal ou setor', 'aria-label': 'Pesquisar usuários', oninput: (e) => carregar(e.target.value).catch(() => {}) }),
      resultado];
  },

  async usuario(id) {
    const novo = id === 'novo';
    let u = { perfil: 'COLABORADOR', ativo: true };
    if (!novo) {
      u = (await api('usuarios')).usuarios.find((x) => x.id === id);
      if (!u) throw new Error('Usuário não encontrado.');
    }
    const form = formulario([h('div', { class: 'grade' },
      campo('Nome', 'nome', { value: u.nome, maxlength: 60 }),
      campo('Sobrenome', 'sobrenome', { value: u.sobrenome, maxlength: 80 }),
      campo('Ramal', 'ramal', { value: u.ramal, inputmode: 'numeric', pattern: '[0-9]{2,6}' }),
      selecao('Setor', 'setor', opcoes.setores, u.setor),
      selecao('Filial', 'filial', opcoes.filiais, u.filial),
      campoUsuario(u.usuario),
      campoEmail(u.email),
      selecao('Perfil', 'perfil', Object.entries(PERFIL), u.perfil),
      !novo && selecao('Situação', 'ativo', [['sim', 'Ativa'], ['nao', 'Desativada']], u.ativo ? 'sim' : 'nao'))],
    novo ? 'Cadastrar' : 'Salvar alterações', async (d) => {
      if (novo) {
        const { senhaTemporaria } = await api('usuario-criar', d);
        return mostrarSenha(senhaTemporaria, () => ir('#/usuarios'));
      }
      await api('usuario-editar', { ...d, id, ativo: d.ativo === 'sim' });
      if (id === eu.id) ({ usuario: eu } = await api('eu'));
      ir('#/usuarios');
    }, '');

    if (novo) return [cabecalho('Cadastrar usuário'), h('div', { class: 'cartao' }, form)];
    const { chamados } = await api('chamados', null, { autor: id });
    return [
      cabecalho(`${u.nome} ${u.sobrenome}`, h('a', { href: '#/usuarios' }, '← Usuários')),
      h('div', { class: 'cartao' }, form,
        id !== eu.id && h('div', { class: 'acoes' },
          h('button', { class: 'claro', onclick: () => confirmar('Redefinir senha', `Gerar uma senha temporária para ${u.nome}? As sessões abertas serão encerradas.`, 'Redefinir',
            async () => { const r = await api('usuario-senha', { id }); fechar(); mostrarSenha(r.senhaTemporaria); }) }, 'Redefinir senha'),
          h('button', { class: 'perigo', onclick: () => confirmar('Excluir usuário', `Excluir ${u.nome} ${u.sobrenome}? Os chamados já registrados são preservados.`, 'Excluir',
            async () => { await api('usuario-excluir', { id }); fechar(); ir('#/usuarios'); }) }, 'Excluir usuário'))),
      h('div', { class: 'cartao' }, h('h2', {}, 'Chamados deste usuário'), listaChamados(chamados, true)),
    ];
  },

  async auditoria() {
    const { registros } = await api('auditoria');
    const acoes = { CRIAR: 'Cadastrou', EDITAR: 'Editou', REDEFINIR_SENHA: 'Redefiniu a senha', EXCLUIR: 'Excluiu' };
    const mudancas = (d) => (d?.antes ? ['usuario', 'email', 'nome', 'sobrenome', 'ramal', 'setor', 'filial', 'perfil', 'ativo']
      .filter((k) => d.antes[k] !== d.depois[k]).map((k) => `${k}: ${d.antes[k]} → ${d.depois[k]}`).join('; ') : '');
    return [cabecalho('Registro de alterações'), h('div', { class: 'cartao' },
      tabela(['Quando', 'Admin', 'Ação', 'Usuário', 'O que mudou'],
        registros.map((r) => [data(r.criado_em), r.admin_nome, acoes[r.acao], r.alvo, mudancas(r.detalhes)]),
        'Nenhum registro ainda.'))];
  },
};

// ---------- navegação
function topo() {
  const t = $('#topo');
  if (!eu || eu.trocar_senha || !eu.email) return t.replaceChildren();
  const atual = location.hash.split('/')[1];
  const link = (rota, nome, extra) => h('a', { href: `#/${rota}`, class: rota === atual ? 'atual' : '' }, nome, extra);
  t.replaceChildren(marcaTopo(), h('nav', {},
    eu.perfil === 'ADMIN' && [link('painel', 'Painel TI'), link('usuarios', 'Usuários'), link('auditoria', 'Registros')],
    link('chamados', 'Meus chamados'),
    link('notificacoes', 'Notificações', naoLidas > 0 && h('span', { class: 'contador' }, String(naoLidas)))),
  h('div', { class: 'quem' }, `${eu.nome} · ramal ${eu.ramal}`, h('a', { href: '#/senha' }, 'Alterar senha'),
    h('button', { class: 'claro', onclick: async () => { await api('sair', {}).catch(() => {}); eu = null; filtros = {}; ir('#/inicio'); } }, 'Sair')));
}

const inicial = () => (eu.perfil === 'ADMIN' ? '#/painel' : '#/chamados');
function aposLogin() { ir(inicial()); contarNotificacoes(); }

async function desenhar() {
  const minha = ++vez;
  const [, nome = '', parametro] = location.hash.split('/');
  fechar();
  let tela;
  if (!eu) tela = publicas[nome] || publicas.entrar;
  else if (eu.trocar_senha) tela = telaSenha;
  else if (!eu.email) tela = telaEmail;
  else {
    tela = telas[nome] || (eu.perfil === 'ADMIN' && telasAdmin[nome]);
    if (!tela) return ir(inicial());
  }
  topo();
  let conteudo;
  try { conteudo = await tela(parametro); }
  catch (e) { conteudo = h('p', { class: 'erro' }, e.message); }
  if (conteudo instanceof Element && conteudo.classList.contains('centro')) conteudo = [lxCanto(), conteudo];
  if (minha === vez) $('#conteudo').replaceChildren(...[conteudo].flat().filter(Boolean));
}

async function contarNotificacoes() {
  if (!eu || eu.trocar_senha || !eu.email || document.hidden) return;
  try {
    const { notificacoes } = await api('notificacoes');
    naoLidas = notificacoes.filter((n) => !n.lida).length;
    topo();
  } catch { /* tenta de novo no próximo ciclo */ }
}

(async () => {
  try {
    opcoes = await api('opcoes');
    eu = await api('eu').then((r) => r.usuario, () => null);
  } catch (e) { return $('#conteudo').replaceChildren(h('p', { class: 'erro' }, e.message)); }
  window.addEventListener('hashchange', desenhar);
  setInterval(contarNotificacoes, 60000);
  desenhar();
  contarNotificacoes();
})();
