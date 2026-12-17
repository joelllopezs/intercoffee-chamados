// Armazenamento dos anexos: Vercel Blob (loja PRIVADA). Sem Blob configurado, usa a pasta .anexos/ (só para testes locais).
const fs = require('fs/promises');
const path = require('path');

const noVercelBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const pasta = () => path.resolve(process.env.ANEXOS_PASTA || path.join(__dirname, '../.anexos'));

function disponivel() {
  return noVercelBlob() || !process.env.VERCEL;
}

async function guardar(caminho, buffer, tipo) {
  if (noVercelBlob()) {
    const { put } = require('@vercel/blob');
    await put(caminho, buffer, { access: 'private', contentType: tipo, addRandomSuffix: false, allowOverwrite: false });
    return;
  }
  const destino = path.join(pasta(), caminho);
  await fs.mkdir(path.dirname(destino), { recursive: true });
  await fs.writeFile(destino, buffer, { flag: 'wx' });
}

// Devolve um ReadableStream (web) com o conteúdo, ou null.
async function ler(caminho) {
  if (noVercelBlob()) {
    const { get } = require('@vercel/blob');
    const r = await get(caminho, { access: 'private' });
    return r?.statusCode === 200 ? r.stream : null;
  }
  try {
    const dados = await fs.readFile(path.join(pasta(), caminho));
    return new Response(dados).body;
  } catch { return null; }
}

async function apagar(caminho) {
  if (noVercelBlob()) return require('@vercel/blob').del(caminho);
  await fs.rm(path.join(pasta(), caminho), { force: true });
}

module.exports = { disponivel, guardar, ler, apagar };
