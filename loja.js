// Configuração da loja de kits. Quem mantém é o Claude (app/03).
// Kits, fotos dos kits, produtos e preços NÃO ficam aqui: a equipe cadastra no Painel dos kits
// (https://kits.cafes-a81.workers.dev/painel/) e a loja lê do servidor. A regra de preço está em regras.js.

export const LOJA = {
  // Servidor dos kits (Cloudflare): catálogo, fotos dos kits e registro dos pedidos.
  api: 'https://kits.cafes-a81.workers.dev',

  // Loja em construção (Adriano, 2/12): senha na entrada (index.html) e os pedidos entram no painel marcados como teste.
  // Para abrir ao público: false aqui e tirar os dois blocos da senha do index.html (README).
  emConstrucao: true,

  // Compra no site (carrinho da Betalabs). Desligada: a loja fecha só pelo WhatsApp (fase 2 de app/03).
  compraNoSite: false,
  carrinho: 'https://www.bloomingclub.com.br/checkout/cart',

  // WhatsApp da equipe. Mudou o número: mudar também em grupo/00 e na base do atendente.
  whatsapp: '5554997081666',
  whatsappTexto: '(54) 99708-1666',

  // Fotos da vitrine pelo número do Banco da Fábrica (F0000, criativos/03): a foto tratada fica em img/F0000.webp.
  // Vazio = espaço reservado com a descrição da foto. As fotos dos kits vêm do painel.
  imagens: {
    // Capa: F0612.webp é a versão do celular (foto em cima, fundo estendido embaixo para o texto) e F0612-largo.webp a do computador (foto à direita).
    capa: { foto: 'F0612', largo: true, descricao: 'Box preta aberta com café Colheita Dourada, prensa francesa e duas xícaras Blooming' },
    historia: { foto: '', descricao: 'Equipe montando uma box na bancada' },
    catProntos: { foto: 'F0625', descricao: 'Kit fechado em caixa kraft com laço preto e branco' },
    catMonte: { foto: 'F0621', descricao: 'Box branca aberta com café Orvalho Noturno, moedor manual, coador de vidro e xícara' },
    catEmpresas: { foto: 'F0627', descricao: 'Caixa branca fechada com fita de cetim' },
    banner: { foto: 'F0626', descricao: 'Caixa de presente estampada com laço' },
    insta: [
      { foto: 'F0615', descricao: 'Kit com café Orvalho Noturno, Drip Coffee e duas canecas' },
      { foto: 'F0619', descricao: 'Kit com moedor manual, coador de vidro e café Colheita Dourada' },
      { foto: 'F0623', descricao: 'Kit kraft com café, Drip Coffee e prensa francesa' },
      { foto: 'F0628', descricao: 'Kit embrulhado em celofane com laço, ao lado da árvore de Natal' },
      { foto: 'F0613', descricao: 'Kit com prensa francesa e xícaras à luz de velas' },
    ],
  },

  // Prazo e entrega (Adriano, 29/11): montagem em 2 dias úteis. Erechim: entrega agendada (dia e horário) depois disso.
  // Transportadora: 2 dias úteis + o prazo do frete, cotado no fechamento. Janelas = horário da equipe (seg a sex).
  entrega: {
    diasMontagem: 2,
    cidadeLocal: 'Erechim',
    janelas: [
      { id: 'manha', nome: 'Manhã', horas: '9h às 12h' },
      { id: 'tarde', nome: 'Tarde', horas: '13h às 17h' },
    ],
    diasOferecidos: 12,
    // feriados nacionais de data fixa (mês-dia); os móveis a equipe confere na confirmação
    feriados: ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'],
  },

  cartaoMax: 300,
};
