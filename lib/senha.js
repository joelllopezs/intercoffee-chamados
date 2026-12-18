const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const validar = (s) =>
  typeof s === 'string' && s.length >= 8 && Buffer.byteLength(s) <= 72;
const gerarHash = (s) => bcrypt.hash(s, 11);
const conferir = (s, h) => bcrypt.compare(s, h);
function temporaria() {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => alfabeto[crypto.randomInt(alfabeto.length)]).join('');
}
module.exports = { validar, gerarHash, conferir, temporaria };

/* force deploy */

