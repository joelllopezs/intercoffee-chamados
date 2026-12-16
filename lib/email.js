// Envio dos avisos por e-mail (API do Resend). Falha de e-mail nunca impede o chamado.
const { comSessao } = require('./db');

const STATUS = { ABERTO: 'Aberto', EM_ANDAMENTO: 'Em andamento', AGUARDANDO: 'Aguardando', RESOLVIDO: 'Resolvido', CANCELADO: 'Cancelado' };
const traduzir = (t) => t.replace(/^(Status: )(\w+) → (\w+)$/m, (_, p, a, b) => `${p}${STATUS[a] || a} → ${STATUS[b] || b}`);
const VALIDO = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;

// EMAIL_TI aceita um ou mais endereços separados por vírgula (até 5).
function equipe() {
  return String(process.env.EMAIL_TI || '').split(',').map((e) => e.trim().toLowerCase())
    .filter((e) => VALIDO.test(e)).slice(0, 5);
}

// Microsoft 365: Graph API com permissão de aplicativo (sem senha de usuário, sem SMTP).
let tokenGraph = { valor: '', ate: 0 };
async function obterTokenGraph() {
  if (tokenGraph.valor && Date.now() < tokenGraph.ate - 60000) return tokenGraph.valor;
  const { MS_TENANT_ID: tenant, MS_CLIENT_ID: cliente, MS_CLIENT_SECRET: segredo } = process.env;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cliente, client_secret: segredo, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`Microsoft recusou o login do aplicativo (${r.status}): ${await r.text()}`);
  const d = await r.json();
  tokenGraph = { valor: d.access_token, ate: Date.now() + d.expires_in * 1000 };
  return tokenGraph.valor;
}

async function enviarGraph({ to, subject, text }) {
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${process.env.MS_REMETENTE}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await obterTokenGraph()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: { subject, body: { contentType: 'Text', content: text }, toRecipients: to.map((address) => ({ emailAddress: { address } })) },
      saveToSentItems: false,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 401) tokenGraph = { valor: '', ate: 0 };
  if (!r.ok) console.warn(`E-mail "${subject}" recusado pelo Microsoft 365 (${r.status}): ${await r.text()}`);
  return r.ok;
}

async function enviarResend({ to, subject, text }) {
  const resposta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_REMETENTE, to, subject, text }),
    signal: AbortSignal.timeout(5000),
  });
  if (!resposta.ok) console.warn(`E-mail "${subject}" recusado (${resposta.status}): ${await resposta.text()}`);
  return resposta.ok;
}

// Microsoft 365 tem prioridade; Resend é a alternativa.
function modo() {
  const e = process.env;
  if (e.MS_TENANT_ID && e.MS_CLIENT_ID && e.MS_CLIENT_SECRET && VALIDO.test(e.MS_REMETENTE || '')) return 'graph';
  if (e.RESEND_API_KEY && e.EMAIL_REMETENTE) return 'resend';
  return null;
}

async function enviarPendentes() {
  const via = modo();
  if (!via) return console.warn('E-mail não enviado: configure o Microsoft 365 (MS_*) ou o Resend no .env.');
  const enviar = via === 'graph' ? enviarGraph : enviarResend;
  const app = process.env.APP_URL;
  const link = (id) => (app ? `\n\nVer chamado: ${app.replace(/\/$/, '')}/#/chamado/${id}` : '');
  const inicio = Date.now();
  const cabe = () => Date.now() - inicio < 8000; // o restante sai na próxima atualização
  try {
    const centro = equipe();
    // com o e-mail central ligado, os admins não recebem cópia individual
    const fila = await comSessao('', (q) => q('select * from email_reservar($1)', [centro.length > 0]));
    for (const aviso of fila) {
      if (!cabe()) break;
      const ok = await enviar({
        to: [aviso.email], subject: aviso.assunto,
        text: `Olá, ${aviso.nome}.\n\n${aviso.assunto}\n\n${traduzir(aviso.detalhe || '')}${link(aviso.chamado_id)}\n\nLopeX Desk`,
      });
      if (ok) await comSessao('', (q) => q('select email_enviado($1)', [aviso.id]));
    }
    if (centro.length) {
      const filaTi = await comSessao('', (q) => q('select * from email_reservar_ti()'));
      for (const aviso of filaTi) {
        if (!cabe()) break;
        const ok = await enviar({
          to: centro, subject: aviso.assunto,
          text: `${aviso.assunto}\n\n${traduzir(aviso.detalhe || '')}${link(aviso.chamado_id)}\n\nLopeX Desk`,
        });
        if (ok) await comSessao('', (q) => q('select email_enviado_ti($1)', [aviso.id]));
      }
    }
  } catch (e) {
    console.warn('Falha ao enviar e-mail:', e.message);
  }
}
// Usado por "npm run testar-email": manda uma mensagem de teste pelo envio configurado.
async function enviarTeste(para) {
  const via = modo();
  if (!via) throw new Error('Nenhum envio configurado no .env (MS_* para Microsoft 365, ou RESEND_*).');
  const enviar = via === 'graph' ? enviarGraph : enviarResend;
  return enviar({ to: [para], subject: 'Teste do LopeX Desk', text: 'Se você recebeu esta mensagem, o envio de e-mails está funcionando.\n\nLopeX Desk' });
}

module.exports = { enviarPendentes, enviarTeste, modo };
