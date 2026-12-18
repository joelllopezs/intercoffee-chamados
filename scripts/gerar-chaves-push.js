// Gera o par de chaves VAPID dos avisos push.  npm run chaves-push
// Copie as duas linhas para o .env e para as variáveis da Vercel. Guarde a privada em segredo.
const webpush = require('web-push');
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log('Cole no .env e nas variáveis de ambiente da Vercel:\n');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('\nOpcional: VAPID_ASSUNTO=mailto:ti@intercoffee.com.br (sem isso, usa o APP_URL ou o primeiro EMAIL_TI).');
console.log('Não troque as chaves depois de em uso: os aparelhos inscritos precisariam ativar os avisos de novo.');
