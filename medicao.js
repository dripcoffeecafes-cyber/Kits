// Medição da loja: Pixel_Blooming (Meta) e GA4 do grupo, os mesmos do www (grupo/01; sem Pixel novo).
// Código oficial de cada um, direto aqui, porque o GTM do www não está nas contas do grupo e não aceita eventos novos.
// Só mede no endereço público: no computador de teste e nas prévias, nada sai.
// Eventos: PageView/page_view (toda visita), ViewContent/view_item (abriu um kit), Contact/generate_lead (pediu pelo WhatsApp)
// e Purchase/purchase (pagou no site, depois da confirmação do Mercado Pago; uma vez por pedido).
(function () {
  var PIXEL = '37223558280621758';
  var GA4 = 'G-BEN4NNW1F8';
  window.medir = function () {};
  if (location.hostname !== 'kits.bloomingclub.com.br') return;

  // Pixel da Meta (código base oficial)
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
  document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', PIXEL);
  fbq('track', 'PageView');

  // GA4 (Google tag oficial)
  var g = document.createElement('script');
  g.async = true;
  g.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4;
  document.head.appendChild(g);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', GA4);

  // medir('kit' | 'pedido' | 'compra', { id, nome, valor, qtd, pedido }); valor em centavos, como em regras.js
  window.medir = function (tipo, d) {
    try {
      var valor = Math.round(Number(d.valor) || 0) / 100;
      var item = { item_id: d.id, item_name: d.nome, price: Math.round(valor * 100 / (d.qtd || 1)) / 100, quantity: d.qtd || 1 };
      if (tipo === 'kit') {
        fbq('track', 'ViewContent', { content_ids: [d.id], content_name: d.nome, content_type: 'product', value: valor, currency: 'BRL' });
        gtag('event', 'view_item', { currency: 'BRL', value: valor, items: [item] });
      } else if (tipo === 'pedido') {
        fbq('track', 'Contact', { content_ids: [d.id], content_name: d.nome, content_type: 'product', num_items: d.qtd, value: valor, currency: 'BRL' });
        gtag('event', 'generate_lead', { currency: 'BRL', value: valor, items: [item] });
      } else if (tipo === 'compra') {
        fbq('track', 'Purchase', { content_ids: [d.id], content_name: d.nome, content_type: 'product', num_items: d.qtd, value: valor, currency: 'BRL' }, { eventID: d.pedido });
        gtag('event', 'purchase', { transaction_id: d.pedido, currency: 'BRL', value: valor, items: [item] });
      }
    } catch (e) { /* a medição nunca atrapalha a loja */ }
  };
})();
