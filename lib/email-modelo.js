// Modelo visual dos e-mails (HTML compatível com Outlook/Gmail: tabelas e estilos inline).
const ASSINATURA = 'Equipe TI - Intercoffee';

const STATUS = {
  ABERTO:       { nome: 'Aberto',       fundo: '#e4eef7', texto: '#2d6189', borda: '#2d6189' },
  EM_ANDAMENTO: { nome: 'Em andamento', fundo: '#fbeed3', texto: '#8a5d00', borda: '#c98a0a' },
  AGUARDANDO:   { nome: 'Aguardando',   fundo: '#efe6f3', texto: '#6a3f86', borda: '#8a5fa8' },
  RESOLVIDO:    { nome: 'Resolvido',    fundo: '#e1f0e3', texto: '#2f6b38', borda: '#3b7343' },
  CANCELADO:    { nome: 'Cancelado',    fundo: '#f3e0dd', texto: '#a63328', borda: '#a63328' },
};
const nomeStatus = (c) => (STATUS[c] ? STATUS[c].nome : c);
const CAMPOS = /^(Colaborador|Setor|Categoria): (.+)$/;
const FONTE = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;";

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Separa o "detalhe" salvo no banco em: mudança de status, mudança de categoria, campos e texto livre.
function analisar(detalhe) {
  let de = null; let para = null; let categoria = null;
  const restantes = [];
  for (const linha of String(detalhe || '').replace(/\r/g, '').split('\n')) {
    let m;
    if (!para && (m = linha.match(/^Status: (\w+) → (\w+)$/))) { de = m[1]; para = m[2]; continue; }
    if (!categoria && (m = linha.match(/^Categoria: (.+) → (.+)$/))) { categoria = { de: m[1], para: m[2] }; continue; }
    restantes.push(linha);
  }
  const campos = []; const blocos = [];
  for (const bloco of restantes.join('\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
    const linhas = bloco.split('\n');
    if (linhas.every((l) => CAMPOS.test(l))) linhas.forEach((l) => campos.push(l.match(CAMPOS).slice(1, 3)));
    else blocos.push(bloco);
  }
  return { de, para, categoria, campos, blocos };
}

const pilula = (codigo, forte) => {
  const s = STATUS[codigo] || { nome: codigo, fundo: '#ece3d7', texto: '#755f4d', borda: '#755f4d' };
  return forte
    ? `<span style="display:inline-block;padding:7px 18px;border-radius:999px;background:${s.texto};color:#ffffff;font-size:15px;font-weight:700;letter-spacing:.2px;">${esc(s.nome)}</span>`
    : `<span style="display:inline-block;padding:5px 14px;border-radius:999px;background:#ece3d7;color:#755f4d;font-size:13px;font-weight:600;text-decoration:line-through;">${esc(s.nome)}</span>`;
};

function blocoStatus(a) {
  if (!a.para) return '';
  const s = STATUS[a.para] || { fundo: '#ece3d7', borda: '#755f4d' };
  const seta = a.de ? `${pilula(a.de, false)} <span style="color:#755f4d;font-size:18px;padding:0 6px;">&rarr;</span> ` : '';
  return `<tr><td style="padding:0 32px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${s.fundo};border-left:5px solid ${s.borda};border-radius:8px;">
      <tr><td style="padding:16px 20px;${FONTE}">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;color:#755f4d;text-transform:uppercase;margin-bottom:10px;">Status do chamado</div>
        <div style="line-height:2;">${seta}${pilula(a.para, true)}</div>
      </td></tr>
    </table></td></tr>`;
}

function blocoCampos(a) {
  const linhas = [...a.campos];
  if (a.categoria) linhas.push(['Categoria', `${a.categoria.de} → ${a.categoria.para}`]);
  if (!linhas.length) return '';
  const itens = linhas.map(([k, v]) => `<tr>
      <td style="padding:6px 16px 6px 0;font-size:13px;color:#755f4d;white-space:nowrap;vertical-align:top;${FONTE}">${esc(k)}</td>
      <td style="padding:6px 0;font-size:15px;color:#2e1d13;line-height:1.6;${FONTE}">${esc(v)}</td></tr>`).join('');
  return `<tr><td style="padding:12px 32px 4px;"><table role="presentation" cellpadding="0" cellspacing="0">${itens}</table></td></tr>`;
}

function blocoTexto(a) {
  if (!a.blocos.length) return '';
  const paragrafos = a.blocos.map((b) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.75;color:#2e1d13;${FONTE}">${esc(b).replace(/\n/g, '<br>')}</p>`).join('');
  const rotulo = a.para || a.categoria ? 'Mensagem do TI' : 'Detalhes';
  return `<tr><td style="padding:16px 32px 4px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;color:#755f4d;text-transform:uppercase;margin-bottom:10px;${FONTE}">${rotulo}</div>
    <div style="border-left:3px solid #d59a5f;padding:2px 0 0 16px;">${paragrafos}</div></td></tr>`;
}

// { nome?, assunto, detalhe, chamadoId?, url? } -> { html, text }
function montarEmail({ nome, assunto, detalhe, chamadoId, url }) {
  const a = analisar(detalhe);
  const saudacao = nome
    ? `<p style="margin:0 0 6px;font-size:15px;color:#755f4d;${FONTE}">Olá, ${esc(nome)}.</p>` : '';
  const botao = url ? `<tr><td style="padding:20px 32px 8px;">
      <a href="${esc(url)}" style="display:inline-block;background:#8b5129;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 28px;border-radius:8px;${FONTE}">Ver chamado</a></td></tr>` : '';
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#f1e7da;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1e7da;"><tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fffaf3;border:1px solid #dbc8b2;border-radius:12px;overflow:hidden;">
    <tr><td style="background:#2b1a11;padding:18px 32px;border-bottom:4px solid #d59a5f;${FONTE}">
      <span style="font-size:13px;font-weight:700;letter-spacing:2px;color:#f6e9d8;text-transform:uppercase;">${chamadoId ? `Chamado #${esc(chamadoId)}` : 'Chamados de TI'}</span>
    </td></tr>
    <tr><td style="padding:28px 32px 18px;${FONTE}">${saudacao}
      <h1 style="margin:0;font-size:21px;line-height:1.4;color:#2b1a11;font-weight:700;${FONTE}">${esc(assunto)}</h1>
    </td></tr>
    ${blocoStatus(a)}${blocoCampos(a)}${blocoTexto(a)}${botao}
    <tr><td style="padding:28px 32px 26px;">
      <div style="border-top:1px solid #dbc8b2;padding-top:18px;font-size:14px;font-weight:600;color:#755f4d;text-align:center;${FONTE}">${ASSINATURA}</div>
    </td></tr>
  </table>
</td></tr></table></body></html>`;

  // texto simples: alternativa para quem lê e-mail sem HTML
  const original = String(detalhe || '').replace(/^(Status: )(\w+) → (\w+)$/m, (_, p, x, y) => `${p}${nomeStatus(x)} → ${nomeStatus(y)}`);
  const text = `${nome ? `Olá, ${nome}.\n\n` : ''}${assunto}\n\n${original}${url ? `\n\nVer chamado: ${url}` : ''}\n\n${ASSINATURA}`;
  return { html, text };
}

module.exports = { montarEmail, ASSINATURA };
