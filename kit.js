// Loja de kits de presente (/kit/): vitrine de vendas + montagem em 5 passos (Box → Cafés → Acessórios → Presente → Fechar).
// Fecha de dois jeitos: pelo WhatsApp (grava em "solicitacoes", que o app transforma em lead, e abre a mensagem pronta)
// ou no site (carrinho da Betalabs, ligado em loja.js depois da fase 2 de app/03).
// Lê só o catálogo público (nome, categoria, foto e preço de venda; nunca o custo). Preço: regras-kit.js (o mesmo do app).
import { TITULO_KIT, categoriaDe, ehCaixa, ordemCategoria, precoDoKit, arred, LIMITE_CAFES, TAXA_MONTAGEM, WHATSAPP_EQUIPE, WHATSAPP_EQUIPE_TEXTO } from './regras-kit.js';
import { LOJA } from './loja.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dinheiro = v => brl.format(Number(v) || 0);
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const LS_RASCUNHO = 'kit_cliente_rascunho_v2';
const CATS_EXTRAS = ['Acessórios', 'Xícaras'];
const MAX_POR_ITEM = 99;
const TOTAL_PASSOS = 5;
const NOMES_PASSOS = ['Box', 'Cafés', 'Acessórios', 'Presente', 'Fechar'];
const computador = () => matchMedia('(min-width: 1024px)').matches;
const taxaDefinida = () => typeof TAXA_MONTAGEM === 'number' && TAXA_MONTAGEM > 0;

// ---------------- Dados ----------------
async function criarDados() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) {
    // modo de teste: as mesmas chaves que o app da equipe usa no aparelho
    const ler = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
    return {
      async catalogo() { return ler('cp_pub_catalogo_v1'); },
      async enviar(d) {
        const lista = ler('cp_pub_solicitacoes_v1');
        lista.push({ ...d, id: novoId(), criadoEm: new Date().toISOString() });
        localStorage.setItem('cp_pub_solicitacoes_v1', JSON.stringify(lista));
      },
    };
  }
  const [{ initializeApp }, fs] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const db = fs.getFirestore(initializeApp(cfg));
  return {
    async catalogo() {
      const snap = await fs.getDocs(fs.collection(db, 'catalogo'));
      return snap.docs.map(d => ({ ...d.data(), id: d.id }));
    },
    async enviar(d) {
      // Em construção: não grava em solicitacoes (viraria lead de teste no app); só abre o WhatsApp
      if (window.KITS_EM_CONSTRUCAO) return;
      // criadoEm precisa ser o horário do servidor (as regras do Firebase conferem); só os 9 campos aceitos
      await fs.addDoc(fs.collection(db, 'solicitacoes'), { ...d, criadoEm: fs.serverTimestamp() });
    },
  };
}

// ---------------- Estado ----------------
const s = {
  produtos: [], carregado: false, dados: null, enviando: false,
  modo: 'vitrine', passo: 1,
  caixaId: null, qtd: {}, moagem: {},
  cartao: { ligado: true, para: '', de: '', msg: '' },
  entrega: { tipo: '', dia: '', janela: '', chegarAte: '' },
  origem: null, // kit pronto escolhido: { id, nome, assinatura }
  qtdKits: 1,
};
let timerAvanco = null;

const porNome = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
const caixas = () => s.produtos.filter(ehCaixa).sort(porNome);
const acharProduto = id => s.produtos.find(p => p.id === id);
const caixaAtual = () => caixas().find(c => c.id === s.caixaId) || null;
const fotoCaixa = c => c?.foto || c?.fotoPrincipal || '';
const fotoKit = c => c?.fotoPrincipal || c?.foto || '';
const pedeMoagem = p => categoriaDe(p?.categoria) === 'Cafés' && !/drip/i.test(p?.nome || '');
const moagemCurta = nome => LOJA.moagens.find(m => m.nome === nome)?.curto || nome;
const personalizado = nome => /personalizad/i.test(nome || '');

function linhas() {
  return s.produtos
    .filter(p => !ehCaixa(p) && (s.qtd[p.id] || 0) > 0)
    .sort((a, b) => ordemCategoria(a.categoria) - ordemCategoria(b.categoria) || porNome(a, b))
    .map(p => ({
      id: p.id, nome: p.nome, categoria: categoriaDe(p.categoria), preco: Number(p.preco) || 0, foto: p.foto, qtd: s.qtd[p.id],
      moagem: pedeMoagem(p) ? (s.moagem[p.id] || LOJA.moagemPadrao) : '', loja: p.idLoja || null,
    }));
}

function totais() {
  const ls = linhas();
  const cx = caixaAtual();
  const r = precoDoKit(ls, cx?.preco);
  const n = s.qtdKits;
  const completo = !!cx && ls.length > 0;
  return { ls, cx, completo, ...r, porKit: r.preco, n, total: arred(r.preco * n), pecas: ls.reduce((t, l) => t + l.qtd, 0) };
}
const textoPecas = n => `${n} ${n === 1 ? 'item' : 'itens'}`;
const assinaturaKit = () => JSON.stringify([s.caixaId, Object.entries(s.qtd).filter(([, q]) => q > 0).sort()]);
const kitMudou = () => s.origem && s.origem.assinatura !== assinaturaKit();
const kitVazio = () => !s.caixaId && !Object.keys(s.qtd).length;

// ---------------- Rascunho (no aparelho) ----------------
function guardarRascunho() {
  try {
    localStorage.setItem(LS_RASCUNHO, JSON.stringify({
      caixaId: s.caixaId, qtd: s.qtd, moagem: s.moagem, cartao: s.cartao, entrega: s.entrega, origem: s.origem, qtdKits: s.qtdKits, passo: s.passo,
    }));
  } catch {}
  marcarContagemTopo();
}
function lerRascunho() {
  try {
    const r = JSON.parse(localStorage.getItem(LS_RASCUNHO) || 'null');
    if (!r) return;
    if (r.caixaId && caixas().some(c => c.id === r.caixaId)) s.caixaId = r.caixaId;
    for (const [id, q] of Object.entries(r.qtd || {})) {
      const p = acharProduto(id);
      if (p && !ehCaixa(p) && q > 0) s.qtd[id] = Math.min(MAX_POR_ITEM, q);
    }
    for (const [id, m] of Object.entries(r.moagem || {})) if (LOJA.moagens.some(x => x.nome === m)) s.moagem[id] = m;
    if (r.cartao) s.cartao = { ...s.cartao, ...r.cartao };
    if (r.entrega) s.entrega = { ...s.entrega, ...r.entrega };
    if (s.entrega.dia && !diasEntrega().includes(s.entrega.dia)) s.entrega.dia = '';
    if (r.origem) s.origem = r.origem;
    s.qtdKits = Math.min(9999, Math.max(1, parseInt(r.qtdKits, 10) || 1));
    if (r.passo >= 1 && r.passo <= TOTAL_PASSOS) s.passo = r.passo;
  } catch {}
}
function marcarContagemTopo() {
  const n = linhas().reduce((t, l) => t + l.qtd, 0) + (s.caixaId ? 1 : 0);
  $$('[data-n-kit]').forEach(el => { el.hidden = !n; el.textContent = n ? String(n) : ''; });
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

// ---------------- Textos do kit (revisão, WhatsApp e campo da Betalabs) ----------------
function textoEntrega() {
  const e = s.entrega;
  if (e.tipo === 'local') {
    const j = janelaDe(e.janela);
    return `Agendada em ${LOJA.entrega.cidadeLocal}${e.dia ? `, ${diaCurto(e.dia)}` : ''}${j ? `, ${j.nome.toLowerCase()} (${j.horas})` : ''}`;
  }
  if (e.tipo === 'envio') return `Transportadora${e.chegarAte ? `, precisa chegar até ${diaCurto(e.chegarAte)}` : ''}`;
  return '';
}
const cartaoPronto = () => s.cartao.ligado && s.cartao.msg.trim();
function textoCartao() {
  if (!s.cartao.ligado) return 'Sem cartão';
  const c = s.cartao;
  return `Para ${c.para.trim() || '—'} · De ${c.de.trim() || '—'} · “${c.msg.trim()}”`;
}
const linhaItem = l => `${l.qtd}× ${l.nome}${l.moagem ? ` (${l.moagem})` : ''}`;

// ---------------- Aviso (com desfazer) ----------------
let timerAviso;
function aviso(texto, acao) {
  const el = $('#aviso');
  el.innerHTML = `<span>${esc(texto)}</span>${acao ? `<button type="button">${esc(acao.texto)}</button>` : ''}`;
  el.hidden = false;
  if (acao) el.querySelector('button').onclick = () => { acao.fn(); el.hidden = true; };
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { el.hidden = true; }, acao ? 5000 : 2800);
}

// ---------------- Peças de desenho ----------------
const foto = (src, nome, cls) => src
  ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async">`
  : `<span class="${cls} sem-foto" aria-hidden="true">${esc((nome || '?').trim().charAt(0).toUpperCase())}</span>`;
const ICONE_FOTO = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="m5 17 4.5-4.5 3 3 2.5-2.5L19.5 17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const ICONE_OK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6.5 12.5 3.6 3.6 7.4-7.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICONE_LIXO = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2m-7 0 1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function stepper(id, q, nome, cls = '') {
  return `<div class="stepper ${cls}" role="group" aria-label="Quantidade de ${esc(nome)}" data-item="${esc(id)}">
    <button type="button" data-passo="-1" aria-label="${q === 1 ? 'Tirar do kit' : 'Tirar um'}">${q === 1 ? ICONE_LIXO : '−'}</button>
    <span class="qtd" aria-live="polite">${q}</span>
    <button type="button" data-passo="1" aria-label="Pôr mais um" ${q >= MAX_POR_ITEM ? 'disabled' : ''}>+</button>
  </div>`;
}

// ---------------- Vitrine: fotos (acervo) ----------------
// Foto definida em loja.js aparece; sem foto, fica o espaço reservado com a descrição (lista do acervo em app/03).
const ICONE_CAMERA = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
// foto = número do Banco da Fábrica (F0000): o arquivo tratado é kit/img/F0000.webp
const caminhoFoto = n => (/^F\d{4}$/.test(n || '') ? `img/${n}.webp` : '');
// largo = a foto tem também a versão do computador (img/F0000-largo.webp, a partir de 1024 px); a da capa carrega na hora.
function vaga(foto, descricao, largo) {
  const src = caminhoFoto(foto);
  if (!src) return `<span class="vaga-vazia">${ICONE_CAMERA}<span>${esc(descricao)}</span></span>`;
  const img = `<img class="vaga-img" src="${src}" alt="${esc(descricao)}" loading="${largo ? 'eager' : 'lazy'}" decoding="async">`;
  return largo ? `<picture><source media="(min-width: 1024px)" srcset="img/${foto}-largo.webp">${img}</picture>` : img;
}
function renderVagas() {
  $$('[data-vaga]').forEach(el => {
    const v = LOJA.imagens?.[el.dataset.vaga];
    if (v) el.innerHTML = vaga(v.foto, v.descricao, v.largo);
  });
  $('#insta').innerHTML = (LOJA.imagens?.insta || []).map(v => `<a class="insta-item vaga" href="https://www.instagram.com/bloomingclubcafes" target="_blank" rel="noopener">${vaga(v.foto, v.descricao)}</a>`).join('');
}

// ---------------- Vitrine: kits prontos ----------------
function resolverKit(k) {
  const cx = acharProduto(k.caixa);
  if (!cx || !ehCaixa(cx)) return null;
  const itens = k.itens.map(([id, q]) => ({ p: acharProduto(id), q }));
  if (itens.some(i => !i.p || ehCaixa(i.p))) return null;
  const ls = itens.map(i => ({ preco: Number(i.p.preco) || 0, qtd: i.q, categoria: categoriaDe(i.p.categoria) }));
  return { ...k, cx, itens, valor: precoDoKit(ls, cx.preco) };
}
// Kit pronto: a foto do kit, se tiver; sem foto, a imagem montada na hora com os recortes dos itens (Adriano, 04/12).
function fotoKitPronto(k) {
  if (caminhoFoto(k.foto)) return vaga(k.foto, `Foto do ${k.nome} montado`);
  const rec = LOJA.recortes || {};
  const t = { cx: k.cx, ls: k.itens.map(i => ({ id: i.p.id, nome: i.p.nome, qtd: i.q })) };
  if (rec[k.cx.id] || t.ls.some(l => rec[l.id])) return cenaKit(t, 'cena-kp', 3 / 4);
  return vaga('', `Foto do ${k.nome} montado`);
}
function renderKitsProntos() {
  const el = $('#kitsProntos');
  const kits = LOJA.kitsProntos.map(resolverKit).filter(Boolean);
  if (!kits.length) {
    el.innerHTML = `<p class="vazio">Os kits prontos estão sendo preparados. <button type="button" class="btn-texto" data-montar>Monte o seu</button></p>`;
    return;
  }
  el.innerHTML = kits.map(k => `
    <article class="kp">
      <button type="button" class="kp-foto" data-kit="${esc(k.id)}" data-kit-passo="4" aria-label="Escolher o ${esc(k.nome)}">
        ${fotoKitPronto(k)}
        <span class="kp-mais" aria-hidden="true">+</span>
      </button>
      <h3>${esc(k.nome)}</h3>
      <p class="kp-preco">${dinheiro(k.valor.preco)}${k.valor.taxaPendente ? '<small> + montagem</small>' : ''}</p>
      <p class="kp-texto">${esc(k.texto)}</p>
      <ul class="kp-itens">
        <li>${esc(k.cx.nome)}</li>
        ${k.itens.map(i => `<li>${i.q}× ${esc(i.p.nome)}</li>`).join('')}
      </ul>
      <button type="button" class="pilula pilula-acento pilula-bloco kp-comprar" data-kit="${esc(k.id)}" data-kit-passo="4">Escolher este kit</button>
      <button type="button" class="kp-trocar" data-kit="${esc(k.id)}" data-kit-passo="2">Trocar itens</button>
    </article>`).join('');
}
function aplicarKit(id, passo) {
  const k = resolverKit(LOJA.kitsProntos.find(x => x.id === id) || {});
  if (!k) return;
  const antes = !kitVazio() && (!s.origem || s.origem.id !== id || kitMudou())
    ? { caixaId: s.caixaId, qtd: { ...s.qtd }, moagem: { ...s.moagem }, origem: s.origem } : null;
  s.caixaId = k.cx.id;
  s.qtd = {}; s.moagem = {};
  for (const i of k.itens) {
    s.qtd[i.p.id] = i.q;
    if (pedeMoagem(i.p)) s.moagem[i.p.id] = k.moagem || LOJA.moagemPadrao;
  }
  s.origem = { id: k.id, nome: k.nome, assinatura: assinaturaKit() };
  guardarRascunho();
  abrirMontar(passo);
  if (antes) aviso(`${k.nome} no lugar do kit anterior`, { texto: 'Desfazer', fn: () => { Object.assign(s, antes); guardarRascunho(); renderMontar(); } });
  else if (passo === 4) aviso(`${k.nome} escolhido. Agora, o cartão e a entrega.`);
}

function renderFaq() {
  const taxa = taxaDefinida()
    ? [['Tem taxa de montagem?', `Kits com menos de ${dinheiro(LIMITE_CAFES)} em cafés têm taxa de montagem de ${dinheiro(TAXA_MONTAGEM)} por kit. Com ${dinheiro(LIMITE_CAFES)} ou mais em cafés, não tem.`]]
    : [];
  const fechar = LOJA.compraNoSite
    ? 'No site, você paga no carrinho da Blooming Club, com o frete calculado pelo CEP. Pelo WhatsApp, a equipe confirma o frete e combina o pagamento.'
    : 'Pelo WhatsApp: a mensagem sai pronta com o kit, a equipe confirma o frete e a entrega e combina o pagamento.';
  const perguntas = [
    ['Em quanto tempo o kit fica pronto?', `A montagem leva até ${LOJA.entrega.diasMontagem} dias úteis. Em ${LOJA.entrega.cidadeLocal}, a entrega é agendada a partir do dia útil seguinte, de manhã (${janelaDe('manha')?.horas}) ou à tarde (${janelaDe('tarde')?.horas}). Para outras cidades, soma-se o prazo da transportadora.`],
    ['Como eu fecho o pedido?', fechar],
    ['Quanto custa o frete?', 'Depende do CEP de entrega. Você vê o valor antes de pagar.'],
    ['Posso escolher a moagem?', 'Sim, a de cada pacote: em grãos, fina (espresso e moka), média (coado e filtro) ou grossa (prensa francesa). Os Drip Coffees já vêm moídos.'],
    ['O cartão tem custo?', `Não. Você escreve a mensagem (até ${LOJA.cartaoMax} caracteres), quem envia e quem recebe.`],
    ...taxa,
    ['Posso mandar kits para endereços diferentes?', 'Sim. Monte o kit e peça pelo WhatsApp: a equipe combina cada entrega.'],
  ];
  $('#faq').innerHTML = perguntas.map(([p, r]) => `<details><summary>${esc(p)}</summary><p>${esc(r)}</p></details>`).join('');
  $('#passoFechar').textContent = LOJA.compraNoSite ? 'No site, com o frete pelo CEP, ou pelo WhatsApp.' : 'Pelo WhatsApp, com a mensagem pronta para a equipe.';
}

// ---------------- Imagem do kit montado na hora ----------------
// Os recortes dos itens ficam de pé numa bancada, no tamanho real de cada um (cm), os mais altos no meio e atrás.
// A box (se tiver recorte) fica de pé atrás de tudo. Até 3 unidades de cada item aparecem na imagem.
const PROP_CENA = 16 / 9;
// prop = largura ÷ altura da cena (16:9 na montagem; 3:4 no cartão do kit pronto).
function cenaKit(t, classe = '', prop = PROP_CENA) {
  const rec = LOJA.recortes || {};
  const src = id => `img/recortes/${id}.webp`;
  const itens = [];
  for (const l of t.ls) {
    const r = rec[l.id];
    if (!r) continue;
    for (let i = 0; i < Math.min(l.qtd, 3); i++) itens.push({ id: l.id, nome: l.nome, cm: Number(r.cm) || 10, prop: Number(r.prop) || 1, i });
  }
  const rb = t.cx && rec[t.cx.id];
  const semFoto = t.ls.filter(l => !rec[l.id]).length;
  if (!itens.length && !rb) {
    const txt = t.cx || t.ls.length ? 'A imagem do seu kit aparece aqui conforme você escolhe.' : 'Escolha a box e os itens: o seu kit aparece aqui.';
    return `<div class="cena cena-vazia ${classe}"><span>${esc(txt)}</span></div>`;
  }
  // mais alto no meio, os outros alternando para os lados
  itens.sort((a, b) => b.cm - a.cm || a.id.localeCompare(b.id));
  const fila = [];
  itens.forEach((x, n) => (n % 2 ? fila.unshift(x) : fila.push(x)));
  const maxCm = Math.max(22, ...itens.map(x => x.cm), rb ? Number(rb.cm) || 0 : 0);
  let k = 0.74 / maxCm;                       // fração da altura da cena por cm
  if (rb) k = Math.min(k, 0.94 / ((Number(rb.cm) || 20) * (Number(rb.prop) || 1) / prop)); // a box cabe na largura
  const larg = x => x.cm * k * x.prop / prop; // fração da largura da cena
  const sobrepor = 0.16;
  const total = () => fila.reduce((s, x, n) => s + larg(x) * (n ? 1 - sobrepor : 1), 0);
  if (total() > 0.92) k *= 0.92 / total();
  let x0 = (1 - total()) / 2;
  const pecas = fila.map((x, n) => {
    const w = larg(x);
    const esq = x0 - (n ? w * sobrepor : 0);
    x0 = esq + w;
    const frente = (maxCm - x.cm) / maxCm;     // os mais baixos vêm um pouco para a frente
    return `<img class="cena-item" src="${src(x.id)}" alt="" style="left:${(esq * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;bottom:${(10 - frente * 5).toFixed(2)}%;z-index:${Math.round(10 + frente * 50)}" loading="lazy" decoding="async">`;
  });
  let caixa = '';
  if (rb) {
    const w = (Number(rb.cm) || 20) * k * (Number(rb.prop) || 1) / prop;
    caixa = `<img class="cena-box" src="${src(t.cx.id)}" alt="" style="left:${((1 - w) / 2 * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;bottom:16%" loading="lazy" decoding="async">`;
  }
  const nota = semFoto ? `<span class="cena-nota">+ ${semFoto} ${semFoto === 1 ? 'item' : 'itens'} sem imagem</span>` : '';
  return `<div class="cena ${classe}" role="img" aria-label="Imagem do seu kit">${caixa}${pecas.join('')}${nota}</div>`;
}
function renderCenas() {
  const t = totais();
  $$('[data-cena]').forEach(el => { el.innerHTML = cenaKit(t, 'cena-passo'); });
}

// ---------------- Passo 1: box ----------------
function renderCaixas() {
  const lista = caixas();
  $('#caixas').innerHTML = lista.length ? lista.map(c => `
    <div class="caixa ${c.id === s.caixaId ? 'on' : ''}">
      <button type="button" class="caixa-escolher" role="radio" aria-checked="${c.id === s.caixaId}" data-caixa="${esc(c.id)}">
        <span class="caixa-foto-moldura">${foto(fotoCaixa(c), c.nome, 'caixa-foto')}</span>
        <span class="caixa-rodape">
          <span class="caixa-nome">${esc(c.nome)}</span>
          <span class="caixa-marca" aria-hidden="true">${ICONE_OK}</span>
        </span>
      </button>
      ${c.fotoPrincipal ? `<button type="button" class="caixa-amostra" data-amostra="${esc(c.id)}">${ICONE_FOTO}<span>Ver montada</span></button>` : ''}
    </div>`).join('') : '<p class="vazio">As boxes estão sendo preparadas. Fale com a gente pelo WhatsApp.</p>';
}

// ---------------- Passos 2 e 3: produtos ----------------
function cartaoProduto(p) {
  const q = s.qtd[p.id] || 0;
  const moagem = q && pedeMoagem(p) ? (s.moagem[p.id] || LOJA.moagemPadrao) : '';
  return `
    <article class="prod ${q ? 'on' : ''}" data-item="${esc(p.id)}">
      <div class="prod-foto">
        <button type="button" class="prod-toque" data-passo="1" aria-label="Pôr ${esc(p.nome)} no kit" ${q ? 'tabindex="-1"' : ''}>${foto(p.foto, p.nome, 'prod-img')}</button>
        ${q ? `<span class="prod-qtd" aria-hidden="true">${q}×</span>` : ''}
        ${q ? stepper(p.id, q, p.nome, 'stepper-foto') : `<button type="button" class="prod-mais" data-passo="1" aria-label="Pôr ${esc(p.nome)} no kit">+</button>`}
      </div>
      <h3 class="prod-nome">${esc(p.nome)}</h3>
      ${moagem ? `<div class="moagens" role="radiogroup" aria-label="Moagem de ${esc(p.nome)}">${LOJA.moagens.map(m => `
        <button type="button" role="radio" class="moagem ${m.nome === moagem ? 'on' : ''}" aria-checked="${m.nome === moagem}" data-moagem="${esc(m.nome)}" title="${esc(m.nome)}">${esc(m.curto)}</button>`).join('')}
      </div><p class="moagem-nome">${esc(moagem)}</p>` : ''}
      ${q && personalizado(p.nome) ? '<p class="prod-nota">A arte é combinada com a equipe depois do pedido.</p>' : ''}
    </article>`;
}
function renderCafes() {
  const ps = s.produtos.filter(p => !ehCaixa(p) && categoriaDe(p.categoria) === 'Cafés').sort(porNome);
  $('#cafes').innerHTML = ps.length ? ps.map(cartaoProduto).join('') : '<p class="vazio">Os cafés estão sendo preparados. Fale com a gente pelo WhatsApp.</p>';
  renderMetaCafes();
}
// Incentivo: quanto falta em cafés para o kit ficar sem a taxa de montagem (só com a taxa definida)
function renderMetaCafes() {
  const el = $('#metaCafes');
  if (!taxaDefinida()) { el.hidden = true; return; }
  const t = totais();
  const falta = arred(Math.max(0, LIMITE_CAFES - t.cafes));
  const pct = Math.min(100, Math.round((t.cafes / LIMITE_CAFES) * 100));
  el.hidden = false;
  el.classList.toggle('ok', !falta);
  el.innerHTML = falta
    ? `<p>Com ${dinheiro(LIMITE_CAFES)} em cafés, o kit fica sem a taxa de montagem de ${dinheiro(TAXA_MONTAGEM)}. <b>Faltam ${dinheiro(falta)}.</b></p><span class="meta-barra"><span style="width:${pct}%"></span></span>`
    : `<p>${ICONE_OK}<b>Kit sem taxa de montagem.</b></p>`;
}
function renderExtras() {
  const grupos = CATS_EXTRAS.map(cat => {
    const ps = s.produtos.filter(p => !ehCaixa(p) && categoriaDe(p.categoria) === cat).sort(porNome);
    if (!ps.length) return '';
    return `<section class="grupo" id="cat-${esc(cat)}" data-cat="${esc(cat)}">
      <h2 class="grupo-titulo">${esc(cat)}</h2>
      <div class="prods">${ps.map(cartaoProduto).join('')}</div>
    </section>`;
  }).join('');
  $('#extras').innerHTML = grupos || '<p class="vazio">Os acessórios estão sendo preparados.</p>';
  renderCats();
  observarCategorias();
}
function renderCats() {
  $('#cats').innerHTML = CATS_EXTRAS
    .filter(cat => s.produtos.some(p => !ehCaixa(p) && categoriaDe(p.categoria) === cat))
    .map(cat => {
      const n = s.produtos.filter(p => !ehCaixa(p) && categoriaDe(p.categoria) === cat).reduce((t, p) => t + (s.qtd[p.id] || 0), 0);
      return `<a class="cat" href="#cat-${esc(cat)}" data-cat="${esc(cat)}">${esc(cat)}${n ? `<span class="cat-n">${n}</span>` : ''}</a>`;
    }).join('');
}
// Atualiza só o cartão que mudou (sem perder a rolagem)
function atualizarCartao(id) {
  const p = acharProduto(id);
  $$(`.passo .prod[data-item="${CSS.escape(id)}"]`).forEach(el => { if (p) el.outerHTML = cartaoProduto(p); });
  renderCats(); marcarCategoriaAtiva(); renderMetaCafes();
}

// ---------------- Passo 4: cartão e entrega ----------------
function renderPresente() {
  $('#cartaoLigado').checked = s.cartao.ligado;
  $('#cartaoCampos').hidden = !s.cartao.ligado;
  $('#cartaoPara').value = s.cartao.para;
  $('#cartaoDe').value = s.cartao.de;
  $('#cartaoMsg').value = s.cartao.msg;
  $('#cartaoMsg').maxLength = LOJA.cartaoMax;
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
function previaCartao() {
  const c = s.cartao;
  $('#prevPara').textContent = c.para.trim() ? `Para ${c.para.trim()}` : 'Para';
  $('#prevDe').textContent = c.de.trim() ? `De ${c.de.trim()}` : 'De';
  $('#prevMsg').textContent = c.msg.trim() || 'A sua mensagem aparece aqui.';
  $('#prevMsg').classList.toggle('vazia', !c.msg.trim());
  $('#cartaoConta').textContent = `${c.msg.length}/${LOJA.cartaoMax}`;
}

// ---------------- Passo 5: revisão, totais e caminhos ----------------
function blocoKit({ editavel }) {
  const t = totais();
  const cx = t.cx;
  const caixaHtml = cx ? `
    <div class="kit-caixa">
      ${foto(fotoCaixa(cx), cx.nome, 'kit-caixa-foto')}
      <div class="kit-caixa-info">
        <span class="rotulo">Box</span>
        <b>${esc(cx.nome)}</b>
        ${editavel ? '<button type="button" class="btn-texto pequeno" data-ir="1">Trocar a box</button>' : ''}
      </div>
    </div>` : `
    <div class="kit-caixa vazia">
      <span class="kit-caixa-foto sem-foto" aria-hidden="true">1</span>
      <div class="kit-caixa-info"><span class="rotulo">Box</span><b>Ainda não escolhida</b>
        ${editavel ? '<button type="button" class="btn-texto pequeno" data-ir="1">Escolher a box</button>' : ''}</div>
    </div>`;
  const itensHtml = t.ls.length ? `<ul class="kit-itens">${t.ls.map(l => `
      <li>
        ${foto(l.foto, l.nome, 'kit-item-foto')}
        <span class="kit-item-nome">${esc(l.nome)}${l.moagem ? `<small>${esc(moagemCurta(l.moagem))}</small>` : ''}</span>
        ${editavel ? stepper(l.id, l.qtd, l.nome, 'stepper-pequeno') : `<span class="kit-item-qtd">${l.qtd}×</span>`}
      </li>`).join('')}</ul>`
    : `<p class="kit-vazio">Nenhum item ainda.${editavel ? ' Toque no <b>+</b> dos produtos para colocar no kit.' : ''}</p>`;
  const extras = [];
  if (s.passo >= 4 || !editavel) {
    extras.push(`<div class="kit-extra"><span class="rotulo">Cartão</span><span>${s.cartao.ligado ? (cartaoPronto() ? `Com mensagem${s.cartao.para.trim() ? ` para ${esc(s.cartao.para.trim())}` : ''}` : 'Falta a mensagem') : 'Sem cartão'}</span>${editavel ? '' : '<button type="button" class="btn-texto pequeno" data-ir="4">Editar</button>'}</div>`);
    if (s.entrega.tipo) extras.push(`<div class="kit-extra"><span class="rotulo">Entrega</span><span>${esc(textoEntrega())}</span>${editavel ? '' : '<button type="button" class="btn-texto pequeno" data-ir="4">Editar</button>'}</div>`);
  }
  const pronto = s.origem ? `<p class="kit-origem"><span class="rotulo">Kit pronto</span>${esc(s.origem.nome)}${kitMudou() ? ' <small>com mudanças</small>' : ''}</p>` : '';
  return (editavel ? pronto : '') + caixaHtml + itensHtml + extras.join('');
}
function linhasValores(t) {
  if (!t.completo) return `<div class="valor-linha valor-total"><span>Valor por kit</span><strong>—</strong></div>`;
  const taxa = t.comTaxa
    ? `<div class="valor-linha"><span>Taxa de montagem</span><b>${t.taxaPendente ? 'a definir' : dinheiro(t.taxa)}</b></div>` : '';
  return `${taxa ? `<div class="valor-linha"><span>Box e itens</span><b>${dinheiro(t.base)}</b></div>${taxa}` : ''}
    <div class="valor-linha valor-total"><span>Valor por kit</span><strong>${dinheiro(t.porKit)}</strong></div>`;
}
// Revisão: foto real do kit pronto (sem mudanças); senão a imagem montada; sem recortes, a foto da box montada
function imagemRevisao(t) {
  const kp = s.origem && !kitMudou() ? LOJA.kitsProntos.find(k => k.id === s.origem.id) : null;
  if (kp && caminhoFoto(kp.foto)) return `<figure class="revisao-foto"><img src="${caminhoFoto(kp.foto)}" alt="${esc(kp.nome)}"></figure>`;
  const rec = LOJA.recortes || {};
  if (t.ls.some(l => rec[l.id]) || (t.cx && rec[t.cx.id])) return `<figure class="revisao-foto revisao-cena">${cenaKit(t, 'cena-revisao')}<figcaption>Imagem montada com os itens do seu kit</figcaption></figure>`;
  if (t.cx && t.cx.fotoPrincipal) return `<figure class="revisao-foto"><img src="${esc(t.cx.fotoPrincipal)}" alt="Exemplo de kit com a ${esc(t.cx.nome)}"><figcaption>Imagem ilustrativa · ${esc(t.cx.nome)}</figcaption></figure>`;
  return '';
}
function renderRevisao() {
  const t = totais();
  const cx = t.cx;
  const temPersonalizado = t.ls.some(l => personalizado(l.nome));
  $('#revisao').innerHTML = `
    <div class="cartao cartao-revisao">
      ${imagemRevisao(t)}
      <div class="revisao-corpo">
        <div class="revisao-cab"><h2>${esc(s.origem && !kitMudou() ? s.origem.nome : TITULO_KIT)}</h2><button type="button" class="btn-texto pequeno" data-ir="2">Editar itens</button></div>
        ${blocoKit({ editavel: false })}
        ${s.cartao.ligado && cartaoPronto() ? `<blockquote class="revisao-cartao">${esc(s.cartao.msg.trim())}</blockquote>` : ''}
        ${temPersonalizado ? '<p class="nota">Item personalizado: a arte é combinada com a equipe depois do pedido.</p>' : ''}
      </div>
    </div>`;
  $('#qtdKits').value = String(s.qtdKits);
  renderTotais();
  $('#caminhoSite').hidden = !LOJA.compraNoSite;
}
function renderTotais() {
  const t = totais();
  $('#totais').innerHTML = t.completo ? `
    ${linhasValores(t)}
    ${t.n > 1 ? `<div class="valor-linha valor-geral"><span>Total (${t.n} kits)</span><strong>${dinheiro(t.total)}</strong></div>` : ''}
    <p class="nota">Frete à parte, calculado pelo CEP de entrega.${t.n >= 10 ? ' Para muitos kits ou endereços diferentes, a equipe combina tudo pelo WhatsApp.' : ''}</p>` : '';
}

// ---------------- Painel "Seu kit" e barra do celular ----------------
function renderPainel() {
  const t = totais();
  $('#painelConteudo').innerHTML = cenaKit(t, 'cena-painel') + blocoKit({ editavel: true });
  renderCenas();
  $('#painelValores').innerHTML = linhasValores(t);
  const botao = $('#painelAvancar');
  botao.hidden = s.passo === TOTAL_PASSOS;
  botao.textContent = textoAvancar();
  botao.classList.toggle('esperando', !podeAvancar(false));
  const pilha = [t.cx && fotoCaixa(t.cx), ...t.ls.map(l => l.foto)].filter(Boolean);
  const extra = Math.max(0, (t.cx ? 1 : 0) + t.ls.length - 3);
  $('#pilha').innerHTML = pilha.slice(0, 3).map(src => `<img src="${esc(src)}" alt="">`).join('')
    + (extra ? `<span class="pilha-mais">+${extra}</span>` : '')
    + (pilha.length ? '' : '<span class="pilha-vazia"></span>');
  $('#barraTitulo').textContent = t.pecas ? textoPecas(t.pecas) : 'Seu kit';
  $('#barraSub').textContent = t.completo ? `${dinheiro(t.porKit)} / kit` : !t.cx ? 'Escolha a box' : 'Adicione os itens';
  const ba = $('#barraAvancar');
  ba.hidden = s.passo === TOTAL_PASSOS;
  ba.textContent = s.passo === 3 && !t.ls.some(l => CATS_EXTRAS.includes(l.categoria)) ? 'Pular' : 'Próximo';
  ba.classList.toggle('esperando', !podeAvancar(false));
}
function textoAvancar() {
  return ['Escolher os cafés', 'Xícaras e acessórios', 'Cartão e entrega', 'Revisar e fechar', ''][s.passo - 1];
}
function renderEtapas() {
  const t = totais();
  const feito = [!!t.cx, t.ls.some(l => l.categoria === 'Cafés'), s.passo > 3, s.passo > 4 && !!s.entrega.tipo, false];
  $$('.etapa').forEach(b => {
    const n = Number(b.dataset.ir);
    b.classList.toggle('atual', n === s.passo);
    b.classList.toggle('feita', n !== s.passo && feito[n - 1]);
    if (n === s.passo) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  $('#etapaCelular').textContent = `${s.passo} de ${TOTAL_PASSOS} · ${NOMES_PASSOS[s.passo - 1]}`;
  $('#progresso').style.width = `${(s.passo / TOTAL_PASSOS) * 100}%`;
}

function renderMontar() {
  if (!s.carregado) return;
  renderCaixas(); renderCafes(); renderExtras(); renderPresente(); renderPainel(); renderEtapas();
  if (s.passo === TOTAL_PASSOS) renderRevisao();
  marcarContagemTopo();
}
function aoMudarKit() {
  guardarRascunho();
  renderPainel(); renderEtapas();
  if (s.passo === TOTAL_PASSOS) renderRevisao();
}

// ---------------- Navegação ----------------
// Histórico (voltar do celular volta um passo). Num quadro com restrição, segue sem histórico.
const marcarEndereco = url => { try { history.pushState({}, '', url); } catch {} };
// Confere o que falta para seguir. mostrar = avisa e leva ao ponto que falta.
function podeAvancar(mostrar, alvo = s.passo + 1) {
  const t = totais();
  if (alvo >= 2 && !t.cx) { if (mostrar) { aviso('Escolha a box primeiro.'); irPara(1, { checar: false }); } return false; }
  if (alvo >= 4 && !t.ls.length) { if (mostrar) { aviso('Coloque pelo menos um item no kit.'); irPara(2, { checar: false }); } return false; }
  if (alvo >= 5) {
    if (s.cartao.ligado && !s.cartao.msg.trim()) {
      if (mostrar) { aviso('Escreva a mensagem do cartão ou desligue o cartão.'); irPara(4, { checar: false }); $('#cartaoMsg').focus({ preventScroll: false }); }
      return false;
    }
    if (!s.entrega.tipo) { if (mostrar) { aviso('Escolha como entregar.'); irPara(4, { checar: false }); $('.opcoes-entrega').scrollIntoView({ block: 'center' }); } return false; }
    if (s.entrega.tipo === 'local' && (!s.entrega.dia || !s.entrega.janela)) {
      if (mostrar) { aviso('Escolha o dia e o período da entrega.'); irPara(4, { checar: false }); $('#agenda').scrollIntoView({ block: 'center' }); }
      return false;
    }
  }
  return true;
}
function irPara(passo, { historico = true, rolar = true, checar = true } = {}) {
  clearTimeout(timerAvanco);
  passo = Math.min(TOTAL_PASSOS, Math.max(1, passo));
  if (checar && passo > 1 && !podeAvancar(true, passo)) return;
  s.passo = passo;
  document.body.dataset.etapa = String(passo);
  $$('.passo').forEach(el => { el.hidden = Number(el.dataset.etapa) !== passo; });
  $('#enviado').hidden = true;
  fecharPainel();
  if (passo === TOTAL_PASSOS) renderRevisao();
  renderPainel(); renderEtapas();
  guardarRascunho();
  if (historico && location.hash !== `#montar-${passo}`) marcarEndereco(`#montar-${passo}`);
  if (rolar) window.scrollTo(0, 0);
  if (passo === 3) marcarCategoriaAtiva();
}
function avancar() {
  if (!podeAvancar(true)) return;
  irPara(s.passo + 1, { checar: false });
}

function mostrarModo(modo) {
  s.modo = modo;
  document.body.dataset.modo = modo;
  $('#barra').hidden = modo !== 'montar' || !s.carregado;
  atualizarBarraVitrine();
}
let rolagemVitrine = 0;
function abrirMontar(passo) {
  if (s.modo === 'vitrine') rolagemVitrine = scrollY;
  mostrarModo('montar');
  if (!s.carregado) { $('#carregando').hidden = false; s.passoPedido = passo; return; }
  s.passoPedido = null;
  // volta ao passo pedido (ou ao do rascunho), recuando até o primeiro que já pode ser aberto
  let alvo = passo || (s.caixaId ? Math.max(2, s.passo || 2) : 1);
  while (alvo > 1 && !podeAvancar(false, alvo)) alvo--;
  renderMontar();
  irPara(alvo, { checar: false });
}
function voltarVitrine({ historico = true } = {}) {
  mostrarModo('vitrine');
  fecharPainel();
  if (historico) marcarEndereco(location.pathname + location.search);
  requestAnimationFrame(() => window.scrollTo({ top: rolagemVitrine }));
}
function lerHash() {
  const m = location.hash.match(/^#(?:montar|passo)-(\d)/);
  if (m) { abrirMontar(Number(m[1])); return; }
  if (location.hash === '#montar') { abrirMontar(); return; }
  if (s.modo !== 'vitrine') voltarVitrine({ historico: false });
}
window.addEventListener('popstate', () => { if ($('#enviado').hidden || s.modo === 'vitrine') lerHash(); });

// ---------------- Eventos ----------------
document.addEventListener('click', e => {
  const montar = e.target.closest('[data-montar]');
  if (montar) { e.preventDefault(); abrirMontar(); return; }
  const kit = e.target.closest('[data-kit]');
  if (kit) { aplicarKit(kit.dataset.kit, Number(kit.dataset.kitPasso) || 4); return; }
  const vitrine = e.target.closest('[data-ir-vitrine]');
  if (vitrine) { e.preventDefault(); voltarVitrine(); return; }
  const ir = e.target.closest('[data-ir]');
  if (ir) { irPara(Number(ir.dataset.ir), { checar: Number(ir.dataset.ir) > s.passo }); return; }
  // âncoras da vitrine: rolagem descontando o topo fixo
  const ancora = e.target.closest('.vitrine a[href^="#"], .menu a[href^="#"]');
  if (ancora && ancora.getAttribute('href').length > 1) {
    const alvo = document.getElementById(ancora.getAttribute('href').slice(1));
    if (alvo) { e.preventDefault(); window.scrollTo({ top: alvo.getBoundingClientRect().top + scrollY - ($('.topo-vitrine').offsetHeight + 8), behavior: 'smooth' }); }
  }
});
$('#painelAvancar').addEventListener('click', avancar);
$('#barraAvancar').addEventListener('click', avancar);

// Painel / gaveta
function abrirPainel() {
  if (computador()) return;
  $('#painel').classList.add('aberto');
  $('#fundo').hidden = false;
  document.body.classList.add('travado');
  $('#abrirPainel').setAttribute('aria-expanded', 'true');
}
function fecharPainel() {
  $('#painel').classList.remove('aberto');
  $('#fundo').hidden = true;
  document.body.classList.remove('travado');
  $('#abrirPainel').setAttribute('aria-expanded', 'false');
}
$('#abrirPainel').addEventListener('click', () => ($('#painel').classList.contains('aberto') ? fecharPainel() : abrirPainel()));
$('#fecharPainel').addEventListener('click', fecharPainel);
$('#fundo').addEventListener('click', fecharPainel);
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPainel(); });

$('#recomecar').addEventListener('click', () => {
  if (kitVazio()) return;
  const antes = { caixaId: s.caixaId, qtd: { ...s.qtd }, moagem: { ...s.moagem }, origem: s.origem };
  s.caixaId = null; s.qtd = {}; s.moagem = {}; s.origem = null;
  guardarRascunho();
  renderMontar();
  irPara(1, { checar: false });
  aviso('Kit esvaziado', { texto: 'Desfazer', fn: () => { Object.assign(s, antes); guardarRascunho(); renderMontar(); } });
});

// Box montada (foto principal) ampliada
const dlgAmostra = $('#dlgAmostra');
function abrirAmostra(id) {
  const c = caixas().find(x => x.id === id); if (!c?.fotoPrincipal) return;
  $('#amostraImg').src = c.fotoPrincipal;
  $('#amostraImg').alt = `Exemplo de kit montado com a ${c.nome}`;
  $('#amostraNome').textContent = c.nome;
  $('#amostraEscolher').dataset.caixa = c.id;
  $('#amostraEscolher').textContent = c.id === s.caixaId ? 'Continuar com esta box' : 'Escolher esta box';
  dlgAmostra.showModal();
}
dlgAmostra.addEventListener('click', e => {
  if (e.target === dlgAmostra || e.target.closest('[data-fechar-amostra]')) dlgAmostra.close();
});
$('#amostraEscolher').addEventListener('click', () => {
  const id = $('#amostraEscolher').dataset.caixa;
  dlgAmostra.close();
  escolherCaixa(id);
});
function escolherCaixa(id) {
  const primeira = !s.caixaId;
  s.caixaId = id;
  renderCaixas(); aoMudarKit();
  clearTimeout(timerAvanco);
  if (s.passo === 1) timerAvanco = setTimeout(() => { if (s.passo === 1) irPara(2, { checar: false }); }, primeira ? 380 : 260);
}
$('#caixas').addEventListener('click', e => {
  const a = e.target.closest('[data-amostra]');
  if (a) { abrirAmostra(a.dataset.amostra); return; }
  const b = e.target.closest('[data-caixa]'); if (!b) return;
  escolherCaixa(b.dataset.caixa);
});

function mudarQtd(id, passo) {
  const p = acharProduto(id); if (!p) return;
  const antes = s.qtd[id] || 0;
  const q = Math.min(MAX_POR_ITEM, Math.max(0, antes + passo));
  if (q === antes) return;
  if (q) s.qtd[id] = q; else delete s.qtd[id];
  if (q && pedeMoagem(p) && !s.moagem[id]) s.moagem[id] = LOJA.moagemPadrao;
  atualizarCartao(id);
  aoMudarKit();
  if (!q) aviso(`${p.nome} saiu do kit`, { texto: 'Desfazer', fn: () => { s.qtd[id] = antes; atualizarCartao(id); aoMudarKit(); } });
}
document.addEventListener('click', e => {
  const m = e.target.closest('[data-moagem]');
  if (m) {
    const id = m.closest('[data-item]')?.dataset.item; if (!id) return;
    s.moagem[id] = m.dataset.moagem;
    atualizarCartao(id); aoMudarKit();
    $(`.passo:not([hidden]) .prod[data-item="${CSS.escape(id)}"] [data-moagem="${CSS.escape(m.dataset.moagem)}"]`)?.focus({ preventScroll: true });
    return;
  }
  const b = e.target.closest('[data-passo]');
  if (!b) return;
  const id = b.closest('[data-item]')?.dataset.item;
  if (!id) return;
  mudarQtd(id, Number(b.dataset.passo));
  const alvo = b.closest('#painel') ? '#painel' : '.passo:not([hidden])';
  const novo = $(`${alvo} [data-item="${CSS.escape(id)}"] [data-passo="${b.dataset.passo}"]`) || $(`.passo:not([hidden]) .prod[data-item="${CSS.escape(id)}"] .prod-mais`);
  novo?.focus({ preventScroll: true });
});

// Menu de categorias do passo 3
let observador;
function observarCategorias() {
  observador?.disconnect();
  observador = new IntersectionObserver(() => marcarCategoriaAtiva(), { rootMargin: '-140px 0px -55% 0px' });
  $$('#extras .grupo').forEach(g => observador.observe(g));
}
let catTocada = null, catTocadaAte = 0;
function marcarCategoriaAtiva() {
  const grupos = $$('#extras .grupo');
  let ativa = grupos[0]?.dataset.cat;
  for (const g of grupos) if (g.getBoundingClientRect().top - 150 <= 0) ativa = g.dataset.cat;
  if (grupos.length && innerHeight + scrollY >= document.documentElement.scrollHeight - 8) ativa = grupos[grupos.length - 1].dataset.cat;
  if (catTocada && Date.now() < catTocadaAte) ativa = catTocada;
  $$('.cat').forEach(a => a.classList.toggle('ativa', a.dataset.cat === ativa));
}
$('#cats').addEventListener('click', e => {
  const a = e.target.closest('[data-cat]'); if (!a) return;
  e.preventDefault();
  catTocada = a.dataset.cat; catTocadaAte = Date.now() + 900;
  marcarCategoriaAtiva();
  const g = document.getElementById(`cat-${a.dataset.cat}`);
  if (g) window.scrollTo({ top: g.getBoundingClientRect().top + scrollY - 128, behavior: 'smooth' });
});
window.addEventListener('scroll', () => { if (s.modo === 'montar' && s.passo === 3) marcarCategoriaAtiva(); atualizarBarraVitrine(); }, { passive: true });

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
$('#cartaoLigado').addEventListener('change', e => { s.cartao.ligado = e.target.checked; $('#cartaoCampos').hidden = !s.cartao.ligado; guardarRascunho(); renderPainel(); });
for (const [sel, campo] of [['#cartaoPara', 'para'], ['#cartaoDe', 'de'], ['#cartaoMsg', 'msg']]) {
  $(sel).addEventListener('input', e => { s.cartao[campo] = e.target.value.slice(0, campo === 'msg' ? LOJA.cartaoMax : 60); previaCartao(); guardarRascunho(); renderPainel(); });
}
$$('input[name="entrega"]').forEach(r => r.addEventListener('change', () => {
  s.entrega.tipo = r.value;
  $('#agenda').hidden = s.entrega.tipo !== 'local';
  $('#prazoEnvio').hidden = s.entrega.tipo !== 'envio';
  guardarRascunho(); renderPainel(); renderEtapas();
}));
$('#dias').addEventListener('click', e => {
  const b = e.target.closest('[data-dia]'); if (!b) return;
  s.entrega.dia = b.dataset.dia;
  $$('#dias .dia').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  guardarRascunho(); renderPainel();
});
$('#janelas').addEventListener('click', e => {
  const b = e.target.closest('[data-janela]'); if (!b) return;
  s.entrega.janela = b.dataset.janela;
  $$('#janelas .janela').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  guardarRascunho(); renderPainel();
});
$('#chegarAte').addEventListener('change', e => { s.entrega.chegarAte = e.target.value; guardarRascunho(); renderPainel(); });

// Quantidade de kits
const qtdInput = $('#qtdKits');
const lerQtd = () => Math.min(9999, Math.max(1, parseInt(String(qtdInput.value).replace(/\D/g, ''), 10) || 1));
$('.bloco-qtd').addEventListener('click', e => {
  const b = e.target.closest('[data-qtd]'); if (!b) return;
  s.qtdKits = Math.min(9999, Math.max(1, lerQtd() + Number(b.dataset.qtd)));
  qtdInput.value = String(s.qtdKits); renderTotais(); guardarRascunho();
});
qtdInput.addEventListener('focus', () => qtdInput.select());
qtdInput.addEventListener('input', () => { qtdInput.value = qtdInput.value.replace(/\D/g, '').slice(0, 4); s.qtdKits = lerQtd(); renderTotais(); });
qtdInput.addEventListener('blur', () => { s.qtdKits = lerQtd(); qtdInput.value = String(s.qtdKits); renderTotais(); guardarRascunho(); });

// ---------------- Fechar: site ----------------
// O carrinho da Betalabs lê ?blooming_kit= (checkout-drip.js, fase 2 de app/03) e põe o produto Kit com os componentes.
function pacoteSite(t) {
  return {
    v: 1,
    qtd: t.n,
    origem: s.origem ? `${s.origem.nome}${kitMudou() ? ' (com mudanças)' : ''}` : '',
    caixa: { id: t.cx.id, loja: t.cx.idLoja || null },
    itens: t.ls.map(l => ({ id: l.id, loja: l.loja, qtd: l.qtd, moagem: l.moagem || undefined })),
    valor: t.porKit,
    kit: textoCampoKit(t),
  };
}
// Texto do campo extra "kit" do pedido na Betalabs (o que a equipe lê no painel)
function textoCampoKit(t) {
  return [
    s.origem ? `${s.origem.nome}${kitMudou() ? ' (com mudanças)' : ''}` : TITULO_KIT,
    `Box: ${t.cx.nome}`,
    ...t.ls.map(linhaItem),
    `Cartão: ${textoCartao()}`,
    textoEntrega(),
  ].filter(Boolean).join(' | ').slice(0, 1500);
}
$('#irSite').addEventListener('click', () => {
  if (!LOJA.compraNoSite) return;
  if (!podeAvancar(true, TOTAL_PASSOS)) return;
  const t = totais();
  location.href = `${LOJA.carrinho}?blooming_kit=${encodeURIComponent(JSON.stringify(pacoteSite(t)))}`;
});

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

const linkWhats = texto => `https://wa.me/${WHATSAPP_EQUIPE}?text=${encodeURIComponent(texto)}`;
function mensagemWhats(nome, obs, t) {
  const titulo = s.origem ? `${s.origem.nome}${kitMudou() ? ' (com mudanças)' : ''}` : TITULO_KIT;
  return [
    'Olá! Montei um kit no site e quero fazer o pedido.',
    '',
    `*${titulo}*`,
    `Box: ${t.cx.nome}`,
    ...t.ls.map(l => `• ${linhaItem(l)}`),
    '',
    s.cartao.ligado ? `Cartão: para ${s.cartao.para.trim() || '—'}, de ${s.cartao.de.trim() || '—'}` : 'Sem cartão',
    s.cartao.ligado ? `“${s.cartao.msg.trim()}”` : '',
    `Entrega: ${textoEntrega()}`,
    '',
    `Quantidade: ${t.n} ${t.n === 1 ? 'kit' : 'kits'}`,
    `Valor: ${dinheiro(t.porKit)} por kit${t.n > 1 ? ` (${dinheiro(t.total)} no total)` : ''}${t.taxaPendente ? ' + taxa de montagem' : ''}, sem o frete`,
    `Nome: ${nome}`,
    obs ? `Obs.: ${obs}` : '',
  ].filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n').trim();
}
// Observações do pedido salvo (o app vira lead): moagem, cartão e entrega vão aqui, sem mudar as regras do Firebase
function obsPedido(obs, t) {
  return [
    s.origem ? `Kit pronto: ${s.origem.nome}${kitMudou() ? ' (com mudanças)' : ''}` : '',
    ...t.ls.filter(l => l.moagem).map(l => `Moagem: ${l.qtd}× ${l.nome}, ${l.moagem}`),
    `Cartão: ${textoCartao()}`,
    `Entrega: ${textoEntrega()}`,
    obs ? `Obs.: ${obs}` : '',
  ].filter(Boolean).join('\n').slice(0, 1000);
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  if (s.enviando) return;
  const erro = $('#erroForm');
  erro.textContent = '';
  if (!podeAvancar(true, TOTAL_PASSOS)) return;
  const t = totais();
  const nome = form.nome.value.trim();
  const contato = form.contato.value.trim();
  if (!nome) { erro.textContent = 'Digite o seu nome.'; form.nome.focus(); return; }
  if (contato.replace(/\D/g, '').length < 10) { erro.textContent = 'Digite o seu WhatsApp com DDD.'; form.contato.focus(); return; }
  const obs = form.obs.value.trim().slice(0, 400);

  // só os 9 campos que as regras do Firebase aceitam (criadoEm entra no envio)
  const pedido = {
    nome: nome.slice(0, 80),
    contato: contato.slice(0, 30),
    qtdKits: t.n,
    obs: obsPedido(obs, t),
    caixa: { id: t.cx.id, nome: String(t.cx.nome).slice(0, 120) },
    itens: t.ls.slice(0, 40).map(l => ({ id: l.id, nome: String(l.nome).slice(0, 120), qtd: l.qtd })),
    valorEstimado: t.porKit,
    origem: 'pagina-kit',
  };
  const botao = $('#enviar');
  s.enviando = true; botao.disabled = true; botao.textContent = 'Enviando…';
  try {
    await s.dados.enviar(pedido);
  } catch (err) {
    console.error(err);
    erro.textContent = 'Não foi possível enviar agora. Confira a internet e tente de novo, ou fale com a gente pelo WhatsApp.';
    s.enviando = false; botao.disabled = false; botao.textContent = 'Pedir pelo WhatsApp';
    return;
  }
  s.enviando = false; botao.disabled = false; botao.textContent = 'Pedir pelo WhatsApp';
  const link = linkWhats(mensagemWhats(nome, obs, t));
  try { localStorage.removeItem(LS_RASCUNHO); } catch {}
  $('#abrirWhats').href = link;
  $$('.passo').forEach(el => { el.hidden = true; });
  $('#enviado').hidden = false;
  document.body.dataset.etapa = 'enviado';
  $('#barra').hidden = true;
  fecharPainel();
  window.scrollTo({ top: 0 });
  // No celular, já abre o WhatsApp com a mensagem pronta (o botão continua ali, caso não abra)
  if (matchMedia('(hover: none)').matches) setTimeout(() => { location.href = link; }, 900);
});

$('#montarOutro').addEventListener('click', () => {
  s.caixaId = null; s.qtd = {}; s.moagem = {}; s.origem = null; s.qtdKits = 1;
  s.cartao = { ligado: true, para: '', de: '', msg: '' };
  s.entrega = { tipo: '', dia: '', janela: '', chegarAte: '' };
  form.reset();
  $('#enviado').hidden = true;
  $('#barra').hidden = false;
  renderMontar();
  irPara(1, { checar: false });
});

// Links simples para o WhatsApp; o número vem de regras-kit.js
const TEXTOS_WHATS = {
  simples: 'Olá! Quero um kit de presente da Blooming Club.',
  empresa: 'Olá! Quero kits de presente da Blooming Club para a minha empresa.',
};
$$('[data-whats]').forEach(a => { a.href = linkWhats(TEXTOS_WHATS[a.dataset.whats] || TEXTOS_WHATS.simples); });
$$('[data-whats-numero]').forEach(a => { a.textContent = `WhatsApp ${WHATSAPP_EQUIPE_TEXTO}`; });

// ---------------- Início ----------------
async function carregar() {
  $('#erroCarga').hidden = true;
  if (s.modo === 'montar') $('#carregando').hidden = false;
  try {
    s.dados = s.dados || await criarDados();
    const lista = await s.dados.catalogo();
    // só o que a página precisa (o catálogo já não tem custo)
    s.produtos = lista
      .filter(p => p && p.nome && Number(p.preco) > 0)
      .map(p => ({ id: p.id, nome: p.nome, categoria: categoriaDe(p.categoria), preco: Number(p.preco) || 0, foto: p.foto || '', fotoPrincipal: p.fotoPrincipal || '', idLoja: p.idLoja || null }));
    lerRascunho();
    s.carregado = true;
    $('#carregando').hidden = true;
    renderKitsProntos();
    marcarContagemTopo();
    if (s.modo === 'montar') {
      $('#barra').hidden = false;
      abrirMontar(s.passoPedido || s.passo);
    }
  } catch (err) {
    console.error(err);
    $('#carregando').hidden = true;
    if (s.modo === 'montar') $('#erroCarga').hidden = false;
    $('#kitsProntos').innerHTML = '<p class="vazio">Não foi possível carregar os kits agora. Tente de novo em instantes ou fale com a gente pelo WhatsApp.</p>';
  }
}
$('#tentarDeNovo').addEventListener('click', carregar);
renderFaq();
renderVagas();
lerHash();
atualizarBarraVitrine();
carregar();
