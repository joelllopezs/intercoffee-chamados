'use strict';
// Botão "Instalar app" (computador e celular).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
(() => {
  const botao = document.querySelector('#instalar');
  const aberto = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let pedido = null;
  // Chrome e Edge avisam quando dá para instalar
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e; botao.hidden = false; });
  addEventListener('appinstalled', () => { botao.hidden = true; });
  // iPhone e iPad não têm esse aviso: mostramos o passo a passo
  if (ios && !aberto) botao.hidden = false;
  botao.addEventListener('click', async () => {
    if (pedido) { pedido.prompt(); await pedido.userChoice; pedido = null; botao.hidden = true; return; }
    const d = document.querySelector('#aviso');
    const item = (t) => Object.assign(document.createElement('li'), { textContent: t });
    const lista = document.createElement('ol');
    lista.append(item('Toque no botão Compartilhar do navegador.'), item('Escolha “Adicionar à Tela de Início”.'), item('Toque em “Adicionar”.'));
    const ok = Object.assign(document.createElement('button'), { textContent: 'Entendi', onclick: () => d.close() });
    d.replaceChildren(Object.assign(document.createElement('h2'), { textContent: 'Instalar no iPhone' }), lista, ok);
    d.showModal();
  });
})();
