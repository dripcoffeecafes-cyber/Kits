// Painel dos kits: a equipe cadastra os kits prontos (foto principal, preço, o que vem, o que o cliente
// pode retirar ou incluir), os produtos e vê os pedidos que a loja mandou. Fala só com /painel/api/.
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dinheiro = centavos => brl.format((Number(centavos) || 0) / 100);
const campoPreco = centavos => (centavos ? (centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
// Percentual guardado em centésimos de ponto (390 = 3,90%)
const campoPct = v => (v ? (v / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '');
// "189,90", "189.9", "1.234,56" ou "1234" viram centavos
function lerPreco(txt) {
  const s = String(txt ?? '').replace(/[^\d.,]/g, '');
  if (!s) return 0;
  const sep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let inteiro = s, dec = '';
  if (sep >= 0 && s.length - sep - 1 <= 2) { inteiro = s.slice(0, sep); dec = s.slice(sep + 1); }
  return Math.round(Number(`${inteiro.replace(/[.,]/g, '') || 0}.${(dec + '00').slice(0, 2)}`) * 100);
}
const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
const novoId = () => crypto.randomUUID();
const ICONE_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICONE_FOTO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3.2"/></svg>';

const E = { dados: null, aba: 'kits', kit: null, produto: null, escolher: null, marcados: new Set(), mudou: false };

// ---------------- Servidor ----------------
class SemAcesso extends Error {}
// Aberto dentro do ERP: a sessão chega no endereço (#erp=...) e vai em cada pedido num cabeçalho, porque num quadro de
// outro site o navegador não manda cookie. Fica só nesta aba.
let sessaoErp = '';
try {
  const m = location.hash.match(/^#erp=([a-f0-9]{24}\.[a-f0-9]{64})$/);
  if (m) { sessaoErp = m[1]; sessionStorage.setItem('kits-erp', sessaoErp); history.replaceState(null, '', location.pathname); }
  else sessaoErp = sessionStorage.getItem('kits-erp') || '';
} catch { /* sem armazenamento: vale só enquanto a página está aberta */ }
const noErp = !!sessaoErp;
const cabSessao = () => (sessaoErp ? { 'X-Kits-Sessao': sessaoErp } : {});
async function api(metodo, rota, corpo, cabecalhos = {}) {
  const arquivo = corpo instanceof Blob;
  let r;
  try {
    r = await fetch(`api/${rota}`, {
      method: metodo,
      credentials: 'same-origin',
      headers: { 'X-Painel': '1', ...cabSessao(), ...(corpo !== undefined && !arquivo ? { 'Content-Type': 'application/json' } : {}), ...cabecalhos },
      body: corpo === undefined ? undefined : arquivo ? corpo : JSON.stringify(corpo),
    });
  } catch {
    throw new Error('Sem conexão com a internet. Tente de novo.');
  }
  let dados = null;
  try { dados = await r.json(); } catch { /* resposta sem corpo */ }
  if (r.status === 401) { await mostrarEntrada(); throw new SemAcesso('Este aparelho não tem acesso ao painel.'); }
  if (!r.ok) throw new Error(dados?.erro || 'Não deu certo agora. Tente de novo em instantes.');
  return dados;
}

// ---------------- Aviso ----------------
// Folhas abertas, na ordem em que abriram. O aviso entra na de cima (uma folha aberta cobre o resto da página).
const pilha = [];
function abrirFolha(dlg) {
  dlg.showModal();
  pilha.push(dlg);
  dlg.scrollTop = 0;
}
let timerAviso;
function aviso(texto, { erro = false, acao = null } = {}) {
  const el = $('#aviso');
  (pilha.at(-1) || document.body).appendChild(el);
  el.className = `aviso${erro ? ' erro-aviso' : ''}`;
  el.innerHTML = `<span>${esc(texto)}</span>${acao ? `<button type="button">${esc(acao.texto)}</button>` : ''}`;
  if (acao) el.querySelector('button').onclick = () => { el.hidden = true; acao.fn(); };
  el.hidden = false;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { el.hidden = true; }, erro || acao ? 6000 : 2600);
}
const falhou = err => { if (!(err instanceof SemAcesso)) aviso(err.message || 'Não deu certo agora.', { erro: true }); };
// Botão de duas etapas, no lugar da janela "tem certeza?": o primeiro toque pede o segundo
function confirmarNoBotao(botao, textoConfirma) {
  if (botao.dataset.confirma === '1') { delete botao.dataset.confirma; clearTimeout(botao._timer); botao.textContent = botao.dataset.texto; return true; }
  botao.dataset.confirma = '1';
  botao.dataset.texto = botao.textContent;
  botao.textContent = textoConfirma;
  botao._timer = setTimeout(() => { delete botao.dataset.confirma; botao.textContent = botao.dataset.texto; }, 4500);
  return false;
}

// ---------------- Entrada (aparelho) ----------------
let timerEspera;
function mostrarTela(id) {
  for (const t of ['telaCarregando', 'telaEntrada', 'app']) $(`#${t}`).hidden = t !== id;
}
async function mostrarEntrada(sessao) {
  clearTimeout(timerEspera);
  $$('dialog[open]').forEach(d => d.close());
  let s = sessao;
  if (!s) { try { s = await (await fetch('api/sessao', { credentials: 'same-origin', headers: cabSessao() })).json(); } catch { s = { situacao: 'sem' }; } }
  if (s.situacao === 'liberado') return abrirPainel();
  mostrarTela('telaEntrada');
  $('#erpVencido').hidden = !noErp;
  if (noErp) { try { sessionStorage.removeItem('kits-erp'); } catch { /* nada guardado */ } $('#formAcesso').hidden = true; $('#esperando').hidden = true; return; }
  $('#formAcesso').hidden = s.situacao === 'pendente';
  $('#esperando').hidden = s.situacao !== 'pendente';
  if (s.situacao === 'pendente') {
    $('#esperandoNome').textContent = s.nome;
    $('#codigo').textContent = s.codigo;
    timerEspera = setTimeout(() => mostrarEntrada(), 4000);
  }
}
$('#formAcesso').addEventListener('submit', async e => {
  e.preventDefault();
  const erro = $('#erroAcesso');
  erro.textContent = '';
  const nome = e.target.nome.value.trim();
  if (nome.length < 2) { erro.textContent = 'Dê um nome para este aparelho. Exemplo: Celular do Adriano.'; e.target.nome.focus(); return; }
  const botao = e.target.querySelector('button');
  botao.disabled = true;
  try {
    const r = await fetch('api/aparelhos', { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ nome }) });
    const dados = await r.json();
    if (!r.ok) throw new Error(dados.erro);
    await mostrarEntrada(dados);
  } catch (err) {
    erro.textContent = err.message || 'Não deu certo agora. Tente de novo.';
  }
  botao.disabled = false;
});
$('#outroNome').addEventListener('click', () => {
  clearTimeout(timerEspera);
  $('#esperando').hidden = true;
  $('#formAcesso').hidden = false;
  $('#formAcesso').nome.focus();
});

// ---------------- Painel ----------------
async function abrirPainel() {
  mostrarTela('telaCarregando');
  try { await carregar(); } catch (err) { if (!(err instanceof SemAcesso)) { mostrarTela('telaCarregando'); $('#telaCarregando p').textContent = `${err.message} Recarregue a página.`; } return; }
  mostrarTela('app');
  irPara(E.aba);
}
async function carregar() {
  E.dados = await api('GET', 'dados');
  $('#verLoja').href = E.dados.loja;
  renderTudo();
}
// Pedido pago no site conta só depois de pago; o que ficou esperando o pagamento ou não foi pago não entra nas contas
const conta = p => !p.teste && (!p.pag_metodo || p.pag_situacao === 'pago');
function renderTudo() {
  renderKits(); renderProdutos(); renderPedidos(); renderSite(); renderAjustes();
  const novos = E.dados.pedidos.filter(p => p.situacao === 'novo' && conta(p)).length;
  $('#nPedidos').hidden = !novos; $('#nPedidos').textContent = novos;
  const pend = E.dados.aparelhos.filter(a => a.situacao === 'pendente').length;
  $('#nAparelhos').hidden = !pend; $('#nAparelhos').textContent = pend;
}
const TITULOS = { kits: 'Kits', produtos: 'Produtos', pedidos: 'Pedidos', site: 'Fotos do site', ajustes: 'Ajustes' };
const SUBTITULOS = { kits: 'Os kits de presente que a loja mostra', produtos: 'O que entra nos kits, com preço e custo', pedidos: 'O que chegou pela loja', site: 'As fotos da página da loja', ajustes: 'Acesso, margem e opções da loja' };
function irPara(aba) {
  E.aba = aba;
  $('#titulo').textContent = TITULOS[aba];
  $('#tituloSub').textContent = SUBTITULOS[aba];
  for (const a of Object.keys(TITULOS)) $(`#aba${a[0].toUpperCase()}${a.slice(1)}`).hidden = a !== aba;
  $$('.abas button').forEach(b => { const on = b.dataset.aba === aba; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
  if (aba === 'pedidos' || aba === 'ajustes') carregar().catch(falhou);   // o que chega de fora: sempre o mais novo
}
$('.abas').addEventListener('click', e => { const b = e.target.closest('[data-aba]'); if (b) irPara(b.dataset.aba); });

const produto = id => E.dados.produtos.find(p => p.id === id);
const mini = (url, nome) => (url ? `<img class="mini" src="${esc(url)}" alt="" loading="lazy">` : `<span class="mini" aria-hidden="true">${esc((nome || '?').trim().charAt(0).toUpperCase())}</span>`);

// ---------------- Kits ----------------
// O que falta para o kit aparecer na loja
// Preço do kit = soma do preço avulso dos itens + adicional de serviço (regra em regras.js, precoDoKit)
function linhasComPreco(itens) { return itens.map(i => ({ qtd: i.qtd, preco: produto(i.produto)?.preco || 0 })); }
function precoKit(k) {
  const ls = linhasComPreco(k.itens);
  if (!ls.length || ls.some(l => !l.preco)) return null;
  return (k.adicional || 0) + ls.reduce((t, l) => t + l.qtd * l.preco, 0);
}
// Margem do kit: preço na loja menos o custo dos produtos e as taxas sobre a venda (imposto e cartão, em Ajustes)
const pct = v => `${(v / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
function contaKit(k) {
  const preco = precoKit(k);
  if (preco == null) return null;
  const tx = E.dados.taxas || {}, imposto = tx.imposto || 0, cartao = tx.cartao || 0;
  const custoProdutos = k.itens.reduce((t, i) => t + i.qtd * (produto(i.produto)?.custo || 0), 0);
  const semCusto = k.itens.filter(i => !produto(i.produto)?.custo).length;
  const vImposto = Math.round(preco * imposto / 10000), vCartao = Math.round(preco * cartao / 10000);
  const custo = custoProdutos + vImposto + vCartao, margem = preco - custo;
  return { preco, custoProdutos, semCusto, imposto, cartao, vImposto, vCartao, custo, margem, margemPct: preco ? margem / preco : 0 };
}
const pctMargem = c => `${(c.margemPct * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
function faltaNoKit(k) {
  const falta = [];
  if (!k.foto) falta.push('a foto');
  if (!k.itens.length) falta.push('os produtos');
  else {
    const sem = k.itens.filter(i => !produto(i.produto)?.preco).length;
    if (sem) falta.push(sem === 1 ? 'o preço avulso de 1 produto' : `o preço avulso de ${sem} produtos`);
  }
  return falta;
}
function seloKit(k) {
  const falta = faltaNoKit(k);
  if (falta.length) return `<span class="selo selo-falta">Falta ${esc(falta.join(' e '))}</span>`;
  return k.naLoja ? '<span class="selo selo-ok">Na loja</span>' : '<span class="selo">Desligado</span>';
}
function renderKits() {
  const kits = E.dados.kits;
  const lista = kits.length ? `<ul class="kits">${kits.map((k, n) => {
    const saem = k.itens.filter(i => i.retiravel).length, entram = k.opcionais.length;
    return `
    <li class="kit-linha" data-id="${esc(k.id)}">
      <button type="button" class="kit-abrir" data-acao="abrir-kit">
        <span class="kit-foto">${k.fotoUrl ? `<img src="${esc(k.fotoUrl)}" alt="" loading="lazy">` : ICONE_FOTO}</span>
        <span class="kit-info">
          <b>${esc(k.nome)}</b>
          <span class="preco ${precoKit(k) == null ? 'sem' : ''}">${precoKit(k) == null ? 'Sem preço' : dinheiro(precoKit(k))}</span>
          ${(c => !c ? '' : c.semCusto ? `<span class="kit-margem ruim">margem: falta o custo de ${c.semCusto} ${c.semCusto === 1 ? 'produto' : 'produtos'}</span>` : `<span class="kit-margem ${c.margem < 0 ? 'ruim' : ''}">margem ${dinheiro(c.margem)} (${pctMargem(c)})</span>`)(contaKit(k))}
          <span class="kit-meta">${k.itens.length} ${k.itens.length === 1 ? 'item' : 'itens'}${saem ? ` · ${saem} ${saem === 1 ? 'pode sair' : 'podem sair'}` : ''}${entram ? ` · ${entram} ${entram === 1 ? 'opcional' : 'opcionais'}` : ''}</span>
          ${seloKit(k)}
        </span>
      </button>
      <span class="kit-ordem">
        <button type="button" data-acao="subir" aria-label="Subir ${esc(k.nome)} na loja" ${n === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg></button>
        <button type="button" data-acao="descer" aria-label="Descer ${esc(k.nome)} na loja" ${n === kits.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"/></svg></button>
      </span>
    </li>`; }).join('')}</ul>`
    : '<div class="vazio"><b>Nenhum kit ainda</b>Cadastre o primeiro kit: foto principal, preço e o que vem nele.</div>';
  const naLoja = kits.filter(k => k.naLoja && !faltaNoKit(k).length).length;
  const comFalta = kits.filter(k => faltaNoKit(k).length).length;
  const desligados = kits.length - naLoja - comFalta;
  const hero = kits.length ? `
    <div class="hero">
      <div class="hero-rot">Kits na loja agora</div>
      <div class="hero-v">${naLoja} <small class="hero-de">de ${kits.length}</small></div>
      <div class="hero-sub">${[comFalta ? `${comFalta} ${comFalta === 1 ? 'precisa' : 'precisam'} de ajuste para entrar` : '', desligados ? `${desligados} ${desligados === 1 ? 'desligado' : 'desligados'}` : ''].filter(Boolean).join(' · ') || 'Todos os kits estão na loja'}</div>
    </div>` : '';
  $('#abaKits').innerHTML = `${hero}
    <div class="lista-topo kits-topo">
      <p class="muted">A loja mostra os kits ligados, com foto e preço, nesta ordem.</p>
      <span class="botoes-linha"><button type="button" class="btn" data-acao="orcamento">Orçamento</button><button type="button" class="btn" data-acao="catalogo">Catálogo PDF</button><button type="button" class="btn btn-cheio" data-acao="novo-kit">+ Kit</button></span>
    </div>${lista}`;
}
$('#abaKits').addEventListener('click', async e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  const id = alvo.closest('[data-id]')?.dataset.id;
  if (alvo.dataset.acao === 'novo-kit') abrirKit(null);
  else if (alvo.dataset.acao === 'catalogo') abrirFolha($('#dlgCatalogo'));
  else if (alvo.dataset.acao === 'orcamento') abrirOrcamento();
  else if (alvo.dataset.acao === 'abrir-kit') abrirKit(E.dados.kits.find(k => k.id === id));
  else if (alvo.dataset.acao === 'subir' || alvo.dataset.acao === 'descer') {
    const kits = E.dados.kits, i = kits.findIndex(k => k.id === id), j = i + (alvo.dataset.acao === 'subir' ? -1 : 1);
    if (i < 0 || j < 0 || j >= kits.length) return;
    [kits[i], kits[j]] = [kits[j], kits[i]];
    renderKits();
    try { await api('POST', 'kits/ordem', { ids: kits.map(k => k.id) }); } catch (err) { falhou(err); carregar().catch(() => {}); }
  }
});

const dlgKit = $('#dlgKit'), formKit = $('#formKit');
function abrirKit(k) {
  E.kit = k
    ? { id: k.id, foto: k.foto, fotoUrl: k.fotoUrl, itens: k.itens.map(i => ({ ...i })), opcionais: k.opcionais.map(o => ({ ...o })) }
    : { id: null, foto: '', fotoUrl: '', itens: [], opcionais: [] };
  E.mudou = false;
  $('#kitTitulo').textContent = k ? k.nome : 'Novo kit';
  formKit.nome.value = k?.nome || '';
  formKit.texto.value = k?.texto || '';
  formKit.selo.value = k?.selo || '';
  formKit.adicional.value = campoPreco(k?.adicional);
  formKit.moagem.innerHTML = `<option value="">Padrão da loja (média)</option>${E.dados.moagens.map(m => `<option value="${esc(m.nome)}">${esc(m.nome)}</option>`).join('')}`;
  formKit.moagem.value = k?.moagem || '';
  formKit.naLoja.checked = k ? k.naLoja : true;
  $('#erroKit').textContent = '';
  $('#excluirKit').hidden = !k;
  renderFotoKit(); renderLinhasKit(); renderFaltaKit();
  abrirFolha(dlgKit);
}
function renderFotoKit() {
  const tem = !!E.kit.fotoUrl;
  $('#kitFotoImg').hidden = !tem;
  if (tem) $('#kitFotoImg').src = E.kit.fotoUrl;
  $('#kitFotoVazia').hidden = tem;
  $('#kitFotoTrocar').hidden = !tem;
}
function renderFaltaKit() {
  const k = { foto: E.kit.foto, itens: E.kit.itens, adicional: lerPreco(formKit.adicional.value) };
  const falta = faltaNoKit(k);
  const el = $('#kitFalta');
  el.classList.toggle('atencao', falta.length > 0);
  el.textContent = falta.length ? `Só aparece quando tiver ${falta.join(' e ')}.` : 'Com foto e preço avulso em todos os produtos, o kit entra na loja ao salvar.';
  const c = contaKit(k);
  $('#kitConta').innerHTML = !c
    ? '<p class="muted">Preço, custo e margem aparecem quando todos os produtos do kit tiverem preço avulso.</p>'
    : `<div class="conta">
        <div class="resumo">
          <div><b>${dinheiro(c.preco)}</b><span>Preço na loja</span></div>
          <div><b>${c.semCusto ? '—' : dinheiro(c.custo)}</b><span>Custo</span></div>
          ${c.semCusto ? '<div><b class="margem-ruim">—</b><span>Margem</span></div>' : `<div><b class="${c.margem < 0 ? 'margem-ruim' : 'margem-ok'}">${dinheiro(c.margem)}</b><span>Margem · ${pctMargem(c)}</span></div>`}
        </div>
        <small>Preço: produtos ${dinheiro(c.preco - k.adicional)} + adicional ${dinheiro(k.adicional)}.</small>
        <small>Custo: produtos ${dinheiro(c.custoProdutos)} + imposto ${pct(c.imposto)} (${dinheiro(c.vImposto)}) + cartão ${pct(c.cartao)} (${dinheiro(c.vCartao)}).</small>
        ${c.semCusto ? `<small class="atencao">Custo e margem aparecem quando todos os produtos tiverem custo: ${c.semCusto === 1 ? 'falta 1 produto' : `faltam ${c.semCusto} produtos`}.</small>` : ''}
      </div>`;
}
function contador(qtd, min, max, rotulo = '') {
  return `<span class="contador">${rotulo ? `<small>${esc(rotulo)}</small>` : ''}
    <button type="button" data-passo="-1" aria-label="Menos um" ${qtd <= min ? 'disabled' : ''}>−</button>
    <b>${qtd}</b>
    <button type="button" data-passo="1" aria-label="Mais um" ${qtd >= max ? 'disabled' : ''}>+</button></span>`;
}
function renderLinhasKit() {
  if ($('#kitConta')) renderFaltaKit();
  $('#kitItens').innerHTML = E.kit.itens.map(i => {
    const p = produto(i.produto);
    if (!p) return '';
    const nota = !p.preco ? '<small class="atencao">Falta o preço avulso do produto: sem ele o kit não tem preço.</small>' : i.retiravel ? `<small>Cada unidade tirada desconta ${dinheiro(p.preco)}.</small>` : '';
    return `<li class="linha-kit" data-produto="${esc(p.id)}" data-lista="itens">
      ${mini(p.fotoUrl, p.nome)}
      <span class="linha-nome">${esc(p.nome)}<small>${esc(p.categoria)}</small></span>
      ${contador(i.qtd, 1, 99)}
      <button type="button" class="tirar" data-acao="tirar-linha" aria-label="Tirar ${esc(p.nome)} do kit">${ICONE_X}</button>
      <label class="marcar"><input type="checkbox" data-acao="retiravel" ${i.retiravel ? 'checked' : ''}><span class="marcar-texto">O cliente pode retirar${nota}</span></label>
    </li>`;
  }).join('');
  $('#kitOpcionais').innerHTML = E.kit.opcionais.map(o => {
    const p = produto(o.produto);
    if (!p) return '';
    return `<li class="linha-kit" data-produto="${esc(p.id)}" data-lista="opcionais">
      ${mini(p.fotoUrl, p.nome)}
      <span class="linha-nome">${esc(p.nome)}${p.preco ? `<small>soma ${dinheiro(p.preco)} por unidade</small>` : '<small class="atencao">falta o preço avulso: ainda não aparece para o cliente</small>'}</span>
      <button type="button" class="tirar" data-acao="tirar-linha" aria-label="Tirar ${esc(p.nome)} dos opcionais">${ICONE_X}</button>
    </li>`;
  }).join('');
}
formKit.addEventListener('input', () => { E.mudou = true; renderFaltaKit(); });
formKit.addEventListener('click', e => {
  const linha = e.target.closest('[data-produto]');
  if (linha) {
    const lista = E.kit[linha.dataset.lista], item = lista.find(x => x.produto === linha.dataset.produto);
    const passo = e.target.closest('[data-passo]');
    if (passo && item) {
      const campo = linha.dataset.lista === 'itens' ? 'qtd' : 'max';
      item[campo] = Math.min(99, Math.max(1, item[campo] + Number(passo.dataset.passo)));
      E.mudou = true; renderLinhasKit(); return;
    }
    if (e.target.closest('[data-acao="tirar-linha"]')) {
      lista.splice(lista.indexOf(item), 1);
      E.mudou = true; renderLinhasKit(); return;
    }
    if (e.target.matches('[data-acao="retiravel"]') && item) {
      item.retiravel = e.target.checked;
      E.mudou = true; renderLinhasKit(); return;
    }
  }
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'escolher-item') abrirEscolher('itens');
  else if (acao === 'escolher-opcional') abrirEscolher('opcionais');
});
$('#kitFoto').addEventListener('click', () => escolherFoto(QUADRO_KIT, $('#kitFoto'), f => { E.kit.foto = f.id; E.kit.fotoUrl = f.url; E.mudou = true; renderFotoKit(); renderFaltaKit(); }));

formKit.addEventListener('submit', async e => {
  e.preventDefault();
  const erro = $('#erroKit');
  erro.textContent = '';
  const nome = formKit.nome.value.trim();
  if (!nome) { erro.textContent = 'Digite o nome do kit.'; formKit.nome.focus(); return; }
  const corpo = {
    nome, texto: formKit.texto.value.trim(), selo: formKit.selo.value.trim(), adicional: lerPreco(formKit.adicional.value), foto: E.kit.foto || null,
    moagem: formKit.moagem.value, naLoja: formKit.naLoja.checked, itens: E.kit.itens, opcionais: E.kit.opcionais,
  };
  const botao = $('#salvarKit');
  botao.disabled = true;
  try {
    if (E.kit.id) await api('PUT', `kits/${E.kit.id}`, corpo); else await api('POST', 'kits', corpo);
    E.mudou = false;
    dlgKit.close();
    await carregar();
    const falta = faltaNoKit(corpo);
    aviso(falta.length ? `${nome} salvo. Falta ${falta.join(' e ')} para aparecer na loja.` : corpo.naLoja ? `${nome} salvo e na loja.` : `${nome} salvo (desligado da loja).`);
  } catch (err) {
    if (!(err instanceof SemAcesso)) erro.textContent = err.message;
  }
  botao.disabled = false;
});
$('#excluirKit').addEventListener('click', async e => {
  if (!confirmarNoBotao(e.currentTarget, 'Toque de novo para excluir')) return;
  try {
    await api('DELETE', `kits/${E.kit.id}`);
    E.mudou = false; dlgKit.close(); await carregar(); aviso('Kit excluído.');
  } catch (err) { falhou(err); }
});

// ---------------- Escolher produto para o kit ----------------
const dlgEscolher = $('#dlgEscolher');
const ICONE_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function abrirEscolher(lista) {
  E.escolher = lista;
  E.marcados = new Set();
  $('#escolherTitulo').textContent = lista === 'itens' ? 'Produtos do kit' : 'Opcionais do kit';
  $('#escolherBusca').value = '';
  renderEscolher();
  abrirFolha(dlgEscolher);
}
// Produtos que aparecem na lista agora (respeita a busca) e ainda não estão no kit.
function livresVisiveis(cat) {
  const busca = $('#escolherBusca').value.trim().toLowerCase();
  const ja = new Set(E.kit[E.escolher].map(x => x.produto));
  return E.dados.produtos.filter(p => (!cat || p.categoria === cat) && (!busca || p.nome.toLowerCase().includes(busca)) && !ja.has(p.id));
}
function renderEscolher() {
  const busca = $('#escolherBusca').value.trim().toLowerCase();
  const ja = new Set(E.kit[E.escolher].map(x => x.produto));
  const grupos = E.dados.categorias.map(cat => {
    const ps = E.dados.produtos.filter(p => p.categoria === cat && (!busca || p.nome.toLowerCase().includes(busca))).sort(porNome);
    if (!ps.length) return '';
    const livres = ps.filter(p => !ja.has(p.id));
    const todosCat = livres.length > 0 && livres.every(p => E.marcados.has(p.id));
    return `<div class="cat-linha"><h3 class="cat-titulo">${esc(cat)}</h3>${livres.length > 1 ? `<button type="button" class="btn-texto" data-acao="marcar-cat" data-cat="${esc(cat)}">${todosCat ? 'Desmarcar' : 'Marcar'} ${esc(cat.toLowerCase())}</button>` : ''}</div>
      <div class="escolher-grupo">${ps.map(p => {
        const marcado = E.marcados.has(p.id);
        return `<button type="button" class="escolher-linha" data-id="${esc(p.id)}" ${ja.has(p.id) ? 'disabled' : `aria-pressed="${marcado}"`}>
        ${ja.has(p.id) ? '' : `<span class="caixa">${ICONE_CHECK}</span>`}
        ${mini(p.fotoUrl, p.nome)}
        <span class="linha-nome">${esc(p.nome)}<small>${ja.has(p.id) ? 'já está na lista' : p.preco ? dinheiro(p.preco) : 'sem preço avulso'}</small></span>
      </button>`;
      }).join('')}</div>`;
  }).join('');
  $('#escolherLista').innerHTML = grupos || `<div class="vazio"><b>${busca ? 'Nada encontrado' : 'Nenhum produto cadastrado'}</b>Toque em + Novo para cadastrar um produto.</div>`;
  renderRodapeEscolher();
}
function renderRodapeEscolher() {
  const n = E.marcados.size, livres = livresVisiveis();
  const botao = $('#escolherAdicionar');
  botao.disabled = n === 0;
  botao.textContent = n === 0 ? 'Marque os produtos' : `Adicionar ${n} ${n === 1 ? 'produto' : 'produtos'}`;
  const todos = livres.length > 0 && livres.every(p => E.marcados.has(p.id));
  dlgEscolher.querySelector('[data-acao="marcar-todos"]').hidden = !livres.length || todos;
  dlgEscolher.querySelector('[data-acao="desmarcar-todos"]').hidden = n === 0;
}
function marcarVarios(ps) {
  const todos = ps.every(p => E.marcados.has(p.id));
  ps.forEach(p => todos ? E.marcados.delete(p.id) : E.marcados.add(p.id));
  renderEscolher();
}
$('#escolherBusca').addEventListener('input', renderEscolher);
dlgEscolher.addEventListener('click', e => {
  if (e.target.closest('[data-acao="novo-produto-kit"]')) { abrirProduto(null, { paraOKit: true }); return; }
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'marcar-todos') { livresVisiveis().forEach(p => E.marcados.add(p.id)); renderEscolher(); return; }
  if (acao === 'desmarcar-todos') { E.marcados.clear(); renderEscolher(); return; }
  if (acao === 'marcar-cat') { marcarVarios(livresVisiveis(e.target.closest('[data-cat]').dataset.cat)); return; }
  if (e.target.closest('#escolherAdicionar')) {
    // Na ordem em que aparecem na lista (por categoria e nome).
    const ordem = E.dados.categorias.flatMap(cat => E.dados.produtos.filter(p => p.categoria === cat).sort(porNome));
    const n = E.marcados.size;
    ordem.filter(p => E.marcados.has(p.id)).forEach(p => adicionarAoKit(p.id));
    E.marcados.clear();
    dlgEscolher.close();
    aviso(`${n} ${n === 1 ? 'produto adicionado' : 'produtos adicionados'} ao kit.`);
    return;
  }
  const b = e.target.closest('.escolher-linha');
  if (!b || b.disabled) return;
  if (E.marcados.has(b.dataset.id)) E.marcados.delete(b.dataset.id); else E.marcados.add(b.dataset.id);
  renderEscolher();
});
function adicionarAoKit(id) {
  if (E.escolher === 'itens') E.kit.itens.push({ produto: id, qtd: 1, retiravel: false });
  else E.kit.opcionais.push({ produto: id, max: 1 });
  E.mudou = true;
  renderLinhasKit();
}

// ---------------- Produtos ----------------
function usoDoProduto(id) {
  return E.dados.kits.filter(k => k.itens.some(i => i.produto === id) || k.opcionais.some(o => o.produto === id)).length;
}
function renderProdutos() {
  const ps = E.dados.produtos;
  const grupos = E.dados.categorias.map(cat => {
    const lista = ps.filter(p => p.categoria === cat).sort(porNome);
    if (!lista.length) return '';
    return `<h3 class="cat-titulo">${esc(cat)}</h3><ul class="linhas">${lista.map(p => {
      const uso = usoDoProduto(p.id);
      return `<li data-id="${esc(p.id)}">
        <button type="button" class="prod-abrir" data-acao="abrir-produto">
          ${mini(p.fotoUrl, p.nome)}
          <span class="linha-nome">${esc(p.nome)}<small>${uso ? `em ${uso} ${uso === 1 ? 'kit' : 'kits'}` : 'fora dos kits'}</small></span>
        </button>
        <span class="rapidos">
          <label class="rapido"><small>Preço</small><span class="preco-rapido ${p.preco ? '' : 'sem'}"><i>R$</i><input data-campo="preco" inputmode="decimal" autocomplete="off" value="${campoPreco(p.preco)}" placeholder="0,00" aria-label="Preço avulso de ${esc(p.nome)}"></span></label>
          <label class="rapido"><small>Custo</small><span class="preco-rapido ${p.custo ? '' : 'sem'}"><i>R$</i><input data-campo="custo" inputmode="decimal" autocomplete="off" value="${campoPreco(p.custo)}" placeholder="0,00" aria-label="Custo de ${esc(p.nome)}"></span></label>
        </span>
      </li>`; }).join('')}</ul>`;
  }).join('');
  $('#abaProdutos').innerHTML = `
    <div class="lista-topo">
      <p class="muted">O que entra nos kits. O <b>preço avulso</b> forma o preço do kit (soma dos produtos + adicional de serviço) e é o que sai ou entra quando o cliente retira ou inclui. Preço e custo mudam direto aqui: digite e passe para o próximo. O custo serve só para a margem e o cliente nunca vê.</p>
      <button type="button" class="btn btn-cheio" data-acao="novo-produto">+ Produto</button>
    </div>
    ${grupos || '<div class="vazio"><b>Nenhum produto ainda</b>Cadastre os cafés, xícaras, acessórios e caixas que entram nos kits.</div>'}`;
}
$('#abaProdutos').addEventListener('click', e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  if (alvo.dataset.acao === 'novo-produto') abrirProduto(null);
  else if (alvo.dataset.acao === 'abrir-produto') abrirProduto(produto(alvo.closest('[data-id]').dataset.id));
});
$('#abaProdutos').addEventListener('focusin', e => { if (e.target.matches('.preco-rapido input')) e.target.select(); });
$('#abaProdutos').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.preco-rapido input')) e.target.blur(); });
// Preço e custo direto na lista: grava ao sair do campo, sem redesenhar a lista (o foco segue para o próximo campo)
$('#abaProdutos').addEventListener('change', async e => {
  if (!e.target.matches('.preco-rapido input')) return;
  const campo = e.target.dataset.campo, input = e.target;
  const p = produto(input.closest('[data-id]').dataset.id);
  const valor = lerPreco(input.value);
  if (!p || valor === p[campo]) { input.value = campoPreco(p?.[campo]); return; }
  const antes = p[campo], rotulo = campo === 'custo' ? 'custo' : 'preço';
  const marcar = () => {
    input.value = campoPreco(p[campo]);
    input.closest('.preco-rapido').classList.toggle('sem', !p[campo]);
    renderKits();
  };
  try {
    await api('PUT', `produtos/${p.id}`, { [campo]: valor });
    p[campo] = valor; marcar();
    aviso(`${p.nome}: ${rotulo} ${valor ? dinheiro(valor) : 'zerado'}`, { acao: { texto: 'Desfazer', fn: async () => { try { await api('PUT', `produtos/${p.id}`, { [campo]: antes }); p[campo] = antes; marcar(); } catch (err) { falhou(err); } } } });
  } catch (err) { falhou(err); input.value = campoPreco(p[campo]); }
});

const dlgProduto = $('#dlgProduto'), formProduto = $('#formProduto');
function abrirProduto(p, { paraOKit = false } = {}) {
  E.produto = { id: p?.id || null, foto: p?.foto || '', fotoUrl: p?.fotoUrl || '', paraOKit, mudou: false };
  $('#produtoTitulo').textContent = p ? p.nome : 'Novo produto';
  formProduto.nome.value = p?.nome || '';
  formProduto.categoria.innerHTML = E.dados.categorias.map(c => `<option>${esc(c)}</option>`).join('');
  formProduto.categoria.value = p?.categoria || 'Cafés';
  formProduto.preco.value = campoPreco(p?.preco);
  formProduto.custo.value = campoPreco(p?.custo);
  formProduto.moagem.checked = p ? p.moagem : true;
  formProduto.moagem.dataset.tocado = p ? '1' : '';
  $('#erroProduto').textContent = '';
  $('#excluirProduto').hidden = !p;
  renderFotoProduto(); ajustarMoagem();
  abrirFolha(dlgProduto);
}
function renderFotoProduto() {
  const tem = !!E.produto.fotoUrl;
  $('#produtoFotoImg').hidden = !tem;
  if (tem) $('#produtoFotoImg').src = E.produto.fotoUrl;
  $('#produtoFotoVazia').hidden = tem;
}
// Moagem só faz sentido em café. No cadastro novo, o painel sugere: café em pacote sim, Drip Coffee não.
function ajustarMoagem() {
  const cafe = formProduto.categoria.value === 'Cafés';
  $('#produtoMoagemLinha').hidden = !cafe;
  if (!formProduto.moagem.dataset.tocado) formProduto.moagem.checked = cafe && !/drip/i.test(formProduto.nome.value);
}
formProduto.addEventListener('input', e => { E.produto.mudou = true; if (e.target.name === 'moagem') formProduto.moagem.dataset.tocado = '1'; else ajustarMoagem(); });
$('#produtoFoto').addEventListener('click', () => escolherFoto(QUADRO_PRODUTO, $('#produtoFoto'), f => { E.produto.foto = f.id; E.produto.fotoUrl = f.url; E.produto.mudou = true; renderFotoProduto(); }));
formProduto.addEventListener('submit', async e => {
  e.preventDefault();
  const erro = $('#erroProduto');
  erro.textContent = '';
  const nome = formProduto.nome.value.trim();
  if (!nome) { erro.textContent = 'Digite o nome do produto.'; formProduto.nome.focus(); return; }
  const cafe = formProduto.categoria.value === 'Cafés';
  const id = E.produto.id || novoId();
  const corpo = { nome, categoria: formProduto.categoria.value, preco: lerPreco(formProduto.preco.value), custo: lerPreco(formProduto.custo.value), foto: E.produto.foto || null, moagem: cafe && formProduto.moagem.checked };
  const botao = $('#salvarProduto');
  botao.disabled = true;
  try {
    await api('PUT', `produtos/${id}`, corpo);
    const paraOKit = E.produto.paraOKit;
    E.produto.mudou = false;
    dlgProduto.close();
    await carregar();
    if (paraOKit && dlgEscolher.open) { E.marcados.add(id); renderEscolher(); }
    else if (dlgKit.open) renderLinhasKit();
    aviso(`${nome} salvo.`);
  } catch (err) {
    if (!(err instanceof SemAcesso)) erro.textContent = err.message;
  }
  botao.disabled = false;
});
$('#excluirProduto').addEventListener('click', async e => {
  if (!confirmarNoBotao(e.currentTarget, 'Toque de novo para excluir')) return;
  try {
    await api('DELETE', `produtos/${E.produto.id}`);
    E.produto.mudou = false; dlgProduto.close(); await carregar(); aviso('Produto excluído.');
  } catch (err) { $('#erroProduto').textContent = err instanceof SemAcesso ? '' : err.message; }
});

// ---------------- Fotos ----------------
// A foto é aberta no aparelho, ajustada no quadro (zoom e posição) e só o recorte sobe (WebP; JPG onde o aparelho não gera WebP).
const paraBlob = (canvas, tipo, qualidade) => new Promise(ok => canvas.toBlob(ok, tipo, qualidade));
// Abre a foto escolhida já na posição certa (fotos do celular guardam a rotação à parte)
async function abrirImagem(arquivo) {
  if (arquivo.type && !arquivo.type.startsWith('image/')) throw new Error('Esse arquivo não é uma foto. Escolha uma imagem (JPG, PNG ou WebP).');
  try { return await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); }
  catch {
    return new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error('Não foi possível abrir essa foto.')); i.src = URL.createObjectURL(arquivo); });
  }
}
// WebP (ou JPG, se o aparelho não fizer WebP) com até ~1 MB
async function codificar(canvas) {
  const g = canvas.getContext('2d');
  let blob = await paraBlob(canvas, 'image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') {
    // sem WebP: JPG sobre fundo branco (JPG não guarda transparência)
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    blob = await paraBlob(canvas, 'image/jpeg', 0.85);
  }
  for (const q of [0.72, 0.6, 0.45]) { if (blob.size <= 900_000) break; blob = await paraBlob(canvas, blob.type, q); }
  if (blob.size > 1_150_000) throw new Error('A foto ficou grande demais. Tente outra foto.');
  return blob;
}
// Foto de kit e de produto: escolhe no aparelho e ajusta no quadro antes de enviar.
// Kit: 3:4, como aparece na vitrine. Produto: quadrada, sem fundo (o recorte sem fundo continua transparente).
const QUADRO_KIT = { titulo: 'Foto do kit', largura: 1200, altura: 1600, fundo: 'desfocado' };
const QUADRO_PRODUTO = { titulo: 'Foto do produto', largura: 900, altura: 900, fundo: 'nenhum' };
function escolherFoto(quadro, moldura, pronto) {
  pedirFoto({ ...quadro, enviar: async (blob, largura, altura) => {
    moldura.classList.add('enviando');
    try { pronto(await api('POST', 'fotos', blob, { 'Content-Type': blob.type, 'X-Largura': String(largura), 'X-Altura': String(altura) })); }
    finally { moldura.classList.remove('enviando'); }
  } });
}

// ---------------- Fotos do site ----------------
// Cada lugar da vitrine: onde fica, a foto de agora, o tamanho e a proporção certos, trocar ou voltar à padrão.
const mdc = (a, b) => (b ? mdc(b, a % b) : a);
function proporcaoDe(l, a) {
  if (!l || !a) return '';
  const d = mdc(l, a), x = l / d, y = a / d;
  return x <= 20 && y <= 20 ? `${x}:${y}` : (l / a).toFixed(2).replace('.', ',') + ':1';
}
function avisoProporcao(lugar, l, a) {
  if (!l || !a) return '';
  const certa = lugar.largura / lugar.altura, tem = l / a;
  if (Math.abs(tem - certa) / certa < 0.06) return '<p class="site-ok">Proporção certa para este lugar.</p>';
  return `<p class="site-alerta">Esta foto é ${proporcaoDe(l, a)}, e o lugar pede ${esc(lugar.proporcao)}: as bordas ${tem > certa ? 'dos lados' : 'de cima e de baixo'} ficam cortadas.</p>`;
}
function renderSite() {
  const { lugares, site } = E.dados;
  $('#abaSite').innerHTML = `
    <p class="muted">As fotos da página da loja, fora as dos kits. Toque em <b>Trocar foto</b>, escolha a foto e ajuste no quadro: arraste para posicionar e use o zoom. O que fica dentro do quadro é o que vai para o site.</p>
    <ul class="site-lista">${lugares.map(l => {
      const troca = site[l.id], url = troca?.url || l.padrao;
      return `
      <li class="site-item" data-lugar="${esc(l.id)}">
        <div class="site-foto" data-proporcao="${l.largura} / ${l.altura}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : '<span>Sem foto</span>'}</div>
        <div class="site-info">
          <h3>${esc(l.nome)}</h3>
          <p class="site-onde">${esc(l.onde)}</p>
          <p class="site-medida"><b>${l.largura} × ${l.altura} px</b> · ${esc(l.proporcao)}</p>
          <p class="site-dica">${esc(l.dica)}</p>
          ${troca ? `<p class="site-agora">Foto trocada ${quando(troca.em)}${troca.por ? ` por ${esc(troca.por)}` : ''} · ${troca.largura} × ${troca.altura} px</p>${avisoProporcao(l, troca.largura, troca.altura)}`
            : `<p class="site-agora">${url ? 'Foto padrão do site' : 'Ainda sem foto: o site mostra um espaço reservado'}</p>`}
          <div class="botoes-linha">
            <button type="button" class="btn btn-p btn-cheio" data-acao="trocar">Trocar foto</button>
            ${troca ? '<button type="button" class="btn btn-p" data-acao="padrao">Voltar à padrão</button>' : ''}
          </div>
        </div>
      </li>`;
    }).join('')}</ul>`;  // a moldura tem a proporção do lugar (pela CSSOM: o painel não aceita estilo escrito no HTML)
  $$('#abaSite [data-proporcao]').forEach(el => { el.style.aspectRatio = el.dataset.proporcao; });
}
// ---------------- Ajuste da foto (zoom e recorte) ----------------
// O quadro tem a proporção de onde a foto vai. Arrasta para posicionar, pinça ou barra para o zoom; o que fica no quadro é o que sobe.
// Com zoom menor que o quadro, a sobra é preenchida com a própria foto desfocada (kit e site) ou fica transparente (produto).
// Medidas guardadas em "larguras do quadro": o quadro vai de 0 a 1 na largura e de 0 a R na altura (R = altura / largura).
const dlgFotoSite = $('#dlgFotoSite');
const quadroEl = $('#previaSiteMoldura'), fotoEl = $('#previaSiteImg'), fundoEl = $('#ajusteFundo'), zoomEl = $('#zoomFoto');
const AJ = { quadro: null, img: null, url: '', w: 0, h: 0, R: 1, u: 1, x: 0, y: 0, umin: 1, ucobre: 1, umax: 4, toques: new Map(), pinca: null };
function pedirFoto(quadro) { AJ.quadro = quadro; const c = $('#arquivoFoto'); c.value = ''; c.click(); }
$('#arquivoFoto').addEventListener('change', async e => {
  const arquivo = e.target.files?.[0];
  if (!arquivo || !AJ.quadro) return;
  try {
    const img = await abrirImagem(arquivo);
    if (AJ.url) URL.revokeObjectURL(AJ.url);
    AJ.url = URL.createObjectURL(arquivo);
    abrirAjuste(img);
  } catch (err) { falhou(err.message ? err : new Error('Não foi possível abrir essa foto.')); }
});
function abrirAjuste(img) {
  const q = AJ.quadro;
  AJ.img = img; AJ.w = img.width || img.naturalWidth; AJ.h = img.height || img.naturalHeight;
  AJ.R = q.altura / q.largura;
  AJ.umin = Math.min(1 / AJ.w, AJ.R / AJ.h);
  AJ.ucobre = Math.max(1 / AJ.w, AJ.R / AJ.h);
  AJ.umax = AJ.ucobre * 4;
  $('#fotoSiteTitulo').textContent = q.titulo;
  quadroEl.style.aspectRatio = `${q.largura} / ${q.altura}`;
  quadroEl.style.width = `min(100%, calc(52dvh * ${q.largura / q.altura}))`;
  quadroEl.classList.toggle('sem-fundo', q.fundo !== 'desfocado');
  fotoEl.src = AJ.url; fundoEl.src = q.fundo === 'desfocado' ? AJ.url : '';
  fundoEl.hidden = q.fundo !== 'desfocado';
  $('#previaSiteNota').textContent = `Arraste a foto para posicionar. Use dois dedos ou a barra para o zoom. O que está dentro do quadro é o que vai para o site (${q.largura} × ${q.altura} px).`
    + (q.fundo === 'desfocado' ? ' Se diminuir além do quadro, a sobra fica com a própria foto desfocada.' : ' Se diminuir além do quadro, a sobra fica transparente.');
  if (!dlgFotoSite.open) abrirFolha(dlgFotoSite);
  // Foto bem fora da proporção do lugar (ex.: foto em pé na capa larga do computador): preencher cortaria quase tudo,
  // então abre com a foto inteira, no lado que o lugar pede (posicao), e a sobra com a própria foto desfocada.
  // Na capa do computador (posicao direita), a foto em pé ocupa perto de metade da largura, à direita, para não ficar estreita.
  const foraDaProporcao = q.fundo === 'desfocado' && AJ.ucobre / AJ.umin > 1.5;
  enquadrar(!foraDaProporcao ? AJ.ucobre : q.posicao === 'direita' ? Math.min(AJ.ucobre, Math.max(AJ.umin, 0.46 / AJ.w)) : AJ.umin);
}
function enquadrar(u) {
  AJ.u = u;
  const sobraX = 1 - AJ.w * u, sobraY = AJ.R - AJ.h * u, pos = AJ.quadro?.posicao;
  AJ.x = sobraX > 0 && pos === 'direita' ? sobraX : sobraX / 2;
  AJ.y = sobraY > 0 && pos === 'cima' ? 0 : sobraY / 2;
  desenharAjuste();
}
function limitar() {
  AJ.u = Math.min(AJ.umax, Math.max(AJ.umin, AJ.u));
  const dw = AJ.w * AJ.u, dh = AJ.h * AJ.u;
  AJ.x = dw <= 1 ? Math.min(1 - dw, Math.max(0, AJ.x)) : Math.min(0, Math.max(1 - dw, AJ.x));
  AJ.y = dh <= AJ.R ? Math.min(AJ.R - dh, Math.max(0, AJ.y)) : Math.min(0, Math.max(AJ.R - dh, AJ.y));
}
function desenharAjuste() {
  limitar();
  const fw = quadroEl.clientWidth || 1;
  fotoEl.style.width = `${AJ.w * AJ.u * fw}px`;
  fotoEl.style.transform = `translate(${AJ.x * fw}px, ${AJ.y * fw}px)`;
  zoomEl.value = String(Math.round(1000 * Math.log(AJ.u / AJ.umin) / Math.log(AJ.umax / AJ.umin)));
}
function zoomNoPonto(px, py, fator) {
  const u0 = AJ.u, u1 = Math.min(AJ.umax, Math.max(AJ.umin, u0 * fator));
  AJ.x = px - (px - AJ.x) * (u1 / u0); AJ.y = py - (py - AJ.y) * (u1 / u0); AJ.u = u1;
  desenharAjuste();
}
const pontoNoQuadro = e => { const r = quadroEl.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width]; };
quadroEl.addEventListener('pointerdown', e => {
  quadroEl.setPointerCapture(e.pointerId);
  AJ.toques.set(e.pointerId, pontoNoQuadro(e)); AJ.pinca = null;
});
quadroEl.addEventListener('pointermove', e => {
  if (!AJ.toques.has(e.pointerId)) return;
  const antes = [...AJ.toques.values()];
  AJ.toques.set(e.pointerId, pontoNoQuadro(e));
  const agora = [...AJ.toques.values()];
  if (agora.length === 1) {
    AJ.x += agora[0][0] - antes[0][0]; AJ.y += agora[0][1] - antes[0][1]; desenharAjuste();
  } else if (agora.length >= 2) {
    const dist = p => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
    const meio = p => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
    const m0 = meio(antes), m1 = meio(agora);
    AJ.x += m1[0] - m0[0]; AJ.y += m1[1] - m0[1];
    zoomNoPonto(m1[0], m1[1], dist(agora) / (dist(antes) || 1));
  }
});
for (const fim of ['pointerup', 'pointercancel']) quadroEl.addEventListener(fim, e => AJ.toques.delete(e.pointerId));
quadroEl.addEventListener('wheel', e => { e.preventDefault(); const [px, py] = pontoNoQuadro(e); zoomNoPonto(px, py, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
zoomEl.addEventListener('input', () => {
  const u = AJ.umin * Math.pow(AJ.umax / AJ.umin, Number(zoomEl.value) / 1000);
  zoomNoPonto(0.5, AJ.R / 2, u / AJ.u);
});
$('#fotoInteira').addEventListener('click', () => enquadrar(AJ.umin));
$('#fotoPreencher').addEventListener('click', () => enquadrar(AJ.ucobre));
new ResizeObserver(() => { if (dlgFotoSite.open && AJ.img) desenharAjuste(); }).observe(quadroEl);
// O recorte em tamanho final: o que está no quadro, na medida do lugar.
function recortar() {
  const { quadro: q, img, w, h } = AJ, W = q.largura, H = q.altura;
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const dw = w * AJ.u * W, dh = h * AJ.u * W, x = AJ.x * W, y = AJ.y * W;
  const sobra = { esq: x > 1, dir: x + dw < W - 1, cima: y > 1, baixo: y + dh < H - 1 };
  if (!Object.values(sobra).some(Boolean) || q.fundo !== 'desfocado') { g.drawImage(img, x, y, dw, dh); return canvas; }
  // fundo: a foto cobrindo o espaço, reduzida a poucos pixels e ampliada de novo (desfoque que funciona em qualquer celular)
  const mini = document.createElement('canvas'), mw = 28, mh = Math.max(1, Math.round(28 * H / W));
  mini.width = mw; mini.height = mh;
  const cobre = Math.max(mw / w, mh / h);
  mini.getContext('2d').drawImage(img, (mw - w * cobre) / 2, (mh - h * cobre) / 2, w * cobre, h * cobre);
  g.drawImage(mini, 0, 0, W, H);
  g.fillStyle = `rgba(20, 16, 13, ${q.escurecer ?? 0.12})`; g.fillRect(0, 0, W, H);
  // a foto com borda suave nos lados em que sobra espaço
  const foto = document.createElement('canvas'); foto.width = Math.max(1, Math.round(dw)); foto.height = Math.max(1, Math.round(dh));
  const fg = foto.getContext('2d'); fg.imageSmoothingQuality = 'high';
  fg.drawImage(img, 0, 0, foto.width, foto.height);
  fg.globalCompositeOperation = 'destination-in';
  const faixa = (x0, y0, x1, y1) => { const gr = fg.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); fg.fillStyle = gr; fg.fillRect(0, 0, foto.width, foto.height); };
  const fx = foto.width * 0.1, fy = foto.height * 0.1;
  if (sobra.esq) faixa(0, 0, fx, 0);
  if (sobra.dir) faixa(foto.width, 0, foto.width - fx, 0);
  if (sobra.cima) faixa(0, 0, 0, fy);
  if (sobra.baixo) faixa(0, foto.height, 0, foto.height - fy);
  g.drawImage(foto, x, y, dw, dh);
  return canvas;
}
$('#outraFotoSite').addEventListener('click', () => { if (AJ.quadro) pedirFoto(AJ.quadro); });
$('#enviarFotoSite').addEventListener('click', async e => {
  if (!AJ.img || !AJ.quadro) return;
  const botao = e.currentTarget;
  botao.disabled = true; botao.textContent = 'Enviando…';
  try {
    const canvas = recortar(), blob = await codificar(canvas);
    await AJ.quadro.enviar(blob, canvas.width, canvas.height);
    dlgFotoSite.close();
  } catch (err) { falhou(err instanceof SemAcesso || err.message ? err : new Error('Não foi possível enviar essa foto.')); }
  botao.disabled = false; botao.textContent = 'Usar esta';
});
function pedirFotoSite(lugar) {
  pedirFoto({ titulo: lugar.nome, largura: lugar.largura, altura: lugar.altura, fundo: 'desfocado', escurecer: lugar.escurecer, posicao: lugar.posicao, enviar: async (blob, largura, altura) => {
    const f = await api('POST', 'fotos', blob, { 'Content-Type': blob.type, 'X-Largura': String(largura), 'X-Altura': String(altura) });
    await api('PUT', `site/${lugar.id}`, { foto: f.id });
    await carregar();
    aviso(`Foto trocada: ${lugar.nome}. A loja mostra em até 1 minuto.`);
  } });
}
$('#abaSite').addEventListener('click', async e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  const item = alvo.closest('[data-lugar]'), lugar = E.dados.lugares.find(l => l.id === item.dataset.lugar);
  if (alvo.dataset.acao === 'trocar') pedirFotoSite(lugar); else if (alvo.dataset.acao === 'padrao') {
    if (!confirmarNoBotao(alvo, 'Toque de novo')) return;
    try { await api('DELETE', `site/${lugar.id}`); await carregar(); aviso(`${lugar.nome}: voltou a foto padrão.`); } catch (err) { falhou(err); }
  }
});

// ---------------- Pedidos ----------------
const dataHora = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const diaCurto = iso => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }); };
const JANELAS = { manha: 'manhã (9h às 12h)', tarde: 'tarde (13h às 17h)' };
function linkWhats(contato) {
  let d = String(contato).replace(/\D/g, '');
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}`;
}
function textoEntrega(e) {
  if (e?.tipo === 'local') return `Agendada em Erechim${e.dia ? `, ${diaCurto(e.dia)}` : ''}${JANELAS[e.janela] ? `, ${JANELAS[e.janela]}` : ''}`;
  if (e?.tipo === 'retirar') return 'Retira na Blooming (avisar pelo WhatsApp quando estiver pronto)';
  if (e?.tipo === 'combinar') return 'Combinar a entrega pelo WhatsApp';
  return `Transportadora${e?.chegarAte ? `, precisa chegar até ${diaCurto(e.chegarAte)}` : ''}`;
}
function renderPedidos() {
  const todos = E.dados.pedidos;
  const mes = new Date().toISOString().slice(0, 7);
  const doMes = todos.filter(p => conta(p) && p.criado_em.slice(0, 7) === mes);
  const valor = doMes.reduce((s, p) => s + p.valor_kit * p.qtd_kits, 0);
  const esperando = todos.filter(p => conta(p) && p.situacao === 'novo').length;
  // Quem abriu o Pix ou o cartão no site e não pagou fica à parte, para não misturar com os pedidos de verdade
  const semPagar = p => !!p.pag_metodo && p.pag_situacao !== 'pago' && p.pag_situacao !== 'estornado';
  const pedidos = todos.filter(p => !semPagar(p)), tentativas = todos.filter(semPagar);
  const item = p => {
    const d = p.detalhe;
    return `<li class="pedido ${p.situacao === 'atendido' ? 'atendido' : p.situacao === 'novo' && conta(p) ? 'novo' : ''}" data-id="${esc(p.id)}">
      <div class="pedido-topo"><b>${esc(p.nome)}</b><time datetime="${esc(p.criado_em)}">${dataHora(p.criado_em)}</time></div>
      <p class="pedido-kit">${p.qtd_kits}× ${esc(p.kit_nome)}${p.mudou ? ' <span class="selo selo-falta">com mudanças</span>' : ''}${p.teste ? ' <span class="selo">teste</span>' : ''}${p.situacao === 'novo' && conta(p) ? ' <span class="selo selo-novo">novo</span>' : ''}${seloPagamento(p)}
        <span class="preco">${dinheiro(p.valor_kit * p.qtd_kits)}</span></p>
      <ul>
        ${d.itens.map(i => `<li>${i.qtd}× ${esc(i.nome)}${i.moagem ? ` · ${esc(i.moagem)}` : ''}${i.extra ? ' · acrescentado pelo cliente' : i.aMais ? ` · ${i.aMais} a mais, pelo cliente` : ''}</li>`).join('')}
        ${(d.retirados || []).map(i => `<li class="fora">Sem ${i.qtd}× ${esc(i.nome)}</li>`).join('')}
      </ul>
      <p class="linha"><span>Cartão: </span>${d.cartao ? `${esc([d.cartao.para && `para ${d.cartao.para}`, d.cartao.de && `de ${d.cartao.de}`].filter(Boolean).join(', ') || 'sem nomes')}\n“${esc(d.cartao.msg)}”` : 'sem cartão'}</p>
      ${d.cartao ? botaoCartao(d.cartao) : ''}
      <p class="linha"><span>Entrega: </span>${esc(textoEntrega(d.entrega))}</p>
      ${d.obs ? `<p class="linha"><span>Obs.: </span>${esc(d.obs)}</p>` : ''}
      ${d.janela?.vista ? `<p class="linha"><span>Janela: </span>${d.janela.incluiu?.length ? `incluiu ${esc(d.janela.incluiu.join(', '))}` : 'viu e não incluiu'}</p>` : ''}
      ${p.pag_metodo ? dadosDoPagamento(p) : `<p class="linha"><span>Valor por kit: </span>${dinheiro(p.valor_kit)}, sem o frete</p>`}
      <div class="pedido-botoes">
        <a class="btn btn-p btn-cheio" href="${esc(linkWhats(p.contato))}" target="_blank" rel="noopener">WhatsApp ${esc(p.contato)}</a>
        <button type="button" class="btn btn-p" data-acao="atender">${p.situacao === 'atendido' ? 'Voltar para novo' : 'Marcar atendido'}</button>
        <button type="button" class="btn-texto perigo" data-acao="excluir-pedido">Excluir</button>
      </div>
    </li>`; };
  const aberto = $('#abaPedidos .tentativas')?.open ? ' open' : '';
  const abertos = pedidos.filter(p => p.situacao !== 'atendido'), feitos = pedidos.filter(p => p.situacao === 'atendido');
  const lista = (pedidos.length ? (abertos.length ? `<h2 class="grupo">Para atender</h2><ul class="pedidos">${abertos.map(item).join('')}</ul>` : '')
      + (feitos.length ? `<h2 class="grupo">Já atendidos</h2><ul class="pedidos">${feitos.map(item).join('')}</ul>` : '')
    : '<div class="vazio"><b>Nenhum pedido ainda</b>Os pedidos fechados na loja aparecem aqui, além da mensagem que chega no WhatsApp.</div>')
    + (tentativas.length ? `<details class="tentativas"${aberto}><summary>Não concluíram o pagamento no site (${tentativas.length})</summary>
      <p class="muted">Abriram o Pix ou o cartão e não pagaram. Dá para chamar no WhatsApp e ajudar a fechar.</p>
      <ul class="pedidos">${tentativas.map(item).join('')}</ul></details>` : '');
  const nomeMes = new Date().toLocaleDateString('pt-BR', { month: 'long' });
  $('#abaPedidos').innerHTML = `
    <div class="hero">
      <div class="hero-rot">Pedidos esperando atendimento</div>
      <div class="hero-v ${esperando ? 'pede' : 'certo'}">${esperando ? esperando : '✓ Nenhum'}</div>
      <div class="hero-sub">${esperando ? 'Chame no WhatsApp e marque como atendido' : 'Todos os pedidos pagos já foram atendidos'}</div>
    </div>
    <div class="apoio dois">
      <div><span>Pedidos em ${nomeMes}</span><b>${doMes.length}</b></div>
      <div><span>Em kits em ${nomeMes}, sem frete</span><b>${dinheiro(valor)}</b></div>
    </div>${lista}`;
}
// Pago no site (Mercado Pago): situação, forma, valores e os dados para a nota (a equipe emite na Betalabs)
const NOMES_PAG = { pago: ['pago', 'selo-pago'], aguardando: ['esperando o pagamento', ''], analise: ['em análise no Mercado Pago, não entregar ainda', 'selo-falta'], falhou: ['não pago', 'selo-falta'], cancelado: ['não pago', 'selo-falta'], estornado: ['estornado, não entregar', 'selo-novo'] };
function seloPagamento(p) {
  if (!p.pag_metodo) return '';
  const [nome, classe] = NOMES_PAG[p.pag_situacao] || NOMES_PAG.aguardando;
  return ` <span class="selo ${classe}">${p.pag_metodo === 'pix' ? 'Pix' : 'cartão'}: ${nome}</span>`;
}
const formatarDoc = d => (String(d || '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d || '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'));
const textoBetalabs = b => (b === 'cadastrado' ? 'cliente cadastrado, pronto para a nota'
  : b === 'existente' ? 'cliente já tinha cadastro: confira o endereço antes da nota'
    : b.startsWith('conferir') ? `<b>cadastrar à mão</b> (${esc(b.slice(10))})`
      : b === 'enviando' ? 'cadastrando…' : 'ainda não cadastrado');
function dadosDoPagamento(p) {
  const c = p.detalhe.cliente || {}, e = c.endereco;
  const total = p.valor_kit * p.qtd_kits + (p.frete || 0);
  return `<p class="linha"><span>Pagamento: </span>${p.pag_metodo === 'pix' ? 'Pix' : 'Cartão de crédito, à vista'} · ${dinheiro(total)}${p.frete ? ` (com ${dinheiro(p.frete)} de frete)` : ', sem frete'}${p.pago_em ? ` · pago em ${dataHora(p.pago_em)}` : ''}</p>
      <p class="linha"><span>Para a nota: </span>${esc(c.empresa?.razao || p.nome)} · ${c.documento?.length === 14 ? 'CNPJ' : 'CPF'} ${esc(formatarDoc(c.documento))}${c.empresa ? ` · IE ${esc(c.empresa.ie || 'não tem')}` : ''} · ${esc(c.email || '')}</p>
      ${p.pag_situacao === 'pago' ? `<p class="linha"><span>Betalabs: </span>${textoBetalabs(p.betalabs_situacao || '')}</p>` : ''}
      ${e ? `<p class="linha"><span>Endereço: </span>${esc(`${e.rua}, ${e.numero}${e.complemento ? `, ${e.complemento}` : ''} · ${e.bairro} · ${e.cidade}/${e.uf} · CEP ${e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`)}</p>` : ''}`;
}
$('#abaPedidos').addEventListener('click', async e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  const p = E.dados.pedidos.find(x => x.id === alvo.closest('[data-id]').dataset.id);
  if (!p) return;
  try {
    if (alvo.dataset.acao === 'atender') {
      const situacao = p.situacao === 'atendido' ? 'novo' : 'atendido';
      await api('PATCH', `pedidos/${p.id}`, { situacao });
      p.situacao = situacao;
      renderTudo();
    } else if (alvo.dataset.acao === 'baixar-cartao') {
      const modelo = alvo.closest('.cartao-baixar').querySelector('select')?.value || modeloPadrao(p.detalhe.cartao);
      alvo.disabled = true; const txt = alvo.textContent; alvo.textContent = 'Gerando…';
      try { await baixarCartao(p, modelo); } finally { alvo.disabled = false; alvo.textContent = txt; }
    } else if (alvo.dataset.acao === 'excluir-pedido') {
      if (!confirmarNoBotao(alvo, 'Toque de novo para excluir')) return;
      await api('DELETE', `pedidos/${p.id}`);
      E.dados.pedidos = E.dados.pedidos.filter(x => x !== p);
      renderTudo();
      aviso('Pedido excluído.');
    }
  } catch (err) { falhou(err); }
});

// ---------------- Cartão pronto (Adriano, 15/12) ----------------
// Só para a equipe (o cliente só preenche Para, De e a mensagem na loja). Ligado, cada pedido com cartão ganha
// "Baixar cartão", que monta aqui mesmo um PDF A6 (105 × 148 mm) para a impressora colorida, no modelo escolhido no
// pedido (começa no primeiro modelo ativo). Nada é salvo: o cartão é refeito a cada vez, com a mensagem do pedido.
// Modelos: regras.js > CARTOES (chegam pelo servidor). Arte de impressão em cartoes/<id>.jpg.
const cfgCartao = () => E.dados.cartao || { ligado: false, modelos: [], ativos: [] };
function modeloPadrao(c) {
  const { modelos, ativos } = cfgCartao();
  return (modelos.find(m => m.id === c?.modelo) || modelos.find(m => ativos.includes(m.id)) || modelos[0])?.id || '';
}
function botaoCartao(c) {
  const { ligado, modelos } = cfgCartao();
  if (!ligado || !modelos.length) return '';
  const atual = modeloPadrao(c);
  return `<div class="cartao-baixar">
        <label class="campo"><span>Modelo</span><select>${modelos.map(m => `<option value="${esc(m.id)}" ${m.id === atual ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}</select></label>
        <button type="button" class="btn btn-p" data-acao="baixar-cartao">Baixar cartão (PDF A6)</button>
      </div>`;
}
function blocoCartao() {
  const { ligado, modelos, ativos } = cfgCartao();
  return `<section class="bloco">
      <h3>Cartão pronto para imprimir</h3>
      <p class="muted">Ligado, cada pedido com cartão ganha o botão <b>Baixar cartão</b> (PDF A6, 10,5 × 14,8 cm, para a impressora colorida), com a mensagem que o cliente escreveu. O cliente não escolhe nem vê o cartão. Vale também para os pedidos que já chegaram.</p>
      <form id="formCartao" novalidate>
        <label class="marcar marcar-solta"><input type="checkbox" name="ligado" ${ligado ? 'checked' : ''}><span class="marcar-texto"><b>Cartão pronto ligado</b><small>Desligado, os pedidos não mostram o botão e a equipe escreve o cartão à mão.</small></span></label>
        <p class="muted oferta-conta">Modelos para escolher no pedido (o primeiro marcado já vem escolhido):</p>
        <ul class="linhas oferta-lista">${modelos.map(m => `
          <li><label class="oferta-item">
            <input type="checkbox" name="modelo" value="${esc(m.id)}" ${ativos.includes(m.id) ? 'checked' : ''}>
            <img class="mini mini-cartao" src="cartoes/${esc(m.id)}.jpg" alt="" loading="lazy">
            <span class="linha-nome">${esc(m.nome)}<small>“${esc(m.titulo)}”</small></span>
          </label></li>`).join('')}</ul>
        <button type="submit" class="btn btn-p">Salvar cartão</button>
      </form>
    </section>`;
}
// Desenho do cartão: em px de 397 × 559 (A6 a 96 px/pol.), multiplicado para 300 dpi (1240 × 1748)
const CT = { w: 397, h: 559, borda: '#8A6A4F', tinta: '#2B2623', cinza: '#5E5852', marrom: '#6B4F3A' };
const CT_FONTES = [['Cartao SC', 'fontes/cormorant-sc-latin-500-normal.woff2', 'normal', '500'],
  ['Cartao Serif', 'fontes/cormorant-garamond-latin-500-normal.woff2', 'normal', '500'],
  ['Cartao Serif', 'fontes/cormorant-garamond-latin-500-italic.woff2', 'italic', '500'],
  ['Cartao Sans', 'fontes/archivo-variavel-latin-wdth-normal.woff2', 'normal', '100 900']];
let fontesCartao = null;
function carregarFontesCartao() {
  fontesCartao ||= Promise.all(CT_FONTES.map(([nome, url, style, weight]) =>
    new FontFace(nome, `url(${url})`, { style, weight }).load().then(f => document.fonts.add(f))));
  return fontesCartao;
}
const imagemCartao = src => new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error('Não foi possível abrir a arte do cartão.')); i.src = src; });
// Texto com espaço entre letras, desenhado letra a letra (o letterSpacing do canvas não existe em todo navegador)
function textoEspacado(g, t, x, y, esp, alinhar) {
  const larg = [...t].reduce((s, ch) => s + g.measureText(ch).width, 0) + esp * Math.max(0, [...t].length - 1);
  let cx = alinhar === 'centro' ? x - larg / 2 : alinhar === 'direita' ? x - larg : x;
  for (const ch of t) { g.fillText(ch, cx, y); cx += g.measureText(ch).width + esp; }
}
function quebrarLinhas(g, texto, largura) {
  const linhas = [];
  for (const par of String(texto).split(/\r?\n/)) {
    let atual = '';
    for (const palavra of par.split(/\s+/).filter(Boolean)) {
      const tenta = atual ? `${atual} ${palavra}` : palavra;
      if (g.measureText(tenta).width <= largura || !atual) atual = tenta; else { linhas.push(atual); atual = palavra; }
    }
    linhas.push(atual);
  }
  return linhas;
}
async function desenharCartao(c, modelo, ano) {
  const m = cfgCartao().modelos.find(x => x.id === modelo);
  if (!m) throw new Error('Escolha o modelo do cartão.');
  const [arte] = await Promise.all([imagemCartao(`cartoes/${m.id}.jpg`), carregarFontesCartao()]);
  const K = 1240 / CT.w, cv = document.createElement('canvas');
  cv.width = 1240; cv.height = 1748;
  const g = cv.getContext('2d');
  g.scale(K, 1748 / CT.h);
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, CT.w, CT.h);
  g.strokeStyle = CT.borda; g.lineWidth = 1;
  g.strokeRect(18.5, 18.5, CT.w - 37, CT.h - 37);
  g.strokeRect(22.5, 22.5, CT.w - 45, CT.h - 45);
  const dentro = { x: 23, y: 23, w: CT.w - 46, h: CT.h - 46 }, margem = 24;
  let y = dentro.y + m.arte.topo;
  g.drawImage(arte, (CT.w - m.arte.w) / 2, y, m.arte.w, m.arte.h);
  y += m.arte.h + 8;
  g.textBaseline = 'alphabetic'; g.fillStyle = CT.tinta;
  g.font = "500 26px 'Cartao SC'"; textoEspacado(g, m.titulo, CT.w / 2, y + 25, 4, 'centro'); y += 33;
  g.fillStyle = CT.marrom; g.font = "500 10px 'Cartao Sans'"; textoEspacado(g, `· ${ano} ·`, CT.w / 2, y + 11, 2.4, 'centro'); y += 16;
  const x0 = dentro.x + margem, largura = dentro.w - 2 * margem, rodape = dentro.y + dentro.h - 16 - 12;
  if (c.para) { y += 14; g.fillStyle = CT.cinza; g.font = "500 12px 'Cartao Sans'"; textoEspacado(g, `Para ${c.para}`.toUpperCase(), x0, y + 12, 2, 'esquerda'); y += 16; }
  // A mensagem diminui até caber entre o "Para" e o rodapé (300 caracteres cabem no tamanho normal; quebras de linha contam)
  const sobra = rodape - (y + 8) - (c.de ? 34 : 0) - 12;
  let tam = 17, linhas;
  for (; tam >= 11; tam -= 0.5) { g.font = `500 ${tam}px 'Cartao Serif'`; linhas = quebrarLinhas(g, c.msg, largura); if (linhas.length * tam * 1.4 <= sobra) break; }
  y += 8; g.fillStyle = CT.tinta;
  for (const l of linhas) { g.fillText(l, x0, y + tam * 1.05); y += tam * 1.4; }
  if (c.de) { y += 10; g.font = `italic 500 ${Math.max(tam, 15)}px 'Cartao Serif'`; g.textAlign = 'right'; g.fillText(c.de, x0 + largura, y + 17); g.textAlign = 'left'; }
  g.fillStyle = CT.marrom; g.font = "500 10px 'Cartao Sans'"; textoEspacado(g, 'BLOOMINGCLUB.COM.BR', CT.w / 2, rodape + 10, 1.6, 'centro');
  return cv;
}
// PDF de uma página A6 com a imagem do cartão (JPEG a 300 dpi), montado aqui, sem biblioteca
function pdfDaImagem(jpeg, wPx, hPx) {
  const W = 297.64, H = 419.53, enc = new TextEncoder(), partes = [], offs = [];
  let n = 0;
  const push = b => { const u = typeof b === 'string' ? enc.encode(b) : b; partes.push(u); n += u.length; };
  const obj = (i, corpo, extra) => { offs[i] = n; push(`${i} 0 obj\n${corpo}`); if (extra) { push(extra); push('\nendstream'); } push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const conteudo = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg);
  obj(5, `<< /Length ${conteudo.length} >>\nstream\n`, enc.encode(conteudo));
  const xref = n;
  push(`xref\n0 6\n0000000000 65535 f \n${offs.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}
const nomeArquivo = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _.-]/g, '').replace(/\s+/g, ' ').trim();
async function baixarCartao(p, modelo) {
  const ano = Number(p.criado_em.slice(0, 4)) || new Date().getFullYear();
  const cv = await desenharCartao(p.detalhe.cartao, modelo, ano);
  const jpeg = new Uint8Array(await (await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer());
  const url = URL.createObjectURL(pdfDaImagem(jpeg, cv.width, cv.height));
  const a = document.createElement('a');
  a.href = url; a.download = `Cartao ${nomeArquivo(p.detalhe.cartao.para || p.nome)} ${p.criado_em.slice(0, 10)}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  aviso('Cartão baixado. Na impressão, escolha o papel A6 e o tamanho real (100%).');
}

// ---------------- Ajustes ----------------
function quando(iso) {
  if (!iso) return 'ainda não usou';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
// Janela "Quer incluir?" na loja, antes de fechar o pedido (Adriano, 14/12). Até 3 produtos, pelo preço avulso.
const MAX_OFERTA = 3;
function blocoOferta() {
  const of = E.dados.oferta || { ligada: false, produtos: [] };
  const escolhidos = new Set(of.produtos);
  const comPreco = E.dados.produtos.filter(p => p.preco > 0).sort(porNome);
  return `<section class="bloco">
      <h3>Janela antes de fechar</h3>
      <p class="muted">Quando o cliente toca em <b>Pedir pelo WhatsApp</b>, abre uma janela com até ${MAX_OFERTA} produtos para incluir no kit, pelo preço avulso. Aparece uma vez por pedido.</p>
      <form id="formOferta" novalidate>
        <label class="marcar marcar-solta"><input type="checkbox" name="ligada" ${of.ligada ? 'checked' : ''}><span class="marcar-texto"><b>Janela ligada na loja</b><small>Desligada, a loja fecha direto, como sempre.</small></span></label>
        <label class="campo"><span>Título <small>(vazio = o padrão)</small></span><input name="titulo" maxlength="60" autocomplete="off" value="${esc(of.titulo || '')}" placeholder="Deixe o presente ainda mais especial"></label>
        <label class="campo"><span>Frase de apoio <small>(vazio = a padrão)</small></span><input name="sub" maxlength="140" autocomplete="off" value="${esc(of.sub || '')}" placeholder="Um último toque antes de fechar. Vai montado junto, no mesmo kit."></label>
        ${comPreco.length ? `<p class="muted oferta-conta">Produtos na janela (<span data-n-oferta>${escolhidos.size}</span> de ${MAX_OFERTA}):</p>
        <ul class="linhas oferta-lista">${comPreco.map(p => `
          <li><label class="oferta-item">
            <input type="checkbox" name="produto" value="${esc(p.id)}" ${escolhidos.has(p.id) ? 'checked' : ''}>
            ${p.fotoUrl ? `<img class="mini" src="${esc(p.fotoUrl)}" alt="" loading="lazy">` : `<span class="mini">${esc(p.nome.charAt(0))}</span>`}
            <span class="linha-nome">${esc(p.nome)}<small>+ ${dinheiro(p.preco)} por kit</small></span>
          </label></li>`).join('')}</ul>` : '<p class="muted">Nenhum produto com preço avulso ainda (aba Produtos).</p>'}
        <button type="submit" class="btn btn-p">Salvar janela</button>
      </form>
    </section>`;
}
$('#abaAjustes').addEventListener('change', e => {
  if (e.target.name !== 'produto') return;
  const marcados = $$('#formOferta input[name="produto"]:checked');
  if (marcados.length > MAX_OFERTA) { e.target.checked = false; aviso(`A janela mostra até ${MAX_OFERTA} produtos.`); }
  const n = $('[data-n-oferta]');
  if (n) n.textContent = String(Math.min(MAX_OFERTA, marcados.length));
});
function renderAjustes() {
  const aps = E.dados.aparelhos;
  const pendentes = aps.filter(a => a.situacao === 'pendente'), liberados = aps.filter(a => a.situacao === 'liberado');
  $('#abaAjustes').innerHTML = `
    ${pendentes.length ? `<section class="bloco">
      <h3>Pedidos de acesso</h3>
      <p class="muted">Libere só se o código for igual ao que aparece na tela do aparelho da pessoa.</p>
      <ul class="linhas">${pendentes.map(a => `
        <li class="aparelho" data-id="${esc(a.id)}">
          <span class="linha-nome">${esc(a.nome)}<small>pediu ${quando(a.criadoEm)} · código <b class="codigo-p">${esc(a.codigo)}</b></small></span>
          <span class="botoes-linha"><button type="button" class="btn btn-p btn-cheio" data-acao="liberar">Liberar</button><button type="button" class="btn btn-p" data-acao="tirar-acesso">Recusar</button></span>
        </li>`).join('')}</ul>
    </section>` : ''}
    <section class="bloco">
      <h3>Margem dos kits</h3>
      <p class="muted">Descontados do preço de venda de cada kit para mostrar a margem na montagem. O cliente nunca vê.</p>
      <form id="formTaxas" class="taxas" novalidate>
        <label class="campo"><span>Imposto</span><span class="com-prefixo"><input name="imposto" inputmode="decimal" autocomplete="off" value="${campoPct(E.dados.taxas?.imposto)}" placeholder="0"><i>%</i></span></label>
        <label class="campo"><span>Taxa do cartão</span><span class="com-prefixo"><input name="cartao" inputmode="decimal" autocomplete="off" value="${campoPct(E.dados.taxas?.cartao)}" placeholder="0"><i>%</i></span></label>
        <button type="submit" class="btn btn-p taxas-salvar">Salvar taxas</button>
      </form>
    </section>
    ${blocoCartao()}
    ${blocoOferta()}
    <section class="bloco">
      <h3>Aparelhos com acesso</h3>
      <p class="muted">O painel não usa senha: cada aparelho pede acesso uma vez e alguém já liberado aprova. Aparelho parado por 120 dias pede de novo.</p>
      <ul class="linhas">${liberados.map(a => `
        <li class="aparelho" data-id="${esc(a.id)}">
          <span class="linha-nome">${esc(a.nome)}${a.este ? ' (este aparelho)' : ''}<small>usado ${quando(a.usadoEm)}</small></span>
          ${a.este ? '' : '<span class="botoes-linha"><button type="button" class="btn btn-p" data-acao="tirar-acesso">Tirar acesso</button></span>'}
        </li>`).join('')}</ul>
    </section>
    <section class="bloco">
      <h3>Outro aparelho</h3>
      <p class="muted">Para usar o painel em outro celular ou computador, abra este mesmo endereço nele, peça o acesso e libere aqui pelo código. No celular, use "Adicionar à tela inicial" do navegador para abrir como aplicativo.</p>
      <button type="button" class="btn-texto perigo" data-acao="sair">Sair deste aparelho</button>
    </section>`;
}
$('#abaAjustes').addEventListener('submit', async e => {
  if (e.target.id === 'formOferta') {
    e.preventDefault();
    const f = e.target;
    const ligada = f.ligada.checked;
    const produtos = $$('input[name="produto"]:checked', f).map(i => i.value);
    try {
      await api('PUT', 'oferta', { ligada, produtos, titulo: f.titulo.value.trim(), sub: f.sub.value.trim() });
      await carregar();
      aviso(ligada ? 'Janela ligada. Na loja ela aparece em até 1 minuto.' : 'Janela salva e desligada na loja.');
    } catch (err) { falhou(err); }
    return;
  }
  if (e.target.id === 'formCartao') {
    e.preventDefault();
    const f = e.target;
    const ligado = f.ligado.checked;
    const modelos = $$('input[name="modelo"]:checked', f).map(i => i.value);
    try {
      await api('PUT', 'cartao', { ligado, modelos });
      await carregar();
      aviso(ligado ? 'Cartão pronto ligado: os pedidos com cartão já mostram o botão Baixar cartão.' : 'Cartão pronto desligado.');
    } catch (err) { falhou(err); }
    return;
  }
  if (e.target.id !== 'formTaxas') return;
  e.preventDefault();
  const f = e.target;
  try {
    await api('PUT', 'taxas', { imposto: lerPreco(f.imposto.value), cartao: lerPreco(f.cartao.value) });
    await carregar(); aviso('Taxas salvas. A margem dos kits já usa os valores novos.');
  } catch (err) { falhou(err); }
});
$('#abaAjustes').addEventListener('click', async e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  const id = alvo.closest('[data-id]')?.dataset.id;
  try {
    if (alvo.dataset.acao === 'liberar') { await api('POST', `aparelhos/${id}/liberar`); await carregar(); aviso('Aparelho liberado.'); }
    else if (alvo.dataset.acao === 'tirar-acesso') {
      if (!confirmarNoBotao(alvo, 'Toque de novo')) return;
      await api('DELETE', `aparelhos/${id}`); await carregar(); aviso('Acesso retirado.');
    } else if (alvo.dataset.acao === 'sair') {
      if (!confirmarNoBotao(alvo, 'Toque de novo para sair (este aparelho perde o acesso)')) return;
      await api('POST', 'sair');
      await mostrarEntrada();
    }
  } catch (err) { falhou(err); }
});

// ---------------- Folhas: fechar ----------------
// Fechar com mudança não salva pede um segundo toque (sem janela do navegador)
function fecharFolha(dlg) {
  const mudou = dlg === dlgKit ? E.mudou : dlg === dlgProduto ? E.produto?.mudou : false;
  if (mudou && dlg.dataset.sair !== '1') {
    dlg.dataset.sair = '1';
    setTimeout(() => { delete dlg.dataset.sair; }, 4500);
    aviso('Há mudanças não salvas. Toque em fechar de novo para sair sem salvar.');
    return;
  }
  delete dlg.dataset.sair;
  dlg.close();
}
for (const dlg of [dlgKit, dlgProduto, dlgEscolher, dlgFotoSite]) {
  dlg.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) fecharFolha(dlg); });
  dlg.addEventListener('cancel', e => { e.preventDefault(); fecharFolha(dlg); });
  dlg.addEventListener('close', () => {
    const i = pilha.indexOf(dlg);
    if (i >= 0) pilha.splice(i, 1);
    const el = $('#aviso');
    if (dlg.contains(el)) (pilha.at(-1) || document.body).appendChild(el);
  });
}

mostrarEntrada();

// ---------------- Catálogo em PDF (Adriano, 13/12; desenho novo 14/12 à tarde) ----------------
// Compacto, para ler no celular (WhatsApp, Direct): A4, capa, 2 kits por página do menor para o maior preço e uma
// página final com "Deixe do seu jeito", Cookie Cup, como funciona, empresas e contato. Paleta própria do catálogo
// (creme #F7F5F0, verde-sálvia #4F6452, café #2B2623), Cormorant Garamond nos títulos e DM Sans no resto (fontes/).
// Preços, nomes, textos, itens e fotos: os do painel. Links clicáveis: site (cada kit), WhatsApp e Drip Coffee Label.
// Abre a impressão do aparelho: lá se escolhe "Salvar como PDF". Com preço ou sem preço.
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
// Abre o catálogo numa janela própria, com o título "Kits Blooming" (é o nome que o aparelho dá ao PDF, também com o
// painel aberto dentro do ERP). Só imprime depois de carregar o estilo, as fontes e as fotos e de ajustar os cards
// com o catálogo à vista (com ele escondido não dá para medir). Se o aparelho bloquear a janela, imprime aqui mesmo.
const CAT_TITULO = 'Kits Blooming';
const CAT_FONTES = ['600 20px "Cormorant Garamond"', '700 20px "Cormorant Garamond"', '400 12px "DM Sans"', '500 12px "DM Sans"', '600 12px "DM Sans"', '700 12px "DM Sans"'];
async function prepararCatalogo(doc, el) {
  await Promise.race([
    Promise.all([...el.querySelectorAll('img')].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })))),
    new Promise(r => setTimeout(r, 10000)),
  ]);
  // fotos em JPEG no tamanho em que aparecem: o PDF fica leve para o WhatsApp
  await Promise.all([...el.querySelectorAll('img')].map(img => fotoLeve(img, 1000)));
  await Promise.race([Promise.all(CAT_FONTES.map(f => doc.fonts.load(f, 'Ação'))).then(() => doc.fonts.ready), new Promise(r => setTimeout(r, 8000))]);
  ajustarCards(el);
}
async function imprimirCatalogo(comPreco) {
  if (!kitsDaLoja().length) { aviso('Nenhum kit na loja ainda: ligue um kit, com foto e preço, para gerar o catálogo.'); return; }
  const w = window.open('', '_blank');   // aberta já no toque, antes de esperar as fotos, para o aparelho não bloquear
  aviso('Montando o catálogo…');
  const { html } = montarCatalogo(comPreco, await fotosDoCatalogo(kitsDaLoja()));
  if (w && !w.closed) {
    // a janela é montada pelo DOM (sem document.write), com o estilo do painel
    const d = w.document;
    d.title = CAT_TITULO;
    const css = d.createElement('link'); css.rel = 'stylesheet'; css.href = `${location.origin}/painel/painel.css`;
    const carregou = new Promise(r => { css.onload = css.onerror = r; setTimeout(r, 8000); });
    d.head.append(css);
    d.body.className = 'catalogo-janela imprimindo';
    d.body.innerHTML = `<div id="catalogo">${html.replaceAll('src="logo.svg"', `src="${location.origin}/painel/logo.svg"`)}</div>`;
    await carregou;
    await prepararCatalogo(d, d.getElementById('catalogo'));
    w.focus(); w.print();
    return;
  }
  let el = $('#catalogo');
  if (!el) { el = document.createElement('div'); el.id = 'catalogo'; document.body.append(el); }
  el.innerHTML = html;
  const tituloAntes = document.title;
  document.title = CAT_TITULO;
  document.body.classList.add('imprimindo', 'catalogo-medindo');
  await prepararCatalogo(document, el);
  document.body.classList.remove('catalogo-medindo');
  const fim = () => { document.body.classList.remove('imprimindo'); document.title = tituloAntes; window.removeEventListener('afterprint', fim); };
  window.addEventListener('afterprint', fim);
  window.print();
}
$('#dlgCatalogo').addEventListener('click', e => {
  const b = e.target.closest('[data-catalogo]');
  if (!b) return;
  $('#dlgCatalogo').close();
  imprimirCatalogo(b.dataset.catalogo === 'com');
});

// Folhas sem gravação (catálogo e orçamento): fechar pelo X ou pelo voltar do aparelho
for (const dlg of [$('#dlgCatalogo'), $('#dlgOrcamento'), $('#dlgOrcImagem')]) {
  dlg.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) dlg.close(); });
  dlg.addEventListener('close', () => {
    const i = pilha.indexOf(dlg);
    if (i >= 0) pilha.splice(i, 1);
    const el = $('#aviso');
    if (dlg.contains(el)) (pilha.at(-1) || document.body).appendChild(el);
  });
}

// ---------------- Orçamento (Adriano, 13/12) ----------------
// Igual ao "Orçar kit" do ERP, mas com os produtos, preços avulsos, custos e taxas daqui: a equipe monta um kit para um
// cliente (do zero ou a partir de um kit da loja), vê valor, custo e margem, e manda a imagem pelo WhatsApp.
// Valor por kit = soma do preço avulso dos itens + adicional de serviço, menos o desconto (%). Nada é gravado.
const ORC = { base: '', qtd: {}, foto: '', titulo: '', itensBase: '' };
const ORC_TITULO = 'Kit de presente Blooming Club';
const lerInteiro = txt => Math.max(0, Math.min(9999, parseInt(String(txt ?? '').replace(/\D/g, ''), 10) || 0));
function lerPct(txt) { const v = lerPreco(txt) / 100; return Math.min(100, Math.max(0, v)); }   // "10" ou "7,5" → 10 / 7.5
function abrirOrcamento() {
  const kits = [...E.dados.kits].filter(k => k.itens.length);
  $('#orcBase').innerHTML = `<option value="">Do zero</option>${kits.map(k => `<option value="${esc(k.id)}">${esc(k.nome)}</option>`).join('')}`;
  $('#orcBase').value = ORC.base && kits.some(k => k.id === ORC.base) ? ORC.base : '';
  renderOrcamento();
  abrirFolha($('#dlgOrcamento'));
}
function aplicarBase(id) {
  const k = E.dados.kits.find(x => x.id === id);
  ORC.base = k ? k.id : '';
  ORC.qtd = {};
  if (k) k.itens.forEach(i => { if (produto(i.produto)) ORC.qtd[i.produto] = (ORC.qtd[i.produto] || 0) + i.qtd; });
  ORC.foto = k?.fotoUrl || '';
  ORC.titulo = k?.nome || '';
  ORC.itensBase = JSON.stringify(ORC.qtd);
  $('#orcAdicional').value = k ? campoPreco(k.adicional) : '';
}
function contaOrcamento() {
  const linhas = E.dados.produtos.filter(p => ORC.qtd[p.id]).map(p => ({ p, qtd: ORC.qtd[p.id] }));
  const adicional = lerPreco($('#orcAdicional').value);
  const desconto = lerPct($('#orcDesconto').value);
  const n = Math.max(1, lerInteiro($('#orcQtd').value) || 1);
  const semPreco = linhas.filter(l => !l.p.preco).length;
  const cheio = adicional + linhas.reduce((t, l) => t + l.qtd * (l.p.preco || 0), 0);
  const porKit = Math.round(cheio * (1 - desconto / 100));
  const tx = E.dados.taxas || {}, imposto = tx.imposto || 0, cartao = tx.cartao || 0;
  const custoProdutos = linhas.reduce((t, l) => t + l.qtd * (l.p.custo || 0), 0);
  const semCusto = linhas.filter(l => !l.p.custo).length;
  const vImposto = Math.round(porKit * imposto / 10000), vCartao = Math.round(porKit * cartao / 10000);
  const custo = custoProdutos + vImposto + vCartao, margem = porKit - custo;
  return { linhas, adicional, desconto, n, semPreco, cheio, porKit, total: porKit * n, imposto, cartao, custoProdutos, semCusto, vImposto, vCartao, custo, margem, margemPct: porKit ? margem / porKit : 0 };
}
function renderOrcamento() {
  const cats = E.dados.categorias;
  const lista = [...E.dados.produtos].sort((a, b) => cats.indexOf(a.categoria) - cats.indexOf(b.categoria) || porNome(a, b));
  let cat = null;
  $('#orcItens').innerHTML = lista.map(p => {
    const q = ORC.qtd[p.id] || 0;
    const cab = p.categoria !== cat ? `${cat === null ? '' : '</ul>'}<h3 class="cat-titulo">${esc(p.categoria)}</h3><ul class="linhas">` : '';
    cat = p.categoria;
    return `${cab}<li class="orc-linha${q ? ' on' : ''}" data-orc="${esc(p.id)}">
      ${mini(p.fotoUrl, p.nome)}
      <span class="linha-nome">${esc(p.nome)}${p.preco ? `<small>${dinheiro(p.preco)}</small>` : '<small class="atencao">sem preço avulso</small>'}</span>
      ${contador(q, 0, 99)}
    </li>`;
  }).join('') + (cat === null ? '<p class="muted">Cadastre os produtos na aba Produtos.</p>' : '</ul>');
  renderContaOrcamento();
}
function renderContaOrcamento() {
  const c = contaOrcamento();
  const m = c.semCusto || !c.porKit ? null : c;
  $('#orcConta').innerHTML = !c.linhas.length ? '<p class="muted">Escolha os itens do kit.</p>' : `<div class="conta">
      <div class="resumo orc-cliente">
        <div><b>${dinheiro(c.porKit)}</b><span>Valor por kit</span></div>
        <div><b>${dinheiro(c.total)}</b><span>Total · ${c.n} ${c.n === 1 ? 'kit' : 'kits'}</span></div>
        ${m ? `<div><b class="${m.margem < 0 ? 'margem-ruim' : 'margem-ok'}">${dinheiro(m.margem)}</b><span>Margem por kit · ${pctMargem(m)}</span></div>` : '<div><b class="margem-ruim">—</b><span>Margem</span></div>'}
      </div>
      <small>Valor: produtos ${dinheiro(c.cheio - c.adicional)} + adicional ${dinheiro(c.adicional)}${c.desconto ? ` = ${dinheiro(c.cheio)}, menos ${String(c.desconto).replace('.', ',')}% de desconto` : ''}.</small>
      ${m ? `<small>Custo por kit: produtos ${dinheiro(c.custoProdutos)} + imposto ${pct(c.imposto)} (${dinheiro(c.vImposto)}) + cartão ${pct(c.cartao)} (${dinheiro(c.vCartao)}) = ${dinheiro(c.custo)}. Só a equipe vê.</small>` : ''}
      ${c.semCusto ? `<small class="atencao">Margem aparece quando todos os itens tiverem custo: ${c.semCusto === 1 ? 'falta 1 item' : `faltam ${c.semCusto} itens`}.</small>` : ''}
      ${c.semPreco ? `<small class="atencao">${c.semPreco === 1 ? '1 item está' : `${c.semPreco} itens estão`} sem preço avulso e não entra no valor.</small>` : ''}
    </div>`;
}
$('#orcBase').addEventListener('change', e => { aplicarBase(e.target.value); renderOrcamento(); });
$('#orcItens').addEventListener('click', e => {
  const b = e.target.closest('[data-passo]'), li = e.target.closest('[data-orc]');
  if (!b || !li) return;
  const id = li.dataset.orc, q = Math.max(0, Math.min(99, (ORC.qtd[id] || 0) + Number(b.dataset.passo)));
  if (q) ORC.qtd[id] = q; else delete ORC.qtd[id];
  const p = produto(id), tmp = document.createElement('ul');
  tmp.innerHTML = `<li class="orc-linha${q ? ' on' : ''}" data-orc="${esc(id)}">${mini(p.fotoUrl, p.nome)}<span class="linha-nome">${esc(p.nome)}${p.preco ? `<small>${dinheiro(p.preco)}</small>` : '<small class="atencao">sem preço avulso</small>'}</span>${contador(q, 0, 99)}</li>`;
  li.replaceWith(tmp.firstElementChild);
  renderContaOrcamento();
});
for (const id of ['#orcAdicional', '#orcDesconto', '#orcQtd', '#orcCliente']) $(id).addEventListener('input', renderContaOrcamento);
$('#orcLimpar').addEventListener('click', () => {
  ORC.base = ''; ORC.qtd = {}; ORC.foto = ''; ORC.titulo = ''; ORC.itensBase = '';
  $('#orcBase').value = ''; for (const id of ['#orcAdicional', '#orcDesconto', '#orcCliente']) $(id).value = '';
  $('#orcQtd').value = '1';
  renderOrcamento();
});

// Texto para colar no WhatsApp
function textoOrcamento(c) {
  const cliente = $('#orcCliente').value.trim();
  const partes = [`*${ORC.titulo || ORC_TITULO}*${cliente ? ` para ${cliente}` : ''}`, ...c.linhas.map(l => `• ${l.qtd}x ${l.p.nome}`), ''];
  partes.push(c.desconto ? `Valor por kit: ~${dinheiro(c.cheio)}~ ${dinheiro(c.porKit)} (${String(c.desconto).replace('.', ',')}% de desconto)` : `Valor por kit: ${dinheiro(c.porKit)}`);
  if (c.n > 1) partes.push(`Quantidade: ${c.n} kits`, `*Total: ${dinheiro(c.total)}*`);
  partes.push('', 'Orçamento válido por 10 dias.', `Pedidos: WhatsApp ${CAT_WHATS}`);
  return partes.join('\n');
}
$('#orcTexto').addEventListener('click', async () => {
  const c = contaOrcamento();
  if (!c.linhas.length) { aviso('Escolha os itens do kit.'); return; }
  try { await navigator.clipboard.writeText(textoOrcamento(c)); aviso('Texto copiado. Cole na conversa do cliente.'); }
  catch { aviso('Não foi possível copiar neste aparelho.', { erro: true }); }
});

// Imagem para o cliente (1080 de largura, kit de marca da Blooming), no desenho do "Orçar kit" do ERP:
// cabeçalho com a logo, foto do kit, itens em cartões, valores e rodapé com contato e validade.
const carregarImg = src => new Promise(ok => {
  if (!src) return ok(null);
  const i = new Image();
  i.crossOrigin = 'anonymous';   // recortes vêm da loja (GitHub Pages libera)
  i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
});
function cobrirImg(g, img, x, y, w, h, caber = false) {
  const r = (caber ? Math.min : Math.max)(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * r, dh = img.naturalHeight * r;
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function quebrarTexto(g, texto, larg, max = 3) {
  const out = []; let linha = '';
  for (const p of String(texto).split(/\s+/)) {
    const t = linha ? `${linha} ${p}` : p;
    if (g.measureText(t).width > larg && linha) { out.push(linha); linha = p; } else linha = t;
  }
  if (linha) out.push(linha);
  if (out.length > max) { out.length = max; let u = out[max - 1]; while (u && g.measureText(u + '…').width > larg) u = u.replace(/\s*\S+$/, ''); out[max - 1] = u + '…'; }
  return out;
}
// Ícones do rodapé: WhatsApp e Instagram (Simple Icons, CC0); globo (Lucide, ISC)
const ICO = {
  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
  instagram: 'M12 2.163c3.204 0 3.584.012 4.85.07 1.17.054 1.805.249 2.227.413.56.218.96.478 1.38.898.42.42.68.82.898 1.38.164.422.36 1.057.413 2.227.058 1.266.07 1.646.07 4.85s-.012 3.584-.07 4.85c-.054 1.17-.249 1.805-.413 2.227a3.71 3.71 0 0 1-.898 1.38c-.42.42-.82.68-1.38.898-.422.164-1.057.36-2.227.413-1.266.058-1.646.07-4.85.07s-3.584-.012-4.85-.07c-1.17-.054-1.805-.249-2.227-.413a3.71 3.71 0 0 1-1.38-.898 3.71 3.71 0 0 1-.898-1.38c-.164-.422-.36-1.057-.413-2.227-.058-1.266-.07-1.646-.07-4.85s.012-3.584.07-4.85c.054-1.17.249-1.805.413-2.227.218-.56.478-.96.898-1.38.42-.42.82-.68 1.38-.898.422-.164 1.057-.36 2.227-.413 1.266-.058 1.646-.07 4.85-.07M12 0C8.741 0 8.333.014 7.053.072 5.775.13 4.903.333 4.14.63a5.88 5.88 0 0 0-2.126 1.384A5.88 5.88 0 0 0 .63 4.14C.333 4.903.13 5.775.072 7.053.014 8.333 0 8.741 0 12s.014 3.667.072 4.947c.058 1.278.261 2.15.558 2.913a5.88 5.88 0 0 0 1.384 2.126A5.88 5.88 0 0 0 4.14 23.37c.763.297 1.635.5 2.913.558C8.333 23.986 8.741 24 12 24s3.667-.014 4.947-.072c1.278-.058 2.15-.261 2.913-.558a6.14 6.14 0 0 0 3.51-3.51c.297-.763.5-1.635.558-2.913.058-1.28.072-1.688.072-4.947s-.014-3.667-.072-4.947c-.058-1.278-.261-2.15-.558-2.913a5.88 5.88 0 0 0-1.384-2.126A5.88 5.88 0 0 0 19.86.63C19.097.333 18.225.13 16.947.072 15.667.014 15.259 0 12 0Zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324ZM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881Z',
  globo: ['M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20', 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20'],
};
function icone(g, nome, x, y, tam, cor) {
  g.save(); g.translate(x, y); g.scale(tam / 24, tam / 24);
  if (Array.isArray(ICO[nome])) { g.strokeStyle = cor; g.lineWidth = 2; g.lineCap = g.lineJoin = 'round'; ICO[nome].forEach(d => g.stroke(new Path2D(d))); }
  else { g.fillStyle = cor; g.fill(new Path2D(ICO[nome])); }
  g.restore();
}
async function imagemOrcamento(c) {
  const cliente = $('#orcCliente').value.trim(), titulo = ORC.titulo || ORC_TITULO;
  const F = '"Archivo Marca", Archivo, system-ui, sans-serif', FS = 'Newsreader, Georgia, serif';
  await Promise.all([...['400', '600', '800'].map(w => document.fonts?.load(`${w} 32px "Archivo Marca"`)), ...['500', '600'].map(w => document.fonts?.load(`${w} 32px Newsreader`))].map(p => Promise.resolve(p).catch(() => {})));
  const [logo, foto, ...fotos] = await Promise.all([carregarImg('logo.svg'), carregarImg(ORC.foto), ...c.linhas.map(l => carregarImg(l.p.fotoUrl))]);
  const C = { fundo: '#F9F6F4', cartao: '#FFFFFF', tinta: '#1D1D1B', tinta2: '#716F6E', linha: '#CDCCCC' };
  const W = 1080, P = 48, CW = W - P * 2, GAP = 14;
  const med = document.createElement('canvas').getContext('2d');
  const rotulo = (g, txt, x, yb, tam, cor, alinhar = 'left') => {
    g.save(); g.font = `650 ${tam}px ${F}`; g.fillStyle = cor; g.textAlign = alinhar;
    try { g.fontStretch = 'expanded'; g.letterSpacing = `${Math.round(tam * 0.08)}px`; } catch {}
    g.fillText(String(txt).toUpperCase(), x, yb); g.restore();
  };
  const cartao = (g, x, y, w, h) => { g.fillStyle = C.cartao; g.fillRect(x, y, w, h); g.strokeStyle = C.linha; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2); };

  // medidas: cabeçalho (logo + título), destaque (foto 3:4 à esquerda e valores à direita), itens, rodapé
  const hLogo = 92;
  med.font = `500 50px ${FS}`;
  const fotoW = foto ? Math.round(CW * 0.46) : 0, fotoH = Math.round(fotoW * 4 / 3);
  const colX = foto ? P + fotoW + 28 : P, colW = W - P - colX;
  const linhasTitulo = quebrarTexto(med, titulo, colW, 3);
  const n = c.linhas.length, cols = n <= 3 ? 3 : n === 4 ? 4 : 5;
  const CARD = (CW - GAP * (cols - 1)) / cols, PAD = 10, FOTO = CARD - PAD * 2, fs = cols <= 3 ? 26 : cols === 4 ? 23 : 20, lh = fs + 7;
  med.font = `500 ${fs}px ${F}`;
  const nomes = c.linhas.map(l => quebrarTexto(med, l.p.nome, FOTO, 3));
  const filas = [];
  for (let i = 0; i < n; i += cols) filas.push({ ini: i, fim: Math.min(n, i + cols), h: PAD + FOTO + 10 + Math.max(...nomes.slice(i, i + cols).map(x => x.length)) * lh + PAD });
  const hItens = 60 + filas.reduce((t, f) => t + f.h, 0) + GAP * Math.max(0, filas.length - 1);
  const hValores = 22 + 60 + (c.desconto ? 34 : 0) + (c.n > 1 ? 34 + 60 : 0);
  const hTexto = 30 + linhasTitulo.length * 58 + (cliente ? 44 : 0) + 30 + hValores;
  const hDestaque = Math.max(fotoH, hTexto);
  const hRodape = 150;
  const H = 40 + hLogo + 32 + hDestaque + 40 + hItens + 36 + hRodape + 40;

  const tela = document.createElement('canvas'); tela.width = W; tela.height = H;
  const g = tela.getContext('2d');
  g.fillStyle = C.fundo; g.fillRect(0, 0, W, H);
  let y = 40;
  // cabeçalho: logo e "Orçamento · data"
  if (logo) { const lw = hLogo * (logo.naturalWidth / logo.naturalHeight || 1.5); g.drawImage(logo, P, y, lw, hLogo); }
  rotulo(g, `Orçamento  ·  ${new Date().toLocaleDateString('pt-BR')}`, W - P, y + hLogo / 2 + 7, 18, C.tinta2, 'right');
  y += hLogo + 32;
  g.fillStyle = C.linha; g.fillRect(P, y - 16, CW, 2);
  // destaque
  if (foto) {
    g.save(); g.beginPath(); g.rect(P, y, fotoW, fotoH); g.clip(); cobrirImg(g, foto, P, y, fotoW, fotoH); g.restore();
    if (JSON.stringify(ORC.qtd) !== ORC.itensBase) {   // itens mudaram: a foto é do kit original
      const selo = 'Foto ilustrativa'; g.font = `600 20px ${F}`;
      const sw = g.measureText(selo).width + 32;
      g.fillStyle = 'rgba(29,29,27,.82)'; g.beginPath(); g.roundRect(P + 14, y + fotoH - 54, sw, 40, 20); g.fill();
      g.fillStyle = '#fff'; g.fillText(selo, P + 30, y + fotoH - 27);
    }
  }
  let ty = y + 30;
  rotulo(g, 'Kit de presente', colX, ty, 18, C.tinta2); ty += 14;
  g.font = `500 50px ${FS}`; g.fillStyle = C.tinta;
  linhasTitulo.forEach(l => { ty += 58; g.fillText(l, colX, ty); });
  if (cliente) { ty += 40; g.font = `400 26px ${F}`; g.fillStyle = C.tinta2; g.fillText(quebrarTexto(g, `Preparado para ${cliente}`, colW, 1)[0], colX, ty); }
  ty += 30;
  // valores, num cartão
  const vh = hValores + 36;
  cartao(g, colX, ty, colW, vh);
  let vy = ty + 18;
  rotulo(g, 'Valor por kit', colX + 24, vy + 18, 17, C.tinta2); vy += 22;
  g.font = `600 54px ${FS}`; g.fillStyle = C.tinta; g.fillText(dinheiro(c.porKit), colX + 24, vy + 50); vy += 60;
  if (c.desconto) {
    g.font = `400 22px ${F}`; g.fillStyle = C.tinta2; const antes = dinheiro(c.cheio);
    g.fillText(antes, colX + 24, vy + 24); const aw = g.measureText(antes).width; g.fillRect(colX + 24, vy + 16, aw, 2);
    g.fillText(` · ${String(c.desconto).replace('.', ',')}% de desconto`, colX + 24 + aw, vy + 24); vy += 34;
  }
  if (c.n > 1) {
    vy += 14; g.fillStyle = C.linha; g.fillRect(colX + 24, vy, colW - 48, 2); vy += 20;
    rotulo(g, `Total · ${c.n} kits`, colX + 24, vy + 18, 17, C.tinta2); vy += 22;
    g.font = `600 46px ${FS}`; g.fillStyle = C.tinta; g.fillText(dinheiro(c.total), colX + 24, vy + 44);
  }
  y += hDestaque + 40;
  // itens
  g.font = `500 36px ${FS}`; g.fillStyle = C.tinta; g.fillText('O kit contém', P, y + 32); y += 60;
  for (const f of filas) {
    const q = f.fim - f.ini, x0 = P + (CW - (q * CARD + (q - 1) * GAP)) / 2;
    for (let j = 0; j < q; j++) {
      const i = f.ini + j, x = x0 + j * (CARD + GAP), fx = x + PAD, fy = y + PAD, img = fotos[i];
      cartao(g, x, y, CARD, f.h);
      g.fillStyle = '#F2F0EE'; g.fillRect(fx, fy, FOTO, FOTO);
      if (img) cobrirImg(g, img, fx + 6, fy + 6, FOTO - 12, FOTO - 12, true);
      else { g.font = `500 ${Math.round(FOTO * 0.34)}px ${FS}`; g.fillStyle = C.tinta2; g.textAlign = 'center'; g.fillText(c.linhas[i].p.nome.trim().charAt(0).toUpperCase(), fx + FOTO / 2, fy + FOTO * 0.62); g.textAlign = 'left'; }
      const qt = `${c.linhas[i].qtd}x`, qf = cols <= 3 ? 26 : 21, qh = qf + 16;
      g.font = `800 ${qf}px ${F}`; const qw = g.measureText(qt).width + qh * 0.6;
      g.fillStyle = C.tinta; g.beginPath(); g.roundRect(fx + FOTO - qw - 8, fy + 8, qw, qh, qh / 2); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(qt, fx + FOTO - 8 - qw / 2, fy + 8 + qh / 2 + qf * 0.35); g.textAlign = 'left';
      g.font = `500 ${fs}px ${F}`; g.fillStyle = C.tinta;
      nomes[i].forEach((t, k) => g.fillText(t, fx, fy + FOTO + 10 + fs + k * lh));
    }
    y += f.h + GAP;
  }
  y += -GAP + 36;
  // rodapé: WhatsApp e validade; site e Instagram
  cartao(g, P, y, CW, hRodape);
  const IC = 30, xl = P + 26, xr = W - P - 26;
  let cy = y + 42;
  icone(g, 'whatsapp', xl, cy - IC / 2, IC, '#25D366');
  g.font = `800 25px ${F}`; g.fillStyle = C.tinta; g.fillText(`WhatsApp ${CAT_WHATS}`, xl + IC + 12, cy + 9);
  g.font = `600 22px ${F}`; g.textAlign = 'right'; g.fillText('Orçamento válido por 10 dias', xr, cy + 8); g.textAlign = 'left';
  g.fillStyle = C.linha; g.fillRect(xl, y + 76, CW - 52, 2);
  cy = y + 112;
  icone(g, 'globo', xl, cy - IC / 2, IC, C.tinta2);
  g.font = `600 23px ${F}`; g.fillStyle = C.tinta; g.fillText(CAT_SITE, xl + IC + 12, cy + 8);
  const ig = '@bloomingclubcafes'; const iw = g.measureText(ig).width;
  icone(g, 'instagram', xr - iw - IC - 12, cy - IC / 2, IC, C.tinta);
  g.fillText(ig, xr - iw, cy + 8);

  const blob = await new Promise(ok => tela.toBlob(ok, 'image/jpeg', 0.9));
  if (!blob) throw new Error('imagem vazia');
  const nome = `orcamento-blooming${cliente ? '-' + cliente : ''}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').toLowerCase().replace(/-+$/, '');
  return { blob, nome: `${nome}.jpg` };
}
let imgOrc = null;
$('#orcGerar').addEventListener('click', async e => {
  const c = contaOrcamento();
  if (!c.linhas.length) { aviso('Escolha os itens do kit.'); return; }
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Gerando…';
  try {
    const img = await imagemOrcamento(c);
    if (imgOrc?.url) URL.revokeObjectURL(imgOrc.url);
    imgOrc = { ...img, url: URL.createObjectURL(img.blob), texto: textoOrcamento(c) };
    $('#orcPrevia').src = imgOrc.url;
    const arq = new File([img.blob], img.nome, { type: 'image/jpeg' });
    $('#orcEnviar').hidden = !navigator.canShare?.({ files: [arq] });
    abrirFolha($('#dlgOrcImagem'));
  } catch (err) { console.error(err); aviso('Não foi possível gerar a imagem.', { erro: true }); }
  finally { b.disabled = false; b.textContent = 'Gerar imagem'; }
});
$('#orcEnviar').addEventListener('click', async () => {
  if (!imgOrc) return;
  try { await navigator.share({ files: [new File([imgOrc.blob], imgOrc.nome, { type: 'image/jpeg' })] }); }
  catch (err) { if (err?.name !== 'AbortError') aviso('Não foi possível enviar. Use Baixar.', { erro: true }); }
});
$('#orcBaixar').addEventListener('click', () => {
  if (!imgOrc) return;
  const a = document.createElement('a'); a.href = imgOrc.url; a.download = imgOrc.nome; a.click();
});
