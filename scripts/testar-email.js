// Testa só o envio de e-mail, sem abrir chamado.  npm run testar-email -- voce@intercoffee.com.br
const { enviarTeste, modo } = require('../lib/email');

(async () => {
  const para = process.argv[2];
  if (!para || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(para)) {
    throw new Error('Uso: npm run testar-email -- voce@intercoffee.com.br');
  }
  console.log(`Enviando por ${modo() === 'graph' ? 'Microsoft 365' : 'Resend'} para ${para}...`);
  const ok = await enviarTeste(para);
  console.log(ok ? 'Enviado! Confira a caixa de entrada (e a pasta de spam).' : 'Falhou. Veja a mensagem acima.');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
