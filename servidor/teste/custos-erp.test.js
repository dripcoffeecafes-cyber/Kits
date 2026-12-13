// Conferência da vinda dos custos do ERP (importarCustosDoErp em src/index.js), com o Firestore e o banco simulados.
// Rodar: npm run teste (dentro de servidor/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { custoItemErp, importarCustosDoErp } from '../src/index.js';

const s = v => ({ stringValue: v }), d = v => ({ doubleValue: v });

test('custo do item do ERP: ficha, digitado e montagem da caixa', () => {
  assert.equal(custoItemErp({ categoria: s('Cafés'), custoCalc: d(31.4), custo: d(40) }), 3140);
  assert.equal(custoItemErp({ categoria: s('Acessórios'), custoCalc: s(''), custo: s('55,9') }), 5590);
  assert.equal(custoItemErp({ categoria: s('Caixas'), custo: d(8), custoMontagem: d(2.5) }), 1050);
  assert.equal(custoItemErp({ categoria: s('Embalagem'), custo: d(8), custoMontagem: d(2.5) }), 1050);   // categoria antiga = caixa
  assert.equal(custoItemErp({ categoria: s('Drip'), custo: d(20), custoMontagem: d(2.5) }), 2000);        // drip = café
  assert.equal(custoItemErp({ categoria: s('Caixas'), custo: s(''), custoMontagem: d(2.5) }), 0);         // sem custo próprio
});

test('preenche só produto sem custo, pelo id ou pelo nome', async () => {
  const produtos = [
    { id: 'a1', nome: 'Café Especial 250g', custo: 0 },
    { id: 'novo-1', nome: 'Caneca de Cerâmica  Grande', custo: 0 },
    { id: 'b2', nome: 'Prensa', custo: 1234 },          // já tem custo: não muda
    { id: 'c3', nome: 'Sem par no ERP', custo: 0 },
  ];
  const gravados = [];
  const env = {
    FIREBASE_PROJETO: 'p',
    DB: {
      prepare: sql => ({
        bind: (...a) => ({ sql, a }),
        all: async () => ({ results: produtos.filter(p => p.custo === 0) }),
      }),
      batch: async cmds => { gravados.push(...cmds); },
    },
  };
  const docs = [
    { name: 'x/itens/a1', fields: { nome: s('Café especial 250 g'), categoria: s('Cafés'), custoCalc: d(30) } },
    { name: 'x/itens/zz', fields: { nome: s('caneca de cerâmica grande'), categoria: s('Xícaras'), custo: d(12) } },
    { name: 'x/itens/b2', fields: { nome: s('Prensa'), categoria: s('Acessórios'), custo: d(99) } },
  ];
  globalThis.fetch = async url => { assert.match(url, /equipes\/CH\/itens/); return { ok: true, json: async () => ({ documents: docs }) }; };
  await importarCustosDoErp(env, 'token', 'CH');
  const updates = gravados.filter(c => c.sql.startsWith('UPDATE produtos'));
  assert.deepEqual(updates.map(c => [c.a[3], c.a[0]]), [['a1', 3000], ['novo-1', 1200]]);
});
