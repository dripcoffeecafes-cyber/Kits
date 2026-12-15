// Loja de kits de presente: vitrine + página do kit.
// O cliente escolhe um kit pronto (foto e preço definidos no Painel dos kits), pode retirar ou incluir só o que
// o cadastro do kit permite, escolhe a moagem dos cafés, escreve o cartão, escolhe a entrega e fecha pelo WhatsApp
// ou paga no site (Pix na loja; cartão no Checkout Pro do Mercado Pago), quando LOJA.compraNoSite está ligado.
// O catálogo vem do servidor dos kits (loja.js > api). A regra de preço é a de regras.js, a mesma do servidor.
import { LOJA } from './loja.js';
import { LUGARES, LUGAR } from './fotos-site.js';
import { valorDoKit, itensFinais, itensRetirados, linhaDoPedido, MOAGENS, moagemValida, dinheiro, MAX_KITS, comOferta, freteDaEntrega, modeloDoCartao } from './regras.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS_RASCUNHO = 'kit_cliente_rascunho_v3';
const LS_CATALOGO = 'kits_catalogo_v1';
const TOTAL_PASSOS = 3;
// Telas depois de fechar: pedido pelo WhatsApp, Pix, cartão (aguardando) e pagamento confirmado
const TELAS = ['#enviado', '#telaPix', '#telaCartao', '#telaPago'];
const NOMES_PASSOS = ['Kit', 'Presente', 'Fechar'];
const computador = () => matchMedia('(min-width: 1024px)').matches;
// Em teste no próprio computador dá para apontar a loja para outro servidor (localStorage kits_api)
// Pagar no site: ligado em loja.js. No computador de teste, ou na prévia (localStorage kits_previa_pagamento = '1'), liga só
// neste navegador, para conferir antes de ligar para todos (o modo, teste ou produção, é o PAGAMENTO_MODO do servidor).
// O link da prévia (?previa=pagamento) liga neste aparelho; ?previa=fim desliga.
const COMPRA_NO_SITE = (() => {
  if (LOJA.compraNoSite) return true;
  try {
    const q = new URLSearchParams(location.search).get('previa');
    if (q === 'pagamento') localStorage.setItem('kits_previa_pagamento', '1');
    if (q === 'fim') localStorage.removeItem('kits_previa_pagamento');
    return localStorage.getItem('kits_previa_pagamento') === '1';
  } catch { return false; }
})();
const API = (() => {
  try { if (['localhost', '127.0.0.1'].includes(location.hostname)) return localStorage.getItem('kits_api') || LOJA.api; } catch { /* sem armazenamento */ }
  return LOJA.api;
})();

// ---------------- Estado ----------------
const s = {
  kits: [], site: {}, oferta: [], ofertaTextos: {}, ofertaVista: false, carregado: false, falhou: false,
  modo: 'vitrine', passo: 1,
  kitId: null, escolha: { itens: {}, extras: {} }, moagens: {},
  cartao: { ligado: false, para: '', de: '', msg: '', modelo: '' },
  cartaoModelos: [],   // modelos do cartão pronto que o painel deixou na loja (regras.js > CARTOES); vazio = cartão só com a mensagem
  entrega: { tipo: '', dia: '', janela: '', chegarAte: '' },
  qtdKits: 1, enviando: false,
};
const acharKit = id => s.kits.find(k => k.id === id) || null;
const kitAtual = () => acharKit(s.kitId);
// O kit com os produtos da janela "Quer incluir?" como opcionais: é com ele que a conta é feita (regras.js > comOferta)
const kitDaConta = () => comOferta(kitAtual(), s.oferta);
const moagemDe = (kit, id) => (moagemValida(s.moagens[id]) ? s.moagens[id] : kit.moagem);
const moagemCurta = nome => MOAGENS.find(m => m.nome === nome)?.curto || nome;
const personalizavel = k => k.itens.some(i => i.retiravel) || k.opcionais.length > 0;

function totais() {
  const kit = kitDaConta();
  if (!kit) return null;
  const v = valorDoKit(kit, s.escolha);
  const itens = itensFinais(kit, v.escolha).map(l => ({ ...l, moagemNome: l.moagem ? moagemDe(kit, l.id) : '' }));
  return { kit, ...v, itens, retirados: itensRetirados(kit, v.escolha), n: s.qtdKits, total: v.valor * s.qtdKits };
}

// ---------------- Rascunho (no aparelho) ----------------
function guardarRascunho() {
  try {
    localStorage.setItem(LS_RASCUNHO, JSON.stringify({ kitId: s.kitId, escolha: s.escolha, moagens: s.moagens, cartao: s.cartao, qtdKits: s.qtdKits }));
  } catch { /* sem armazenamento */ }
  // Como receber fica só nesta visita (recarregar mantém; outra visita começa com as opções fechadas)
  try { sessionStorage.setItem('kits_entrega', JSON.stringify(s.entrega)); } catch { /* sem armazenamento */ }
  marcarSacola();
}
function lerRascunho() {
  try {
    const r = JSON.parse(localStorage.getItem(LS_RASCUNHO) || 'null');
    if (!r) return;
    if (r.cartao) s.cartao = { ...s.cartao, ...r.cartao, ligado: !!(r.cartao.ligado && r.cartao.msg?.trim()) };   // cartão começa desligado (Adriano, 13/12); volta ligado só se já tinha mensagem
    // Como receber não volta do rascunho: a cada visita as opções começam todas fechadas (Adriano, 13/12)
    const e = JSON.parse(sessionStorage.getItem('kits_entrega') || 'null');
    if (e) s.entrega = { ...s.entrega, ...e };
    if (s.entrega.dia && !diasEntrega().includes(s.entrega.dia)) s.entrega.dia = '';
    if (r.kitId && acharKit(r.kitId)) {
      s.kitId = r.kitId;
      s.escolha = { itens: { ...(r.escolha?.itens || {}) }, extras: { ...(r.escolha?.extras || {}) } };
      s.moagens = { ...(r.moagens || {}) };
      s.qtdKits = Math.min(MAX_KITS, Math.max(1, parseInt(r.qtdKits, 10) || 1));
    }
  } catch { /* rascunho ilegível: começa do zero */ }
}
function marcarSacola() {
  const tem = !!kitAtual();
  $$('[data-n-kit]').forEach(el => { el.hidden = !tem; el.textContent = tem ? '1' : ''; });
}

// ---------------- Datas de entrega ----------------
const doisDig = n => String(n).padStart(2, '0');
const isoDia = d => `${d.getFullYear()}-${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}`;
const ehUtil = d => d.getDay() !== 0 && d.getDay() !== 6 && !LOJA.entrega.feriados.includes(`${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}`);
// Montagem em N dias úteis (sem contar hoje); a entrega em Erechim começa no dia útil seguinte
function diasEntrega() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  let uteis = 0;
  while (uteis < LOJA.entrega.diasMontagem) { d.setDate(d.getDate() + 1); if (ehUtil(d)) uteis++; }
  const lista = [];
  while (lista.length < LOJA.entrega.diasOferecidos) { d.setDate(d.getDate() + 1); if (ehUtil(d)) lista.push(isoDia(d)); }
  return lista;
}
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dataDe = iso => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const diaCurto = iso => { const d = dataDe(iso); return `${SEMANA[d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}`; };
const janelaDe = id => LOJA.entrega.janelas.find(j => j.id === id);

// ---------------- Textos do pedido ----------------
function textoEntrega() {
  const e = s.entrega;
  if (e.tipo === 'local') {
    const j = janelaDe(e.janela);
    return `Agendada em ${LOJA.entrega.cidadeLocal}${e.dia ? `, ${diaCurto(e.dia)}` : ''}${j ? `, ${j.nome.toLowerCase()} (${j.horas})` : ''}`;
  }
  if (e.tipo === 'envio') return `Transportadora${e.chegarAte ? `, precisa chegar até ${diaCurto(e.chegarAte)}` : ''}`;
  if (e.tipo === 'retirar') return `Retirar na Blooming, em ${LOJA.entrega.cidadeLocal}`;
  if (e.tipo === 'combinar') return 'Combinar pelo WhatsApp';
  return '';
}
const cartaoPronto = () => s.cartao.ligado && s.cartao.msg.trim();
// "para Ana, de Maria" (só o que foi preenchido)
const nomesDoCartao = () => [s.cartao.para.trim() && `para ${s.cartao.para.trim()}`, s.cartao.de.trim() && `de ${s.cartao.de.trim()}`].filter(Boolean).join(', ');
const maiuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const linhaItem = l => linhaDoPedido(l, l.moagemNome);
const nomeDoPedido = t => `${t.kit.nome}${t.mudou ? ' (com mudanças)' : ''}`;

// ---------------- Aviso ----------------
let timerAviso;
function aviso(texto, acao) {
  const el = $('#aviso');
  el.innerHTML = `<span>${esc(texto)}</span>${acao ? `<button type="button">${esc(acao.texto)}</button>` : ''}`;
  el.hidden = false;
  if (acao) el.querySelector('button').onclick = () => { acao.fn(); el.hidden = true; };
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { el.hidden = true; }, acao ? 5000 : 3200);
}

// ---------------- Peças de desenho ----------------
const miniatura = (src, nome, cls) => (src
  ? cls === 'kl-foto'   // foto do item na página do kit: tocar amplia (folhaFoto)
    ? `<button type="button" class="kl-foto-botao" data-ampliar="${esc(src)}" data-nome="${esc(nome)}" aria-label="Ver a foto de ${esc(nome)} maior"><img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async"></button>`
    : `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async">`
  : `<span class="${cls} sem-foto" aria-hidden="true">${esc((nome || '?').trim().charAt(0).toUpperCase())}</span>`);
const ICONE_LIXO = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2m-7 0 1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICONE_CAMERA = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
function contador(tipo, id, q, min, max, nome) {
  return `<div class="stepper stepper-pequeno" role="group" aria-label="Quantidade de ${esc(nome)}">
    <button type="button" data-${tipo}="${esc(id)}" data-delta="-1" aria-label="${q - 1 <= 0 ? 'Tirar do kit' : 'Tirar um'}" ${q <= min ? 'disabled' : ''}>${q === 1 && min === 0 ? ICONE_LIXO : '−'}</button>
    <span class="qtd" aria-live="polite">${q}</span>
    <button type="button" data-${tipo}="${esc(id)}" data-delta="1" aria-label="Pôr mais um" ${q >= max ? 'disabled' : ''}>+</button>
  </div>`;
}

// ---------------- Vitrine: fotos ----------------
// Cada lugar (fotos-site.js) mostra a foto trocada pelo painel (s.site, vinda do catálogo) ou a padrão do site.
const fotoDoLugar = id => s.site[id]?.url || LUGAR[id]?.padrao || '';
function vaga(id, { cedo = false } = {}) {
  const l = LUGAR[id], src = fotoDoLugar(id);
  if (!src) return `<span class="vaga-vazia">${ICONE_CAMERA}<span>${esc(l.descricao)}</span></span>`;
  const img = `<img class="vaga-img" src="${esc(src)}" alt="${esc(l.descricao)}" loading="${cedo ? 'eager' : 'lazy'}" decoding="async">`;
  // a capa tem a versão do computador (a partir de 1024 px)
  return id === 'capa' && fotoDoLugar('capaLarga')
    ? `<picture><source media="(min-width: 1024px)" srcset="${esc(fotoDoLugar('capaLarga'))}">${img}</picture>` : img;
}
function renderVagas() {
  $$('[data-vaga]').forEach(el => { if (LUGAR[el.dataset.vaga]) el.innerHTML = vaga(el.dataset.vaga, { cedo: el.dataset.vaga === 'capa' }); });
  $('#insta').innerHTML = LUGARES.filter(l => l.id.startsWith('insta')).map(l => `<a class="insta-item vaga" href="https://www.instagram.com/bloomingclubcafes" target="_blank" rel="noopener">${vaga(l.id)}</a>`).join('');
}

// ---------------- Vitrine: kits ----------------
function renderKits() {
  const el = $('#kitsProntos');
  if (!s.kits.length) {
    el.innerHTML = s.falhou
      ? '<p class="vazio">Não foi possível carregar os kits agora. <button type="button" class="btn-texto" data-recarregar>Tentar de novo</button></p>'
      : '<p class="vazio">Os kits estão sendo preparados. Fale com a gente pelo WhatsApp para montar o seu presente.</p>';
    return;
  }
  const lapis = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.5 6.5l4 4" stroke="currentColor" stroke-width="1.8"/></svg>';
  el.innerHTML = s.kits.map(k => {
    const muda = personalizavel(k) || k.itens.some(i => i.moagem);
    return `
    <article class="kp">
      <button type="button" class="kp-foto" data-ampliar="${esc(k.foto.url)}" data-nome="${esc(k.nome)}" aria-label="Ver a foto do ${esc(k.nome)} maior">
        <img class="vaga-img" src="${esc(k.foto.url)}" alt="${esc(k.nome)}" width="${k.foto.largura || 3}" height="${k.foto.altura || 4}" loading="lazy" decoding="async">
        ${personalizavel(k) ? '<span class="kp-selo">Personalizável</span>' : ''}
        <span class="kp-sobre"><h3>${esc(k.nome)}</h3><span class="kp-preco">${dinheiro(k.preco)}</span></span>
      </button>
      <p class="kp-itens">${k.itens.map(i => `${i.qtd}× ${esc(i.nome)}`).join(' · ')}</p>
      <button type="button" class="kp-ver" data-ver-itens hidden>ver todos</button>
      <div class="kp-botoes">
        <a class="pilula pilula-acento" href="${enderecoKit(k.id, 2)}" data-direto="${esc(k.id)}">Comprar</a>
        ${muda ? `<a class="pilula pilula-contorno kp-personalizar" href="#kit/${esc(k.id)}" aria-label="Personalizar o ${esc(k.nome)}">${lapis}<span>Personalizar</span></a>` : ''}
      </div>
    </article>`;
  }).join('');
  requestAnimationFrame(marcarListasCortadas);
}
// Lista de itens maior que o espaço do cartão: mostra "ver todos", que abre a lista ali mesmo
function marcarListasCortadas() {
  $$('.kp').forEach(card => {
    const lista = card.querySelector('.kp-itens'), botao = card.querySelector('[data-ver-itens]');
    if (!lista || !botao || lista.classList.contains('aberta')) return;
    botao.hidden = lista.scrollHeight <= lista.clientHeight + 1;
  });
}
let esperaCorte;
window.addEventListener('resize', () => { clearTimeout(esperaCorte); esperaCorte = setTimeout(marcarListasCortadas, 200); });

function renderFaq() {
  const fechar = COMPRA_NO_SITE
    ? 'No site, sem cadastro: Pix na hora ou cartão de crédito na página segura do Mercado Pago. Ou pelo WhatsApp: a mensagem sai pronta e a equipe combina a entrega e o pagamento.'
    : 'Pelo WhatsApp: a mensagem sai pronta com o kit, a equipe confirma a entrega e combina o pagamento.';
  const perguntas = [
    ['Quando eu recebo o kit?', `Em ${LOJA.entrega.cidadeLocal}, você escolhe o dia e o período da entrega no pedido, de manhã (${janelaDe('manha')?.horas}) ou à tarde (${janelaDe('tarde')?.horas}). Também dá para retirar na Blooming. Para outras cidades, soma-se o prazo da transportadora. Com pressa, fale com a gente pelo WhatsApp e vemos o que dá para fazer.`],
    ['Posso mudar o que vem no kit?', 'Em alguns kits, sim: a página do kit mostra o que dá para tirar e o que dá para acrescentar, e o valor se ajusta na hora. Para outra combinação, fale com a gente pelo WhatsApp.'],
    ['Posso escolher a moagem?', 'Sim, a de cada café em pacote: em grãos, fina (espresso e moka), média (coado e filtro) ou grossa (prensa francesa). Os Drip Coffees já vêm moídos.'],
    ['Como eu fecho o pedido?', fechar],
    ['Quanto custa o frete?', `Em ${LOJA.entrega.cidadeLocal} e na retirada, não tem frete. Para outras cidades, ${dinheiro(freteDaEntrega('envio'))} por pedido.`],
    ['O cartão tem custo?', `Não. Você escreve a mensagem (até ${LOJA.cartaoMax} caracteres), quem envia e quem recebe.`],
    ['Posso mandar kits para endereços diferentes?', 'Sim. Escolha o kit e peça pelo WhatsApp: a equipe combina cada entrega.'],
  ];
  $('#faq').innerHTML = perguntas.map(([p, r]) => `<details><summary>${esc(p)}</summary><p>${esc(r)}</p></details>`).join('');
  $('#passoFechar').textContent = COMPRA_NO_SITE ? 'No site, com Pix ou cartão, ou pelo WhatsApp.' : 'Pelo WhatsApp, com a mensagem pronta para a equipe.';
}

// ---------------- Passo 1: o kit ----------------
function renderKitPagina() {
  const t = totais();
  if (!t) return;
  const k = t.kit, e = t.escolha;
  const comMoagem = new Set();   // a moagem de um café aparece uma vez só, mesmo que ele esteja no kit e nos opcionais
  const moagens = id => {
    if (comMoagem.has(id)) return '';
    comMoagem.add(id);
    const atual = moagemDe(k, id);
    return `<div class="moagens" role="radiogroup" aria-label="Moagem">${MOAGENS.map(m => `
      <button type="button" role="radio" class="moagem ${m.nome === atual ? 'on' : ''}" aria-checked="${m.nome === atual}" data-moagem="${esc(m.nome)}" data-produto="${esc(id)}" title="${esc(m.nome)}">${esc(m.curto)}</button>`).join('')}</div>`;
  };
  const itens = k.itens.map(i => {
    const q = i.retiravel ? e.itens[i.id] : i.qtd;
    const fora = q === 0;
    const nota = !i.retiravel ? ''
      : fora ? `<small class="kl-nota">Fora do kit (${dinheiro(i.preco * i.qtd)} a menos)</small>`
        : `<small class="kl-nota">Se não quiser, pode tirar: ${dinheiro(i.preco)} a menos${i.qtd > 1 ? ' por unidade' : ''}</small>`;
    const controle = !i.retiravel ? ''
      : i.qtd === 1 ? `<button type="button" class="kl-botao" data-item="${esc(i.id)}" data-delta="${fora ? 1 : -1}">${fora ? 'Devolver' : 'Tirar'}</button>`
        : contador('item', i.id, q, 0, i.qtd, i.nome);
    return `<li class="kl ${fora ? 'fora' : ''}">
      ${miniatura(i.foto, i.nome, 'kl-foto')}
      <div class="kl-corpo">
        <span class="kl-nome">${fora ? '' : `${q}× `}${esc(i.nome)}</span>
        ${nota}${!fora && i.moagem ? moagens(i.id) : ''}
      </div>
      ${controle}
    </li>`;
  }).join('');
  const extras = k.opcionais.filter(o => !o.oferta || e.extras[o.id]).map(o => {
    const q = e.extras[o.id] || 0;
    return `<li class="kl ${q ? 'on' : ''}">
      ${miniatura(o.foto, o.nome, 'kl-foto')}
      <div class="kl-corpo">
        <span class="kl-nome">${esc(o.nome)}</span>
        <small class="kl-nota">+ ${dinheiro(o.preco)} por unidade</small>
        ${q && o.moagem ? moagens(o.id) : ''}
      </div>
      ${q ? contador('extra', o.id, q, 0, o.max, o.nome) : `<button type="button" class="kl-mais" data-extra="${esc(o.id)}" data-delta="1" aria-label="Acrescentar ${esc(o.nome)}">+</button>`}
    </li>`;
  }).join('');
  $('#kitPagina').innerHTML = `
    <figure class="kitpag-foto"><img class="kitpag-fundo" src="${esc(k.foto.url)}" alt="" aria-hidden="true"><img class="kitpag-img" src="${esc(k.foto.url)}" alt="${esc(k.nome)}" width="${k.foto.largura || 3}" height="${k.foto.altura || 4}" decoding="async"></figure>
    <div class="kitpag-info">
      <p class="passo-de">Passo 1 de ${TOTAL_PASSOS}</p>
      <h1 id="t1">${esc(k.nome)}</h1>
      <p class="kitpag-preco"><strong>${dinheiro(k.preco)}</strong><small>frete à parte</small></p>
      ${k.texto ? `<p class="sub">${esc(k.texto)}</p>` : ''}
      ${itens ? `<h2 class="kitpag-titulo">O que vem no kit</h2><ul class="kitpag-lista">${itens}</ul>` : ''}
      ${extras ? `<h2 class="kitpag-titulo">Quer acrescentar?</h2><ul class="kitpag-lista">${extras}</ul>` : ''}
      ${personalizavel(k) ? '<p class="nota">Ao tirar ou acrescentar itens, o valor do kit se ajusta na hora.</p>' : ''}
      <p class="recomecar">${t.mudou || Object.keys(s.moagens).length ? '<button type="button" class="btn-texto pequeno" data-desfazer>Voltar ao kit original</button>' : ''}<button type="button" class="btn-texto pequeno" data-recomecar>Recomeçar do zero</button></p>
      <div class="kitpag-acao">
        <div class="valor-linha valor-total"><span>${t.mudou ? 'Valor do kit com as mudanças' : 'Valor do kit'}</span><strong>${dinheiro(t.valor)}</strong></div>
        <button type="button" class="pilula pilula-acento pilula-grande pilula-bloco" data-avancar>Continuar: cartão e entrega</button>
      </div>
    </div>`;
}
// Muda a quantidade de um item retirável ou de um opcional e redesenha sem perder o lugar na tela
function mudarEscolha(tipo, id, delta) {
  const kit = kitDaConta();
  if (!kit) return;
  const e = valorDoKit(kit, s.escolha).escolha;
  if (tipo === 'item') {
    const i = kit.itens.find(x => x.id === id && x.retiravel);
    if (!i) return;
    e.itens[id] = Math.min(i.qtd, Math.max(0, e.itens[id] + delta));
    if (!itensFinais(kit, e).length) { aviso('O kit precisa ficar com pelo menos um item.'); return; }
  } else {
    const o = kit.opcionais.find(x => x.id === id);
    if (!o) return;
    e.extras[id] = Math.min(o.max, Math.max(0, (e.extras[id] || 0) + delta));
  }
  s.escolha = e;
  guardarRascunho();
  renderKitPagina(); renderResumo();
  const foco = $(`#kitPagina [data-${tipo}="${CSS.escape(id)}"][data-delta="${delta}"]:not(:disabled)`) || $(`#kitPagina [data-${tipo}="${CSS.escape(id)}"]:not(:disabled)`);
  foco?.focus({ preventScroll: true });
}

// ---------------- Passo 2: cartão e entrega ----------------
function renderPresente() {
  $('#cartaoLigado').checked = s.cartao.ligado;
  $('#cartaoCampos').hidden = !s.cartao.ligado;
  $('#cartaoPara').value = s.cartao.para;
  $('#cartaoDe').value = s.cartao.de;
  $('#cartaoMsg').value = s.cartao.msg;
  $('#cartaoMsg').maxLength = LOJA.cartaoMax;
  renderModelos();
  previaCartao();
  $$('input[name="entrega"]').forEach(r => { r.checked = r.value === s.entrega.tipo; });
  $('#agenda').hidden = s.entrega.tipo !== 'local';
  $('#prazoEnvio').hidden = s.entrega.tipo !== 'envio';
  const dias = diasEntrega();
  $('#dias').innerHTML = dias.map(d => {
    const dt = dataDe(d);
    return `<button type="button" role="radio" class="dia ${d === s.entrega.dia ? 'on' : ''}" aria-checked="${d === s.entrega.dia}" data-dia="${d}">
      <span>${SEMANA[dt.getDay()]}</span><b>${dt.getDate()}/${dt.getMonth() + 1}</b></button>`;
  }).join('');
  $('#janelas').innerHTML = LOJA.entrega.janelas.map(j => `
    <button type="button" role="radio" class="janela ${j.id === s.entrega.janela ? 'on' : ''}" aria-checked="${j.id === s.entrega.janela}" data-janela="${j.id}">
      <b>${esc(j.nome)}</b><span>${esc(j.horas)}</span></button>`).join('');
  $('#chegarAte').min = dias[0];
  $('#chegarAte').value = s.entrega.chegarAte;
}
// Cartão pronto (Adriano, 15/12): com modelos na loja, o cliente escolhe um; a prévia mostra a arte e o título.
// Sem escolha válida, fica o primeiro. A equipe baixa o cartão pronto no painel, já com a mensagem.
const modeloAtual = () => (s.cartaoModelos.includes(s.cartao.modelo) ? modeloDoCartao(s.cartao.modelo) : modeloDoCartao(s.cartaoModelos[0]));
function renderModelos() {
  const caixa = $('#cartaoModelos'), atual = modeloAtual();
  caixa.hidden = !atual;
  caixa.innerHTML = s.cartaoModelos.map(modeloDoCartao).filter(Boolean).map(m => `
    <button type="button" role="radio" class="cartao-modelo ${m.id === atual.id ? 'on' : ''}" aria-checked="${m.id === atual.id}" data-modelo="${esc(m.id)}">
      <img src="./img/cartoes/${esc(m.id)}.jpg" alt="" width="80" height="112" loading="lazy"><span>${esc(m.nome)}</span></button>`).join('');
}
function previaCartao() {
  const c = s.cartao, m = modeloAtual();
  $('#prevPapel').classList.toggle('com-arte', !!m);
  $('#prevArte').hidden = $('#prevTitulo').hidden = !m;
  if (m) { $('#prevArte').src = `./img/cartoes/${m.id}.jpg`; $('#prevTitulo').textContent = m.titulo; }
  $('#prevPara').textContent = c.para.trim() ? `Para ${c.para.trim()}` : 'Para';
  $('#prevDe').textContent = c.de.trim() ? `De ${c.de.trim()}` : 'De';
  $('#prevMsg').textContent = c.msg.trim() || 'A sua mensagem aparece aqui.';
  $('#prevMsg').classList.toggle('vazia', !c.msg.trim());
  $('#cartaoConta').textContent = `${c.msg.length}/${LOJA.cartaoMax}`;
}

// ---------------- Passo 3: revisão e totais ----------------
function listaDoKit(t) {
  return `<ul class="kit-itens">
    ${t.itens.map(l => `<li>${miniatura(t.kit.itens.find(i => i.id === l.id)?.foto || t.kit.opcionais.find(o => o.id === l.id)?.foto, l.nome, 'kit-item-foto')}
      <span class="kit-item-nome">${esc(l.nome)}${l.moagemNome ? `<small>${esc(moagemCurta(l.moagemNome))}</small>` : ''}${l.extra ? '<small>acrescentado por você</small>' : l.aMais ? `<small>${l.aMais} a mais, por você</small>` : ''}</span>
      <span class="kit-item-qtd">${l.qtd}×</span></li>`).join('')}
  </ul>`;
}
// Revisão do cliente: só o que está no kit e o valor final (Adriano, 14/12). Retirados seguem na mensagem do pedido.
function linhasValores(t) {
  return `<div class="valor-linha valor-total"><span>Valor por kit</span><strong>${dinheiro(t.valor)}</strong></div>`;
}
function renderRevisao() {
  const t = totais();
  if (!t) return;
  $('#revisao').innerHTML = `
    <div class="cartao cartao-revisao">
      <div class="revisao-topo">
        <img class="revisao-mini" src="${esc(t.kit.foto.url)}" alt="" width="${t.kit.foto.largura || 3}" height="${t.kit.foto.altura || 4}">
        <div class="revisao-cab"><h2>${esc(t.kit.nome)}</h2>${t.mudou ? '<p class="revisao-mudou">com as suas mudanças</p>' : ''}
          <button type="button" class="btn-texto pequeno" data-ir="1">${personalizavel(t.kit) ? 'Mudar itens ou moagem' : 'Ver o kit'}</button></div>
      </div>
      <div class="revisao-corpo">
        ${listaDoKit(t)}
        <div class="kit-extra"><span class="rotulo">Cartão</span><span>${s.cartao.ligado ? esc(maiuscula(nomesDoCartao()) || 'Com mensagem') : 'Sem cartão'}</span><button type="button" class="btn-texto pequeno" data-ir="2">Editar</button></div>
        ${cartaoPronto() ? `<blockquote class="revisao-cartao">${esc(s.cartao.msg.trim())}</blockquote>` : ''}
        <div class="kit-extra"><span class="rotulo">Entrega</span><span>${esc(textoEntrega())}</span><button type="button" class="btn-texto pequeno" data-ir="2">Editar</button></div>
      </div>
    </div>`;
  $('#qtdKits').value = String(s.qtdKits);
  renderTotais();
  atualizarSite();
}
function renderTotais() {
  const t = totais();
  const frete = freteDaEntrega(s.entrega.tipo);
  const muitos = t && t.n >= 10 ? ' Para muitos kits ou endereços diferentes, a gente combina tudo pelo WhatsApp.' : '';
  $('#totais').innerHTML = t ? `
    ${linhasValores(t)}
    ${frete ? `<div class="valor-linha"><span>Frete</span><strong>${dinheiro(frete)}</strong></div>` : ''}
    ${t.n > 1 || frete ? `<div class="valor-linha valor-geral"><span>Total${t.n > 1 ? ` (${t.n} kits)` : ''}</span><strong>${dinheiro(t.total + (frete || 0))}</strong></div>` : ''}
    ${frete == null ? `<p class="nota">A entrega a gente combina pelo WhatsApp.${muitos}</p>` : frete === 0 ? `<p class="nota">Sem frete.${muitos}</p>` : muitos ? `<p class="nota">${muitos.trim()}</p>` : ''}` : '';
}

// ---------------- Resumo: painel ao lado (computador) e barra (celular) ----------------
function renderResumo() {
  const t = totais();
  if (!t) return;
  $('#painelConteudo').innerHTML = `
    <div class="resumo-kit">
      <img src="${esc(t.kit.foto.url)}" alt="" width="${t.kit.foto.largura || 3}" height="${t.kit.foto.altura || 4}">
      <div><b>${esc(t.kit.nome)}</b>${t.mudou ? '<small>com as suas mudanças</small>' : ''}</div>
    </div>
    ${listaDoKit(t)}
    ${s.passo >= 2 ? `<div class="kit-extra"><span class="rotulo">Cartão</span><span>${s.cartao.ligado ? (cartaoPronto() ? `Com mensagem${s.cartao.para.trim() ? ` para ${esc(s.cartao.para.trim())}` : ''}` : 'Falta a mensagem') : 'Sem cartão'}</span></div>
      ${s.entrega.tipo ? `<div class="kit-extra"><span class="rotulo">Entrega</span><span>${esc(textoEntrega())}</span></div>` : ''}` : ''}`;
  $('#painelValores').innerHTML = linhasValores(t);
  const pronto = podeAvancar(false);
  const botao = $('#painelAvancar');
  botao.hidden = s.passo === TOTAL_PASSOS;
  botao.textContent = s.passo === 1 ? 'Continuar: cartão e entrega' : 'Revisar e fechar';
  botao.classList.toggle('esperando', !pronto);
  $('#barraFoto').src = t.kit.foto.url;
  $('#barraTitulo').textContent = t.kit.nome;
  $('#barraSub').textContent = `${dinheiro(t.valor)}${t.mudou ? ' com as mudanças' : ''}`;
  const ba = $('#barraAvancar');
  ba.textContent = s.passo === 1 ? 'Continuar' : 'Revisar';
  ba.classList.toggle('esperando', !pronto);
  $('#barra').hidden = s.modo !== 'kit' || s.passo === TOTAL_PASSOS || TELAS.some(t => !$(t).hidden);
}
function renderEtapas() {
  $$('.etapa').forEach(b => {
    const n = Number(b.dataset.ir);
    b.classList.toggle('atual', n === s.passo);
    b.classList.toggle('feita', n < s.passo);
    if (n === s.passo) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  $('#etapaCelular').textContent = `${s.passo} de ${TOTAL_PASSOS} · ${NOMES_PASSOS[s.passo - 1]}`;
  $('#progresso').style.width = `${(s.passo / TOTAL_PASSOS) * 100}%`;
}

// ---------------- Navegação ----------------
// O endereço manda: #kit/<id> abre o kit, #kit/<id>/2 o cartão e a entrega, #kit/<id>/3 o fechamento.
// Assim o voltar do celular volta um passo e o link de um kit pode ser enviado para alguém.
const enderecoKit = (id, passo = 1) => `#kit/${id}${passo > 1 ? `/${passo}` : ''}`;
// Confere o que falta para abrir um passo. mostrar = avisa e leva ao ponto que falta.
function podeAvancar(mostrar, alvo = s.passo + 1) {
  const kit = acharKit(s.kitId);
  if (alvo >= 2 && kit && cafesSemMoagem(kit).length) {
    if (mostrar) abrirFolhaMoagem(kit, 'avancar');
    return false;
  }
  if (alvo >= 3) {
    if (s.cartao.ligado && !s.cartao.msg.trim()) {
      if (mostrar) { irPara(2); aviso('Escreva a mensagem do cartão ou desligue o cartão.'); $('#cartaoMsg').focus({ preventScroll: false }); }
      return false;
    }
    if (!s.entrega.tipo) { if (mostrar) { irPara(2); aviso('Escolha como receber o kit.'); $('.opcoes-entrega').scrollIntoView({ block: 'center' }); } return false; }
    if (s.entrega.tipo === 'local' && (!s.entrega.dia || !s.entrega.janela)) {
      if (mostrar) { irPara(2); aviso('Escolha o dia e o período da entrega.'); $('#agenda').scrollIntoView({ block: 'center' }); }
      return false;
    }
  }
  return true;
}
// Abre o passo na hora e acerta o endereço (o hashchange que vem em seguida encontra o passo aberto e não redesenha)
function irPara(passo) {
  mostrarPasso(passo);
  const alvo = enderecoKit(s.kitId, passo);
  if (location.hash !== alvo) location.hash = alvo;
}
function avancar() {
  if (!podeAvancar(true)) return;
  irParaOuOferta(s.passo + 1);
}
// A janela "Quer incluir?" abre ao ir para a revisão do pedido (Adriano, 14/12), uma vez por pedido
let destinoOferta = 3;
function irParaOuOferta(passo) {
  if (passo === TOTAL_PASSOS && s.passo < passo && !s.ofertaVista && candidatosOferta().length) { destinoOferta = passo; abrirOferta(); return; }
  irPara(passo);
}
function mostrarModo(modo) {
  s.modo = modo;
  document.body.dataset.modo = modo === 'kit' ? 'montar' : 'vitrine';
  if (modo !== 'kit') $('#barra').hidden = true;
  atualizarBarraVitrine();
}
function mostrarPasso(passo, { rolar = true } = {}) {
  s.passo = passo;
  document.body.dataset.etapa = String(passo);
  $$('.passo').forEach(el => { el.hidden = Number(el.dataset.etapa) !== passo; });
  TELAS.forEach(t => { $(t).hidden = true; });
  $('#carregando').hidden = true; $('#erroCarga').hidden = true;
  if (passo === 1) renderKitPagina();
  if (passo === 2) renderPresente();
  if (passo === 3) renderRevisao();
  renderResumo(); renderEtapas();
  if (rolar) window.scrollTo(0, 0);
}
let rolagemVitrine = 0;
const kitsVistos = new Set();
// forcar = redesenha mesmo se o kit e o passo já estão na tela (chegou catálogo novo)
function abrirKit(id, passo, { forcar = false } = {}) {
  const mesmo = s.modo === 'kit' && s.kitId === id;
  if (s.modo === 'vitrine') rolagemVitrine = scrollY;
  mostrarModo('kit');
  if (!s.carregado) {   // o catálogo ainda está chegando: a página do kit abre assim que ele chegar
    $$('.passo').forEach(el => { el.hidden = true; });
    $('#carregando').hidden = s.falhou; $('#erroCarga').hidden = !s.falhou;
    return;
  }
  const kit = acharKit(id);
  if (!kit) {
    voltarVitrine();
    aviso('Este kit não está mais na loja. Veja os kits de agora.');
    return;
  }
  if (!kitsVistos.has(id)) {   // Pixel e GA4: uma vez por kit em cada visita (medicao.js)
    kitsVistos.add(id);
    window.medir?.('kit', { id, nome: kit.nome, valor: valorDoKit(kit, s.escolha).valor, qtd: 1 });
  }
  if (s.kitId !== id) {   // outro kit: começa a escolha do zero (o cartão já escrito fica; como receber começa fechado)
    s.kitId = id; s.escolha = { itens: {}, extras: {} }; s.moagens = {}; s.qtdKits = 1;
    s.entrega = { tipo: '', dia: '', janela: '', chegarAte: '' };
    guardarRascunho();
  }
  let alvo = passo;
  while (alvo > 1 && !podeAvancar(false, alvo)) alvo--;
  if (alvo !== passo) history.replaceState(null, '', enderecoKit(id, alvo));
  const naTela = mesmo && s.passo === alvo && !$(`.passo[data-etapa="${alvo}"]`).hidden;
  if (naTela && !forcar) return;
  mostrarPasso(alvo, { rolar: !naTela });
}
function voltarVitrine() {
  if (location.hash.startsWith('#kit/')) history.replaceState(null, '', location.pathname + location.search);
  mostrarModo('vitrine');
  requestAnimationFrame(() => window.scrollTo({ top: rolagemVitrine }));
}
function lerEndereco({ forcar = false } = {}) {
  const m = location.hash.match(/^#kit\/([a-z0-9-]+)(?:\/([123]))?$/);
  if (m) { abrirKit(m[1], Number(m[2]) || 1, { forcar }); return; }
  if (s.modo !== 'vitrine') { mostrarModo('vitrine'); requestAnimationFrame(() => window.scrollTo({ top: rolagemVitrine })); }
}
window.addEventListener('hashchange', () => lerEndereco());

// ---------------- Eventos ----------------
document.addEventListener('click', e => {
  if (e.target.closest('[data-recarregar]')) { carregar(); return; }
  const ampliar = e.target.closest('[data-ampliar]');
  if (ampliar) {
    $('#folhaFotoImg').src = ampliar.dataset.ampliar; $('#folhaFotoImg').alt = ampliar.dataset.nome;
    $('#folhaFotoNome').textContent = ampliar.dataset.nome;
    $('#folhaFoto').showModal();
    return;
  }
  if (e.target.closest('[data-avancar]')) { avancar(); return; }
  // Voltar ao kit original: desfaz o que o cliente tirou, acrescentou e a moagem escolhida
  if (e.target.closest('[data-desfazer]')) {
    s.escolha = { itens: {}, extras: {} }; s.moagens = {};
    guardarRascunho(); renderKitPagina(); renderResumo();
    aviso('O kit voltou a ser como foi montado.');
    return;
  }
  // Recomeçar do zero: pede um segundo toque, para não apagar por engano
  const rec = e.target.closest('[data-recomecar]');
  if (rec) {
    if (rec.dataset.confirmar) { recomecar(); aviso('Pronto, pode começar de novo.'); return; }
    rec.dataset.confirmar = '1'; rec.dataset.texto = rec.textContent; rec.textContent = 'Toque de novo para apagar tudo';
    setTimeout(() => { if (rec.isConnected) { delete rec.dataset.confirmar; rec.textContent = rec.dataset.texto; } }, 4000);
    return;
  }
  const sacola = e.target.closest('[data-sacola]');
  if (sacola) {   // sacola do topo: volta ao kit em andamento, ou leva aos kits
    e.preventDefault();
    if (kitAtual()) location.hash = enderecoKit(s.kitId); else $('#kits').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  const vitrine = e.target.closest('[data-ir-vitrine]');
  if (vitrine) { e.preventDefault(); if (s.modo === 'kit') { history.pushState(null, '', location.pathname + location.search); lerEndereco(); } else window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const ir = e.target.closest('[data-ir]');
  if (ir && s.modo === 'kit') {
    const n = Number(ir.dataset.ir);
    if (n > s.passo && !podeAvancar(true, n)) return;
    irParaOuOferta(n);
    return;
  }
  const moagem = e.target.closest('[data-moagem]');
  if (moagem) {
    s.moagens[moagem.dataset.produto] = moagem.dataset.moagem;
    guardarRascunho();
    renderKitPagina(); renderResumo();
    $(`#kitPagina [data-produto="${CSS.escape(moagem.dataset.produto)}"][data-moagem="${CSS.escape(moagem.dataset.moagem)}"]`)?.focus({ preventScroll: true });
    return;
  }
  const item = e.target.closest('#kitPagina [data-item]');
  if (item) { mudarEscolha('item', item.dataset.item, Number(item.dataset.delta)); return; }
  const extra = e.target.closest('#kitPagina [data-extra]');
  if (extra) { mudarEscolha('extra', extra.dataset.extra, Number(extra.dataset.delta)); return; }
  const ver = e.target.closest('[data-ver-itens], .kp-itens');
  if (ver) {
    const card = ver.closest('.kp'), lista = card.querySelector('.kp-itens'), botao = card.querySelector('[data-ver-itens]');
    if (botao.hidden && !lista.classList.contains('aberta')) return;
    const aberta = lista.classList.toggle('aberta');
    botao.textContent = aberta ? 'ver menos' : 'ver todos';
    botao.hidden = false;
    return;
  }
  // "Comprar": o kit como foi cadastrado, direto para o cartão e a entrega.
  // Com café em pacote, antes abre a tela rápida da moagem (folhaMoagem); sem café, segue o link.
  const direto = e.target.closest('[data-direto]');
  if (direto) {
    const kit = acharKit(direto.dataset.direto);
    if (kit && cafesDoKit(kit).length) { e.preventDefault(); abrirFolhaMoagem(kit); return; }
    comprarDireto(direto.dataset.direto, {});
    return;   // o link segue para #kit/<id>/2
  }
  // "Personalizar": com café em pacote, a moagem vem antes, como no "Comprar" (a foto do cartão só amplia: data-ampliar)
  const personalizar = e.target.closest('.kp-personalizar');
  if (personalizar) {
    const kit = acharKit((personalizar.getAttribute('href') || '').replace('#kit/', ''));
    if (kit && cafesDoKit(kit).length) { e.preventDefault(); abrirFolhaMoagem(kit, 'personalizar'); return; }
  }
  // âncoras da vitrine: rolagem descontando o topo fixo
  const ancora = e.target.closest('.vitrine a[href^="#"], .menu a[href^="#"], .barra-vitrine a[href^="#"]');
  if (ancora && !ancora.getAttribute('href').startsWith('#kit/') && ancora.getAttribute('href').length > 1) {
    const alvo = document.getElementById(ancora.getAttribute('href').slice(1));
    if (alvo) { e.preventDefault(); window.scrollTo({ top: alvo.getBoundingClientRect().top + scrollY - ($('.topo-vitrine').offsetHeight + 8), behavior: 'smooth' }); }
  }
});
// ---------------- Tela rápida da moagem ----------------
// Abre no "Comprar", no "Personalizar" e ao sair da página do kit sem a moagem escolhida (Adriano, 13/12).
// Nada vem marcado: grão ou pó errado estraga o presente, então o cliente escolhe cada café antes de seguir.
const USO_MOAGEM = { 'Em grãos': 'Para moer na hora', Fina: 'Espresso e moka', Média: 'Coado e filtro', Grossa: 'Prensa francesa' };
const cafesDoKit = kit => kit.itens.filter(i => i.moagem);
const folha = { kitId: null, moagens: {}, modo: 'comprar' };   // modo: comprar | personalizar | avancar
function comprarDireto(id, moagens) {
  s.kitId = id; s.escolha = { itens: {}, extras: {} }; s.moagens = moagens; s.qtdKits = 1; s.ofertaVista = false;
  guardarRascunho();
}
// Café do kit ainda sem moagem escolhida pelo cliente
const cafesSemMoagem = kit => cafesDoKit(kit).filter(c => !moagemValida(s.moagens[c.id]));
function abrirFolhaMoagem(kit, modo = 'comprar') {
  folha.kitId = kit.id; folha.modo = modo;
  folha.moagens = modo !== 'comprar' && s.kitId === kit.id
    ? Object.fromEntries(cafesDoKit(kit).filter(c => moagemValida(s.moagens[c.id])).map(c => [c.id, s.moagens[c.id]])) : {};
  $('#folhaKit').textContent = `${kit.nome} · ${dinheiro(kit.preco)}`;
  renderFolhaMoagem();
  const d = $('#folhaMoagem');
  if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
}
function renderFolhaMoagem() {
  const kit = acharKit(folha.kitId);
  if (!kit) return;
  const cafes = cafesDoKit(kit);
  $('#folhaCafes').innerHTML = cafes.map(c => `
    <div class="folha-cafe">
      ${cafes.length > 1 ? `<p class="folha-cafe-nome">${c.qtd}× ${esc(c.nome)}</p>` : `<p class="folha-cafe-nome folha-so">${c.qtd}× ${esc(c.nome)}</p>`}
      <div class="folha-opcoes" role="radiogroup" aria-label="Moagem de ${esc(c.nome)}">${MOAGENS.map(m => {
        const on = folha.moagens[c.id] === m.nome;
        return `<button type="button" role="radio" class="folha-opcao ${on ? 'on' : ''}" aria-checked="${on}" data-folha-moagem="${esc(m.nome)}" data-produto="${esc(c.id)}"><b>${esc(m.curto)}</b><small>${esc(USO_MOAGEM[m.curto] || '')}</small></button>`;
      }).join('')}</div>
    </div>`).join('');
  const faltam = cafes.filter(c => !folha.moagens[c.id]).length;
  const b = $('#folhaSeguir');
  b.classList.toggle('esperando', faltam > 0);
  b.textContent = faltam === 0 ? (folha.modo === 'personalizar' ? 'Continuar: personalizar' : 'Continuar: cartão e entrega') : cafes.length > 1 && faltam < cafes.length ? `Falta a moagem de ${faltam} café${faltam > 1 ? 's' : ''}` : 'Escolha a moagem';
}
function fecharFolhaMoagem() {
  const d = $('#folhaMoagem');
  if (d.open) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
}
// Foto ampliada do item: fecha ao tocar em qualquer lugar (ou no X, ou com Esc)
$('#folhaFoto').addEventListener('click', () => $('#folhaFoto').close());
$('#folhaMoagem').addEventListener('click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-folha-fechar]')) { fecharFolhaMoagem(); return; }   // toque fora da folha também fecha
  const op = e.target.closest('[data-folha-moagem]');
  if (op) {
    folha.moagens[op.dataset.produto] = op.dataset.folhaMoagem;
    renderFolhaMoagem();
    $(`#folhaCafes [data-produto="${CSS.escape(op.dataset.produto)}"][data-folha-moagem="${CSS.escape(op.dataset.folhaMoagem)}"]`)?.focus({ preventScroll: true });
  }
});
$('#folhaSeguir').addEventListener('click', () => {
  const kit = acharKit(folha.kitId);
  if (!kit) { fecharFolhaMoagem(); return; }
  const falta = cafesDoKit(kit).find(c => !folha.moagens[c.id]);
  if (falta) { $(`#folhaCafes [data-produto="${CSS.escape(falta.id)}"]`)?.focus(); return; }
  fecharFolhaMoagem();
  if (folha.modo === 'comprar') { comprarDireto(kit.id, { ...folha.moagens }); location.hash = enderecoKit(kit.id, 2); return; }
  if (s.kitId !== kit.id) { s.kitId = kit.id; s.escolha = { itens: {}, extras: {} }; s.qtdKits = 1; s.moagens = {}; s.ofertaVista = false; }
  Object.assign(s.moagens, folha.moagens);
  guardarRascunho();
  if (folha.modo === 'personalizar') { location.hash = enderecoKit(kit.id, 1); return; }
  renderKitPagina(); renderResumo(); irPara(2);   // avancar: saiu da página do kit sem a moagem
});

$('#painelAvancar').addEventListener('click', avancar);
$('#barraAvancar').addEventListener('click', avancar);
window.addEventListener('scroll', atualizarBarraVitrine, { passive: true });

// Menu do celular (vitrine)
const botaoMenu = $('#abrirMenu');
function fecharMenu() { $('#menu').classList.remove('aberto'); botaoMenu.setAttribute('aria-expanded', 'false'); }
botaoMenu.addEventListener('click', () => {
  const abre = !$('#menu').classList.contains('aberto');
  $('#menu').classList.toggle('aberto', abre);
  botaoMenu.setAttribute('aria-expanded', String(abre));
});
$('#menu').addEventListener('click', e => { if (e.target.closest('a')) fecharMenu(); });

// Barra da vitrine no celular: aparece depois da primeira tela, some no rodapé
function atualizarBarraVitrine() {
  const el = $('#barraVitrine');
  if (s.modo !== 'vitrine' || computador()) { el.hidden = true; return; }
  const capa = $('.capa').getBoundingClientRect().bottom;
  const rodape = $('.rodape').getBoundingClientRect().top;
  el.hidden = !(capa < 0 && rodape > innerHeight - 40);
}

// Cartão e entrega
$('#cartaoModelos').addEventListener('click', e => {
  const b = e.target.closest('[data-modelo]');
  if (!b) return;
  s.cartao.modelo = b.dataset.modelo; renderModelos(); previaCartao(); guardarRascunho();
});
$('#cartaoLigado').addEventListener('change', e => { s.cartao.ligado = e.target.checked; $('#cartaoCampos').hidden = !s.cartao.ligado; guardarRascunho(); renderResumo(); });
for (const [sel, campo] of [['#cartaoPara', 'para'], ['#cartaoDe', 'de'], ['#cartaoMsg', 'msg']]) {
  $(sel).addEventListener('input', e => { s.cartao[campo] = e.target.value.slice(0, campo === 'msg' ? LOJA.cartaoMax : 60); previaCartao(); guardarRascunho(); renderResumo(); });
}
// Como receber: tocar na opção abre os detalhes; tocar de novo na mesma opção desmarca e fecha (Adriano, 13/12)
function escolherEntrega(tipo) {
  s.entrega.tipo = tipo;
  $$('input[name="entrega"]').forEach(r => { r.checked = r.value === tipo; });
  $('#agenda').hidden = s.entrega.tipo !== 'local';
  $('#prazoEnvio').hidden = s.entrega.tipo !== 'envio';
  guardarRascunho(); renderResumo(); renderTotais(); atualizarSite();
}
$$('input[name="entrega"]').forEach(r => {
  const opcao = r.closest('.opcao');
  let estava = false;
  opcao.addEventListener('pointerdown', () => { estava = r.checked; });
  r.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && r.checked) { e.preventDefault(); escolherEntrega(''); } });
  r.addEventListener('click', () => {
    if (estava) { estava = false; escolherEntrega(''); return; }
    escolherEntrega(r.value);
  });
});
$('#dias').addEventListener('click', e => {
  const b = e.target.closest('[data-dia]'); if (!b) return;
  s.entrega.dia = b.dataset.dia;
  $$('#dias .dia').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  guardarRascunho(); renderResumo();
});
$('#janelas').addEventListener('click', e => {
  const b = e.target.closest('[data-janela]'); if (!b) return;
  s.entrega.janela = b.dataset.janela;
  $$('#janelas .janela').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  guardarRascunho(); renderResumo();
});
$('#chegarAte').addEventListener('change', e => { s.entrega.chegarAte = e.target.value; guardarRascunho(); renderResumo(); });

// Quantidade de kits
const qtdInput = $('#qtdKits');
const lerQtd = () => Math.min(MAX_KITS, Math.max(1, parseInt(String(qtdInput.value).replace(/\D/g, ''), 10) || 1));
$('.bloco-qtd').addEventListener('click', e => {
  const b = e.target.closest('[data-qtd]'); if (!b) return;
  s.qtdKits = Math.min(MAX_KITS, Math.max(1, lerQtd() + Number(b.dataset.qtd)));
  qtdInput.value = String(s.qtdKits); renderTotais(); guardarRascunho();
});
qtdInput.addEventListener('focus', () => qtdInput.select());
qtdInput.addEventListener('input', () => { qtdInput.value = qtdInput.value.replace(/\D/g, '').slice(0, 4); s.qtdKits = lerQtd(); renderTotais(); });
qtdInput.addEventListener('blur', () => { s.qtdKits = lerQtd(); qtdInput.value = String(s.qtdKits); renderTotais(); guardarRascunho(); });

// ---------------- Fechar: pagar no site (Mercado Pago, Adriano 15/12/2026) ----------------
// O servidor refaz o valor, grava o pedido e abre o pagamento no Mercado Pago. Pix: o QR code aparece aqui.
// Cartão: só no Checkout Pro do Mercado Pago; o número do cartão nunca é digitado nesta página. No celular e no computador,
// o cliente vai para a página do Mercado Pago na mesma aba e volta (o jeito da documentação deles). A volta chega em ?pago=<pedido>.
// "Pago" só depois que o servidor confere no Mercado Pago.
const formSite = $('#formSite');
const SS_PAGAMENTO = 'kits_pagamento';
let pagamento = null, cicloPag = 0, janelaPag = null;

function mostrarTela(sel) {
  $$('.passo').forEach(el => { el.hidden = true; });
  TELAS.forEach(t => { $(t).hidden = t !== sel; });
  document.body.dataset.etapa = 'enviado';
  $('#barra').hidden = true;
  window.scrollTo({ top: 0 });
}
// Formas de fechar (Adriano, 15/12/2026): só as opções Pix, cartão e WhatsApp; os campos abrem logo embaixo da opção
// tocada e fecham ao tocar nela de novo. Uma aberta por vez; Pix e cartão usam o mesmo formulário (o que foi digitado fica).
// O pagamento no site aparece só quando a entrega tem valor fechado (regras.js > freteDaEntrega); senão, só o WhatsApp.
function abrirForma(forma) {
  const formas = $('#formas'), site = $('#caminhoSite'), whats = $('#formWhats');
  formas.dataset.aberta = forma;
  $$('.forma', formas).forEach(b => { const aberta = b.dataset.forma === forma; b.classList.toggle('aberta', aberta); b.setAttribute('aria-expanded', String(aberta)); });
  site.hidden = forma !== 'pix' && forma !== 'cartao';
  whats.hidden = forma !== 'whats';
  if (!site.hidden) {
    formas.querySelector(`[data-forma="${forma}"]`).after(site);
    formSite.metodo.value = forma;
    $('#pagar').textContent = textoPagar();
    $('#erroSite').textContent = '';
  }
  if (!whats.hidden) formas.querySelector('[data-forma="whats"]').after(whats);
}
const textoPagar = () => (formSite.metodo.value === 'cartao' ? 'Pagar com cartão' : 'Gerar o Pix');
$('#formas').addEventListener('click', e => {
  const b = e.target.closest('.forma');
  if (b) abrirForma(b.dataset.forma === $('#formas').dataset.aberta ? '' : b.dataset.forma);
});
function atualizarSite() {
  const pode = COMPRA_NO_SITE && freteDaEntrega(s.entrega.tipo) != null;
  const formas = $('#formas');
  $('#rotFormas').hidden = !pode;
  formas.hidden = !pode;
  $$('.so-sozinho').forEach(el => { el.hidden = pode; });
  if (!pode) {   // só o WhatsApp: o formulário dele já aparece aberto
    formas.dataset.aberta = '';
    $('#caminhoSite').hidden = true;
    formas.after($('#formWhats'));
    $('#formWhats').hidden = false;
  } else if (!formas.dataset.aberta) abrirForma('');
  // O endereço vai sempre: é o da entrega e o da nota fiscal (na retirada, só o da nota)
  $('#enderecoSite').hidden = false;
  $('#tituloEndereco').textContent = s.entrega.tipo === 'retirar' ? 'Endereço para a nota fiscal' : 'Endereço de entrega';
  if (s.entrega.tipo === 'local') {
    if (!formSite.cidade.value.trim()) formSite.cidade.value = LOJA.entrega.cidadeLocal;
    if (!formSite.uf.value.trim()) formSite.uf.value = 'RS';
  }
}
function formatarDocumento(v) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2}).*/, '$1.$2.$3/$4-$5');
}
function mascara(campo, formatar) {
  formSite[campo].addEventListener('input', e => {
    if (e.inputType && e.inputType.startsWith('delete')) return;
    formSite[campo].value = formatar(formSite[campo].value);
  });
}
mascara('documento', formatarDocumento);
// CNPJ: pede razão social e inscrição estadual (a nota é emitida na Betalabs)
const ehEmpresa = () => formSite.documento.value.replace(/\D/g, '').length === 14;
// CPF e CNPJ conferidos pelos dígitos verificadores aqui mesmo, na hora (Adriano, 15/12: antes a loja só via o tamanho)
function cpfValido(d) {
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[n])) return false;
  }
  return true;
}
function cnpjValido(d) {
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  for (const n of [12, 13]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2].slice(13 - n)[i];
    const resto = soma % 11;
    if ((resto < 2 ? 0 : 11 - resto) !== Number(d[n])) return false;
  }
  return true;
}
// Mensagem do documento: aparece quando o número está completo e errado, ou ao sair do campo incompleto
function conferirDocumento(saindo) {
  const d = formSite.documento.value.replace(/\D/g, '');
  let msg = '';
  if (d.length === 11 && !cpfValido(d)) msg = 'Este CPF não existe. Confira os números.';
  else if (d.length === 14 && !cnpjValido(d)) msg = 'Este CNPJ não existe. Confira os números.';
  else if (saindo && d.length && d.length !== 11 && d.length !== 14) msg = 'O CPF tem 11 números (o CNPJ, 14).';
  $('#erroDocumento').textContent = msg;
  formSite.documento.setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg && (d.length === 11 || d.length === 14);
}
formSite.documento.addEventListener('input', () => { $('#empresaSite').hidden = !ehEmpresa(); conferirDocumento(false); });
formSite.documento.addEventListener('blur', () => conferirDocumento(true));
formSite.semIe.addEventListener('change', () => { formSite.ie.disabled = formSite.semIe.checked; if (formSite.semIe.checked) formSite.ie.value = ''; });
mascara('ie', v => v.replace(/[^\d.\-/]/g, '').slice(0, 20));
mascara('telefone', v => formatarTelefone(v));
mascara('cep', v => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; });
mascara('uf', v => v.replace(/[^a-z]/gi, '').slice(0, 2).toUpperCase());
// CEP: completa rua, bairro, cidade e estado pelo ViaCEP (só o que estiver vazio; o cliente confere e corrige)
let cepBuscado = '';
formSite.cep.addEventListener('input', async () => {
  const cep = formSite.cep.value.replace(/\D/g, '');
  if (cep.length !== 8 || cep === cepBuscado) return;
  cepBuscado = cep;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const d = await r.json();
    if (d.erro) return;
    for (const [campo, valor] of [['rua', d.logradouro], ['bairro', d.bairro], ['cidade', d.localidade], ['uf', d.uf]]) {
      if (valor && (!formSite[campo].value.trim() || campo === 'cidade' || campo === 'uf')) formSite[campo].value = valor;
    }
    (formSite.rua.value ? formSite.numero : formSite.rua).focus();
  } catch { /* sem CEP automático: o cliente digita */ }
});

// O que vai para o servidor (o mesmo pedido do WhatsApp e do site)
function corpoDoPedido(t) {
  return {
    kit: t.kit.id, escolha: t.escolha, qtdKits: t.n,
    moagens: Object.fromEntries(t.itens.filter(l => l.moagemNome).map(l => [l.id, l.moagemNome])),
    cartao: s.cartao.ligado ? { ligado: true, para: s.cartao.para.trim(), de: s.cartao.de.trim(), msg: s.cartao.msg.trim(), ...(modeloAtual() ? { modelo: modeloAtual().id } : {}) } : { ligado: false },
    entrega: s.entrega, teste: LOJA.emConstrucao, ofertaVista: s.ofertaVista,
  };
}
const guardarPagamento = () => { try { sessionStorage.setItem(SS_PAGAMENTO, JSON.stringify(pagamento)); } catch { /* sem armazenamento */ } };

formSite.addEventListener('submit', async e => {
  e.preventDefault();
  if (s.enviando) return;
  const erro = $('#erroSite');
  erro.textContent = '';
  if (!podeAvancar(true, TOTAL_PASSOS)) return;
  const t = totais();
  if (!t) return;
  const f = formSite;
  const falta = (campo, msg) => { erro.textContent = msg; campo?.focus(); };
  const endereco = $('#enderecoSite').hidden ? null : Object.fromEntries(['cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'].map(c => [c, f[c].value.trim()]));
  const cliente = { nome: f.nome.value.trim(), documento: f.documento.value, email: f.email.value.trim(), telefone: f.telefone.value, endereco,
    ...(ehEmpresa() ? { razao: f.razao.value.trim(), ie: f.ie.value, semIe: f.semIe.checked } : {}) };
  // conferência rápida aqui; o servidor confere tudo de novo
  if (cliente.nome.split(/\s+/).filter(Boolean).length < 2) return falta(f.nome, 'Digite o nome completo.');
  const doc = cliente.documento.replace(/\D/g, '');
  if (doc.length !== 11 && doc.length !== 14) return falta(f.documento, 'Digite o CPF (ou o CNPJ).');
  if (!conferirDocumento(true)) return falta(f.documento, doc.length === 14 ? 'Este CNPJ não existe. Confira os números.' : 'Este CPF não existe. Confira os números.');
  if (ehEmpresa() && cliente.razao.length < 3) return falta(f.razao, 'Digite a razão social da empresa.');
  if (ehEmpresa() && !cliente.semIe && cliente.ie.replace(/\D/g, '').length < 8) return falta(f.ie, 'Digite a inscrição estadual, ou marque que a empresa não tem.');
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(cliente.email)) return falta(f.email, 'Confira o e-mail.');
  if (cliente.telefone.replace(/\D/g, '').length < 10) return falta(f.telefone, 'Digite o WhatsApp com DDD.');
  if (endereco) for (const c of ['cep', 'rua', 'numero', 'bairro', 'cidade', 'uf']) if (!endereco[c]) return falta(f[c], 'Complete o endereço.');
  const metodo = f.metodo.value;
  if (!metodo) return falta($('#formas .forma'), 'Escolha Pix ou cartão.');

  janelaPag = null;   // cartão: vai para o Mercado Pago na mesma aba, no celular e no computador (Adriano, 15/12)
  const botao = $('#pagar');
  s.enviando = true; botao.disabled = true; botao.textContent = 'Abrindo o pagamento…';
  let r;
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), 20000);
  try {
    const resp = await fetch(`${API}/api/pagamentos`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...corpoDoPedido(t), metodo, cliente }), signal: controle.signal });
    r = { status: resp.status, ...(await resp.json().catch(() => ({}))) };
  } catch { r = { status: 0 }; } finally { clearTimeout(timer); }
  s.enviando = false; botao.disabled = false; botao.textContent = textoPagar();
  if (r.status !== 201) {
    try { janelaPag?.close(); } catch { /* já fechada */ }
    janelaPag = null;
    if (r.status === 409) { erro.textContent = 'Este kit acabou de mudar na loja. Vamos atualizar a página para você conferir.'; await carregar(); return; }
    erro.textContent = r.erro || 'Não deu para abrir o pagamento agora. Tente de novo ou peça pelo WhatsApp.';
    return;
  }
  pagamento = { id: r.id, metodo, total: r.total, kitId: t.kit.id, kitNome: t.kit.nome, qtd: t.n, checkout: r.checkout || '', pix: r.pix || null };
  guardarPagamento();
  if (metodo === 'pix') mostrarPix();
  else if (janelaPag && !janelaPag.closed) { janelaPag.location.href = r.checkout; mostrarCartao(); }
  else {   // vai para o Mercado Pago na mesma aba e volta em ?pago=<pedido>
    mostrarCartao(); acompanhar();   // se o cliente voltar pelo botão do navegador, a página já está na espera, com o link do pagamento
    location.href = r.checkout;
    return;
  }
  acompanhar();
});

function mostrarPix() {
  const p = pagamento.pix || {};
  $('#pixImagem').src = p.imagem || '';
  $('#pixCodigo').value = p.codigo || '';
  $('#pixValor').textContent = dinheiro(pagamento.total);
  $('#pixCopiar').textContent = 'Copiar código Pix';
  mostrarTela('#telaPix');
}
// voltou = o cliente acabou de voltar do Mercado Pago e a confirmação ainda não chegou.
// analise = o Mercado Pago está analisando o pagamento: o cliente já pagou, não troca de forma nem paga de novo.
function mostrarCartao({ voltou = false, analise = false } = {}) {
  $('#cartaoTitulo').textContent = analise ? 'Pagamento em análise' : voltou ? 'Confirmando o pagamento' : 'Finalize no cartão';
  $('#cartaoTexto').textContent = analise
    ? 'O Mercado Pago está analisando o seu pagamento. Assim que for aprovado, a equipe avisa você pelo WhatsApp. Não é preciso pagar de novo.'
    : voltou ? 'Estamos confirmando com o Mercado Pago, o que pode levar alguns instantes.'
      : 'O pagamento é feito no ambiente seguro do Mercado Pago. Quando terminar, a confirmação aparece aqui.';
  $('#cartaoAbrir').href = pagamento.checkout || '#';
  $('#cartaoAbrir').target = janelaPag && !janelaPag.closed ? 'pagamento' : '';   // na janela já aberta, ou nesta página
  $('#cartaoAbrir').hidden = voltou || analise || !pagamento.checkout;
  $('#cartaoEspera').textContent = voltou ? 'Confirmando…' : 'Aguardando o pagamento…';
  $('#cartaoEspera').hidden = analise;
  $('#cartaoVoltar').hidden = analise;
  mostrarTela('#telaCartao');
}
function emAnalise() {
  if (pagamento.analise) return;
  pagamento.analise = true;
  guardarPagamento();
  try { janelaPag?.close(); } catch { /* já fechada */ }
  mostrarCartao({ analise: true });
}
$('#pixCopiar').addEventListener('click', async () => {
  const campo = $('#pixCodigo');
  try { await navigator.clipboard.writeText(campo.value); } catch { campo.select(); document.execCommand?.('copy'); }
  $('#pixCopiar').textContent = 'Código copiado';
});

// Pergunta ao servidor (que confere no Mercado Pago) até o pagamento ser confirmado
async function conferirAgora() {
  if (!pagamento) return;
  try {
    const r = await fetch(`${API}/api/pagamentos/${pagamento.id}`);
    if (!r.ok) return;
    const d = await r.json();
    if (d.situacao === 'pago') pago(d);
    else if (['falhou', 'cancelado', 'estornado'].includes(d.situacao)) naoPago();
    else if (d.situacao === 'analise') emAnalise();
  } catch { /* tenta de novo no próximo ciclo */ }
}
// A cada 5 s nos primeiros minutos, depois mais devagar (o pagamento vale 1 hora). Só com a página à vista; ao voltar para
// ela, confere na hora. O servidor também confere sozinho, então o pedido não depende desta página ficar aberta.
function acompanhar() {
  clearTimeout(cicloPag);
  const inicio = Date.now();
  const ciclo = () => {
    const passou = Date.now() - inicio;
    if (!pagamento || passou > 75 * 60e3) return;
    if (document.visibilityState === 'visible') conferirAgora();
    cicloPag = setTimeout(ciclo, passou < 3 * 60e3 ? 5000 : passou < 15 * 60e3 ? 10000 : 20000);
  };
  cicloPag = setTimeout(ciclo, 4000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && pagamento) conferirAgora(); });
// A janela do cartão, ao voltar do Mercado Pago, avisa esta página para conferir na hora
window.addEventListener('message', e => { if (e.origin === location.origin && e.data === 'kits-conferir' && pagamento) conferirAgora(); });

function pago(d) {
  clearTimeout(cicloPag);
  try { janelaPag?.close(); } catch { /* já fechada */ }
  const p = pagamento;
  pagamento = null;
  try { sessionStorage.removeItem(SS_PAGAMENTO); localStorage.removeItem(LS_RASCUNHO); } catch { /* sem armazenamento */ }
  // Pixel e GA4: uma compra por pedido, mesmo que a confirmação chegue em duas abas
  try {
    const chave = `kits_compra_${p.id}`;
    if (!localStorage.getItem(chave)) {
      localStorage.setItem(chave, '1');
      window.medir?.('compra', { pedido: p.id, id: d.kit || p.kitId, nome: d.kitNome || p.kitNome, valor: d.total ?? p.total, qtd: d.qtd || p.qtd });
    }
  } catch { /* sem armazenamento: não mede, para não medir duas vezes */ }
  $('#pagoTexto').textContent = `Pedido ${p.id.slice(0, 8).toUpperCase()}. Seu kit já está com a equipe, e a gente confirma a entrega pelo WhatsApp.`;
  mostrarTela('#telaPago');
}
function naoPago() {
  clearTimeout(cicloPag);
  try { janelaPag?.close(); } catch { /* já fechada */ }
  pagamento = null;
  try { sessionStorage.removeItem(SS_PAGAMENTO); } catch { /* sem armazenamento */ }
  voltarAoPagamento();
  $('#erroSite').textContent = 'O pagamento não foi concluído. Tente de novo ou escolha outra forma.';
}
function voltarAoPagamento() {
  clearTimeout(cicloPag);
  TELAS.forEach(t => { $(t).hidden = true; });
  if (s.kitId && acharKit(s.kitId)) { history.replaceState(null, '', enderecoKit(s.kitId, TOTAL_PASSOS)); mostrarModo('kit'); mostrarPasso(TOTAL_PASSOS); }
  else voltarVitrine();
}
// Voltar para trocar a forma de pagamento: o pagamento que ficou aberto é cancelado no Mercado Pago, para o Pix antigo não
// ser pago por engano junto com o novo. Se nesse meio tempo ele já foi pago, aparece a confirmação.
$$('[data-voltar-pagar]').forEach(b => b.addEventListener('click', async () => {
  if (b.disabled) return;
  clearTimeout(cicloPag);
  try { janelaPag?.close(); } catch { /* já fechada */ }
  const p = pagamento;
  if (p) {
    const texto = b.textContent;
    b.disabled = true; b.textContent = 'Voltando…';
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), 8000);
    try {
      const r = await fetch(`${API}/api/pagamentos/${p.id}/cancelar`, { method: 'POST', signal: controle.signal });
      const d = r.ok ? await r.json() : {};
      if (d.situacao === 'pago' && pagamento === p) { pago(d); return; }
      if (d.situacao === 'analise' && pagamento === p) { emAnalise(); acompanhar(); return; }
    } catch { /* sem resposta: o pagamento aberto vence sozinho em 1 hora */ } finally { clearTimeout(timer); b.disabled = false; b.textContent = texto; }
  }
  pagamento = null;
  try { sessionStorage.removeItem(SS_PAGAMENTO); } catch { /* sem armazenamento */ }
  voltarAoPagamento();
}));
$$('[data-outro-kit]').forEach(b => b.addEventListener('click', recomecar));

// Volta da página do Mercado Pago ou recarregou a página no meio do pagamento. O Mercado Pago devolve o cliente em
// ?pago=<pedido> e acrescenta os parâmetros dele (external_reference é o mesmo pedido); #pago/<pedido> é o formato antigo.
function retomarPagamento() {
  const q = new URLSearchParams(location.search);
  const ehPedido = v => (/^[a-f0-9-]{36}$/.test(v || '') ? v : '');
  const voltou = ehPedido(q.get('pago')) || ehPedido(q.get('external_reference')) || ehPedido(location.hash.match(/^#pago\/([a-f0-9-]{36})/)?.[1]);
  try { pagamento = JSON.parse(sessionStorage.getItem(SS_PAGAMENTO) || 'null'); } catch { pagamento = null; }
  if (voltou) {
    if (!pagamento || pagamento.id !== voltou) pagamento = { id: voltou, metodo: 'cartao', total: 0, kitId: '', kitNome: '', qtd: 1, checkout: '' };
    guardarPagamento();
    history.replaceState(null, '', location.pathname);   // tira do endereço o pedido e os parâmetros do Mercado Pago
    // Voltou dentro da janela do cartão: a página que abriu a janela confere na hora e a fecha
    try { if (window.opener && window.opener !== window) window.opener.postMessage('kits-conferir', location.origin); } catch { /* sem a outra página */ }
  }
  if (!pagamento?.id) { pagamento = null; return false; }
  mostrarModo('kit');
  if (pagamento.metodo === 'pix' && pagamento.pix) mostrarPix();
  else mostrarCartao({ voltou: !!voltou || !pagamento.checkout, analise: !!pagamento.analise });
  conferirAgora();
  acompanhar();
  return true;
}

// ---------------- Fechar: WhatsApp ----------------
const form = $('#formWhats');
function formatarTelefone(v) {
  if (/^\s*\+/.test(v)) return v;
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
form.contato.addEventListener('input', e => {
  const apagando = e.inputType && e.inputType.startsWith('delete');
  const novo = formatarTelefone(form.contato.value);
  if (apagando && novo.length > form.contato.value.length) return;
  form.contato.value = novo;
});

const linkWhats = texto => `https://wa.me/${LOJA.whatsapp}?text=${encodeURIComponent(texto)}`;
// A primeira frase é a que o robô do WhatsApp reconhece (atendimento/00): não mudar sem conferir lá.
function mensagemWhats(nome, obs, t, valor) {
  return [
    'Olá! Montei um kit no site e quero fazer o pedido.',
    '',
    `*${nomeDoPedido(t)}*`,
    ...t.itens.map(l => `• ${linhaItem(l)}`),
    ...t.retirados.map(l => `Sem: ${l.qtd}× ${l.nome}`),
    '',
    s.cartao.ligado ? `Cartão: ${nomesDoCartao() || 'sem nomes'}${modeloAtual() ? ` (${modeloAtual().nome})` : ''}` : 'Sem cartão',
    s.cartao.ligado ? `“${s.cartao.msg.trim()}”` : '',
    `Entrega: ${textoEntrega()}`,
    '',
    `Quantidade: ${t.n} ${t.n === 1 ? 'kit' : 'kits'}`,
    `Valor: ${dinheiro(valor)} por kit${t.n > 1 ? ` (${dinheiro(valor * t.n)} os ${t.n} kits)` : ''}`,
    freteDaEntrega(s.entrega.tipo) == null ? 'Frete: a combinar' : freteDaEntrega(s.entrega.tipo) ? `Frete: ${dinheiro(freteDaEntrega(s.entrega.tipo))} · Total: ${dinheiro(valor * t.n + freteDaEntrega(s.entrega.tipo))}` : 'Sem frete',
    `Nome: ${nome}`,
    obs ? `Obs.: ${obs}` : '',
  ].filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n').trim();
}
// Grava o pedido no servidor (aparece no Painel dos kits). Se a internet falhar, o WhatsApp abre do mesmo jeito:
// a venda não pode parar por causa do registro.
async function registrarPedido(t, nome, contato, obs) {
  const corpo = { ...corpoDoPedido(t), nome, contato, obs };
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), 7000);
  try {
    const r = await fetch(`${API}/api/pedidos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: controle.signal });
    const dados = await r.json().catch(() => ({}));
    return { status: r.status, ...dados };
  } catch {
    return { status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  if (s.enviando) return;
  const erro = $('#erroForm');
  erro.textContent = '';
  if (!podeAvancar(true, TOTAL_PASSOS)) return;
  const t = totais();
  if (!t) return;
  const nome = form.nome.value.trim().slice(0, 80);
  const contato = form.contato.value.trim().slice(0, 30);
  if (!nome) { erro.textContent = 'Digite o seu nome.'; form.nome.focus(); return; }
  if (contato.replace(/\D/g, '').length < 10) { erro.textContent = 'Digite o seu WhatsApp com DDD.'; form.contato.focus(); return; }
  const obs = form.obs.value.trim().slice(0, 400);

  const botao = $('#enviar');
  s.enviando = true; botao.disabled = true; botao.textContent = 'Enviando…';
  const r = await registrarPedido(t, nome, contato, obs);
  s.enviando = false; botao.disabled = false; botao.textContent = 'Pedir pelo WhatsApp';
  if (r.status === 409) {   // o kit saiu da loja ou mudou enquanto o cliente escolhia
    erro.textContent = 'Este kit acabou de mudar na loja. Vamos atualizar a página para você conferir.';
    await carregar();
    return;
  }
  if (r.status === 400 && r.erro) { erro.textContent = r.erro; return; }
  // valor conferido pelo servidor; sem resposta, vale o da tela (o mesmo cálculo)
  const valor = r.status === 201 && Number.isFinite(r.valorKit) ? r.valorKit : t.valor;
  const link = linkWhats(mensagemWhats(nome, obs, t, valor));
  window.medir?.('pedido', { id: t.kit.id, nome: t.kit.nome, valor: valor * t.n, qtd: t.n });
  try { localStorage.removeItem(LS_RASCUNHO); } catch { /* sem armazenamento */ }
  $('#abrirWhats').href = link;
  mostrarTela('#enviado');
  // No celular, já abre o WhatsApp com a mensagem pronta (o botão continua ali, caso não abra)
  if (matchMedia('(hover: none)').matches) setTimeout(() => { location.href = link; }, 900);
});

// Recomeçar: apaga o kit em andamento, o cartão e a entrega e volta para os kits
function recomecar() {
  try { localStorage.removeItem(LS_RASCUNHO); } catch { /* sem armazenamento */ }
  s.kitId = null; s.escolha = { itens: {}, extras: {} }; s.moagens = {}; s.qtdKits = 1; s.ofertaVista = false;
  s.cartao = { ligado: false, para: '', de: '', msg: '' };
  s.entrega = { tipo: '', dia: '', janela: '', chegarAte: '' };
  form.reset();
  marcarSacola();
  history.pushState(null, '', location.pathname + location.search);
  rolagemVitrine = 0;
  lerEndereco();
  requestAnimationFrame(() => $('#kits').scrollIntoView());
}
$('#outroKit').addEventListener('click', recomecar);

// Links simples para o WhatsApp
const TEXTOS_WHATS = {
  simples: 'Olá! Quero um kit de presente da Blooming Club.',
  empresa: 'Olá! Quero kits de presente da Blooming Club para a minha empresa.',
};
$$('[data-whats]').forEach(a => { a.href = linkWhats(TEXTOS_WHATS[a.dataset.whats] || TEXTOS_WHATS.simples); });
$$('[data-whats-numero]').forEach(a => { a.textContent = `WhatsApp ${LOJA.whatsappTexto}`; });

// ---------------- Janela "Quer incluir?" ----------------
// Ligada e montada no painel (Ajustes > Janela antes de fechar): até 3 produtos, pelo preço avulso, uma vez por pedido.
// Café incluído pede a moagem ali mesmo (a moagem é sempre escolha do cliente).
// Texto padrão (Adriano, 14/12): benefício para quem recebe e o momento certo; a equipe troca no painel.
const OFERTA_PADRAO = {
  titulo: 'Deixe o presente ainda mais especial',
  sub: 'Um último toque antes de fechar. Vai montado junto, no mesmo kit.',
};
// Só oferece o que ainda não está no kit (Adriano, 14/12): nem item que já vem nele, nem o que o cliente já acrescentou.
// A lista é fixada ao abrir, para o item não sumir quando o cliente toca em "+" na própria janela.
let listaOferta = [];
const ofertaDoKit = () => (kitDaConta()?.opcionais || []).filter(o => listaOferta.includes(o.id));
function candidatosOferta() {
  const kit = kitAtual();
  if (!kit) return [];
  const noKit = new Set(kit.itens.map(i => i.id));
  return s.oferta.map(o => o.id).filter(id => !noKit.has(id) && !s.escolha.extras[id]);
}
function abrirOferta() {
  listaOferta = candidatosOferta();
  renderOferta();
  const d = $('#folhaOferta');
  if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
}
function fecharOferta() {
  s.ofertaVista = true;
  const d = $('#folhaOferta');
  if (d.open) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
  renderRevisao(); renderResumo();
}
const ofertaSemMoagem = () => ofertaDoKit().filter(o => o.moagem && s.escolha.extras[o.id] && !moagemValida(s.moagens[o.id]));
function renderOferta() {
  const t = totais();
  if (!t) return;
  const lista = ofertaDoKit();
  $('#ofertaKit').textContent = t.kit.nome;
  $('#ofertaTitulo').textContent = s.ofertaTextos.titulo || OFERTA_PADRAO.titulo;
  $('#ofertaSub').textContent = s.ofertaTextos.sub || OFERTA_PADRAO.sub;
  $('#ofertaItens').innerHTML = lista.map(o => {
    const dentro = !!s.escolha.extras[o.id];
    return `<li class="kl ${dentro ? 'on' : ''}">
      ${miniatura(o.foto, o.nome, 'kl-foto oferta-foto')}
      <div class="kl-corpo">
        <span class="kl-nome">${esc(o.nome)}</span>
        <small class="kl-nota">${dentro ? `Incluído no kit · + ${dinheiro(o.preco)}` : `+ ${dinheiro(o.preco)} por kit`}</small>
        ${dentro && o.moagem ? `<div class="moagens" role="radiogroup" aria-label="Moagem de ${esc(o.nome)}">${MOAGENS.map(m => {
          const on = s.moagens[o.id] === m.nome;
          return `<button type="button" role="radio" class="moagem ${on ? 'on' : ''}" aria-checked="${on}" data-oferta-moagem="${esc(m.nome)}" data-oferta-produto="${esc(o.id)}" title="${esc(m.nome)}">${esc(m.curto)}</button>`;
        }).join('')}</div>` : ''}
      </div>
      ${dentro ? `<button type="button" class="kl-botao" data-oferta="${esc(o.id)}" data-oferta-q="0">Tirar</button>`
        : `<button type="button" class="kl-mais" data-oferta="${esc(o.id)}" data-oferta-q="1" aria-label="Incluir ${esc(o.nome)}">+</button>`}
    </li>`;
  }).join('');
  $('#ofertaValores').innerHTML = `<div class="valor-linha valor-total"><span>Valor por kit</span><strong>${dinheiro(t.valor)}</strong></div>
    ${t.n > 1 ? `<div class="valor-linha valor-geral"><span>Total (${t.n} kits)</span><strong>${dinheiro(t.total)}</strong></div>` : ''}`;
  const incluiu = lista.some(o => s.escolha.extras[o.id]);
  const falta = ofertaSemMoagem().length;
  const b = $('#ofertaSeguir');
  b.hidden = !incluiu;
  b.classList.toggle('esperando', falta > 0);
  b.textContent = falta ? 'Escolha a moagem do café' : 'Incluir e revisar o pedido';
  $('#ofertaNao').hidden = incluiu;
}
$('#folhaOferta').addEventListener('click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-oferta-fechar]')) { fecharOferta(); return; }
  const b = e.target.closest('[data-oferta]');
  if (b) {
    const id = b.dataset.oferta, q = Number(b.dataset.ofertaQ);
    const extras = { ...s.escolha.extras };
    if (q > 0) extras[id] = q; else delete extras[id];
    s.escolha = { itens: { ...s.escolha.itens }, extras };
    guardarRascunho(); renderOferta();
    $(`#ofertaItens [data-oferta="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    return;
  }
  const m = e.target.closest('[data-oferta-moagem]');
  if (m) {
    s.moagens[m.dataset.ofertaProduto] = m.dataset.ofertaMoagem;
    guardarRascunho(); renderOferta();
  }
});
$('#folhaOferta').addEventListener('cancel', e => { e.preventDefault(); fecharOferta(); });   // Esc
$('#ofertaNao').addEventListener('click', () => { fecharOferta(); irPara(destinoOferta); });
$('#ofertaSeguir').addEventListener('click', () => {
  const falta = ofertaSemMoagem()[0];
  if (falta) { $(`#ofertaItens [data-oferta-produto="${CSS.escape(falta.id)}"]`)?.focus(); return; }
  fecharOferta(); irPara(destinoOferta);
});

// ---------------- Catálogo ----------------
async function buscarCatalogo() {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), 10000);
  try {
    const r = await fetch(`${API}/api/catalogo`, { signal: controle.signal });
    if (!r.ok) throw new Error(`catálogo ${r.status}`);
    const d = await r.json();
    if (!Array.isArray(d.kits)) throw new Error('catálogo fora do formato');
    return d;
  } finally {
    clearTimeout(timer);
  }
}
function aplicarCatalogo({ kits, site, oferta, cartao }) {
  s.cartaoModelos = (Array.isArray(cartao?.modelos) ? cartao.modelos : []).filter(id => modeloDoCartao(id));
  if (s.passo === 2) queueMicrotask(() => { renderModelos(); previaCartao(); });
  const of = Array.isArray(oferta) ? { produtos: oferta } : oferta || {};
  const primeira = !s.carregado;
  const fotosMudaram = JSON.stringify(site || {}) !== JSON.stringify(s.site);
  s.kits = kits; s.site = site || {}; s.oferta = Array.isArray(of.produtos) ? of.produtos : []; s.ofertaTextos = { titulo: of.titulo || '', sub: of.sub || '' }; s.carregado = true; s.falhou = false;
  if (fotosMudaram) renderVagas();
  if (primeira) lerRascunho();
  if (s.kitId && !acharKit(s.kitId)) { s.kitId = null; s.escolha = { itens: {}, extras: {} }; s.moagens = {}; }
  renderKits();
  marcarSacola();
  if (s.modo === 'kit' && TELAS.every(t => $(t).hidden)) lerEndereco({ forcar: true });   // (re)abre o kit do endereço com os dados novos
}
// O último catálogo visto neste aparelho aparece na hora (até um dia); o do servidor vem em seguida e vale.
async function carregar() {
  let mostrou = s.carregado;
  if (!mostrou) {
    try {
      const c = JSON.parse(localStorage.getItem(LS_CATALOGO) || 'null');
      if (c && Date.now() - c.em < 86400e3 && Array.isArray(c.kits) && c.kits.length) { aplicarCatalogo(c); mostrou = true; }
    } catch { /* sem cópia guardada */ }
  }
  try {
    const d = await buscarCatalogo();
    aplicarCatalogo(d);
    try { localStorage.setItem(LS_CATALOGO, JSON.stringify({ em: Date.now(), kits: d.kits, site: d.site || {}, oferta: d.oferta || {} })); } catch { /* sem armazenamento */ }
  } catch (err) {
    console.error(err);
    if (mostrou) return;
    s.falhou = true;
    renderKits();
    if (s.modo === 'kit') { $('#carregando').hidden = true; $('#erroCarga').hidden = false; }
  }
}
$('#tentarDeNovo').addEventListener('click', () => { s.falhou = false; $('#erroCarga').hidden = true; $('#carregando').hidden = false; carregar(); });

// ---------------- Início ----------------
renderFaq();
renderVagas();
if (!retomarPagamento()) lerEndereco();
atualizarBarraVitrine();
carregar();
