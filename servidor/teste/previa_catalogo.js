// Prévia do catálogo PDF com os dados reais, sem publicar: roda no navegador, na página da loja (gerada a partir de painel.js e painel.css).

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dinheiro = c => (c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const API='https://kits.cafes-a81.workers.dev';
const d = await (await fetch(API+'/api/catalogo',{cache:'no-store'})).json();
const SELOS = {"kit-pausa-especial": "Café da manhã", "kit-natal-pratico": "Lembrança & amigo secreto", "kit-degustacao-dupla-de-cafes": "Para quem já prepara em casa", "kit-prensa-caneca": "Para começar na prensa", "kit-cafe-a-dois": "Para compartilhar", "kit-prensa-medida-certa": "Preparo na medida", "kit-ceramica-afeto": "Cerâmica artesanal", "kit-ritual-precisao": "Para quem ama o ritual", "kit-ceramica-medida-certa": "Cerâmica artesanal", "kit-ritual-coado-para-dois": "Para compartilhar", "kit-completo-blooming-club": "O presente definitivo"};
const prods = new Map();
for (const k of d.kits) for (const p of [...k.itens, ...k.opcionais]) if (!prods.has(p.id)) prods.set(p.id, { id:p.id, nome:p.nome, preco:p.preco||0, moagem:p.moagem, fotoUrl:p.foto });
const E = { dados: {
  kits: d.kits.map(k => ({ id:k.id, nome:k.nome, texto:k.texto||'', selo:SELOS[k.id]||'', naLoja:true, foto:true, fotoUrl:k.foto.url, preco:k.preco,
    itens:k.itens.map(i=>({produto:i.id,qtd:i.qtd})), opcionais:k.opcionais.map(o=>({produto:o.id})) })),
  produtos:[...prods.values()], site:d.site, lugares:[{id:'capaLarga',padrao:location.origin+'/img/F0612-largo.webp'}] } };
const precoKit = k => k.preco;
const produto = id => prods.get(id);
const CAT_WHATS = '(54) 99708-1666', CAT_SITE = 'kits.bloomingclub.com.br';
const CAT_WHATS_URL = 'https://wa.me/5554997081666', CAT_UTM = 'utm_source=catalogo&utm_medium=pdf';
const CAT_DRIP = 'driplabel.bloomingclub.com.br', CAT_INSTA = '@bloomingclubcafes';
const kitsDaLoja = () => E.dados.kits.filter(k => k.naLoja && k.foto && precoKit(k) != null);
const emGrupos = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));
const linkKit = k => `https://${CAT_SITE}/?${CAT_UTM}#kit/${encodeURIComponent(k.id)}`;
// Descrição inteira (Adriano, 14/12: nada cortado); linhas que começam com * viram observação em letra menor
const descricaoDoKit = t => {
  const partes = String(t || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const texto = partes.filter(x => !x.startsWith('*')).map(esc).join(' ');
  const obs = partes.filter(x => x.startsWith('*')).map(x => `<small>${esc(x.replace(/^\*\s*/, ''))}</small>`).join('');
  return texto || obs ? `<p class="cat-card-texto">${texto}${obs}</p>` : '';
};
// Fotos dos kits no catálogo (Adriano, 14/12): quando a foto não estava no formato, o painel completou as sobras
// com a própria foto desfocada e escurecida. No catálogo isso parece mancha: medimos a nitidez de cada linha e coluna,
// cortamos só as faixas desfocadas das bordas e a foto entra inteira, com moldura fina. Na capa, só fotos sem faixa.
async function carregarFoto(url) {
  const im = new Image(); im.crossOrigin = 'anonymous'; im.src = url; await im.decode(); return im;
}
function parteNitida(im) {
  const W = 150, H = Math.round(150 * im.naturalHeight / im.naturalWidth);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const L = (x, y) => { const i = (y * W + x) * 4; return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; };
  const lap = (x, y) => Math.abs(4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1));
  const linhas = [], colunas = [];
  for (let y = 1; y < H - 1; y++) { let t = 0; for (let x = 1; x < W - 1; x++) t += lap(x, y); linhas.push(t / (W - 2)); }
  for (let x = 1; x < W - 1; x++) { let t = 0; for (let y = 1; y < H - 1; y++) t += lap(x, y); colunas.push(t / (H - 2)); }
  // faixa da borda com nitidez abaixo de 35% da nitidez típica da foto; só conta se tiver 3% ou mais, e no máximo 35%
  const faixa = a => {
    const corte = [...a].sort((p, q) => p - q)[Math.floor(a.length * 0.6)] * 0.35, max = Math.floor(a.length * 0.35);
    let i = 0, j = 0;
    while (i < max && a[i] < corte) i++;
    while (j < max && a[a.length - 1 - j] < corte) j++;
    const min = a.length * 0.03;
    return [i >= min ? (i + 1) / (a.length + 2) : 0, j >= min ? (j + 1) / (a.length + 2) : 0];
  };
  const [cima, baixo] = faixa(linhas), [esq, dir] = faixa(colunas);
  return { x: esq, y: cima, w: 1 - esq - dir, h: 1 - cima - baixo, limpa: !(cima || baixo || esq || dir) };
}
function jpeg(im, r, lado) {
  const sw = im.naturalWidth * r.w, sh = im.naturalHeight * r.h, k = Math.min(1, lado / Math.max(sw, sh));
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d').drawImage(im, im.naturalWidth * r.x, im.naturalHeight * r.y, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}
// kit.id -> { url (só a parte nítida, leve), limpa (sem faixa desfocada), inteira (a foto toda, leve, para a capa) }
async function fotosDoCatalogo(kits) {
  const fotos = new Map();
  await Promise.all(kits.map(async k => {
    try {
      const im = await carregarFoto(k.fotoUrl), r = parteNitida(im);
      fotos.set(k.id, { url: jpeg(im, r, 1100), limpa: r.limpa, inteira: jpeg(im, { x: 0, y: 0, w: 1, h: 1 }, 1100) });
    } catch { fotos.set(k.id, { url: k.fotoUrl, limpa: false, inteira: k.fotoUrl }); }
  }));
  return fotos;
}
function montarCatalogo(comPreco, fotos = new Map()) {
  const kits = kitsDaLoja().sort((a, b) => precoKit(a) - precoKit(b));
  const fotoDo = k => fotos.get(k.id)?.url || k.fotoUrl;
  const cookie = E.dados.produtos.find(p => /cookie/i.test(p.nome) && p.preco > 0);
  // Capa (Adriano, 14/12): uma foto só, a do kit mais completo sem faixa desfocada, inteira (3:4), com a moldura dos
  // cards, sobre uma faixa verde que avança no creme. Não há foto deitada de kit: a da capa do site é em pé com desfoque.
  const maisCompleto = [...kits].reverse().find(k => fotos.get(k.id)?.limpa) || kits[kits.length - 1];
  const capaFoto = maisCompleto ? (fotos.get(maisCompleto.id)?.inteira || maisCompleto.fotoUrl) : '';
  const seta = '<span aria-hidden="true">→</span>';
  const cabeca = n => `<header class="cat-cabeca"><span>Blooming Club • Kits de Presente</span><span>${n}</span></header>`;

  const capa = `<section class="cat-pag cat-capa">
      <div class="cat-capa-topo">
        <div class="cat-capa-barra"><img class="cat-logo" src="logo.svg" alt="Blooming Club Cafés Especiais"><span class="cat-pilula-cheia">Kits de Presente</span></div>
        <h1>Presente bom tem cheiro de café.</h1>
        <p class="cat-capa-sub">Kits com cafés especiais acima de 85 pontos, xícaras e acessórios. A gente monta, coloca o seu cartão sem custo e entrega.</p>
        <ul class="cat-capa-pilulas"><li>Cafés acima de 85 pontos</li><li>Deixe o kit do seu jeito</li><li>Cartão sem custo</li><li>Entrega agendada em Erechim</li></ul>
      </div>
      <div class="cat-capa-foto">
        <div class="cat-capa-legenda"><p>Escolha o kit, deixe do seu jeito e a gente entrega.</p><a href="https://${CAT_SITE}/?${CAT_UTM}">${CAT_SITE}</a></div>
        ${capaFoto ? `<div class="cat-capa-moldura"><img src="${esc(capaFoto)}" alt=""></div>` : ''}
      </div>
    </section>`;

  const itensDoKit = k => k.itens.map(it => ({ it, p: produto(it.produto) })).filter(x => x.p)
    .map(({ it, p }) => `<li>${it.qtd > 1 ? `${it.qtd}× ` : ''}${esc(p.nome)}${p.moagem ? ' <small>(em grãos ou moído)</small>' : ''}</li>`).join('');
  const card = k => `<article class="cat-card">
      <div class="cat-card-foto"><img src="${esc(fotoDo(k))}" alt=""></div>
      <div class="cat-card-corpo">
        ${k.selo ? `<p class="cat-selo">${esc(k.selo)}</p>` : ''}
        <h2>${esc(k.nome)}</h2>
        ${descricaoDoKit(k.texto)}
        <p class="cat-rotulo">O que vem no kit:</p>
        <ul class="cat-itens">${itensDoKit(k)}</ul>
        <div class="cat-card-pe">
          ${comPreco ? `<b class="cat-preco">${dinheiro(precoKit(k))}</b>` : '<b class="cat-preco cat-consulta">Valor sob consulta</b>'}
          <a class="cat-link" href="${esc(linkKit(k))}">Personalizar no site ${seta}</a>
        </div>
      </div>
    </article>`;

  const blocoJeito = `<div class="cat-bloco cat-jeito">
      <h3>Deixe do seu jeito</h3>
      <p>Você escolhe a moagem de cada café: em grãos ou moído para o seu método de preparo. Nos kits personalizáveis, dá para tirar ou acrescentar itens no site${comPreco ? ', e o valor se ajusta' : ''}.</p>
      ${cookie ? `<div class="cat-cookie">${cookie.fotoUrl ? `<img src="${esc(cookie.fotoUrl)}" alt="">` : ''}<div><b>Cookie Cup</b><span>A xícara comestível de cookie: dá para incluir em qualquer kit.${comPreco ? ` <strong>+ ${dinheiro(cookie.preco)}</strong>` : ''}</span></div></div>` : ''}
    </div>`;
  const blocoComo = `<div class="cat-bloco cat-como">
      <h3>Como funciona</h3>
      <ol class="cat-passos"><li><b>1</b><span>Escolha o kit</span></li><li><b>2</b><span>Escreva a mensagem do seu cartão, sem custo</span></li><li><b>3</b><span>Receba com entrega agendada em Erechim, retire na Blooming ou receba em outra cidade</span></li></ol>
    </div>`;
  const blocosFim = comoJaFoi => `${blocoJeito}${comoJaFoi ? '' : blocoComo}
    <div class="cat-bloco cat-empresas">
      <h3>Para empresas e datas especiais</h3>
      <p>Kits corporativos personalizados para clientes, equipe e eventos: combinamos quantidade, entrega e prazo pelo WhatsApp. Para drip coffee com a marca da sua empresa, conheça a Drip Coffee Label: <a href="https://${CAT_DRIP}/?${CAT_UTM}">${CAT_DRIP}</a>.</p>
    </div>
    <footer class="cat-contato">
      <h3>Vamos montar o seu presente?</h3>
      <a class="cat-botao" href="${CAT_WHATS_URL}?text=${encodeURIComponent('Olá! Vi o catálogo de kits de presente e quero fazer um pedido.')}">Pedir pelo WhatsApp ${seta}</a>
      <div class="cat-contato-linhas"><span>${CAT_WHATS}</span><a href="https://www.instagram.com/bloomingclubcafes/">${CAT_INSTA}</a><a href="https://${CAT_SITE}/?${CAT_UTM}">${CAT_SITE}</a></div>
    </footer>`;

  const grupos = emGrupos(kits, 2);
  const sobra = kits.length % 2 === 1;   // número ímpar de kits: o "Como funciona" ocupa o lugar vazio
  let n = 1;
  const vitrine = grupos.map(g => `<section class="cat-pag cat-vitrine">${cabeca(++n)}
      <div class="cat-cards">${g.map(card).join('')}${g.length === 1 ? `<div class="cat-card cat-card-bloco">${blocoComo}</div>` : ''}</div>
    </section>`).join('');
  const fim = `<section class="cat-pag cat-fim">${cabeca(++n)}<div class="cat-fim-corpo">${blocosFim(sobra)}</div></section>`;
  return { html: capa + vitrine + fim, kits: kits.length };
}
// Refaz a foto em JPEG com o lado maior em até `lado` px (SVG e fotos que não dá para ler ficam como estão)
async function fotoLeve(img, lado) {
  try {
    if (!img.naturalWidth || /\.svg($|\?)/.test(img.src) || img.src.startsWith('data:')) return;
    let fonte = img;
    if (new URL(img.src).origin !== location.origin) {   // foto da loja (GitHub Pages libera a leitura)
      fonte = new Image(); fonte.crossOrigin = 'anonymous'; fonte.src = img.src;
      await fonte.decode();
    }
    const k = Math.min(1, lado / Math.max(fonte.naturalWidth, fonte.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(fonte.naturalWidth * k); c.height = Math.round(fonte.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(fonte, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.84);
    await new Promise(r => { img.onload = img.onerror = r; img.src = url; });
  } catch { /* fica a foto original */ }
}
// Kit com muitos itens ou nome longo: diminui um pouco as letras do card até caber; se ainda não couber,
// a lista mostra os primeiros itens e "e mais N itens". Nada fica cortado nem encavalado.
function ajustarCards(raiz) {
  // sobra: o conteúdo passa da caixa, a lista chega a menos de 5 mm da linha do preço ou o rodapé do card
  // (preço e botão) chega a menos de 4 mm da borda de baixo. Medido na escala da tela (1 mm = 3,78 px vezes o zoom).
  const sobra = c => {
    const caixa = c.getBoundingClientRect(), mm = caixa.width / (c.offsetWidth || 1) * 3.78;
    const lista = c.querySelector('.cat-itens'), pe = c.querySelector('.cat-card-pe');
    if (c.scrollHeight > c.clientHeight + 1) return true;
    if (!lista || !pe) return false;
    const p = pe.getBoundingClientRect();
    return p.top - lista.getBoundingClientRect().bottom < 5 * mm || caixa.bottom - p.bottom < 4 * mm;
  };
  raiz.querySelectorAll('.cat-card-corpo').forEach(c => {
    for (let passo = 0; passo < 3 && sobra(c); passo++) c.dataset.aperto = String(passo + 1);
    const lista = c.querySelector('.cat-itens');
    while (sobra(c) && lista && lista.children.length > 2) {
      let mais = lista.querySelector('.cat-mais');
      if (!mais) { mais = document.createElement('li'); mais.className = 'cat-mais'; mais.dataset.n = '0'; lista.append(mais); }
      mais.previousElementSibling.remove();
      mais.dataset.n = String(Number(mais.dataset.n) + 1);
      mais.textContent = `e mais ${mais.dataset.n} ${mais.dataset.n === '1' ? 'item' : 'itens'} (veja no site)`;
    }
  });
}

const { html } = montarCatalogo(true, await fotosDoCatalogo(kitsDaLoja()));
document.querySelectorAll('body > *').forEach(e => e.style.display='none');
const fl=document.createElement('link'); fl.rel='stylesheet'; fl.href='https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:wght@400;500;600;700&display=block'; document.head.append(fl);
const st=document.createElement('style'); st.textContent="/* Cat\u00e1logo PDF (desenho de 14/12 \u00e0 tarde): compacto, para ler no celular. Paleta e fontes pr\u00f3prias do cat\u00e1logo. */\n.cat-pag { --c-creme: #F7F5F0; --c-salvia: #4F6452; --c-salvia-claro: #E9EFE8; --c-cafe: #2B2623; --c-cinza: #5E5852; --c-borda: #C8C2B8; --c-borda-card: #D5DCD2;\n  --c-serif: 'Cormorant Garamond', Georgia, serif; --c-sans: 'DM Sans', Arial, sans-serif;\n  position: relative; width: 210mm; height: 297mm; padding: 13mm 11mm 11mm; box-sizing: border-box; overflow: hidden; break-after: page; page-break-after: always;\n  background: var(--c-creme); color: var(--c-cafe); font-family: var(--c-sans); font-size: 11pt; line-height: 1.4;\n  -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: lining-nums; }\n.cat-pag:last-child { break-after: auto; page-break-after: auto; }\n.cat-pag * { box-sizing: border-box; }\n.cat-pag :where(p, h1, h2, h3, ol, ul) { margin: 0; padding: 0; }   /* :where n\u00e3o pesa: as margens das classes abaixo valem */\n.cat-pag a { color: inherit; }\n\n/* Capa: metade de cima em creme, metade de baixo com a foto at\u00e9 as bordas */\n.cat-capa { padding: 0; display: grid; grid-template-rows: 55% 45%; }\n.cat-capa-topo { padding: 12mm 16mm 10mm; display: flex; flex-direction: column; }\n.cat-capa-barra { display: flex; justify-content: space-between; align-items: center; }\n.cat-capa .cat-logo { width: 42mm; height: auto; }\n.cat-pilula-cheia { background: var(--c-salvia); color: #fff; font: 600 12pt var(--c-sans); letter-spacing: .04em; padding: 2.8mm 6mm; border-radius: 99px; }\n.cat-capa h1 { font: 600 46pt/1.06 var(--c-serif); letter-spacing: -.01em; margin: auto 0 5mm; max-width: 170mm; }\n.cat-capa-sub { font-size: 13pt; line-height: 1.45; color: var(--c-cinza); max-width: 170mm; margin-bottom: 6mm; }\n.cat-capa-pilulas { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }\n.cat-capa-pilulas li { border: 1px solid var(--c-salvia); background: var(--c-salvia-claro); color: var(--c-salvia); border-radius: 99px; padding: 3mm 5mm; font-size: 12.5pt; font-weight: 600; text-align: center; }\n.cat-capa-pilulas { max-width: 78mm; grid-template-columns: 1fr; gap: 2.5mm; }\n.cat-capa-pilulas li { white-space: nowrap; padding: 2.4mm 4mm; font-size: 11.5pt; }   /* \u00e0 esquerda: a foto sobe pela direita */\n/* Metade de baixo: faixa verde; a moldura (96 \u00d7 128 mm, foto 3:4) sobe uns 8 mm no creme e liga as duas metades */\n.cat-capa-foto { position: relative; background: var(--c-salvia-claro); border-top: 1px solid var(--c-salvia); min-height: 0; }\n.cat-capa-legenda { position: absolute; left: 16mm; bottom: 16mm; width: 72mm; }\n.cat-capa-legenda p { font: 500 italic 19pt/1.2 var(--c-serif); color: var(--c-cafe); margin-bottom: 4mm; }\n.cat-capa-legenda a { font-size: 11pt; font-weight: 600; color: var(--c-salvia); text-decoration: none; letter-spacing: .02em; }\n.cat-capa-moldura { position: absolute; right: 16mm; bottom: 14mm; width: 96mm; height: 128mm; padding: 2.2mm; background: #fff;\n  border: 1px solid var(--c-borda); border-radius: 8px; box-shadow: 0 2.5mm 7mm rgba(43, 38, 35, .16); }\n.cat-capa-moldura img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 4px; }\n\n/* P\u00e1ginas internas */\n.cat-cabeca { display: flex; justify-content: space-between; align-items: baseline; font-size: 10pt; letter-spacing: .06em; color: var(--c-cinza);\n  border-bottom: 1px solid var(--c-borda); padding-bottom: 2.5mm; margin-bottom: 6mm; }\n.cat-cards { display: grid; grid-template-rows: 1fr 1fr; gap: 6mm; height: calc(297mm - 13mm - 11mm - 12mm); }\n.cat-card { display: grid; grid-template-columns: 51% minmax(0, 1fr); background: #fff; border: 1px solid var(--c-borda-card); border-radius: 12px; overflow: hidden;\n  break-inside: avoid; page-break-inside: avoid; min-height: 0; }\n/* Foto do kit inteira (s\u00f3 a parte n\u00edtida), com moldura fina: filete claro, passe-partout branco e sombra leve */\n.cat-card-foto { display: flex; align-items: center; justify-content: center; padding: 5mm 4.5mm 5mm 5mm; min-height: 0; min-width: 0; background: var(--c-creme); border-right: 1px solid var(--c-borda-card); }\n.cat-card-foto img { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain;\n  padding: 1.6mm; background: #fff; border: 1px solid var(--c-borda); border-radius: 6px; box-shadow: 0 1.5mm 4mm rgba(43, 38, 35, .10); }\n.cat-card-corpo { padding: 6.5mm 6mm 5.5mm; display: flex; flex-direction: column; min-height: 0; }\n.cat-selo { font-size: 9.5pt; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--c-salvia); margin-bottom: 2mm; }\n.cat-card h2 { font: 700 22pt/1.1 var(--c-serif); color: var(--c-cafe); margin-bottom: 3mm; }\n.cat-card-texto { font-size: 11pt; line-height: 1.4; color: var(--c-cinza); margin-bottom: 4mm; }\n.cat-card-texto small { display: block; margin-top: 1.5mm; font-size: 9pt; font-style: italic; }\n.cat-rotulo { font-size: 11pt; font-weight: 700; margin: 4mm 0 2mm; }\n.cat-itens { list-style: none; display: grid; gap: 1.5mm; font-size: 11pt; line-height: 1.3; margin-bottom: 4mm !important; }   /* folga at\u00e9 a linha do pre\u00e7o */\n.cat-itens li { position: relative; padding-left: 4.5mm; }\n.cat-itens li::before { content: ''; position: absolute; left: 0; top: .45em; width: 2mm; height: 2mm; border-radius: 50%; background: var(--c-salvia); }\n.cat-card-corpo[data-aperto=\"1\"] .cat-itens { font-size: 10.5pt; gap: 1.1mm; }\n.cat-card-corpo[data-aperto=\"1\"] .cat-card-texto { font-size: 10.5pt; }\n.cat-card-corpo[data-aperto=\"2\"] .cat-itens { font-size: 10pt; gap: .8mm; }\n.cat-card-corpo[data-aperto=\"2\"] h2, .cat-card-corpo[data-aperto=\"3\"] h2 { font-size: 19pt; }\n.cat-card-corpo[data-aperto=\"3\"] .cat-itens { font-size: 10pt; gap: .5mm; }\n.cat-card-corpo[data-aperto=\"2\"] .cat-card-texto, .cat-card-corpo[data-aperto=\"3\"] .cat-card-texto { font-size: 10pt; margin-bottom: 3mm; }\n.cat-itens .cat-mais { font-style: italic; color: var(--c-cinza); }\n.cat-itens .cat-mais::before { background: var(--c-borda); }\n.cat-itens small { font-size: 9.5pt; color: var(--c-cinza); }\n.cat-card-pe { margin-top: auto; padding-top: 4mm; border-top: 1px solid var(--c-borda-card); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 2mm; }\n.cat-preco { font: 700 23pt/1 var(--c-serif); color: var(--c-cafe); white-space: nowrap; }\n.cat-consulta { font-size: 15pt; }\n.cat-link { background: var(--c-salvia-claro); border: 1px solid var(--c-salvia); color: var(--c-salvia) !important; text-decoration: none; border-radius: 99px; padding: 2.2mm 3.4mm; font-size: 10pt; font-weight: 600; white-space: nowrap; }\n\n/* Blocos da p\u00e1gina final (e do lugar vazio quando o n\u00famero de kits \u00e9 \u00edmpar) */\n.cat-card-bloco { grid-template-columns: 1fr; display: flex; align-items: center; padding: 8mm 9mm; background: var(--c-salvia-claro); border-color: var(--c-salvia); }\n.cat-card-bloco .cat-bloco { border: 0; padding: 0; background: none; width: 100%; }\n.cat-card-bloco .cat-passos { grid-template-columns: 1fr; gap: 6mm; }\n.cat-card-bloco .cat-passos li { flex-direction: row; align-items: center; }\n.cat-fim-corpo { display: flex; flex-direction: column; gap: 6mm; height: calc(297mm - 13mm - 11mm - 12mm); }\n.cat-bloco { background: #fff; border: 1px solid var(--c-borda-card); border-radius: 12px; padding: 8mm 9mm; }\n.cat-bloco h3 { font: 700 26pt/1.05 var(--c-serif); margin-bottom: 4mm; }\n.cat-bloco p { font-size: 13pt; line-height: 1.45; color: var(--c-cafe); }\n.cat-bloco a { color: var(--c-salvia); font-weight: 600; }\n.cat-cookie { display: flex; align-items: center; gap: 4mm; margin-top: 4mm; padding: 3mm; background: var(--c-creme); border-radius: 10px; border: 1px solid var(--c-borda-card); }\n.cat-card-bloco .cat-cookie { background: #fff; }\n.cat-cookie img { width: 24mm; height: 24mm; object-fit: contain; border-radius: 8px; background: #fff; flex: none; }\n.cat-cookie b { display: block; font: 700 18pt var(--c-serif); }\n.cat-cookie span { font-size: 12pt; color: var(--c-cinza); }\n.cat-cookie strong { color: var(--c-cafe); }\n.cat-passos { list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }\n.cat-passos li { display: flex; flex-direction: column; gap: 3mm; align-items: flex-start; font-size: 12.5pt; line-height: 1.35; }\n.cat-passos b { flex: none; width: 10mm; height: 10mm; border-radius: 50%; background: var(--c-salvia); color: #fff; display: grid; place-items: center; font-size: 13pt; }\n.cat-contato { flex: 1; justify-content: center; display: flex; flex-direction: column; align-items: center; gap: 5mm; padding: 9mm; background: var(--c-salvia-claro); border-radius: 12px; border: 1px solid var(--c-salvia); }\n.cat-contato h3 { font: 700 26pt/1.05 var(--c-serif); text-align: center; }\n.cat-botao { background: var(--c-salvia); color: #fff !important; text-decoration: none; border-radius: 99px; padding: 4.5mm 12mm; font-size: 15pt; font-weight: 600; }\n.cat-contato-linhas { display: flex; flex-wrap: wrap; justify-content: center; gap: 2mm 8mm; font-size: 12.5pt; color: var(--c-cafe); }\n.cat-contato-linhas a { text-decoration: none; }\n"+`\nbody{background:#888!important;margin:0} #catprev{display:flex;flex-direction:column;align-items:center;gap:10mm;padding:10mm 0} #catprev .cat-pag{box-shadow:0 2px 12px rgba(0,0,0,.3)}`; document.head.append(st);
const el=document.createElement('div'); el.id='catprev'; el.innerHTML=html.replaceAll('src="logo.svg"','src="'+API+'/painel/logo.svg"'); document.body.append(el); await document.fonts.ready; ajustarCards(el);
window.scrollTo(0,0); await document.fonts.ready;
({ paginas: el.querySelectorAll('.cat-pag').length, kits: E.dados.kits.length })
