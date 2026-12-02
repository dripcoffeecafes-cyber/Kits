// Regras do kit, usadas pelo app da equipe (kits.js) e pela página do cliente (kit/kit.js).
// Um lugar só para o preço nunca sair diferente nas duas telas.

export const TITULO_KIT = 'Kit Blooming Club Cafés';

// Categorias fixas. Um produto na categoria Caixas é a caixa do kit.
export const CAIXAS = 'Caixas';
export const CATEGORIAS = ['Cafés', 'Acessórios', 'Xícaras', CAIXAS];
// "Outros" passou a se chamar Caixas. Só muda o nome mostrado: o documento salvo continua igual até alguém editá-lo.
// Drip vira Cafés; qualquer outra categoria antiga (Outros, Embalagem…) aparece em Caixas.
export const categoriaDe = c => CATEGORIAS.includes(c) ? c : (c === 'Drip' ? 'Cafés' : CAIXAS);
export const ehCaixa = i => categoriaDe(i?.categoria) === CAIXAS;
export const ordemCategoria = c => CATEGORIAS.indexOf(categoriaDe(c));

// Taxa de montagem (Adriano, 29/11; substitui o acréscimo de 10%): se os cafés do kit somam menos de R$ 120
// (inclusive kit sem café), entra uma taxa fixa por kit. Com R$ 120 ou mais em cafés, vale só o preço de cada item.
// O valor da taxa é da tabela do Adriano (app/01) e precisa ser o mesmo do componente "Montagem" na Betalabs (app/03).
// null = valor ainda não definido: a página mostra "a definir" e o valor do kit sai sem a taxa.
export const LIMITE_CAFES = 120;
export const TAXA_MONTAGEM = null;

export const arred = n => Math.round(n * 100) / 100;

// linhas: [{ preco, qtd, categoria }]; precoCaixa: número
// Devolve o valor de um kit (antes de desconto) e o detalhe da taxa de montagem.
export function precoDoKit(linhas, precoCaixa) {
  const base = arred(linhas.reduce((s, l) => s + (Number(l.preco) || 0) * l.qtd, 0) + (Number(precoCaixa) || 0));
  const cafes = arred(linhas.filter(l => categoriaDe(l.categoria) === 'Cafés').reduce((s, l) => s + (Number(l.preco) || 0) * l.qtd, 0));
  const comTaxa = cafes < LIMITE_CAFES;
  const taxa = comTaxa ? (Number(TAXA_MONTAGEM) || 0) : 0;
  return { base, cafes, comTaxa, taxa, taxaPendente: comTaxa && TAXA_MONTAGEM == null, preco: arred(base + taxa) };
}

// WhatsApp da equipe: usado pela página do cliente (links wa.me e rodapé) e pelo rodapé da imagem do orçamento (kits.js).
// Se o número mudar, trocar só aqui.
export const WHATSAPP_EQUIPE = '5554997081666';
export const WHATSAPP_EQUIPE_TEXTO = '(54) 99708-1666';
