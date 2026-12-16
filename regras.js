// Regra de preço dos kits. Um arquivo só, usado pela loja (kit.js) e pelo servidor (servidor/src/index.js),
// para o valor mostrado ao cliente e o valor gravado no pedido nunca saírem diferentes.
// Todos os valores em centavos (números inteiros).
//
// Como funciona (Adriano, 15/12/2026): o preço do kit é a soma do preço avulso dos itens (qtd × preço), com a montagem
// embutida no preço avulso; o adicional do kit fica em zero no painel (o campo segue na conta, para não quebrar nada).
// O cliente pode mudar o kit só no que o cadastro permite:
//   - retirar um item marcado como "o cliente pode retirar": desconta o preço avulso do produto;
//   - incluir um opcional do kit: soma o preço avulso do produto.
// Assim o valor nunca fica abaixo do adicional mais o que sobrou no kit.

export const MAX_KITS = 9999;      // quantos kits iguais num pedido
export const MAX_POR_ITEM = 99;    // teto de segurança por produto

const inteiro = (v, min, max) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

// Preço do kit montado: adicional + soma de qtd × preço avulso de cada item.
// itens: [{ qtd, preco }]; null quando algum item está sem preço avulso (o kit não pode ir para a loja).
export function precoDoKit(adicional, itens) {
  if (!itens.length || itens.some(i => !(i.preco > 0))) return null;
  return (Number(adicional) || 0) + itens.reduce((t, i) => t + i.qtd * i.preco, 0);
}

// kit: { preco, itens: [{ id, qtd, retiravel, preco }], opcionais: [{ id, max, preco }] }
// escolha: { itens: { [id]: quantas unidades ficam de um item retirável }, extras: { [id]: quantas unidades de um opcional } }
// Devolve a escolha limpa: só o que o cadastro permite, dentro dos limites.
export function normalizarEscolha(kit, escolha) {
  const itens = {}, extras = {};
  for (const i of kit.itens || []) {
    if (!i.retiravel) continue;
    const pedido = escolha?.itens?.[i.id];
    itens[i.id] = pedido == null ? i.qtd : inteiro(pedido, 0, i.qtd);
  }
  for (const o of kit.opcionais || []) {
    const q = inteiro(escolha?.extras?.[o.id] ?? 0, 0, Math.min(o.max, MAX_POR_ITEM));
    if (q > 0) extras[o.id] = q;
  }
  return { itens, extras };
}

// Valor de um kit com a escolha do cliente.
export function valorDoKit(kit, escolha) {
  const e = normalizarEscolha(kit, escolha);
  let retirado = 0, incluido = 0, mudou = false;
  for (const i of kit.itens || []) {
    if (!i.retiravel) continue;
    const fora = i.qtd - e.itens[i.id];
    if (fora > 0) { retirado += fora * i.preco; mudou = true; }
  }
  for (const o of kit.opcionais || []) {
    const q = e.extras[o.id] || 0;
    if (q > 0) { incluido += q * o.preco; mudou = true; }
  }
  return { valor: Math.max(0, kit.preco - retirado + incluido), retirado, incluido, mudou, escolha: e };
}

// Janela "Quer incluir?" antes de fechar (Adriano, 14/12): os produtos ligados no painel entram como opcionais do kit,
// pelo preço avulso, para a conta da loja e a do servidor serem a mesma. oferta: [{ id, nome, preco, moagem, foto }]
export const MAX_OFERTA = 3;
export function comOferta(kit, oferta) {
  if (!kit || !oferta?.length) return kit;
  const ja = new Set((kit.opcionais || []).map(o => o.id));
  const novos = oferta.filter(o => o.preco > 0 && !ja.has(o.id))
    .map(o => ({ id: o.id, nome: o.nome, max: MAX_POR_ITEM, preco: o.preco, moagem: !!o.moagem, foto: o.foto || '', oferta: true }));
  return novos.length ? { ...kit, opcionais: [...(kit.opcionais || []), ...novos] } : kit;
}

// Lista final do que vai no kit: [{ id, nome, qtd, moagem (true/false), aMais, extra }]
//   aMais = quantas unidades o cliente acrescentou; extra = o produto nem vinha no kit (entrou só como opcional)
export function itensFinais(kit, escolha) {
  const e = normalizarEscolha(kit, escolha);
  const lista = [];
  for (const i of kit.itens || []) {
    const qtd = i.retiravel ? e.itens[i.id] : i.qtd;
    if (qtd > 0) lista.push({ id: i.id, nome: i.nome, qtd, moagem: !!i.moagem, aMais: 0, extra: false });
  }
  for (const o of kit.opcionais || []) {
    const qtd = e.extras[o.id] || 0;
    if (!qtd) continue;
    const ja = lista.find(l => l.id === o.id);
    if (ja) { ja.qtd += qtd; ja.aMais += qtd; }
    else lista.push({ id: o.id, nome: o.nome, qtd, moagem: !!o.moagem, aMais: qtd, extra: true });
  }
  return lista;
}

// Texto de uma linha do pedido (WhatsApp, painel): "3× Café Especial 250g · Moagem Média (Coado, Filtro) · 2 a mais"
export function linhaDoPedido(l, moagem = '') {
  return `${l.qtd}× ${l.nome}${moagem ? ` · ${moagem}` : ''}${l.extra ? ' · acrescentado' : l.aMais ? ` · ${l.aMais} a mais` : ''}`;
}

// O que o cliente tirou: [{ id, nome, qtd }]
export function itensRetirados(kit, escolha) {
  const e = normalizarEscolha(kit, escolha);
  return (kit.itens || [])
    .filter(i => i.retiravel && e.itens[i.id] < i.qtd)
    .map(i => ({ id: i.id, nome: i.nome, qtd: i.qtd - e.itens[i.id] }));
}

export const MOAGENS = [
  { nome: 'Torrado em Grãos', curto: 'Em grãos' },
  { nome: 'Moagem Fina (Espresso e Moka)', curto: 'Fina' },
  { nome: 'Moagem Média (Coado, Filtro)', curto: 'Média' },
  { nome: 'Moagem Grossa (Prensa Francesa)', curto: 'Grossa' },
];
export const MOAGEM_PADRAO = 'Moagem Média (Coado, Filtro)';
export const moagemValida = m => MOAGENS.some(x => x.nome === m);

// Frete (Adriano, 15/12/2026): Erechim e retirada sem frete; outra cidade, R$ 30 fixos por pedido.
// "combinar" não tem valor fechado (null): a entrega a equipe combina pelo WhatsApp. Combinar a entrega não é combinar
// o pagamento (Adriano, 16/12/2026): o cliente paga os kits no site, sem frete, e a equipe chama para acertar a entrega.
export const FRETE = { local: 0, retirar: 0, envio: 3000 };
export const freteDaEntrega = tipo => (Object.prototype.hasOwnProperty.call(FRETE, tipo) ? FRETE[tipo] : null);
export const freteNoPagamento = tipo => freteDaEntrega(tipo) ?? 0;

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const dinheiro = centavos => brl.format((Number(centavos) || 0) / 100);

// Modelos do cartão impresso (A6, 105 × 148 mm), criados pelo Claude e aprovados pelo Adriano (15/12/2026, Natal).
// Só a equipe usa: o cliente preenche Para, De e a mensagem na loja, sem escolher nem ver o cartão (Adriano, 15/12);
// no painel, cada pedido com cartão baixa o PDF no modelo escolhido ali. O painel recebe esta lista pelo servidor.
// Se o cartão pronto está ligado e quais modelos aparecem no pedido: Ajustes do painel. Arte de impressão:
// servidor/publico/painel/cartoes/<id>.jpg. arte: tamanho da ilustração no cartão, em px de 397 × 559 (o A6 a
// 96 px/pol.), e topo: distância da moldura de dentro até a ilustração. Novo modelo: um item aqui e a arte na pasta.
export const CARTOES = [
  { id: 'natal-pendurado', nome: 'Natal · Ramo pendurado', titulo: 'Feliz Natal', arte: { w: 108, h: 190, topo: 0 } },
  { id: 'natal-cruzados', nome: 'Natal · Ramos cruzados', titulo: 'Feliz Natal', arte: { w: 137, h: 190, topo: 10 } },
];
export const modeloDoCartao = id => CARTOES.find(c => c.id === id) || null;
