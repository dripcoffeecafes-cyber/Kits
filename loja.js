// Configuração da loja de kits (página /kit/). Quem mantém é o Claude (app/03).
// Preço nunca entra aqui: o valor de cada item vem do catálogo (tabela do Adriano, aba Produtos) e a taxa de montagem do regras-kit.js.

export const LOJA = {
  // Compra no site (carrinho da Betalabs). Desligada até a fase 2 de app/03: cadastro do produto Kit,
  // checkout-drip.js com o leitor de ?blooming_kit= e teste no Preview. Desligada, a página fecha só pelo WhatsApp.
  compraNoSite: false,
  carrinho: 'https://www.bloomingclub.com.br/checkout/cart',

  // Fotos da vitrine pelo número do Banco da Fábrica (F0000, criativos/03): a foto tratada fica em kit/img/F0000.webp.
  // Vazio = espaço reservado com a descrição da foto. As fotos dos produtos na montagem vêm do catálogo (aba Produtos).
  imagens: {
    // Fotos de 04/12 (F0611 a F0628, kits de Natal montados no Canva): só na vitrine, nunca nos kits prontos, porque os itens não batem com eles (Adriano, 04/12).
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

  // Kits prontos: box + itens pelo ID do catálogo. Some da página se algum item sair do catálogo. foto = número do Banco (vazio: espaço reservado).
  kitsProntos: [
    {
      id: 'pausa',
      nome: 'Kit Pausa',
      foto: '',
      texto: 'Um café de microlote em pacote, Drip Coffees para o dia a dia e a xícara grande.',
      caixa: 'ad726fe6-875b-4478-9bf5-03ef8333cef9',
      itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 1], ['81f3bfc5-167d-4ec5-970d-b17f2f41138a', 1], ['6f65a543-6ff1-4433-a1d2-01bc7a55a921', 1]],
    },
    {
      id: 'prensa',
      nome: 'Kit Prensa Francesa',
      foto: '',
      texto: 'Dois cafés, a prensa francesa e duas xícaras artesanais: o presente para quem prepara em casa.',
      caixa: 'b1d10325-3d2d-4f37-b303-ed6c64034852',
      itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['740272cf-ae5a-4d4f-af69-b5547b984675', 1], ['ccf753ce-7f49-45c4-900a-6e43ff607ef3', 2]],
    },
    {
      id: 'coado',
      nome: 'Kit Coado',
      foto: '',
      texto: 'Dois cafés, o coador V60 e a Presca, a colher que mede a dose certa.',
      caixa: '737bb96f-592a-4fdd-8863-e7f096e744b5',
      itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['43b99159-8be1-4469-89d7-52c52bcdd04a', 1], ['785f766c-0886-480d-a340-18c484a6a745', 1]],
    },
    {
      id: 'moedor',
      nome: 'Kit Moagem na Hora',
      foto: '',
      texto: 'Dois cafés em grãos, o moedor manual e a Presca, para moer cada xícara na hora.',
      caixa: 'b1d10325-3d2d-4f37-b303-ed6c64034852',
      itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['e8dfc94c-0644-427f-ace0-8ffadd33c66f', 1], ['785f766c-0886-480d-a340-18c484a6a745', 1]],
      moagem: 'Torrado em Grãos',
    },
  ],

  // Imagem do kit montado na hora (Adriano, 29/11): recortes (fotos sem fundo) dos produtos, pelo ID do catálogo.
  // Arquivo: kit/img/recortes/<id>.webp. cm = altura real do produto como aparece no recorte; prop = largura ÷ altura do recorte.
  // Produto sem recorte fica fora da imagem (continua na lista do kit). A box, com recorte, fica de pé atrás dos itens.
  // Recortes de 04/12 (fotos de 24 e 25/10 da Entrada, fundo tirado com rembg, tratamento da skill foto-estudio). cm estimado pela foto: trocar pela medida real.
  recortes: {
    '6f65a543-6ff1-4433-a1d2-01bc7a55a921': { cm: 10.5, prop: 1.08 }, // Xícara de cerâmica grande
    'ccf753ce-7f49-45c4-900a-6e43ff607ef3': { cm: 8, prop: 1.025 }, // Xícara artesanal Blooming
    '38658e4b-8e41-4ff8-88ee-7a779e388058': { cm: 9, prop: 1.044 }, // Xícara pequena
    '43b99159-8be1-4469-89d7-52c52bcdd04a': { cm: 23, prop: 0.689 }, // Coador V60 DaysBrasil
    '740272cf-ae5a-4d4f-af69-b5547b984675': { cm: 21, prop: 0.638 }, // Prensa Francesa
    'e8dfc94c-0644-427f-ace0-8ffadd33c66f': { cm: 19, prop: 1.04 }, // Moedor Profissional Manual Icoffee M3
    'dfe976c8-321a-470b-a849-42fb6e2235c9': { cm: 19, prop: 0.96 }, // Moedor Profissional Manual Personalizado
    '785f766c-0886-480d-a340-18c484a6a745': { cm: 7, prop: 2.671 }, // Presca | Medida Certa
    '737bb96f-592a-4fdd-8863-e7f096e744b5': { cm: 16, prop: 1.554 }, // Caixa Premium Branca
    'ad726fe6-875b-4478-9bf5-03ef8333cef9': { cm: 19, prop: 1.404 }, // Caixa Kraft Quadrada
    '6da073dd-8fcf-4e89-8641-393232b5cb9c': { cm: 26, prop: 0.629 }, // Caixa Igreja
    '5121e0dd-3e78-44e9-aa69-136985c6d7e7': { cm: 17, prop: 1.568 }, // Caixa Sedex Viva
    '5750632e-01bb-4790-9abf-7dd4b928222e': { cm: 18, prop: 1.454 }, // Caixa Sedex Blooming Grande
    // Xícara comestível (F0644, 04/12): recorte pronto em img/recortes/xicara-comestivel.webp; ao cadastrar no app, renomear o arquivo para o ID do catálogo e ligar aqui com { cm: 6, prop: 1.16 }.
  },

  // Moagens: os mesmos nomes do clube (clube/01). Drip Coffee já vem moído e não pede moagem.
  moagens: [
    { nome: 'Torrado em Grãos', curto: 'Em grãos' },
    { nome: 'Moagem Fina (Espresso e Moka)', curto: 'Fina' },
    { nome: 'Moagem Média (Coado, Filtro)', curto: 'Média' },
    { nome: 'Moagem Grossa (Prensa Francesa)', curto: 'Grossa' },
  ],
  moagemPadrao: 'Moagem Média (Coado, Filtro)',

  // Prazo e entrega (Adriano, 29/11): montagem em 2 dias úteis. Erechim: entrega agendada (dia e horário) depois disso.
  // Transportadora: 2 dias úteis + o prazo do frete, cotado no fechamento. Janelas = horário da equipe (seg a sex).
  entrega: {
    diasMontagem: 2,
    cidadeLocal: 'Erechim',
    cepLocal: [99700000, 99717999],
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
