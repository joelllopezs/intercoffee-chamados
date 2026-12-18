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
const selo = (s) => h('span', { class: `selo ${s}` }, STATUS[s] || s);
const ir = (rota) => { if (location.hash === rota) desenhar(); else location.hash = rota; };
// data curta e amigável: "hoje 14:20", "ontem 09:05", "12/12 16:40"
function quando(d) {
  const x = new Date(d), hoje = new Date(), hora = x.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = (n) => { const t = new Date(); t.setDate(t.getDate() - n); return x.toDateString() === t.toDateString(); };
  if (dia(0)) return `hoje ${hora}`;
  if (dia(1)) return `ontem ${hora}`;
  return `${x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...(x.getFullYear() !== hoje.getFullYear() && { year: '2-digit' }) })} ${hora}`;
}
// ícones (traço fino, 24x24). O conteúdo é fixo e escrito aqui, nunca vem de usuários.
const ICONES = {
  chamados: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  sino: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  conta: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  usuarios: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .8 3.5 2.4 3.5 5.2"/>',
  painel: '<rect x="3" y="3" width="8" height="9" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/>',
  registros: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
  voltar: '<path d="M15 5l-7 7 7 7"/>',
  sair: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
  chave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  filtro: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  clipe: '<path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
  seta: '<path d="M9 5l7 7-7 7"/>',
};
function icone(nome, tam = 24) {
  const span = document.createElement('span');
  span.className = 'ico';
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${tam}" height="${tam}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome]}</svg>`;
  return span;
}
let tToast;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(tToast); tToast = setTimeout(() => t.classList.remove('on'), 5000);
}
// ---------- avisos push no celular
const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ehIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const base64ParaBytes = (s) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function inscricaoPush() {
  if (!pushSuportado()) return null;
  return (await navigator.serviceWorker.ready).pushManager.getSubscription();
}
const enviarInscricao = (sub) => { const j = sub.toJSON(); return api('push-inscrever', { endpoint: j.endpoint, chaves: j.keys }); };
async function ativarPush() {
  const { chave } = await api('push-chave');
  if (!chave) throw new Error('Os avisos no celular ainda não foram ligados pelo TI.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notificações bloqueadas. Libere nas configurações do aparelho e tente de novo.');
  const reg = await navigator.serviceWorker.ready;
  const opcoesPush = { userVisibleOnly: true, applicationServerKey: base64ParaBytes(chave) };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe(opcoesPush);
  await enviarInscricao(sub);
}
async function desativarPush() {
  try {
    const sub = await inscricaoPush();
    if (!sub) return;
    await api('push-remover', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe();
  } catch { /* sem suporte ou sem inscrição */ }
}
// aparelho já autorizado: garante que o aviso vá para quem está logado agora
function sincronizarPush() {
  if (!eu || !pushSuportado() || Notification.permission !== 'granted') return;
  inscricaoPush().then((sub) => sub && enviarInscricao(sub)).catch(() => {});
}
async function sair() {
  await desativarPush(); // o próximo a usar este aparelho não recebe os avisos de quem saiu
  await api('sair', {}).catch(() => {});
  eu = null; filtros = {}; naoLidas = 0; ir('#/inicio');
}

async function api(rota, corpo, filtros) {
  const url = '/api?' + new URLSearchParams({ r: rota, ...filtros });
  const resp = await fetch(url, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {});
  const dados = await resp.json().catch(() => ({ erro: 'Servidor indisponível.' }));
  if (!resp.ok) {
    if (resp.status === 401 && rota !== 'login' && rota !== 'eu') { eu = null; ir('#/entrar'); }
    throw new Error(dados.erro || 'Erro inesperado.');
  }
  return dados;
}

// ---------- componentes
function campo(rotulo, nome, attrs = {}) {
  const entrada = h('input', { name: nome, required: true, ...attrs });
  if (attrs.type !== 'password') return h('label', {}, rotulo, entrada);
  // senha: botão para mostrar/ocultar o que foi digitado (ajuda muito no celular)
  const ver = h('button', { type: 'button', class: 'ver-senha', 'aria-label': 'Mostrar senha', onclick: () => {
    const mostrar = entrada.type === 'password';
    entrada.type = mostrar ? 'text' : 'password';
    ver.textContent = mostrar ? 'Ocultar' : 'Mostrar';
    ver.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  } }, 'Mostrar');
  return h('label', {}, rotulo, h('span', { class: 'senha-campo' }, entrada, ver));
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
    h('tbody', {}, linhas.map((l) => h('tr', {}, l.map((v, i) => h('td', { 'data-label': colunas[i] }, v)))))));
}
function dialogo(titulo, corpo, botoes) {
  const d = $('#aviso');
  d.replaceChildren(h('h2', {}, titulo), corpo, h('div', { class: 'acoes' }, botoes));
  d.showModal();
}
const fechar = () => $('#aviso').close();
$('#aviso').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar();
});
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
// no celular o título já aparece na barra do app; só sobra o cabeçalho quando há uma ação visível
const cabecalho = (titulo, ...extra) => h('div', { class: extra.flat().some((e) => e && !e.classList?.contains('so-desktop')) ? 'titulo com-acao' : 'titulo' },
  h('h1', {}, titulo), extra);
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
    h('a', { class: 'botao claro largo', href: '#/cadastro' }, 'Criar minha conta'))),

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
    h('a', { class: 'botao claro largo', href: '#/entrar' }, 'Já tenho conta'))),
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
function cardChamado(c, admin) {
  return h('a', { class: 'card-chamado', 'data-s': c.status, href: `#/chamado/${c.id}` },
    h('div', { class: 'card-topo' }, h('span', { class: 'num' }, `#${c.id}`), selo(c.status)),
    h('h3', {}, c.titulo),
    h('div', { class: 'meta' }, admin ? `${c.autor} · ${c.filial} · ${c.setor}` : c.categoria),
    admin && h('div', { class: 'meta' }, c.categoria),
    h('div', { class: 'card-rodape' }, h('span', {}, `Atualizado ${quando(c.atualizado_em)}`), icone('seta', 18)));
}
function listaChamados(chamados, admin) {
  if (!chamados.length) return h('p', { class: 'suave vazio' }, 'Nenhum chamado encontrado.');
  return h('div', {},
    h('div', { class: 'so-desktop' }, tabela(
      ['Nº', 'Chamado', ...(admin ? ['Colaborador', 'Filial / Setor'] : []), 'Status', 'Atualizado'],
      chamados.map((c) => [
        `#${c.id}`,
        h('div', {}, h('a', { href: `#/chamado/${c.id}` }, c.titulo), h('div', { class: 'suave' }, c.categoria)),
        ...(admin ? [c.autor, h('div', {}, c.filial, h('div', { class: 'suave' }, c.setor))] : []),
        selo(c.status), data(c.atualizado_em),
      ]), '')),
    h('div', { class: 'cards so-movel' }, chamados.map((c) => cardChamado(c, admin))));
}
const iniciais = (u) => `${u.nome?.[0] || ''}${u.sobrenome?.[0] || ''}`.toUpperCase() || '?';

// Mostra "Status: A → B" como duas etiquetas coloridas; o resto do texto segue como foi escrito.
function textoAtualizacao(texto) {
  return String(texto).split('\n').map((l) => {
    const m = l.match(/^Status: (\w+) → (\w+)$/);
    return m ? h('div', { class: 'troca' }, selo(m[1]), h('span', { class: 'seta-troca' }, '→'), selo(m[2])) : h('div', {}, traduzir(l) || ' ');
  });
}

const telas = {
  async chamados() {
    const { chamados } = await api('chamados', null, { meus: 1 });
    let ativo = '';
    const lista = h('div', { class: 'cartao' });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por status' });
    const mostrar = () => {
      lista.replaceChildren(listaChamados(ativo ? chamados.filter((c) => c.status === ativo) : chamados));
      const itens = [['', 'Todos', chamados.length], ...Object.entries(STATUS).map(([k, v]) => [k, v, chamados.filter((c) => c.status === k).length])]
        .filter(([k, , n]) => !k || n > 0 || k === ativo);
      chips.replaceChildren(...itens.map(([k, nome, n]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === ativo),
        onclick: () => { ativo = k; mostrar(); } }, nome, h('small', {}, String(n)))));
    };
    mostrar();
    return [cabecalho('Meus chamados', h('a', { class: 'botao so-desktop', href: '#/novo' }, 'Abrir chamado')),
      chamados.length > 0 && chips, lista];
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
    if (erros.length) setTimeout(() => toast(`Chamado aberto, mas alguns anexos não foram enviados: ${erros.join(' ')}`), 300);
  }, ''))];
  },

  async chamado(id) {
    const { chamado: c, atualizacoes, anexos } = await api('chamado', null, { id });
    return [
      h('div', { class: 'hero', 'data-s': c.status },
        h('div', { class: 'hero-topo' }, h('span', { class: 'num' }, `Chamado #${c.id}`), selo(c.status)),
        h('h1', {}, c.titulo),
        h('div', { class: 'pilulas' }, [c.autor, `Ramal ${c.ramal}`, c.setor, c.filial, c.categoria].map((t) => h('span', { class: 'pilula' }, t))),
        h('p', { class: 'suave' }, `Aberto em ${data(c.criado_em)}`),
        h('p', { class: 'descricao' }, c.descricao)),
      h('div', { class: 'cartao' }, h('h2', {}, 'Anexos'),
        anexos.length ? anexos.map((a) => h('a', { class: 'anexo', href: `/api?r=anexo&id=${a.id}`, target: '_blank', rel: 'noopener' },
          icone('clipe', 20),
          h('span', { class: 'anexo-info' }, h('b', {}, a.nome), h('small', {}, `${tamanho(a.tamanho)} · ${a.autor_nome} · ${data(a.criado_em)}`))))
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
      h('div', { class: 'cartao historico' }, h('h2', {}, 'Histórico'),
        atualizacoes.map((a) => h('div', { class: 'linha' },
          h('div', { class: 'suave' }, `${a.autor_nome} · ${data(a.criado_em)}`), textoAtualizacao(a.texto)))),
    ];
  },

  async notificacoes() {
    const { notificacoes } = await api('notificacoes');
    if (notificacoes.some((n) => !n.lida)) { await api('notificacoes-lidas', {}); naoLidas = 0; topo(); }
    return [cabecalho('Notificações'), h('div', { class: 'lista-notif' },
      notificacoes.length ? notificacoes.map((n) => h('a', { class: n.lida ? 'notif' : 'notif nova', href: `#/chamado/${n.chamado_id}` },
        h('span', { class: 'ponto' }),
        h('span', { class: 'notif-texto' }, h('b', {}, n.texto), h('small', {}, quando(n.criado_em))),
        icone('seta', 18)))
        : h('div', { class: 'vazio-grande' }, icone('sino', 40), h('p', {}, 'Nenhuma notificação por enquanto.')))];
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
    const contar = () => Object.values(filtros).filter(Boolean).length;
    const badge = h('span', { class: 'contador' }, String(contar()));
    badge.hidden = !contar();
    const barra = h('form', { class: 'grade', onchange: (e) => {
      filtros[e.target.name] = e.target.value; badge.textContent = String(contar()); badge.hidden = !contar();
      carregar().catch((x) => resultado.replaceChildren(x.message));
    } },
    selecao('Filial', 'filial', opcoes.filiais, filtros.filial, 'Todas'),
    selecao('Setor', 'setor', opcoes.setores, filtros.setor, 'Todos'),
    selecao('Colaborador', 'autor', usuarios.map((u) => [u.id, `${u.nome} ${u.sobrenome}${u.excluido_em ? ' (excluído)' : ''}`]), filtros.autor, 'Todos'),
    selecao('Categoria', 'categoria', opcoes.categorias, filtros.categoria, 'Todas'),
    selecao('Status', 'status', Object.entries(STATUS), filtros.status, 'Todos'));
    // no celular os filtros ficam recolhidos para a lista aparecer logo; no computador ficam abertos
    const painelFiltros = h('details', { class: 'cartao filtros', open: !matchMedia('(max-width: 760px)').matches },
      h('summary', {}, icone('filtro', 20), 'Filtros', badge), barra);
    await carregar();
    const limpar = () => { filtros = {}; desenhar(); };
    barra.append(h('button', { type: 'button', class: 'claro so-movel', onclick: limpar }, 'Limpar filtros'));
    return [cabecalho('Todos os chamados', h('button', { class: 'claro so-desktop', onclick: limpar }, 'Limpar filtros')), painelFiltros, resultado];
  },

  async usuarios() {
    const resultado = h('div', { class: 'cartao' });
    let busca = 0;
    const carregar = async (q) => {
      const minha = ++busca;
      const { usuarios } = await api('usuarios', null, q ? { q } : {});
      if (minha !== busca) return;
      if (!usuarios.length) return resultado.replaceChildren(h('p', { class: 'suave vazio' }, 'Nenhum usuário encontrado.'));
      resultado.replaceChildren(
        h('div', { class: 'so-desktop' }, tabela(['Nome', 'Usuário', 'E-mail', 'Ramal', 'Setor', 'Filial', 'Perfil', 'Situação', 'Chamados', ''],
          usuarios.map((u) => [`${u.nome} ${u.sobrenome}`, u.usuario, u.email || '—', u.ramal, u.setor, u.filial, PERFIL[u.perfil],
            u.ativo ? 'Ativa' : 'Desativada', String(u.chamados), h('a', { href: `#/usuario/${u.id}` }, 'Gerenciar')]), '')),
        h('div', { class: 'cards so-movel' }, usuarios.map((u) => h('a', { class: 'card-usuario', href: `#/usuario/${u.id}` },
          h('span', { class: 'avatar-usuario' }, iniciais(u)),
          h('span', { class: 'corpo' },
            h('b', { class: 'nome' }, `${u.nome} ${u.sobrenome}`),
            h('small', {}, `Ramal ${u.ramal} · ${u.setor} · ${u.filial}`),
            h('span', { class: 'etiquetas' },
              h('span', { class: u.perfil === 'ADMIN' ? 'etq etq-admin' : 'etq' }, PERFIL[u.perfil]),
              h('span', { class: u.ativo ? 'etq etq-ok' : 'etq etq-off' }, u.ativo ? 'Ativa' : 'Desativada'),
              h('span', { class: 'etq' }, `${u.chamados} chamado${u.chamados === 1 ? '' : 's'}`))),
          icone('seta', 18)))));
    };
    await carregar('');
    return [cabecalho('Usuários', h('a', { class: 'botao', href: '#/usuario/novo' }, 'Cadastrar usuário')),
      h('input', { type: 'search', class: 'busca', placeholder: 'Buscar por nome, ramal ou setor', enterkeyhint: 'search', 'aria-label': 'Pesquisar usuários', oninput: (e) => carregar(e.target.value).catch(() => {}) }),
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
      cabecalho(`${u.nome} ${u.sobrenome}`, h('a', { class: 'so-desktop', href: '#/usuarios' }, '← Usuários')),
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
const TITULOS = { chamados: 'Meus chamados', novo: 'Novo chamado', chamado: 'Chamado', notificacoes: 'Notificações', painel: 'Painel TI',
  usuarios: 'Usuários', usuario: 'Usuário', auditoria: 'Registros', senha: 'Alterar senha' };
// telas internas: mostram "voltar" no lugar da marca
const SUBTELAS = { novo: '#/chamados', chamado: null, usuario: '#/usuarios', senha: null };
let anterior = '';
function voltar(padrao) {
  if (anterior && !/^#\/(novo|entrar|cadastro|inicio)/.test(anterior)) history.back();
  else ir(padrao || inicial());
}

// menu da conta (folha que sobe de baixo no celular)
function menuConta() {
  const item = (icon, texto, acao, extra) => h('button', { class: `item-menu ${extra || ''}`, onclick: () => { fechar(); acao(); } }, icone(icon, 22), texto);
  dialogo('Minha conta', h('div', {},
    h('div', { class: 'perfil-card' }, h('span', { class: 'avatar-grande' }, iniciais(eu)),
      h('div', {}, h('b', {}, `${eu.nome} ${eu.sobrenome || ''}`.trim()), h('div', { class: 'suave' }, `Ramal ${eu.ramal}${eu.setor ? ` · ${eu.setor}` : ''}${eu.filial ? ` · ${eu.filial}` : ''}`),
        h('span', { class: eu.perfil === 'ADMIN' ? 'etq etq-admin' : 'etq' }, PERFIL[eu.perfil]))),
    h('div', { class: 'menu-conta' },
      eu.perfil === 'ADMIN' && item('chamados', 'Meus chamados', () => ir('#/chamados')),
      eu.perfil === 'ADMIN' && item('mais', 'Abrir chamado', () => ir('#/novo')),
      itemAvisos(),
      item('chave', 'Alterar senha', () => ir('#/senha')),
      item('sair', 'Sair', sair, 'sair'))),
  []);
}

// "Avisos no celular": liga e desliga os avisos push neste aparelho
function itemAvisos() {
  const detalhe = h('small', {}, '');
  const botao = h('button', { class: 'item-menu' }, icone('sino', 22), h('span', { class: 'item-texto' }, 'Avisos no celular', detalhe));
  const mostrar = async () => {
    if (!pushSuportado()) {
      detalhe.textContent = ehIphone() && !instalado() ? 'No iPhone, instale o app na tela inicial para ativar' : 'Este navegador não permite avisos';
      botao.disabled = true; return;
    }
    const ligado = Notification.permission === 'granted' && !!(await inscricaoPush().catch(() => null));
    botao.dataset.ligado = ligado ? '1' : '';
    detalhe.textContent = ligado ? 'Ativados. Toque para desativar' : Notification.permission === 'denied' ? 'Bloqueados nas configurações do aparelho' : 'Desativados. Toque para ativar';
    botao.classList.toggle('ligado', ligado);
  };
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    try {
      if (botao.dataset.ligado) { await desativarPush(); toast('Avisos desativados neste aparelho.'); }
      else { await ativarPush(); toast('Avisos ativados! Você será avisado das atualizações.'); }
    } catch (e) { toast(e.message); }
    botao.disabled = false; mostrar();
  });
  mostrar();
  return botao;
}

// convite discreto (no celular, uma vez) para ligar os avisos
function faixaAvisos() {
  try { if (localStorage.getItem('lx_sem_convite_push')) return null; } catch { /* sem armazenamento: mostra */ }
  if (!eu || !pushSuportado() || Notification.permission !== 'default') return null;
  const faixa = h('div', { class: 'faixa-avisos so-movel' },
    icone('sino', 24),
    h('span', { class: 'faixa-texto' }, h('b', {}, 'Receber avisos no celular?'), h('small', {}, eu.perfil === 'ADMIN' ? 'Seja avisado quando abrirem um chamado.' : 'Seja avisado quando o TI atualizar seu chamado.')),
    h('button', { onclick: async (ev) => {
      ev.target.disabled = true;
      try { await ativarPush(); toast('Avisos ativados!'); faixa.remove(); } catch (e) { toast(e.message); ev.target.disabled = false; }
    } }, 'Ativar'),
    h('button', { class: 'claro faixa-fechar', 'aria-label': 'Agora não', onclick: () => {
      try { localStorage.setItem('lx_sem_convite_push', '1'); } catch { /* ignora */ }
      faixa.remove();
    } }, '×'));
  return faixa;
}

function topo() {
  const t = $('#topo'), abas = $('#abas');
  const dentro = !!eu && !eu.trocar_senha && !!eu.email;
  document.body.classList.toggle('com-app', dentro);
  if (!dentro) { t.replaceChildren(); abas.replaceChildren(); return; }
  const atual = location.hash.split('/')[1];
  const link = (rota, nome, extra) => h('a', { href: `#/${rota}`, class: rota === atual ? 'atual' : '' }, nome, extra);
  const sub = atual in SUBTELAS;
  t.replaceChildren(
    h('div', { class: 'so-desktop-bloco' }, marcaTopo(), h('nav', {},
      eu.perfil === 'ADMIN' && [link('painel', 'Painel TI'), link('usuarios', 'Usuários'), link('auditoria', 'Registros')],
      link('chamados', 'Meus chamados'),
      link('notificacoes', 'Notificações', naoLidas > 0 && h('span', { class: 'contador' }, String(naoLidas)))),
    h('div', { class: 'quem' }, `${eu.nome} · ramal ${eu.ramal}`, h('a', { href: '#/senha' }, 'Alterar senha'),
      h('button', { class: 'claro', onclick: sair }, 'Sair'))),
    // barra de app (celular)
    h('div', { class: 'barra-app' },
      sub ? h('button', { class: 'barra-voltar', 'aria-label': 'Voltar', onclick: () => voltar(SUBTELAS[atual]) }, icone('voltar', 26))
        : h('img', { class: 'barra-logo', src: 'grao-cafe.svg', alt: '', width: 30, height: 30 }),
      h('span', { class: 'barra-titulo' }, atual === 'usuario' && location.hash.endsWith('/novo') ? 'Novo usuário' : TITULOS[atual] || 'Chamados TI'),
      h('button', { class: 'avatar', 'aria-label': 'Minha conta', onclick: menuConta }, iniciais(eu))));

  // abas inferiores (celular)
  const aba = (rota, nome, icon, ativas = [rota]) => h('a', { href: `#/${rota}`, class: ativas.includes(atual) ? 'atual' : '', 'aria-current': ativas.includes(atual) ? 'page' : null },
    icone(icon, 24), h('span', {}, nome));
  const avisos = h('a', { href: '#/notificacoes', class: atual === 'notificacoes' ? 'atual' : '', 'aria-current': atual === 'notificacoes' ? 'page' : null },
    icone('sino', 24), h('span', {}, 'Avisos'), naoLidas > 0 && h('em', { class: 'selo-aba' }, naoLidas > 9 ? '9+' : String(naoLidas)));
  const conta = h('button', { type: 'button', onclick: menuConta }, icone('conta', 24), h('span', {}, 'Conta'));
  const novo = h('a', { href: '#/novo', class: `central${atual === 'novo' ? ' atual' : ''}`, 'aria-label': 'Abrir novo chamado' },
    h('span', { class: 'bolha' }, icone('mais', 28)), h('span', {}, 'Novo'));
  abas.replaceChildren(...(eu.perfil === 'ADMIN'
    ? [aba('painel', 'Painel', 'painel', ['painel', 'chamado']), aba('usuarios', 'Usuários', 'usuarios', ['usuarios', 'usuario']), novo, avisos, conta]
    : [aba('chamados', 'Chamados', 'chamados', ['chamados', 'chamado']), novo, avisos, conta]));
}

const inicial = () => (eu.perfil === 'ADMIN' ? '#/painel' : '#/chamados');
let destino = ''; // chamado que a pessoa tentou abrir (ex.: pelo aviso push) antes de entrar
function aposLogin() { const d = destino; destino = ''; ir(d || inicial()); contarNotificacoes(); sincronizarPush(); }

async function desenhar() {
  const minha = ++vez;
  const [, nome = '', parametro] = location.hash.split('/');
  fechar();
  let tela;
  if (!eu) { if (nome === 'chamado') destino = location.hash; tela = publicas[nome] || publicas.entrar; }
  else if (eu.trocar_senha) tela = telaSenha;
  else if (!eu.email) tela = telaEmail;
  else {
    tela = telas[nome] || (eu.perfil === 'ADMIN' && telasAdmin[nome]);
    if (!tela) return ir(inicial());
  }
  topo();
  const rota = location.hash.split('?')[0];
  const mudouDeTela = rota !== rotaAnterior;
  // se a tela demorar, mostra blocos "esqueleto" em vez de ficar em branco
  const espera = eu && mudouDeTela ? setTimeout(() => {
    if (minha === vez) $('#conteudo').replaceChildren(h('div', { class: 'esqueleto' }), h('div', { class: 'esqueleto' }), h('div', { class: 'esqueleto' }));
  }, 160) : 0;
  let conteudo;
  try { conteudo = await tela(parametro); }
  catch (e) { conteudo = h('p', { class: 'erro' }, e.message); }
  clearTimeout(espera);
  if (conteudo instanceof Element && conteudo.classList.contains('centro')) conteudo = [lxCanto(), conteudo];
  if (minha !== vez) return;
  const convite = ['chamados', 'painel'].includes(nome) ? faixaAvisos() : null;
  $('#conteudo').replaceChildren(...[convite, conteudo].flat().filter(Boolean));
  $('#conteudo').classList.toggle('entra', mudouDeTela);
  if (mudouDeTela) window.scrollTo(0, 0);
  rotaAnterior = rota;
}
let rotaAnterior = '';

// Puxar para atualizar (só em listas, no celular, com a tela no topo)
(function puxarParaAtualizar() {
  const LISTAS = ['chamados', 'painel', 'usuarios', 'notificacoes', 'auditoria'];
  const aviso = h('div', { id: 'puxar', 'aria-hidden': 'true' }, 'Puxe para atualizar');
  document.body.append(aviso);
  let y0 = null, dist = 0;
  addEventListener('touchstart', (e) => {
    const alvo = e.target;
    y0 = scrollY <= 0 && eu && LISTAS.includes(location.hash.split('/')[1]) && !$('#aviso').open && !alvo.closest('input,select,textarea,.chips') ? e.touches[0].clientY : null;
    dist = 0;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dist = Math.max(0, e.touches[0].clientY - y0);
    if (dist > 6) { aviso.style.setProperty('--d', `${Math.min(dist, 110) * 0.6}px`); aviso.classList.add('ativo'); aviso.classList.toggle('pronto', dist > 90); aviso.textContent = dist > 90 ? 'Solte para atualizar' : 'Puxe para atualizar'; }
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 == null) return;
    const atualizar = dist > 90; y0 = null;
    aviso.classList.remove('ativo', 'pronto');
    if (atualizar) { toast('Atualizando...'); await desenhar(); contarNotificacoes(); }
  }, { passive: true });
})();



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
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.ir && eu) ir(e.data.ir); }); // toque no aviso com o app aberto
  }
  sincronizarPush();
  window.addEventListener('hashchange', (e) => { try { anterior = new URL(e.oldURL).hash; } catch { anterior = ''; } desenhar(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) contarNotificacoes(); });
  setInterval(contarNotificacoes, 60000);
  desenhar();
  contarNotificacoes();
})();
