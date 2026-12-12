// Conferência da regra de preço dos kits (regras.js, usada pela loja e pelo servidor).
// Rodar: npm run teste (dentro de servidor/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { valorDoKit, normalizarEscolha, itensFinais, itensRetirados, linhaDoPedido, moagemValida } from '../../regras.js';

const kit = {
  preco: 18990,
  itens: [
    { id: 'caixa', nome: 'Caixa', qtd: 1, retiravel: false },
    { id: 'cafe', nome: 'Café', qtd: 2, retiravel: false, moagem: true },
    { id: 'xicara', nome: 'Xícara', qtd: 2, retiravel: true, preco: 3990 },
    { id: 'drip', nome: 'Drip', qtd: 1, retiravel: true, preco: 4500 },
  ],
  opcionais: [
    { id: 'prensa', nome: 'Prensa', max: 1, preco: 8990 },
    { id: 'cafe', nome: 'Café', max: 2, preco: 5990, moagem: true },
  ],
};

test('kit sem mudança vale o preço definido', () => {
  const v = valorDoKit(kit, {});
  assert.equal(v.valor, 18990);
  assert.equal(v.mudou, false);
  assert.deepEqual(v.escolha, { itens: { xicara: 2, drip: 1 }, extras: {} });
});

test('retirar desconta o preço avulso; incluir soma', () => {
  const v = valorDoKit(kit, { itens: { xicara: 1, drip: 0 }, extras: { prensa: 1, cafe: 2 } });
  assert.equal(v.retirado, 3990 + 4500);
  assert.equal(v.incluido, 8990 + 2 * 5990);
  assert.equal(v.valor, 18990 - 8490 + 20970);
  assert.equal(v.mudou, true);
});

test('só vale o que o cadastro permite', () => {
  const e = normalizarEscolha(kit, { itens: { cafe: 0, caixa: 0, xicara: 9, drip: -3, outro: 0 }, extras: { prensa: 50, cafe: 'x', outro: 2 } });
  assert.deepEqual(e, { itens: { xicara: 2, drip: 0 }, extras: { prensa: 1 } });
  assert.equal(valorDoKit(kit, { itens: { cafe: 0 } }).valor, 18990);   // item fixo não sai
});

test('o valor nunca fica negativo', () => {
  const barato = { preco: 1000, itens: [{ id: 'a', nome: 'A', qtd: 3, retiravel: true, preco: 900 }], opcionais: [] };
  assert.equal(valorDoKit(barato, { itens: { a: 0 } }).valor, 0);
});

test('lista final junta o que veio no kit com o que o cliente acrescentou', () => {
  const escolha = { itens: { xicara: 0 }, extras: { prensa: 1, cafe: 1 } };
  assert.deepEqual(itensFinais(kit, escolha).map(l => [l.id, l.qtd, l.aMais, l.extra]), [
    ['caixa', 1, 0, false], ['cafe', 3, 1, false], ['drip', 1, 0, false], ['prensa', 1, 1, true],
  ]);
  assert.deepEqual(itensRetirados(kit, escolha), [{ id: 'xicara', nome: 'Xícara', qtd: 2 }]);
});

test('texto da linha do pedido', () => {
  assert.equal(linhaDoPedido({ qtd: 3, nome: 'Café', aMais: 1, extra: false }, 'Moagem Média (Coado, Filtro)'), '3× Café · Moagem Média (Coado, Filtro) · 1 a mais');
  assert.equal(linhaDoPedido({ qtd: 1, nome: 'Prensa', aMais: 1, extra: true }), '1× Prensa · acrescentado');
  assert.equal(linhaDoPedido({ qtd: 2, nome: 'Xícara', aMais: 0, extra: false }), '2× Xícara');
  assert.equal(moagemValida('Torrado em Grãos'), true);
  assert.equal(moagemValida('qualquer'), false);
});
