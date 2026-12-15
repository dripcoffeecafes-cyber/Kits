// Configuração da loja de kits. Quem mantém é o Claude (app/03).
// Kits, fotos dos kits, produtos e preços NÃO ficam aqui: a equipe cadastra no Painel dos kits
// (https://kits.cafes-a81.workers.dev/painel/) e a loja lê do servidor. A regra de preço está em regras.js.

export const LOJA = {
  // Servidor dos kits (Cloudflare): catálogo, fotos dos kits e registro dos pedidos.
  api: 'https://kits.cafes-a81.workers.dev',

  // Loja aberta ao público desde 12/12 (Adriano). true = os pedidos entram no painel marcados como teste.
  emConstrucao: false,

  // Pagar no site, sem cadastro (Mercado Pago: Pix na loja, cartão no Checkout Pro; fase 2 de app/03, Adriano 15/12).
  // Desligado = a loja fecha só pelo WhatsApp. O modo (teste ou produção) é o PAGAMENTO_MODO do servidor.
  compraNoSite: false,

  // WhatsApp da equipe. Mudou o número: mudar também em grupo/00 e na base do atendente.
  whatsapp: '5554997081666',
  whatsappTexto: '(54) 99708-1666',

  // Fotos da vitrine: lugares, tamanhos e fotos padrão em fotos-site.js; a equipe troca pelo painel (aba Site).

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
