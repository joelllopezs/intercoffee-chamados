// Servidor local (alternativa ao "vercel dev"): npm run dev
const http = require('http');
const fs = require('fs');
const path = require('path');
const api = require('../api');
const cabecalhos = require('../vercel.json').headers[0].headers;

process.env.COOKIE_INSEGURO = '1'; // somente local (http)
const raiz = path.join(__dirname, '../public');
const tipos = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

http.createServer((req, res) => {
  for (const c of cabecalhos) res.setHeader(c.key, c.value);
  const caminho = new URL(req.url, 'http://x').pathname;
  if (caminho === '/api') {
    let corpo = '';
    req.on('data', (p) => { corpo += p; if (corpo.length > 4.5e6) req.destroy(); });
    req.on('end', () => {
      try { req.body = corpo ? JSON.parse(corpo) : {}; } catch { req.body = {}; }
      api(req, res);
    });
    return;
  }
  const arquivo = path.join(raiz, caminho === '/' ? 'index.html' : path.normalize(caminho));
  fs.readFile(arquivo, (erro, dados) => {
    if (erro) { res.statusCode = 404; return res.end('Não encontrado'); }
    res.setHeader('Content-Type', `${tipos[path.extname(arquivo)] || 'application/octet-stream'}; charset=utf-8`);
    res.end(dados);
  });
}).listen(process.env.PORT || 3000, () => console.log(`http://localhost:${process.env.PORT || 3000}`));
