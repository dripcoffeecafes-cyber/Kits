// Servidor da loja de kits de presente da Blooming (Cloudflare Workers + banco D1 "kits").
// Três partes:
//   /api/...          público: catálogo dos kits, fotos e registro do pedido que a loja manda
//   /painel/api/...   Painel dos kits: só aparelhos liberados
//   /painel/          as telas do painel (arquivos de publico/, servidos pelo Cloudflare)
// A regra de preço vem de regras.js, o mesmo arquivo que a loja usa.
import { precoDoKit, valorDoKit, itensFinais, itensRetirados, moagemValida, MOAGENS, MOAGEM_PADRAO, MAX_KITS, MAX_POR_ITEM, MAX_OFERTA, comOferta, freteDaEntrega, CARTOES, modeloDoCartao } from '../../regras.js';
import { LUGARES, LUGAR } from '../../fotos-site.js';

const COOKIE = 'kits_aparelho';
const CATEGORIAS = ['Cafés', 'Acessórios', 'Xícaras', 'Caixas'];
const FOTO_MAX = 1_200_000;   // bytes por foto (o painel já reduz antes de enviar)
const DIAS_SEM_USO = 120;     // aparelho liberado e parado por mais tempo precisa pedir acesso de novo
const HORAS_PENDENTE = 48;    // pedido de acesso não liberado vale por esse tempo
const ID_PRODUTO = /^[a-z0-9][a-z0-9-]{5,63}$/;
const ID_KIT = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ID_FOTO = /^[a-f0-9]{24}$/;

class Recusa extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

// ---------------- Utilidades ----------------
const agora = () => new Date().toISOString();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = dados => crypto.subtle.digest('SHA-256', typeof dados === 'string' ? new TextEncoder().encode(dados) : dados);
const aleatorio = bytes => hex(crypto.getRandomValues(new Uint8Array(bytes)));
// Comparação sem vazar tempo: as duas pontas viram um hash de tamanho fixo antes de comparar
async function iguais(a, b) {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}
// Texto limpo: sem caracteres de controle (quebra de linha fica), sem espaço nas pontas, com tamanho máximo
const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const inteiro = (v, min, max, padrao = min) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};
const dataIso = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

function json(dados, status = 200, cabecalhos = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cabecalhos },
  });
}

// Lê o corpo com teto de tamanho, sem carregar na memória mais do que o permitido
async function lerCorpo(request, max) {
  if (Number(request.headers.get('Content-Length') || 0) > max) throw new Recusa(413, 'Arquivo grande demais.');
  if (!request.body) return new Uint8Array(0);
  const leitor = request.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await leitor.cancel(); throw new Recusa(413, 'Arquivo grande demais.'); }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) { tudo.set(parte, pos); pos += parte.byteLength; }
  return tudo;
}
async function lerJson(request, max = 20_000) {
  const bytes = await lerCorpo(request, max);
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* cai na recusa abaixo */ }
  throw new Recusa(400, 'Dados inválidos.');
}

// Só a loja (e testes no próprio computador) lê o catálogo e manda pedidos pelo navegador
function cors(request, env) {
  const origem = request.headers.get('Origin');
  const ok = origem && (origem === env.LOJA_URL || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origem));
  return ok ? { 'Access-Control-Allow-Origin': origem, Vary: 'Origin' } : { Vary: 'Origin' };
}

async function chaveIp(request) {
  return hex(await sha256(`ip:${request.headers.get('CF-Connecting-IP') || 'local'}`)).slice(0, 24);
}
// Conta um uso da chave dentro da janela (segundos) e diz se ainda está dentro do limite
async function dentroDoLimite(env, chave, max, janela) {
  const t = Math.floor(Date.now() / 1000);
  const r = await env.DB.prepare(
    `INSERT INTO limites (chave, inicio, contagem) VALUES (?1, ?2, 1)
     ON CONFLICT (chave) DO UPDATE SET
       contagem = CASE WHEN limites.inicio + ?3 <= ?2 THEN 1 ELSE limites.contagem + 1 END,
       inicio = CASE WHEN limites.inicio + ?3 <= ?2 THEN ?2 ELSE limites.inicio END
     RETURNING contagem`,
  ).bind(chave, t, janela).first();
  return (r?.contagem ?? 1) <= max;
}

const urlFoto = (base, id) => `${base}/api/foto/${id}`;
const fotoDoProduto = (env, base, p) => (p.foto ? urlFoto(base, p.foto) : p.foto_fixa ? `${env.LOJA_URL}/${p.foto_fixa}` : '');
const registro = (env, quem, acao, alvo, detalhe = '') =>
  env.DB.prepare('INSERT INTO historico (quando, quem, acao, alvo, detalhe) VALUES (?, ?, ?, ?, ?)').bind(agora(), quem, acao, alvo, String(detalhe).slice(0, 500));

// ---------------- Público: catálogo ----------------
// Só sai o que o cliente pode ver: kits ligados, com foto e com preço avulso em todos os itens. O preço do kit
// é o de precoDoKit (itens + adicional); o adicional e o preço dos itens fixos não saem.
async function kitsPublicos(env, base, soId = null) {
  const filtro = soId ? ' AND k.id = ?1' : '';
  const sqlKits = env.DB.prepare(
    `SELECT k.id, k.nome, k.texto, k.adicional, k.moagem, k.foto, f.largura, f.altura
       FROM kits k JOIN fotos f ON f.id = k.foto
      WHERE k.apagado_em IS NULL AND k.na_loja = 1${filtro}
      ORDER BY k.ordem, k.nome`);
  const sqlItens = env.DB.prepare(
    `SELECT ki.kit_id, ki.tipo, ki.qtd, ki.retiravel, p.id, p.nome, p.preco, p.foto, p.foto_fixa, p.moagem
       FROM kit_itens ki JOIN produtos p ON p.id = ki.produto_id JOIN kits k ON k.id = ki.kit_id
      WHERE p.apagado_em IS NULL AND k.apagado_em IS NULL AND k.na_loja = 1${filtro}
      ORDER BY ki.kit_id, ki.ordem`);
  const [rk, ri] = await env.DB.batch(soId ? [sqlKits.bind(soId), sqlItens.bind(soId)] : [sqlKits, sqlItens]);
  const linhas = new Map();
  for (const l of ri.results) (linhas.get(l.kit_id) || linhas.set(l.kit_id, []).get(l.kit_id)).push(l);
  return rk.results.map(k => {
    const ls = linhas.get(k.id) || [];
    const preco = precoDoKit(k.adicional, ls.filter(l => l.tipo === 'item'));
    if (preco == null) return null;
    return {
      id: k.id, nome: k.nome, texto: k.texto, preco,
      moagem: moagemValida(k.moagem) ? k.moagem : MOAGEM_PADRAO,
      foto: { url: urlFoto(base, k.foto), largura: k.largura, altura: k.altura },
      itens: ls.filter(l => l.tipo === 'item').map(l => {
        const retiravel = !!l.retiravel && l.preco > 0;
        return { id: l.id, nome: l.nome, qtd: l.qtd, moagem: !!l.moagem, foto: fotoDoProduto(env, base, l), retiravel, ...(retiravel ? { preco: l.preco } : {}) };
      }),
      opcionais: ls.filter(l => l.tipo === 'opcional' && l.preco > 0).map(l => (
        { id: l.id, nome: l.nome, max: MAX_POR_ITEM, preco: l.preco, moagem: !!l.moagem, foto: fotoDoProduto(env, base, l) })),
    };
  }).filter(Boolean);
}

// Fotos da vitrine trocadas pelo painel: { lugar: { url, largura, altura } }
async function fotosDoSite(env, base) {
  const r = await env.DB.prepare('SELECT s.lugar, s.foto, s.atualizado_em, s.atualizado_por, f.largura, f.altura FROM fotos_site s JOIN fotos f ON f.id = s.foto').all();
  return Object.fromEntries(r.results.filter(l => LUGAR[l.lugar]).map(l => [l.lugar,
    { url: urlFoto(base, l.foto), largura: l.largura, altura: l.altura, foto: l.foto, em: l.atualizado_em, por: l.atualizado_por }]));
}
// Janela "Quer incluir?" (Ajustes do painel): só sai com ela ligada e com produtos de preço avulso.
async function ofertaPublica(env, base) {
  const [rl, rt, rp] = await env.DB.batch([
    env.DB.prepare(`SELECT valor FROM ajustes WHERE chave = 'oferta_ligada'`),
    env.DB.prepare(`SELECT chave, valor FROM textos WHERE chave IN ('oferta_titulo', 'oferta_sub')`),
    env.DB.prepare(`SELECT p.id, p.nome, p.preco, p.foto, p.foto_fixa, p.moagem FROM oferta o JOIN produtos p ON p.id = o.produto_id
                     WHERE p.apagado_em IS NULL AND p.preco > 0 ORDER BY o.ordem LIMIT ${MAX_OFERTA}`),
  ]);
  if (!rl.results[0]?.valor || !rp.results.length) return { produtos: [], titulo: '', sub: '' };
  const t = Object.fromEntries(rt.results.map(x => [x.chave, x.valor]));
  return {
    produtos: rp.results.map(p => ({ id: p.id, nome: p.nome, preco: p.preco, moagem: !!p.moagem, foto: fotoDoProduto(env, base, p) })),
    titulo: t.oferta_titulo || '', sub: t.oferta_sub || '',
  };
}
// Cartão pronto (Ajustes do painel): ligado e os modelos que aparecem na loja, na ordem de regras.js > CARTOES
async function ajusteCartao(env) {
  const [rl, rm] = await env.DB.batch([
    env.DB.prepare(`SELECT valor FROM ajustes WHERE chave = 'cartao_ligado'`),
    env.DB.prepare(`SELECT valor FROM textos WHERE chave = 'cartao_modelos'`),
  ]);
  const ativos = new Set(String(rm.results[0]?.valor || '').split(','));
  return { ligado: !!rl.results[0]?.valor, modelos: CARTOES.filter(c => ativos.has(c.id)).map(c => c.id) };
}
async function catalogo(request, env) {
  const base = new URL(request.url).origin;
  const [kits, todas, oferta, cfg] = await Promise.all([kitsPublicos(env, base), fotosDoSite(env, base), ofertaPublica(env, base), ajusteCartao(env)]);
  const site = Object.fromEntries(Object.entries(todas).map(([l, f]) => [l, { url: f.url, largura: f.largura, altura: f.altura }]));
  const cartao = cfg.ligado && cfg.modelos.length ? { modelos: cfg.modelos } : { modelos: [] };
  return json({ v: 1, kits, site, oferta, cartao }, 200, { ...cors(request, env), 'Cache-Control': 'public, max-age=30' });
}

async function foto(env, id) {
  const f = await env.DB.prepare('SELECT tipo, dados FROM fotos WHERE id = ?').bind(id).first();
  if (!f) return new Response('Foto não encontrada.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const bytes = f.dados instanceof ArrayBuffer ? f.dados : new Uint8Array(f.dados);
  return new Response(bytes, {
    headers: {
      'Content-Type': f.tipo,
      'Cache-Control': 'public, max-age=31536000, immutable',   // o endereço muda quando a foto muda
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  });
}

// ---------------- Público: pedido ----------------
// A loja manda o que o cliente escolheu; o valor é sempre recalculado aqui, pelo cadastro.
async function limitePedidos(request, env) {
  const ip = await chaveIp(request);
  if (!(await dentroDoLimite(env, `pedido:${ip}`, 8, 3600)) || !(await dentroDoLimite(env, 'pedido:todos', 500, 86400))) {
    throw new Recusa(429, 'Muitos pedidos seguidos. Fale com a gente pelo WhatsApp.');
  }
}
// Monta o pedido (kit, itens, valor, cartão e entrega) a partir do que a loja mandou. Usado pelo WhatsApp e pelo pagamento.
async function montarPedido(request, env, c) {
  const kitId = texto(c.kit, 64);
  if (!ID_KIT.test(kitId)) throw new Recusa(400, 'Escolha um kit.');
  const base = new URL(request.url).origin;
  const [[cru], oferta] = await Promise.all([kitsPublicos(env, base, kitId), ofertaPublica(env, base)]);
  const kit = comOferta(cru, oferta.produtos);
  if (!kit) throw new Recusa(409, 'Este kit saiu da loja. Atualize a página e escolha de novo.');

  const v = valorDoKit(kit, c.escolha);
  const itens = itensFinais(kit, v.escolha).map(l => ({
    id: l.id, nome: l.nome, qtd: l.qtd, aMais: l.aMais, extra: l.extra,
    moagem: l.moagem ? (moagemValida(c.moagens?.[l.id]) ? c.moagens[l.id] : kit.moagem) : '',
  }));
  if (!itens.length && kit.itens.length) throw new Recusa(400, 'O kit ficou sem nenhum item.');
  const qtdKits = inteiro(c.qtdKits, 1, MAX_KITS, 1);
  const modelo = modeloDoCartao(texto(c.cartao?.modelo, 40))?.id;   // o modelo que o cliente escolheu (sem modelo: o painel usa o primeiro ativo)
  const cartao = c.cartao?.ligado ? { para: texto(c.cartao.para, 60), de: texto(c.cartao.de, 60), msg: texto(c.cartao.msg, 300), ...(modelo ? { modelo } : {}) } : null;
  const e = c.entrega || {};
  const entrega = e.tipo === 'local' ? { tipo: 'local', dia: dataIso(e.dia), janela: texto(e.janela, 20) }
    : e.tipo === 'retirar' || e.tipo === 'combinar' ? { tipo: e.tipo }
      : { tipo: 'envio', chegarAte: dataIso(e.chegarAte) };
  // Para medir a janela: se o cliente viu e o que incluiu por ela
  const daJanela = kit.opcionais.filter(o => o.oferta && v.escolha.extras[o.id]).map(o => o.nome);
  const detalhe = { itens, retirados: itensRetirados(kit, v.escolha), cartao, entrega, obs: texto(c.obs, 400),
    ...(c.ofertaVista ? { janela: { vista: true, incluiu: daJanela } } : {}) };
  return { kit, v, qtdKits, entrega, detalhe };
}

async function criarPedido(request, env) {
  await limitePedidos(request, env);
  const c = await lerJson(request, 12_000);
  const nome = texto(c.nome, 80), contato = texto(c.contato, 30);
  if (!nome || contato.replace(/\D/g, '').length < 10) throw new Recusa(400, 'Confira o nome e o WhatsApp.');
  const { kit, v, qtdKits, detalhe } = await montarPedido(request, env, c);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO pedidos (id, criado_em, nome, contato, kit_id, kit_nome, mudou, detalhe, qtd_kits, valor_kit, teste)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, agora(), nome, contato, kit.id, kit.nome, v.mudou ? 1 : 0, JSON.stringify(detalhe), qtdKits, v.valor, c.teste ? 1 : 0).run();
  return json({ ok: true, id, valorKit: v.valor, total: v.valor * qtdKits }, 201, cors(request, env));
}

// ---------------- Público: pagamento no site (Mercado Pago, Adriano 15/12/2026) ----------------
// Sem cadastro do cliente, na conta da empresa. API de Orders do Mercado Pago (https://www.mercadopago.com.br/developers),
// revisada contra a documentação em 15/12/2026.
// Pix: Checkout Transparente, o QR code aparece na loja. Cartão: só no Checkout Pro, no ambiente do Mercado Pago (o número
// do cartão nunca passa por aqui nem pela página da loja), à vista, sem boleto.
// O pedido vira "pago" só depois de conferido na API (GET /v1/orders/<id>). Quem pede a conferência: a loja, enquanto o
// cliente espera; o webhook (em produção; em teste o Mercado Pago não manda aviso); e a conferência agendada, a cada
// 5 minutos, que pega o Pix pago depois que o cliente fechou a página.
// Token: segredo do Worker (MP_ACCESS_TOKEN em produção, MP_ACCESS_TOKEN_TESTE em teste; os dois começam com APP_USR-),
// escolhido por PAGAMENTO_MODO (wrangler.jsonc). Em teste, o pedido entra no painel como teste.
// Assinatura do webhook: segredo MP_WEBHOOK_SECRET (Suas integrações > Webhooks > assinatura secreta).
const MP_API = 'https://api.mercadopago.com';
const VALIDADE = 'PT1H';          // validade do Pix e do checkout do cartão
const CONFERIR_SEGUNDOS = 4;      // a loja pergunta a cada 5 s ou mais; por pedido, o Mercado Pago é consultado no máximo a cada tanto
const modoTeste = env => env.PAGAMENTO_MODO !== 'producao';
const MSG_FORA = 'O pagamento não abriu agora. Tente de novo ou peça pelo WhatsApp.';

async function mercadoPago(env, metodo, caminho, corpo, chave = null) {
  const token = String((modoTeste(env) ? env.MP_ACCESS_TOKEN_TESTE : env.MP_ACCESS_TOKEN) || '').trim();
  if (!token) { console.error(JSON.stringify({ evento: 'erro no Mercado Pago', mensagem: 'token não configurado' })); throw new Recusa(503, MSG_FORA); }
  const url = `${env.MP_API_TESTE_LOCAL && modoTeste(env) ? env.MP_API_TESTE_LOCAL : MP_API}${caminho}`;
  // Sem resposta ou erro do lado deles: uma segunda tentativa. A chave de idempotência garante que a order não sai em dobro.
  let r = null;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      r = await fetch(url, {
        method: metodo, signal: AbortSignal.timeout(9000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json',
          ...(chave ? { 'X-Idempotency-Key': chave } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    } catch { r = null; }
    if (r && r.status < 500 && r.status !== 429) break;
  }
  if (!r) { console.error(JSON.stringify({ evento: 'erro no Mercado Pago', caminho, mensagem: 'sem resposta' })); throw new Recusa(502, MSG_FORA); }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(JSON.stringify({ evento: 'erro no Mercado Pago', status: r.status, caminho, mensagem: dados?.message, erros: dados?.errors || dados?.cause }));
    throw new Recusa(502, MSG_FORA);
  }
  return dados;
}

const digitos = (v, max) => String(v ?? '').replace(/\D/g, '').slice(0, max);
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
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const cidadeIgual = (a, b) => semAcento(String(a || '')).toLowerCase().trim() === semAcento(String(b || '')).toLowerCase().trim();

// Dados do cliente para o pagamento e a nota (equipe emite à mão). endereco só quando há entrega.
function clienteDoPagamento(c, entrega) {
  const k = c.cliente || {};
  const nome = texto(k.nome, 80);
  if (nome.split(/\s+/).filter(Boolean).length < 2) throw new Recusa(400, 'Digite o nome completo.');
  const documento = digitos(k.documento, 14);
  if (!(cpfValido(documento) || cnpjValido(documento))) throw new Recusa(400, 'Confira o CPF (ou CNPJ).');
  const email = texto(k.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) throw new Recusa(400, 'Confira o e-mail.');
  const telefone = digitos(k.telefone, 11);
  if (telefone.length < 10) throw new Recusa(400, 'Digite o WhatsApp com DDD.');
  // Endereço sempre: é o da entrega e o da nota fiscal (na retirada, só o da nota)
  let endereco = null;
  {
    const e = k.endereco || {};
    endereco = {
      cep: digitos(e.cep, 8), rua: texto(e.rua, 120), numero: texto(e.numero, 20), complemento: texto(e.complemento, 60),
      bairro: texto(e.bairro, 60), cidade: texto(e.cidade, 60), uf: texto(e.uf, 2).toUpperCase(),
    };
    if (endereco.cep.length !== 8 || !endereco.rua || !endereco.numero || !endereco.bairro || !endereco.cidade || !UFS.includes(endereco.uf)) {
      throw new Recusa(400, entrega.tipo === 'retirar' ? 'Confira o endereço para a nota fiscal.' : 'Confira o endereço de entrega.');
    }
    if (entrega.tipo === 'local' && !(cidadeIgual(endereco.cidade, 'Erechim') && endereco.uf === 'RS')) {
      throw new Recusa(400, 'A entrega agendada é só em Erechim. Para outra cidade, escolha "Enviar para outra cidade".');
    }
    if (entrega.tipo === 'envio' && cidadeIgual(endereco.cidade, 'Erechim') && endereco.uf === 'RS') {
      throw new Recusa(400, 'Para Erechim, escolha a entrega em Erechim (sem frete).');
    }
  }
  // Empresa (CNPJ): razão social e inscrição estadual, ou a marca de que não tem (a nota sai como não contribuinte)
  let empresa = null;
  if (documento.length === 14) {
    const razao = texto(k.razao, 120);
    const ie = digitos(k.ie, 14), semIe = !!k.semIe;
    if (razao.length < 3) throw new Recusa(400, 'Digite a razão social da empresa.');
    if (!semIe && ie.length < 8) throw new Recusa(400, 'Digite a inscrição estadual, ou marque que a empresa não tem.');
    empresa = { razao, ie: semIe ? '' : ie };
  }
  return { nome, documento, email, telefone, endereco, empresa };
}

const reais = centavos => (centavos / 100).toFixed(2);
const voltaLoja = (env, id) => `${env.LOJA_URL}/?pago=${id}`;
function corpoMercadoPago(env, id, metodo, kit, v, qtdKits, frete, cl) {
  const total = reais(v.valor * qtdKits + frete);
  const e = cl.endereco;
  const pf = cl.documento.length !== 14;
  const partes = cl.nome.split(/\s+/);
  const payer = {
    email: cl.email,
    first_name: pf ? partes[0] : (cl.empresa?.razao || cl.nome).slice(0, 60),
    ...(pf && partes.length > 1 ? { last_name: partes.slice(1).join(' ') } : {}),
    identification: { type: pf ? 'CPF' : 'CNPJ', number: cl.documento },
  };
  const endereco = { zip_code: e.cep, street_name: e.rua, street_number: e.numero, neighborhood: e.bairro, city: e.cidade, state: e.uf, ...(e.complemento ? { complement: e.complemento } : {}) };
  const descricao = (/^kit\b/i.test(kit.nome) ? kit.nome : `Kit ${kit.nome}`).slice(0, 120);   // sem "Kit Kit" na página do Mercado Pago
  if (metodo === 'pix') {
    return {
      type: 'online', processing_mode: 'automatic', external_reference: id, total_amount: total, description: descricao,
      payer, shipment: { address: endereco },
      transactions: { payments: [{ amount: total, payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: VALIDADE }] },
    };
  }
  return {
    type: 'online', processing_mode: 'manual', capture_mode: 'automatic_async', external_reference: id, total_amount: total,
    description: descricao, expiration_time: VALIDADE,
    payer: { ...payer, phone: { area_code: cl.telefone.slice(0, 2), number: cl.telefone.slice(2) },
      address: { zip_code: e.cep, street_name: e.rua, street_number: e.numero, neighborhood: e.bairro, city: e.cidade, state: e.uf, ...(e.complemento ? { complement: e.complemento } : {}) } },
    items: [
      { title: descricao, quantity: qtdKits, unit_price: reais(v.valor), external_code: kit.id },
      ...(frete ? [{ title: 'Frete', quantity: 1, unit_price: reais(frete), external_code: 'frete' }] : []),
    ],
    config: {
      statement_descriptor: 'BLOOMINGCLUB',
      // Volta para a loja com ?pago=<pedido> (o Mercado Pago acrescenta os parâmetros dele); sozinho, só quando aprovado:
      // recusado, o cliente fica no Mercado Pago para tentar de novo e volta pelo botão.
      online: { success_url: voltaLoja(env, id), pending_url: voltaLoja(env, id), failure_url: voltaLoja(env, id), auto_return: 'approved' },
      // Cartão à vista (até o Adriano decidir parcelamento) e sem boleto, que demora dias e o pedido vale 1 hora
      payment_method: { max_installments: 1, not_allowed_types: ['ticket'] },
    },
  };
}

async function criarPagamento(request, env, ctx) {
  // limite próprio: trocar de Pix para cartão abre outro pagamento, e isso não pode gastar o limite dos pedidos pelo WhatsApp
  if (!(await dentroDoLimite(env, `pagar:${await chaveIp(request)}`, 12, 3600)) || !(await dentroDoLimite(env, 'pagar:todos', 600, 86400))) {
    throw new Recusa(429, 'Muitas tentativas seguidas. Fale com a gente pelo WhatsApp.');
  }
  const c = await lerJson(request, 14_000);
  const metodo = c.metodo === 'pix' ? 'pix' : c.metodo === 'cartao' ? 'cartao' : '';
  if (!metodo) throw new Recusa(400, 'Escolha Pix ou cartão.');
  const { kit, v, qtdKits, entrega, detalhe } = await montarPedido(request, env, c);
  const frete = freteDaEntrega(entrega.tipo);
  if (frete == null) throw new Recusa(400, 'Para combinar a entrega, peça pelo WhatsApp.');
  if (entrega.tipo === 'local' && (!entrega.dia || !entrega.janela)) throw new Recusa(400, 'Escolha o dia e o horário da entrega.');
  const cl = clienteDoPagamento(c, entrega);
  const id = crypto.randomUUID();
  const teste = modoTeste(env) ? 1 : 0;   // quem decide é o modo do servidor, nunca o que a loja manda
  const det = { ...detalhe, cliente: { email: cl.email, documento: cl.documento, endereco: cl.endereco, telefone: cl.telefone, ...(cl.empresa ? { empresa: cl.empresa } : {}) } };
  const total = v.valor * qtdKits + frete;
  // grava antes de cobrar: se o Mercado Pago cobrar e algo falhar depois, o pedido já está no painel
  await env.DB.prepare(
    `INSERT INTO pedidos (id, criado_em, nome, contato, kit_id, kit_nome, mudou, detalhe, qtd_kits, valor_kit, teste, pag_metodo, pag_situacao, frete)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aguardando', ?)`,
  ).bind(id, agora(), cl.nome, cl.telefone, kit.id, kit.nome, v.mudou ? 1 : 0, JSON.stringify(det), qtdKits, v.valor, teste, metodo, frete).run();
  let o;
  try {
    o = await mercadoPago(env, 'POST', '/v1/orders', corpoMercadoPago(env, id, metodo, kit, v, qtdKits, frete, cl), id);
  } catch (err) {
    await env.DB.prepare(`UPDATE pedidos SET pag_situacao = 'falhou' WHERE id = ?`).bind(id).run();
    throw err;
  }
  const situacao = situacaoMP(o.status);
  if (situacao === 'falhou') {   // motivo da recusa, para conferir (sem dados do cliente)
    const pg = o.transactions?.payments?.[0] || {};
    console.error(JSON.stringify({ evento: 'pagamento recusado pelo Mercado Pago', metodo, status: o.status, detalhe: o.status_detail, pagamento: pg.status_detail }));
  }
  await env.DB.prepare('UPDATE pedidos SET pag_pedido = ?, pag_situacao = ?, pago_em = ? WHERE id = ?')
    .bind(String(o.id || ''), situacao, situacao === 'pago' ? agora() : null, id).run();
  if (situacao === 'pago') ctx.waitUntil(cadastrarNaBetalabs(env, id));
  const resposta = { ok: true, id, situacao, valorKit: v.valor, frete, total, teste: !!teste };
  if (situacao === 'falhou') return json({ ...resposta, erro: 'O pagamento não foi aceito. Tente de novo ou escolha outra forma.' }, 402, cors(request, env));
  if (metodo === 'pix') {
    const pm = o.transactions?.payments?.[0]?.payment_method || {};
    if (!pm.qr_code) throw new Recusa(502, 'O Pix não abriu agora. Tente de novo ou peça pelo WhatsApp.');
    resposta.pix = { codigo: pm.qr_code, imagem: pm.qr_code_base64 ? `data:image/png;base64,${pm.qr_code_base64}` : '' };
  } else {
    const url = o.checkout_url;
    if (!url) throw new Recusa(502, 'O pagamento com cartão não abriu agora. Tente de novo ou pague com Pix.');
    resposta.checkout = url;
  }
  return json(resposta, 201, cors(request, env));
}

// Situação da order no Mercado Pago (documentação de 15/12/2026): processed = pago (também com estorno parcial);
// refunded = estornado inteiro; failed = recusado; canceled = cancelado ou vencido sem pagamento;
// processing = em análise no Mercado Pago (o cliente já pagou e não deve pagar de novo);
// created e action_required (esperando o Pix) = esperando.
const situacaoMP = st => (st === 'processed' ? 'pago' : st === 'refunded' ? 'estornado' : st === 'failed' ? 'falhou'
  : st === 'canceled' || st === 'expired' ? 'cancelado' : st === 'processing' ? 'analise' : 'aguardando');
const ESPERANDO = ['aguardando', 'analise'];

// Confere na API do Mercado Pago e grava a situação.
// A loja (direto = false) só confere pedido que está esperando, e no máximo uma vez a cada CONFERIR_SEGUNDOS por pedido.
// O webhook e a conferência agendada (direto = true) conferem sempre e aceitam qualquer mudança, inclusive estorno de
// pedido já pago e aprovação que chegou depois de uma recusa.
async function conferirPagamento(env, ctx, p, { direto = false } = {}) {
  if (!p.pag_pedido) return p.pag_situacao;
  if (!direto && (!ESPERANDO.includes(p.pag_situacao) || !(await dentroDoLimite(env, `conferir:${p.id}`, 1, CONFERIR_SEGUNDOS)))) return p.pag_situacao;
  const o = await mercadoPago(env, 'GET', `/v1/orders/${encodeURIComponent(p.pag_pedido)}`);
  if (o.external_reference !== p.id) throw new Error('order do Mercado Pago de outro pedido');
  const situacao = situacaoMP(o.status);
  if (situacao !== p.pag_situacao) {
    // pago_em fica com a hora da primeira confirmação, mesmo se depois houver estorno
    await env.DB.prepare(`UPDATE pedidos SET pag_situacao = ?1, pago_em = CASE WHEN ?1 = 'pago' AND pago_em IS NULL THEN ?2 ELSE pago_em END WHERE id = ?3`)
      .bind(situacao, agora(), p.id).run();
    console.log(JSON.stringify({ evento: 'pagamento', pedido: p.id, de: p.pag_situacao, para: situacao, detalhe: o.status_detail }));
  }
  // em segundo plano, para a confirmação do cliente e a resposta ao webhook não esperarem a Betalabs
  if (situacao === 'pago') ctx.waitUntil(cadastrarNaBetalabs(env, p.id));
  return situacao;
}

// O cliente voltou para trocar a forma de pagamento: a order que ficou aberta é cancelada, para o Pix antigo não ser
// pago por engano junto com o novo pagamento. Só cancela o que ainda está esperando (created ou action_required);
// pagamento em análise não se cancela, e a loja avisa o cliente para não pagar de novo.
async function cancelarPagamento(request, env, ctx, id) {
  if (!(await dentroDoLimite(env, `cancelar:${await chaveIp(request)}`, 30, 3600))) throw new Recusa(429, 'Muitas tentativas seguidas.');
  const p = await env.DB.prepare('SELECT id, pag_pedido, pag_situacao FROM pedidos WHERE id = ?').bind(id).first();
  if (!p || !p.pag_pedido) throw new Recusa(404, 'Pedido não encontrado.');
  let situacao = await conferirPagamento(env, ctx, p, { direto: true });   // pode ter sido pago nesse meio tempo
  if (situacao === 'aguardando') {
    try {
      await mercadoPago(env, 'POST', `/v1/orders/${encodeURIComponent(p.pag_pedido)}/cancel`, null, `cancelar-${p.id}`);
      await env.DB.prepare(`UPDATE pedidos SET pag_situacao = 'cancelado' WHERE id = ? AND pag_situacao = 'aguardando'`).bind(p.id).run();
      situacao = 'cancelado';
    } catch { /* em análise ou já mudou: a conferência agendada acerta a situação */ }
  }
  return json({ id, situacao }, 200, cors(request, env));
}

// Conferência agendada (a cada 5 minutos, wrangler.jsonc > triggers): não depende do cliente com a página aberta nem do
// webhook. Confere o que está esperando (até 3 dias, por causa do cartão em análise) e o que foi recusado ou cancelado
// nos últimos 90 minutos (aprovação que chega depois; a order vale 1 hora). Pedido que nem chegou a abrir no Mercado Pago sai da espera.
async function conferenciaAgendada(env, ctx) {
  const haDias = new Date(Date.now() - 3 * 86400e3).toISOString(), haPouco = new Date(Date.now() - 90 * 60e3).toISOString();
  const haMinutos = new Date(Date.now() - 10 * 60e3).toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE pedidos SET pag_situacao = 'falhou' WHERE pag_metodo != '' AND pag_situacao = 'aguardando' AND pag_pedido = '' AND criado_em < ?`).bind(haMinutos),
    env.DB.prepare(`UPDATE pedidos SET betalabs_situacao = 'conferir: o cadastro não terminou' WHERE betalabs_situacao = 'enviando' AND pago_em < ?`).bind(haMinutos),
    env.DB.prepare('DELETE FROM limites WHERE inicio < ?').bind(Math.floor(Date.now() / 1000) - 2 * 86400),
  ]);
  const r = await env.DB.prepare(
    `SELECT id, pag_pedido, pag_situacao FROM pedidos
      WHERE pag_pedido != '' AND ((pag_situacao IN ('aguardando', 'analise') AND criado_em > ?1) OR (pag_situacao IN ('falhou', 'cancelado') AND criado_em > ?2))
      ORDER BY criado_em DESC LIMIT 15`).bind(haDias, haPouco).all();
  for (const p of r.results) {
    try { await conferirPagamento(env, ctx, p, { direto: true }); }
    catch (err) { console.error(JSON.stringify({ evento: 'conferência agendada', pedido: p.id, erro: String(err.message || err) })); }
  }
}

// ---------------- Cliente na Betalabs, para a nota (Adriano, 15/12/2026) ----------------
// Pedido pago no site: o cliente (com endereço e telefone) é criado na Betalabs, onde a equipe emite a nota.
// Só isso: nada mais é criado nem mudado na Betalabs. API: https://api.betalabs.net/docs (v0.1.0).
// Acesso: segredos do Worker (o Adriano cadastra): BETALABS_TOKEN, ou BETALABS_CLIENT_ID, BETALABS_CLIENT_SECRET,
// BETALABS_USUARIO e BETALABS_SENHA (OAuth2). Loja: BETALABS_LOJA (subdomínio). Em modo teste, só com BETALABS_NO_TESTE = "sim".
// Quem já tem cadastro lá (mesmo CPF ou CNPJ) não é criado de novo nem alterado: o painel avisa para conferir o endereço.
// Se falhar, o pedido fica com "conferir" no painel e a equipe cadastra à mão; o pagamento não é afetado.
// Roda em segundo plano (ctx.waitUntil), depois da confirmação do pagamento.
let tokenBetalabs = { ate: 0, valor: '' };
async function acessoBetalabs(env, base) {
  if (env.BETALABS_TOKEN) return String(env.BETALABS_TOKEN).trim().replace(/^bearer\s+/i, '');   // o mesmo token do ERP (pedido ao time de sucesso da Betalabs)
  if (tokenBetalabs.ate > Date.now()) return tokenBetalabs.valor;
  const r = await fetch(`${base}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ grant_type: 'password', client_id: env.BETALABS_CLIENT_ID, client_secret: env.BETALABS_CLIENT_SECRET,
      username: env.BETALABS_USUARIO, password: env.BETALABS_SENHA, scope: '' }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`acesso à Betalabs recusado (HTTP ${r.status})`);
  tokenBetalabs = { ate: Date.now() + Math.min(Number(d.expires_in) || 3600, 86400) * 1000 - 60e3, valor: d.access_token };
  return d.access_token;
}
// A Betalabs aceita no nome só letras, apóstrofo, hífen e espaço
const nomeBetalabs = t => String(t || '').replace(/&/g, ' e ').replace(/[^\p{L}'\- ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
async function cadastrarNaBetalabs(env, id) {
  const configurado = env.BETALABS_LOJA && (env.BETALABS_TOKEN || (env.BETALABS_CLIENT_ID && env.BETALABS_USUARIO && env.BETALABS_SENHA));
  if (!configurado || (modoTeste(env) && env.BETALABS_NO_TESTE !== 'sim')) return;
  let situacao = 'cadastrado', clienteId = '';
  try {
    // marca antes de enviar: a loja, o webhook e a conferência agendada podem chegar juntos, e o cliente só pode ser criado uma vez
    const pega = await env.DB.prepare(`UPDATE pedidos SET betalabs_situacao = 'enviando' WHERE id = ? AND betalabs_situacao = '' AND pag_situacao = 'pago'`).bind(id).run();
    if (!pega.meta?.changes) return;
    const p = await env.DB.prepare('SELECT nome, contato, detalhe FROM pedidos WHERE id = ?').bind(id).first();
    const c = JSON.parse(p.detalhe).cliente || {};
    const base = modoTeste(env) && env.BETALABS_API_TESTE_LOCAL ? env.BETALABS_API_TESTE_LOCAL
      : `https://${String(env.BETALABS_LOJA).replace(/[^a-z0-9-]/gi, '')}.api.betalabs.net`;
    const token = await acessoBetalabs(env, base);
    const cab = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };
    const chama = async (caminho, corpo) => {
      const r = await fetch(`${base}${caminho}`, { method: 'POST', body: JSON.stringify(corpo), headers: cab, signal: AbortSignal.timeout(10_000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        const motivo = Object.values(d.errors || {}).flat().join(' ') || d.message || `HTTP ${r.status}`;
        throw new Error(String(motivo).slice(0, 160));
      }
      return d.data || d;
    };
    // Quem já é cliente na Betalabs (assinante do clube, por exemplo) não é criado de novo nem alterado: só consulta.
    // Vale apenas se o documento devolvido for exatamente o mesmo; se a API ignorar o filtro, segue para o cadastro.
    let existente = null;
    try {
      const r = await fetch(`${base}/api/clients?${new URLSearchParams({ document1: c.documento, _limit: '5' })}`, { headers: cab, signal: AbortSignal.timeout(10_000) });
      const lista = r.ok ? (await r.json().catch(() => ({}))).data : null;
      existente = (Array.isArray(lista) ? lista : []).find(x => String(x?.document1 ?? '').replace(/\D/g, '') === c.documento) || null;
    } catch { /* sem a consulta, segue para o cadastro */ }
    if (existente?.id) {
      clienteId = String(existente.id);
      situacao = 'existente';
    } else {
      const pj = String(c.documento).length === 14;
      const partes = nomeBetalabs(p.nome).split(' ');
      const cli = await chama('/api/clients', pj
        ? { legal_personality: 1, name1: nomeBetalabs(c.empresa?.razao), document1: c.documento, document2: c.empresa?.ie || undefined,
          icms_tax_payer_type: c.empresa?.ie ? 1 : 9, final_customer: 1, email: c.email }
        : { legal_personality: 0, name1: partes[0], name2: partes.slice(1).join(' ') || undefined, document1: c.documento,
          icms_tax_payer_type: 9, final_customer: 1, email: c.email });
      clienteId = String(cli.id || '');
      if (!clienteId) throw new Error('a Betalabs não devolveu o cliente');
      const e = c.endereco;
      if (e) await chama(`/api/clients/${clienteId}/addresses`, { zip_code: e.cep, address: e.rua, number: e.numero, complement: e.complemento || undefined,
        neighborhood: e.bairro, city: e.cidade, state: e.uf, country: 'Brasil' });
      const tel = String(c.telefone || p.contato).replace(/\D/g, '');
      await chama(`/api/clients/${clienteId}/telephones`, { ddi: '+55', ddd: tel.slice(0, 2), number: tel.slice(2) });
    }
  } catch (err) {
    situacao = `conferir: ${String(err.message || err).slice(0, 180)}`;
    console.error(JSON.stringify({ evento: 'cliente na Betalabs', pedido: id, erro: situacao }));
  }
  try { await env.DB.prepare('UPDATE pedidos SET betalabs_cliente = ?, betalabs_situacao = ? WHERE id = ?').bind(clienteId, situacao, id).run(); }
  catch (err) { console.error(JSON.stringify({ evento: 'cliente na Betalabs', pedido: id, erro: String(err.message || err) })); }
}

// A loja pergunta em ciclo enquanto o cliente espera (kit.js > acompanhar: a cada 5 s no começo, depois mais devagar,
// cerca de 300 perguntas por hora no máximo). A resposta sai do banco; o Mercado Pago só é consultado de tempos em tempos.
async function situacaoDoPagamento(request, env, ctx, id) {
  if (!(await dentroDoLimite(env, `pagamento:${await chaveIp(request)}`, 1500, 3600))) throw new Recusa(429, 'Muitas consultas seguidas.');
  const p = await env.DB.prepare('SELECT id, pag_pedido, pag_situacao, pag_metodo, valor_kit, qtd_kits, frete, kit_id, kit_nome FROM pedidos WHERE id = ?').bind(id).first();
  if (!p || !p.pag_metodo) throw new Recusa(404, 'Pedido não encontrado.');
  let situacao = p.pag_situacao;
  try { situacao = await conferirPagamento(env, ctx, p); }
  catch (err) { if (!(err instanceof Recusa)) throw err; }   // Mercado Pago fora do ar: responde o que o banco sabe
  return json({ id, situacao, metodo: p.pag_metodo, kit: p.kit_id, kitNome: p.kit_nome, qtd: p.qtd_kits, total: p.valor_kit * p.qtd_kits + p.frete }, 200, cors(request, env));
}

// Webhook do Mercado Pago (cadastrado pelo Adriano em Suas integrações > Webhooks, evento "Order (Mercado Pago)").
// Com o segredo MP_WEBHOOK_SECRET no Worker, confere a assinatura do aviso (cabeçalho x-signature: "ts=...,v1=..."):
// HMAC-SHA256, em hexadecimal, do texto "id:<data.id do endereço, em minúsculas>;request-id:<x-request-id>;ts:<ts>;".
// Mesmo assim não confia no corpo: só pega o id da order e confere na API. Responde 200 em até 22 s, senão eles repetem.
async function assinaturaValida(request, env) {
  const segredo = String(env.MP_WEBHOOK_SECRET || '').trim();
  if (!segredo) return true;   // sem segredo cadastrado, vale só a conferência na API
  const partes = Object.fromEntries((request.headers.get('x-signature') || '').split(',').map(x => x.trim().split('=')).filter(x => x.length === 2));
  if (!partes.ts || !/^[a-f0-9]{64}$/i.test(partes.v1 || '')) return false;
  const idUrl = (new URL(request.url).searchParams.get('data.id') || '').toLowerCase();
  const pedido = request.headers.get('x-request-id') || '';
  const texto = `${idUrl ? `id:${idUrl};` : ''}${pedido ? `request-id:${pedido};` : ''}ts:${partes.ts};`;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return iguais(hex(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(texto))), partes.v1.toLowerCase());
}
async function webhookMercadoPago(request, env, ctx) {
  if (!(await assinaturaValida(request, env))) {
    console.error(JSON.stringify({ evento: 'webhook do Mercado Pago', erro: 'assinatura inválida' }));
    return json({ erro: 'assinatura inválida' }, 401);
  }
  const c = await lerJson(request, 200_000).catch(() => ({}));
  const ordem = String(c.data?.id || new URL(request.url).searchParams.get('data.id') || '');
  if (/^ORD[A-Z0-9]{6,40}$/i.test(ordem)) {
    const p = await env.DB.prepare('SELECT id, pag_pedido, pag_situacao FROM pedidos WHERE pag_pedido IN (?1, ?2)').bind(ordem, ordem.toUpperCase()).first();
    // a conferência segue depois da resposta: o Mercado Pago só precisa saber que o aviso chegou
    if (p) ctx.waitUntil(conferirPagamento(env, ctx, p, { direto: true }).catch(err => console.error(JSON.stringify({ evento: 'webhook do Mercado Pago', pedido: p.id, erro: String(err.message || err) }))));
  }
  return json({ ok: true });
}

// ---------------- Painel: aparelhos ----------------
function lerCookie(request, nome) {
  for (const parte of (request.headers.get('Cookie') || '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim();
  }
  return '';
}
function cookieAparelho(request, valor) {
  const seguro = new URL(request.url).protocol === 'https:' ? ' Secure;' : '';
  return `${COOKIE}=${valor}; Path=/painel; HttpOnly;${seguro} SameSite=Strict; Max-Age=${valor ? 34_560_000 : 0}`;
}
// Pedidos que mudam algo só valem vindos das próprias telas do painel
function conferirOrigem(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin || request.headers.get('X-Painel') !== '1') {
    throw new Recusa(403, 'Pedido recusado.');
  }
}

async function aparelhoDaRequisicao(request, env, ctx) {
  // dentro do ERP o painel abre num quadro de outro site, onde o navegador não manda cookie: a sessão vem num cabeçalho
  const valor = request.headers.get('X-Kits-Sessao') || lerCookie(request, COOKIE);
  const ponto = valor.indexOf('.');
  if (ponto < 1) return null;
  const id = valor.slice(0, ponto), segredo = valor.slice(ponto + 1);
  if (!/^[a-f0-9]{24}$/.test(id) || !/^[a-f0-9]{64}$/.test(segredo)) return null;
  const a = await env.DB.prepare('SELECT id, segredo, codigo, nome, navegador, situacao, criado_em, usado_em FROM aparelhos WHERE id = ?').bind(id).first();
  if (!a || !(await iguais(hex(await sha256(segredo)), a.segredo))) return null;
  const t = Date.now();
  if (a.situacao === 'pendente' && t - Date.parse(a.criado_em) > HORAS_PENDENTE * 3600e3) return null;
  if (a.navegador === NAV_ERP) return t - Date.parse(a.criado_em) > HORAS_ERP * 3600e3 ? null : a;
  if (a.situacao === 'liberado') {
    const ultimo = Date.parse(a.usado_em || a.criado_em);
    if (t - ultimo > DIAS_SEM_USO * 86400e3) return null;
    if (t - ultimo > 3600e3) ctx.waitUntil(env.DB.prepare('UPDATE aparelhos SET usado_em = ? WHERE id = ?').bind(agora(), a.id).run());
  }
  return a;
}

async function pedirAcesso(request, env) {
  const c = await lerJson(request, 2000);
  const nome = texto(c.nome, 40);
  if (nome.length < 2) throw new Recusa(400, 'Dê um nome para este aparelho. Exemplo: Celular do Adriano.');
  if (!(await dentroDoLimite(env, `acesso:${await chaveIp(request)}`, 5, 3600))) {
    throw new Recusa(429, 'Muitos pedidos de acesso seguidos. Espere uma hora e tente de novo.');
  }
  const vencido = new Date(Date.now() - HORAS_PENDENTE * 3600e3).toISOString();
  const [, pend] = await env.DB.batch([
    env.DB.prepare(`DELETE FROM aparelhos WHERE situacao = 'pendente' AND criado_em < ?`).bind(vencido),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM aparelhos WHERE situacao = 'pendente'`),
    env.DB.prepare('DELETE FROM limites WHERE inicio < ?').bind(Math.floor(Date.now() / 1000) - 2 * 86400),
  ]);
  if (pend.results[0].n >= 20) throw new Recusa(429, 'Há muitos pedidos de acesso esperando liberação. Fale com o Adriano.');
  const id = aleatorio(12), segredo = aleatorio(32);
  let codigo = '';
  for (let i = 0; i < 30; i++) {
    codigo = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    if (!(await env.DB.prepare(`SELECT 1 AS x FROM aparelhos WHERE codigo = ? AND situacao = 'pendente'`).bind(codigo).first())) break;
  }
  await env.DB.prepare(
    `INSERT INTO aparelhos (id, segredo, codigo, nome, navegador, situacao, criado_em) VALUES (?, ?, ?, ?, ?, 'pendente', ?)`,
  ).bind(id, hex(await sha256(segredo)), codigo, nome, texto(request.headers.get('User-Agent'), 200), agora()).run();
  return json({ situacao: 'pendente', codigo, nome }, 201, { 'Set-Cookie': cookieAparelho(request, `${id}.${segredo}`) });
}

// ---------------- Painel dentro do ERP ----------------
// O ERP (cafes.bloomingclub.com.br, de outro projeto) não tem servidor: manda o ID token do Firebase de quem está logado.
// Aqui se confere a assinatura do Google, o projeto e a validade, e se a pessoa é membro ativo da equipe
// (membros/{uid}.ativo no Firestore, lido com o próprio token). Em troca sai o endereço do painel com uma sessão de 12 h,
// para o ERP abrir num quadro (iframe). Mesma peça do robô de atendimento (repositório atendimento-ia).
const NAV_ERP = 'ERP', HORAS_ERP = 12;
const JWK_FIREBASE = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let cacheJwk = { ate: 0, chaves: [] };
async function chavesFirebase() {
  if (cacheJwk.ate > Date.now()) return cacheJwk.chaves;
  const r = await fetch(JWK_FIREBASE);
  if (!r.ok) throw new Error(`chaves do Google: HTTP ${r.status}`);
  const idade = Number((r.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  cacheJwk = { ate: Date.now() + Math.min(idade, 21600) * 1000, chaves: (await r.json()).keys || [] };
  return cacheJwk.chaves;
}
const b64bytes = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const deB64 = t => new TextDecoder().decode(b64bytes(t));
async function membroFirebase(env, token) {
  const projeto = env.FIREBASE_PROJETO;
  if (!projeto) throw new Error('FIREBASE_PROJETO não configurado');
  const partes = String(token || '').split('.');
  if (partes.length !== 3) throw new Error('token inválido');
  const cab = JSON.parse(deB64(partes[0])), dados = JSON.parse(deB64(partes[1]));
  if (cab.alg !== 'RS256' || !cab.kid) throw new Error('token inválido');
  const jwk = (await chavesFirebase()).find(k => k.kid === cab.kid);
  if (!jwk) throw new Error('token com chave desconhecida');
  const chave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, b64bytes(partes[2]), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  if (!ok) throw new Error('assinatura do token inválida');
  const t = Math.floor(Date.now() / 1000);
  if (dados.aud !== projeto || dados.iss !== `https://securetoken.google.com/${projeto}`) throw new Error('token de outro projeto');
  if (!(dados.exp > t) || dados.iat > t + 300 || !dados.sub) throw new Error('token vencido');
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${projeto}/databases/(default)/documents/membros/${encodeURIComponent(dados.sub)}`,
    { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error('acesso não liberado');
  if ((await r.json()).fields?.ativo?.booleanValue !== true) throw new Error('acesso não liberado');
}
const origensErp = env => String(env.ERP_ORIGENS || '').split(/[\s,]+/).filter(o => /^https:\/\/[^/]+$/.test(o));
function corsErp(request, env) {
  const origem = request.headers.get('Origin');
  return origem && origensErp(env).includes(origem) ? { 'Access-Control-Allow-Origin': origem, Vary: 'Origin' } : { Vary: 'Origin' };
}
async function sessaoDoErp(request, env) {
  const cab = corsErp(request, env);
  const c = await lerJson(request, 6000);
  try { await membroFirebase(env, c.firebaseToken); }
  catch (e) { console.log(JSON.stringify({ evento: 'sessao ERP recusada', motivo: String(e.message || e) })); return json({ erro: 'Acesso não liberado.' }, 403, cab); }
  const id = aleatorio(12), segredo = aleatorio(32), t = agora();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM aparelhos WHERE navegador = ? AND criado_em < ?`).bind(NAV_ERP, new Date(Date.now() - HORAS_ERP * 3600e3).toISOString()),
    env.DB.prepare(`INSERT INTO aparelhos (id, segredo, codigo, nome, navegador, situacao, criado_em, liberado_em, liberado_por, usado_em) VALUES (?, ?, '', 'Sistema de gestão', ?, 'liberado', ?, ?, 'login do ERP', ?)`)
      .bind(id, hex(await sha256(segredo)), NAV_ERP, t, t, t),
  ]);
  return json({ url: `${new URL(request.url).origin}/painel/#erp=${id}.${segredo}`, validadeHoras: HORAS_ERP }, 201, cab);
}

const sessao = a => (!a || a.situacao === 'bloqueado' ? { situacao: 'sem' }
  : a.situacao === 'pendente' ? { situacao: 'pendente', codigo: a.codigo, nome: a.nome }
    : { situacao: 'liberado', nome: a.nome });

// ---------------- Painel: dados ----------------
async function dadosDoPainel(request, env, aparelho) {
  const base = new URL(request.url).origin;
  const [rp, rk, ri, rped, rap, raj, rof, rtx] = await env.DB.batch([
    env.DB.prepare(`SELECT id, nome, categoria, preco, custo, foto, foto_fixa, moagem FROM produtos WHERE apagado_em IS NULL ORDER BY nome COLLATE NOCASE`),
    env.DB.prepare(
      `SELECT k.id, k.nome, k.texto, k.selo, k.adicional, k.foto, k.moagem, k.na_loja, f.largura, f.altura
         FROM kits k LEFT JOIN fotos f ON f.id = k.foto WHERE k.apagado_em IS NULL ORDER BY k.ordem, k.nome COLLATE NOCASE`),
    env.DB.prepare(`SELECT ki.kit_id, ki.produto_id, ki.tipo, ki.qtd, ki.retiravel FROM kit_itens ki JOIN kits k ON k.id = ki.kit_id WHERE k.apagado_em IS NULL ORDER BY ki.kit_id, ki.ordem`),
    env.DB.prepare(`SELECT id, criado_em, nome, contato, kit_id, kit_nome, mudou, detalhe, qtd_kits, valor_kit, situacao, teste, pag_metodo, pag_situacao, frete, pago_em, betalabs_situacao FROM pedidos ORDER BY criado_em DESC LIMIT 300`),
    env.DB.prepare(`SELECT id, codigo, nome, navegador, situacao, criado_em, liberado_em, liberado_por, usado_em FROM aparelhos WHERE situacao != 'bloqueado' AND navegador != '${NAV_ERP}' ORDER BY criado_em`),
    env.DB.prepare(`SELECT chave, valor FROM ajustes`),
    env.DB.prepare(`SELECT produto_id FROM oferta ORDER BY ordem`),
    env.DB.prepare(`SELECT chave, valor FROM textos WHERE chave IN ('oferta_titulo', 'oferta_sub', 'cartao_modelos')`),
  ]);
  const porKit = new Map();
  for (const l of ri.results) (porKit.get(l.kit_id) || porKit.set(l.kit_id, []).get(l.kit_id)).push(l);
  const limite = Date.now() - HORAS_PENDENTE * 3600e3;
  const site = await fotosDoSite(env, base);
  return json({
    lugares: LUGARES.map(l => ({ ...l, padrao: l.padrao ? `${env.LOJA_URL}/${l.padrao}` : '' })),
    site,
    loja: env.LOJA_URL,
    aparelho: { id: aparelho.id, nome: aparelho.nome },
    categorias: CATEGORIAS,
    moagens: MOAGENS,
    taxas: Object.fromEntries(raj.results.filter(a => a.chave === 'imposto' || a.chave === 'cartao').map(a => [a.chave, a.valor])),
    cartao: { ligado: !!raj.results.find(a => a.chave === 'cartao_ligado')?.valor, modelos: CARTOES,
      ativos: String(rtx.results.find(x => x.chave === 'cartao_modelos')?.valor || '').split(',').filter(id => modeloDoCartao(id)) },
    oferta: { ligada: !!raj.results.find(a => a.chave === 'oferta_ligada')?.valor, produtos: rof.results.map(o => o.produto_id),
      titulo: rtx.results.find(x => x.chave === 'oferta_titulo')?.valor || '', sub: rtx.results.find(x => x.chave === 'oferta_sub')?.valor || '' },
    produtos: rp.results.map(p => ({ id: p.id, nome: p.nome, categoria: p.categoria, preco: p.preco, custo: p.custo, foto: p.foto || '', fotoUrl: fotoDoProduto(env, base, p), moagem: !!p.moagem })),
    kits: rk.results.map(k => {
      const ls = porKit.get(k.id) || [];
      return {
        id: k.id, nome: k.nome, texto: k.texto, selo: k.selo, adicional: k.adicional, moagem: k.moagem, naLoja: !!k.na_loja,
        foto: k.foto || '', fotoUrl: k.foto ? urlFoto(base, k.foto) : '', largura: k.largura || 0, altura: k.altura || 0,
        itens: ls.filter(l => l.tipo === 'item').map(l => ({ produto: l.produto_id, qtd: l.qtd, retiravel: !!l.retiravel })),
        opcionais: ls.filter(l => l.tipo === 'opcional').map(l => ({ produto: l.produto_id, max: l.qtd })),
      };
    }),
    pedidos: rped.results.map(p => ({ ...p, mudou: !!p.mudou, teste: !!p.teste, detalhe: JSON.parse(p.detalhe) })),
    aparelhos: rap.results
      .filter(a => a.situacao === 'liberado' || Date.parse(a.criado_em) > limite)
      .map(a => ({ id: a.id, nome: a.nome, navegador: a.navegador, situacao: a.situacao, codigo: a.situacao === 'pendente' ? a.codigo : '', criadoEm: a.criado_em, usadoEm: a.usado_em || a.liberado_em || '', este: a.id === aparelho.id })),
  });
}

// ---------------- Painel: fotos ----------------
function tipoDaFoto(b) {
  if (b.length > 12 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A) return 'image/png';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return '';
}
async function receberFoto(request, env) {
  const bytes = await lerCorpo(request, FOTO_MAX);
  const tipo = tipoDaFoto(bytes);
  if (!tipo) throw new Recusa(400, 'Esse arquivo não é uma foto (JPG, PNG ou WebP).');
  const id = hex(await sha256(bytes)).slice(0, 24);
  await env.DB.prepare('INSERT OR IGNORE INTO fotos (id, tipo, largura, altura, tamanho, dados, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, tipo, inteiro(request.headers.get('X-Largura'), 0, 20000, 0), inteiro(request.headers.get('X-Altura'), 0, 20000, 0), bytes.byteLength, bytes.buffer, agora()).run();
  return json({ id, url: urlFoto(new URL(request.url).origin, id) }, 201);
}
// Apaga fotos que ninguém usa mais (as de menos de um dia ficam: podem estar num cadastro ainda aberto)
const limparFotos = env => env.DB.prepare(
  `DELETE FROM fotos WHERE criado_em < ?
     AND id NOT IN (SELECT foto FROM kits WHERE foto IS NOT NULL)
     AND id NOT IN (SELECT foto FROM produtos WHERE foto IS NOT NULL)
     AND id NOT IN (SELECT foto FROM fotos_site)`,
).bind(new Date(Date.now() - 86400e3).toISOString());

async function conferirFoto(env, id) {
  if (!id) return null;
  if (!ID_FOTO.test(String(id)) || !(await env.DB.prepare('SELECT 1 AS x FROM fotos WHERE id = ?').bind(id).first())) {
    throw new Recusa(400, 'A foto não chegou ao servidor. Escolha a foto de novo.');
  }
  return id;
}

// ---------------- Painel: imposto e taxa do cartão (margem dos kits) ----------------
// Em centésimos de ponto percentual (390 = 3,90%). Só o painel usa, para mostrar a margem.
async function salvarTaxas(request, env, aparelho) {
  const c = await lerJson(request);
  const t = agora(), comandos = [];
  for (const [chave, nome] of [['imposto', 'imposto'], ['cartao', 'taxa do cartão']]) {
    if (!Object.prototype.hasOwnProperty.call(c, chave)) continue;
    const valor = inteiro(c[chave], 0, 5000, 0);
    comandos.push(env.DB.prepare('INSERT INTO ajustes (chave, valor, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(chave) DO UPDATE SET valor = ?2, atualizado_em = ?3, atualizado_por = ?4')
      .bind(chave, valor, t, aparelho.nome), registro(env, aparelho.nome, nome, 'margem dos kits', `${valor / 100}%`));
  }
  if (!comandos.length) throw new Recusa(400, 'Nada para salvar.');
  await env.DB.batch(comandos);
  return json({ ok: true });
}

// ---------------- Painel: janela "Quer incluir?" ----------------
async function salvarOferta(request, env, aparelho) {
  const c = await lerJson(request, 2_000);
  const ids = [...new Set((Array.isArray(c.produtos) ? c.produtos : []).map(String))].slice(0, MAX_OFERTA);
  const validos = ids.length
    ? (await env.DB.prepare(`SELECT id, nome FROM produtos WHERE apagado_em IS NULL AND preco > 0 AND id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results
    : [];
  const nomes = new Map(validos.map(p => [p.id, p.nome]));
  const lista = ids.filter(id => nomes.has(id));
  const ligada = !!c.ligada;
  if (ligada && !lista.length) throw new Recusa(400, 'Escolha pelo menos um produto com preço para ligar a janela.');
  const t = agora();
  const salvarTexto = (chave, v) => env.DB.prepare(`INSERT INTO textos (chave, valor, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(chave) DO UPDATE SET valor = ?2, atualizado_em = ?3, atualizado_por = ?4`).bind(chave, v, t, aparelho.nome);
  await env.DB.batch([
    salvarTexto('oferta_titulo', texto(c.titulo, 60)),
    salvarTexto('oferta_sub', texto(c.sub, 140)),
    env.DB.prepare('DELETE FROM oferta'),
    ...lista.map((id, i) => env.DB.prepare('INSERT INTO oferta (produto_id, ordem) VALUES (?, ?)').bind(id, i)),
    env.DB.prepare(`INSERT INTO ajustes (chave, valor, atualizado_em, atualizado_por) VALUES ('oferta_ligada', ?1, ?2, ?3)
                    ON CONFLICT(chave) DO UPDATE SET valor = ?1, atualizado_em = ?2, atualizado_por = ?3`).bind(ligada ? 1 : 0, t, aparelho.nome),
    registro(env, aparelho.nome, ligada ? 'janela ligada' : 'janela desligada', 'janela antes de fechar', lista.map(id => nomes.get(id)).join(', ')),
  ]);
  return json({ ok: true });
}

// ---------------- Painel: cartão pronto ----------------
async function salvarCartao(request, env, aparelho) {
  const c = await lerJson(request, 2_000);
  const pedidos = new Set((Array.isArray(c.modelos) ? c.modelos : []).map(String));
  const lista = CARTOES.filter(m => pedidos.has(m.id));
  const ligado = !!c.ligado;
  if (ligado && !lista.length) throw new Recusa(400, 'Escolha pelo menos um modelo para ligar o cartão pronto.');
  const t = agora();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO textos (chave, valor, atualizado_em, atualizado_por) VALUES ('cartao_modelos', ?1, ?2, ?3)
                    ON CONFLICT(chave) DO UPDATE SET valor = ?1, atualizado_em = ?2, atualizado_por = ?3`).bind(lista.map(m => m.id).join(','), t, aparelho.nome),
    env.DB.prepare(`INSERT INTO ajustes (chave, valor, atualizado_em, atualizado_por) VALUES ('cartao_ligado', ?1, ?2, ?3)
                    ON CONFLICT(chave) DO UPDATE SET valor = ?1, atualizado_em = ?2, atualizado_por = ?3`).bind(ligado ? 1 : 0, t, aparelho.nome),
    registro(env, aparelho.nome, ligado ? 'cartão pronto ligado' : 'cartão pronto desligado', 'cartão impresso', lista.map(m => m.nome).join(', ')),
  ]);
  return json({ ok: true });
}

// ---------------- Painel: produtos ----------------
async function salvarProduto(request, env, ctx, aparelho, id) {
  if (!ID_PRODUTO.test(id)) throw new Recusa(400, 'Produto inválido.');
  const c = await lerJson(request);
  const antigo = await env.DB.prepare('SELECT id, nome, categoria, preco, custo, foto, moagem, apagado_em FROM produtos WHERE id = ?').bind(id).first();
  const tem = campo => Object.prototype.hasOwnProperty.call(c, campo);
  const nome = tem('nome') ? texto(c.nome, 80) : antigo?.nome || '';
  if (!nome) throw new Recusa(400, 'Digite o nome do produto.');
  const categoria = tem('categoria') ? c.categoria : antigo?.categoria;
  if (!CATEGORIAS.includes(categoria)) throw new Recusa(400, 'Escolha a categoria.');
  const preco = tem('preco') ? inteiro(c.preco, 0, 10_000_000, 0) : antigo?.preco || 0;
  const custo = tem('custo') ? inteiro(c.custo, 0, 10_000_000, 0) : antigo?.custo || 0;
  const fotoId = tem('foto') ? await conferirFoto(env, c.foto) : antigo?.foto || null;
  const moagem = (tem('moagem') ? !!c.moagem : !!antigo?.moagem) ? 1 : 0;
  const t = agora();
  const comandos = [antigo
    ? env.DB.prepare('UPDATE produtos SET nome = ?, categoria = ?, preco = ?, custo = ?, foto = ?, moagem = ?, apagado_em = NULL, atualizado_em = ?, atualizado_por = ? WHERE id = ?')
      .bind(nome, categoria, preco, custo, fotoId, moagem, t, aparelho.nome, id)
    : env.DB.prepare('INSERT INTO produtos (id, nome, categoria, preco, custo, foto, moagem, criado_em, atualizado_em, atualizado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, nome, categoria, preco, custo, fotoId, moagem, t, t, aparelho.nome)];
  if (!antigo) comandos.push(registro(env, aparelho.nome, 'produto novo', nome, `preço ${preco}`));
  else if (antigo.preco !== preco) comandos.push(registro(env, aparelho.nome, 'preço do produto', nome, `${antigo.preco} > ${preco}`));
  else if (antigo.nome !== nome) comandos.push(registro(env, aparelho.nome, 'nome do produto', nome, `era ${antigo.nome}`));
  if (antigo && antigo.custo !== custo) comandos.push(registro(env, aparelho.nome, 'custo do produto', nome, `${antigo.custo} > ${custo}`));
  await env.DB.batch(comandos);
  if (antigo && antigo.foto !== fotoId) ctx.waitUntil(limparFotos(env).run());
  return json({ ok: true });
}

async function apagarProduto(env, aparelho, id) {
  const p = await env.DB.prepare('SELECT nome FROM produtos WHERE id = ? AND apagado_em IS NULL').bind(id).first();
  if (!p) throw new Recusa(404, 'Produto não encontrado.');
  const uso = await env.DB.prepare(
    `SELECT DISTINCT k.nome FROM kit_itens ki JOIN kits k ON k.id = ki.kit_id WHERE ki.produto_id = ? AND k.apagado_em IS NULL ORDER BY k.nome`,
  ).bind(id).all();
  if (uso.results.length) throw new Recusa(409, `Este produto está em: ${uso.results.map(k => k.nome).join(', ')}. Tire dos kits antes de excluir.`);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM kit_itens WHERE produto_id = ?').bind(id),   // sobras de kits já excluídos
    env.DB.prepare('DELETE FROM oferta WHERE produto_id = ?').bind(id),
    env.DB.prepare('UPDATE produtos SET apagado_em = ?, atualizado_por = ? WHERE id = ?').bind(agora(), aparelho.nome, id),
    registro(env, aparelho.nome, 'produto excluído', p.nome),
  ]);
  return json({ ok: true });
}

// ---------------- Painel: kits ----------------
const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const slug = nome => semAcento(nome).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'kit';

async function salvarKit(request, env, ctx, aparelho, idPedido) {
  const c = await lerJson(request, 40_000);
  const nome = texto(c.nome, 80);
  if (!nome) throw new Recusa(400, 'Digite o nome do kit.');
  const descricao = texto(c.texto, 600);
  const selo = texto(c.selo, 40);
  const adicional = inteiro(c.adicional, 0, 10_000_000, 0);
  const fotoId = await conferirFoto(env, c.foto);
  const moagem = moagemValida(c.moagem) ? c.moagem : '';
  const naLoja = c.naLoja ? 1 : 0;

  // Produtos do kit: confere se existem, junta repetidos e limita as quantidades
  const validos = new Set((await env.DB.prepare('SELECT id FROM produtos WHERE apagado_em IS NULL').all()).results.map(p => p.id));
  const itens = new Map(), opcionais = new Map();
  for (const i of Array.isArray(c.itens) ? c.itens.slice(0, 40) : []) {
    if (!validos.has(i?.produto) || itens.has(i.produto)) continue;
    itens.set(i.produto, { qtd: inteiro(i.qtd, 1, 99, 1), retiravel: i.retiravel ? 1 : 0 });
  }
  for (const o of Array.isArray(c.opcionais) ? c.opcionais.slice(0, 40) : []) {
    if (!validos.has(o?.produto) || opcionais.has(o.produto)) continue;
    opcionais.set(o.produto, { qtd: inteiro(o.max, 1, 99, 1) });
  }

  let id = idPedido;
  let antigo = null;
  if (id) {
    antigo = await env.DB.prepare('SELECT id, nome, adicional, foto, na_loja FROM kits WHERE id = ? AND apagado_em IS NULL').bind(id).first();
    if (!antigo) throw new Recusa(404, 'Kit não encontrado.');
  } else {
    // Endereço do kit na loja: sai do nome na criação e não muda mais (links já enviados continuam valendo)
    const baseId = slug(nome);
    const usados = new Set((await env.DB.prepare('SELECT id FROM kits WHERE id = ?1 OR id LIKE ?2').bind(baseId, `${baseId}-%`).all()).results.map(k => k.id));
    id = baseId;
    for (let n = 2; usados.has(id); n++) id = `${baseId}-${n}`;
  }
  const t = agora();
  const comandos = [antigo
    ? env.DB.prepare('UPDATE kits SET nome = ?, texto = ?, selo = ?, adicional = ?, foto = ?, moagem = ?, na_loja = ?, atualizado_em = ?, atualizado_por = ? WHERE id = ?')
      .bind(nome, descricao, selo, adicional, fotoId, moagem, naLoja, t, aparelho.nome, id)
    : env.DB.prepare(
      `INSERT INTO kits (id, nome, texto, selo, adicional, foto, moagem, na_loja, ordem, criado_em, atualizado_em, atualizado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM kits), ?, ?, ?)`)
      .bind(id, nome, descricao, selo, adicional, fotoId, moagem, naLoja, t, t, aparelho.nome),
  env.DB.prepare('DELETE FROM kit_itens WHERE kit_id = ?').bind(id)];
  // Todas as linhas do kit entram numa consulta só (lista em JSON), para caber no limite de consultas do plano gratuito
  const linhas = [
    ...[...itens].map(([p, v]) => ({ p, t: 'item', q: v.qtd, r: v.retiravel })),
    ...[...opcionais].map(([p, v]) => ({ p, t: 'opcional', q: v.qtd, r: 0 })),
  ];
  if (linhas.length) {
    comandos.push(env.DB.prepare(
      `INSERT INTO kit_itens (kit_id, produto_id, tipo, qtd, retiravel, ordem)
       SELECT ?1, json_extract(value, '$.p'), json_extract(value, '$.t'), json_extract(value, '$.q'), json_extract(value, '$.r'), key FROM json_each(?2)`,
    ).bind(id, JSON.stringify(linhas)));
  }
  if (!antigo) comandos.push(registro(env, aparelho.nome, 'kit novo', nome, `adicional ${adicional}`));
  else {
    if (antigo.adicional !== adicional) comandos.push(registro(env, aparelho.nome, 'adicional do kit', nome, `${antigo.adicional} > ${adicional}`));
    if (!!antigo.na_loja !== !!naLoja) comandos.push(registro(env, aparelho.nome, naLoja ? 'kit ligado na loja' : 'kit desligado da loja', nome));
  }
  await env.DB.batch(comandos);
  if (antigo && antigo.foto !== fotoId) ctx.waitUntil(limparFotos(env).run());
  return json({ ok: true, id }, antigo ? 200 : 201);
}

async function apagarKit(env, aparelho, id) {
  const k = await env.DB.prepare('SELECT nome FROM kits WHERE id = ? AND apagado_em IS NULL').bind(id).first();
  if (!k) throw new Recusa(404, 'Kit não encontrado.');
  await env.DB.batch([
    env.DB.prepare('UPDATE kits SET apagado_em = ?, na_loja = 0, atualizado_por = ? WHERE id = ?').bind(agora(), aparelho.nome, id),
    registro(env, aparelho.nome, 'kit excluído', k.nome),
  ]);
  return json({ ok: true });
}

async function ordenarKits(request, env) {
  const c = await lerJson(request);
  const ids = (Array.isArray(c.ids) ? c.ids : []).filter(i => typeof i === 'string' && ID_KIT.test(i)).slice(0, 200);
  if (ids.length) {
    await env.DB.prepare(
      `UPDATE kits SET ordem = (SELECT key + 1 FROM json_each(?1) WHERE value = kits.id) WHERE id IN (SELECT value FROM json_each(?1))`,
    ).bind(JSON.stringify(ids)).run();
  }
  return json({ ok: true });
}

// ---------------- Painel: rotas ----------------
async function painel(request, env, ctx, rota, metodo) {
  if (metodo !== 'GET') conferirOrigem(request);
  const aparelho = await aparelhoDaRequisicao(request, env, ctx);
  if (rota === 'sessao' && metodo === 'GET') return json(sessao(aparelho));
  if (rota === 'aparelhos' && metodo === 'POST') return pedirAcesso(request, env);
  if (!aparelho || aparelho.situacao !== 'liberado') throw new Recusa(401, 'Este aparelho não tem acesso ao painel.');

  if (rota === 'dados' && metodo === 'GET') return dadosDoPainel(request, env, aparelho);
  if (rota === 'fotos' && metodo === 'POST') return receberFoto(request, env);
  if (rota === 'kits' && metodo === 'POST') return salvarKit(request, env, ctx, aparelho, null);
  if (rota === 'kits/ordem' && metodo === 'POST') return ordenarKits(request, env);
  if (rota === 'taxas' && metodo === 'PUT') return salvarTaxas(request, env, aparelho);
  if (rota === 'oferta' && metodo === 'PUT') return salvarOferta(request, env, aparelho);
  if (rota === 'cartao' && metodo === 'PUT') return salvarCartao(request, env, aparelho);
  if (rota === 'sair' && metodo === 'POST') {
    await env.DB.prepare(`UPDATE aparelhos SET situacao = 'bloqueado' WHERE id = ?`).bind(aparelho.id).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookieAparelho(request, '') });
  }

  let m;
  if ((m = rota.match(/^produtos\/([^/]+)$/))) {
    if (metodo === 'PUT') return salvarProduto(request, env, ctx, aparelho, m[1]);
    if (metodo === 'DELETE') return apagarProduto(env, aparelho, m[1]);
  }
  if ((m = rota.match(/^kits\/([^/]+)$/)) && ID_KIT.test(m[1])) {
    if (metodo === 'PUT') return salvarKit(request, env, ctx, aparelho, m[1]);
    if (metodo === 'DELETE') return apagarKit(env, aparelho, m[1]);
  }
  if ((m = rota.match(/^site\/([a-zA-Z0-9]+)$/)) && LUGAR[m[1]]) {
    const lugar = LUGAR[m[1]];
    if (metodo === 'PUT') {   // troca a foto do lugar
      const c = await lerJson(request, 500);
      const foto = await conferirFoto(env, c.foto);
      if (!foto) throw new Recusa(400, 'Escolha a foto.');
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO fotos_site (lugar, foto, atualizado_em, atualizado_por) VALUES (?, ?, ?, ?)
                        ON CONFLICT(lugar) DO UPDATE SET foto = excluded.foto, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por`).bind(lugar.id, foto, agora(), aparelho.nome),
        registro(env, aparelho.nome, 'foto do site', lugar.nome),
      ]);
      ctx.waitUntil(limparFotos(env).run());
      return json({ ok: true });
    }
    if (metodo === 'DELETE') {   // volta à foto padrão do site
      await env.DB.batch([
        env.DB.prepare('DELETE FROM fotos_site WHERE lugar = ?').bind(lugar.id),
        registro(env, aparelho.nome, 'foto do site voltou à padrão', lugar.nome),
      ]);
      ctx.waitUntil(limparFotos(env).run());
      return json({ ok: true });
    }
  }
  if ((m = rota.match(/^pedidos\/([a-f0-9-]{36})$/))) {
    if (metodo === 'PATCH') {
      const c = await lerJson(request, 500);
      const situacao = c.situacao === 'atendido' ? 'atendido' : 'novo';
      await env.DB.prepare('UPDATE pedidos SET situacao = ? WHERE id = ?').bind(situacao, m[1]).run();
      return json({ ok: true });
    }
    if (metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM pedidos WHERE id = ?').bind(m[1]).run();
      return json({ ok: true });
    }
  }
  if ((m = rota.match(/^aparelhos\/([a-f0-9]{24})(\/liberar)?$/))) {
    const alvo = await env.DB.prepare('SELECT id, nome, situacao, criado_em FROM aparelhos WHERE id = ?').bind(m[1]).first();
    if (!alvo) throw new Recusa(404, 'Aparelho não encontrado.');
    if (m[2] && metodo === 'POST') {
      if (alvo.situacao !== 'pendente' || Date.now() - Date.parse(alvo.criado_em) > HORAS_PENDENTE * 3600e3) throw new Recusa(409, 'Esse pedido de acesso não está mais esperando.');
      const t = agora();
      await env.DB.batch([
        env.DB.prepare(`UPDATE aparelhos SET situacao = 'liberado', liberado_em = ?, liberado_por = ?, usado_em = ? WHERE id = ?`).bind(t, aparelho.nome, t, alvo.id),
        registro(env, aparelho.nome, 'aparelho liberado', alvo.nome),
      ]);
      return json({ ok: true });
    }
    if (!m[2] && metodo === 'DELETE') {
      if (alvo.situacao === 'liberado') {
        const outros = await env.DB.prepare(`SELECT COUNT(*) AS n FROM aparelhos WHERE situacao = 'liberado' AND navegador != '${NAV_ERP}' AND id != ?`).bind(alvo.id).first();
        if (!outros.n) throw new Recusa(409, 'Este é o único aparelho liberado. Libere outro antes de tirar o acesso deste.');
      }
      await env.DB.batch([
        env.DB.prepare(`UPDATE aparelhos SET situacao = 'bloqueado' WHERE id = ?`).bind(alvo.id),
        registro(env, aparelho.nome, 'acesso retirado', alvo.nome),
      ]);
      return json({ ok: true }, 200, alvo.id === aparelho.id ? { 'Set-Cookie': cookieAparelho(request, '') } : {});
    }
  }
  throw new Recusa(404, 'Não encontrado.');
}

async function rotear(request, env, ctx) {
  const url = new URL(request.url);
  const caminho = url.pathname, metodo = request.method;
  if (caminho.startsWith('/api/')) {
    if (caminho === '/api/erp/sessao') {
      if (metodo === 'OPTIONS') return new Response(null, { status: 204, headers: { ...corsErp(request, env), 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
      if (metodo === 'POST') return sessaoDoErp(request, env);
    }
    if (metodo === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors(request, env), 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (caminho === '/api/catalogo' && metodo === 'GET') return catalogo(request, env);
    const m = caminho.match(/^\/api\/foto\/([a-f0-9]{24})(?:\.(?:webp|jpg|png))?$/);
    if (m && (metodo === 'GET' || metodo === 'HEAD')) return foto(env, m[1]);
    if (caminho === '/api/pedidos' && metodo === 'POST') return criarPedido(request, env);
    if (caminho === '/api/pagamentos' && metodo === 'POST') return criarPagamento(request, env, ctx);
    const mp = caminho.match(/^\/api\/pagamentos\/([a-f0-9-]{36})(\/cancelar)?$/);
    if (mp && !mp[2] && metodo === 'GET') return situacaoDoPagamento(request, env, ctx, mp[1]);
    if (mp && mp[2] && metodo === 'POST') return cancelarPagamento(request, env, ctx, mp[1]);
    if (caminho === '/api/mercadopago/webhook' && metodo === 'POST') return webhookMercadoPago(request, env, ctx);
    throw new Recusa(404, 'Não encontrado.');
  }
  if (caminho.startsWith('/painel/api/')) return painel(request, env, ctx, caminho.slice('/painel/api/'.length), metodo);
  if (caminho === '/') return Response.redirect(`${url.origin}/painel/`, 302);
  return new Response('Não encontrado.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

export default {
  // Conferência agendada dos pagamentos (wrangler.jsonc > triggers)
  async scheduled(controller, env, ctx) {
    try { await conferenciaAgendada(env, ctx); }
    catch (err) { console.error(JSON.stringify({ message: 'erro na conferência agendada', error: err instanceof Error ? err.message : String(err) })); }
  },
  async fetch(request, env, ctx) {
    try {
      return await rotear(request, env, ctx);
    } catch (err) {
      const publico = new URL(request.url).pathname.startsWith('/api/') ? cors(request, env) : {};
      if (err instanceof Recusa) return json({ erro: err.message }, err.status, publico);
      console.error(JSON.stringify({ message: 'erro no servidor dos kits', error: err instanceof Error ? err.message : String(err), path: new URL(request.url).pathname, method: request.method }));
      return json({ erro: 'Não deu certo agora. Tente de novo em instantes.' }, 500, publico);
    }
  },
};
