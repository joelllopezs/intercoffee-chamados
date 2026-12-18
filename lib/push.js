// Avisos push no celular (Web Push). Complemento do e-mail: falha de push nunca impede o chamado.
// Quem recebe: o colaborador que abriu o chamado (quando o TI atualiza) e os admins (quando abrem um chamado novo).
// Isso já vem pronto da tabela de notificações; aqui só se envia.
// web-push 4.x é um pacote ESM: carregar com require() derruba a função inteira em runtimes sem
// suporte a require(esm) (erro 500 em TODAS as rotas). Por isso o import é dinâmico e só ocorre quando o push é usado.
let webpush;
const carregar = async () => (webpush ??= await import('web-push'));
const { comSessao } = require('./db');

const STATUS = { ABERTO: 'Aberto', EM_ANDAMENTO: 'Em andamento', AGUARDANDO: 'Aguardando', RESOLVIDO: 'Resolvido', CANCELADO: 'Cancelado' };
// o serviço de push é sempre um destes: impede que alguém mande o servidor chamar um endereço qualquer
const SERVICOS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

let enviarUma = async (inscricao, carga) => (await carregar()).sendNotification(inscricao, carga, { TTL: 3600, urgency: 'high', timeout: 5000 });
let pronto = false;

async function configurar() {
  if (pronto) return true;
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  const primeiroEmail = String(process.env.EMAIL_TI || '').split(',')[0].trim();
  const assunto = process.env.VAPID_ASSUNTO || process.env.APP_URL || (primeiroEmail && `mailto:${primeiroEmail}`);
  if (pub && priv && assunto) {
    try { (await carregar()).setVapidDetails(assunto, pub, priv); pronto = true; }
    catch (e) { console.warn('Avisos push desligados (chaves VAPID inválidas):', e.message); }
  }
  return pronto;
}
const chavePublica = async () => ((await configurar()) ? process.env.VAPID_PUBLIC_KEY : null);

// valida o que o navegador envia ao se inscrever
function inscricaoValida(endpoint, chaves) {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:' || endpoint.length > 1000 || !SERVICOS.test(u.hostname)) return false;
  } catch { return false; }
  return /^[A-Za-z0-9_-]{60,120}$/.test(chaves?.p256dh || '') && /^[A-Za-z0-9_-]{16,40}$/.test(chaves?.auth || '');
}

// título e texto curtos: o que aparece na tela bloqueada
function montar(aviso) {
  const novo = /^Novo chamado #(\d+) de (.+?): (.*)$/s.exec(aviso.texto);
  if (novo) return { titulo: `Novo chamado #${novo[1]}`, corpo: `${novo[2]}: ${novo[3]}`.slice(0, 140) };
  const status = /^Status: (\w+) → (\w+)$/m.exec(aviso.detalhe || '');
  const titulo = (/^O TI atualizou o chamado #\d+: (.*)$/s.exec(aviso.texto) || [])[1] || aviso.texto;
  return {
    titulo: `Chamado #${aviso.chamado_id} atualizado`,
    corpo: (status ? `${STATUS[status[1]] || status[1]} → ${STATUS[status[2]] || status[2]}\n` : '') + titulo.slice(0, 120),
  };
}

async function enviarPush() {
  try {
    if (!(await configurar())) return;
    const fila = await comSessao('', (q) => q('select * from push_reservar()'));
    await Promise.all(fila.map(async (a) => {
      const { titulo, corpo } = montar(a);
      const carga = JSON.stringify({ titulo, corpo, url: `/#/chamado/${a.chamado_id}`, tag: `chamado-${a.chamado_id}` });
      try {
        await enviarUma({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, carga);
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { // aparelho desinstalou ou revogou a permissão
          await comSessao('', (q) => q('select push_expirada($1)', [a.inscricao_id])).catch(() => {});
        } else console.warn(`Push recusado (${e.statusCode || e.code || e.message})`);
      }
    }));
  } catch (e) {
    console.warn('Falha ao enviar push:', e.message);
  }
}

module.exports = {
  enviarPush, chavePublica, inscricaoValida, montar,
  __trocarEnvio: (f) => { enviarUma = f; }, // só para testes
};
