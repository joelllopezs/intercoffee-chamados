const readline = require('readline');
let rl, mudo = false;
function perguntar(texto, variavel, oculto) {
  if (process.env[variavel]) return Promise.resolve(process.env[variavel]);
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const escrever = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (s) => { if (!mudo) escrever(s); };
  }
  return new Promise((ok) => {
    rl.question(texto, (r) => { if (mudo) { mudo = false; process.stdout.write('\n'); } ok(r.trim()); });
    mudo = Boolean(oculto);
  });
}
const fechar = () => rl?.close();
module.exports = { perguntar, fechar };
