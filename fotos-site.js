// Fotos da vitrine da loja de kits: cada lugar da página, onde aparece, o tamanho e a proporção certos e a foto padrão.
// Arquivo único para a loja (kit.js), o servidor e o painel (aba Site). A equipe troca a foto pelo painel;
// sem foto trocada, vale a padrão (img/F0000.webp, do Banco da Fábrica). Lugar novo: entra aqui e no index.html (data-vaga).
// largura x altura = tamanho recomendado; ladoMax = até onde o painel reduz a foto antes de enviar.
// posicao = onde a foto fica quando o painel completa o espaço com ela mesma desfocada (foto fora da proporção):
// cima, direita ou centro (padrão); escurecer = quanto escurecer o preenchimento (onde vai texto por cima).
export const LUGARES = [
  { id: 'capa', nome: 'Capa no celular', onde: 'Primeira foto da página, no celular e no tablet. O título e os botões ficam por cima, na parte de baixo da foto.',
    largura: 900, altura: 1500, proporcao: '3:5, em pé', dica: 'Produto na metade de cima; a parte de baixo fica escura para o texto.',
    padrao: 'img/F0612.webp', descricao: 'Box preta aberta com café, prensa francesa e duas xícaras', ladoMax: 1600, posicao: 'cima', escurecer: 0.3 },
  { id: 'capaLarga', nome: 'Capa no computador', onde: 'Primeira foto da página no computador. O título e os botões ficam à esquerda.',
    largura: 2400, altura: 960, proporcao: '5:2, deitada e bem larga', dica: 'Produto à direita; deixe o lado esquerdo livre para o texto.',
    padrao: 'img/F0612-largo.webp', descricao: 'Box preta aberta com café, prensa francesa e duas xícaras', ladoMax: 2400, posicao: 'direita', escurecer: 0.3 },
  { id: 'historia', nome: 'Bloco Blooming Club', onde: 'Bloco "Blooming Club", logo depois da fileira de kits, ao lado do texto sobre os cafés do Clube.',
    largura: 1200, altura: 900, proporcao: '4:3, deitada', dica: 'Equipe montando uma box, ou os cafés do Clube.',
    padrao: '', descricao: 'Equipe montando uma box na bancada', ladoMax: 1600 },
  { id: 'catProntos', nome: 'Por onde começar: Kits prontos', onde: 'Primeiro dos três quadros de "Por onde começar".',
    largura: 1200, altura: 1200, proporcao: '1:1, quadrada', dica: 'O quadro muda de formato conforme a tela: deixe o produto no centro, com folga nas bordas.',
    padrao: 'img/F0625.webp', descricao: 'Kit fechado em caixa kraft com laço preto e branco', ladoMax: 1600 },
  { id: 'catMonte', nome: 'Por onde começar: Do seu jeito', onde: 'Segundo quadro de "Por onde começar".',
    largura: 1200, altura: 1200, proporcao: '1:1, quadrada', dica: 'O quadro muda de formato conforme a tela: deixe o produto no centro, com folga nas bordas.',
    padrao: 'img/F0621.webp', descricao: 'Box branca aberta com café, moedor manual, coador de vidro e xícara', ladoMax: 1600 },
  { id: 'catEmpresas', nome: 'Por onde começar: Para empresas', onde: 'Terceiro quadro de "Por onde começar".',
    largura: 1200, altura: 1200, proporcao: '1:1, quadrada', dica: 'O quadro muda de formato conforme a tela: deixe o produto no centro, com folga nas bordas.',
    padrao: 'img/F0627.webp', descricao: 'Caixa branca fechada com fita de cetim', ladoMax: 1600 },
  { id: 'banner', nome: 'Faixa do meio', onde: 'Foto grande no meio da página, com o título "Kits especiais para quem gosta de café de verdade.". O texto fica à esquerda, sobre a foto escurecida.',
    largura: 1200, altura: 1200, proporcao: '1:1, quadrada', dica: 'Fica em pé no celular e deitada no computador: produto no centro, um pouco para a direita.',
    padrao: 'img/F0626.webp', descricao: 'Caixa de presente estampada com laço', ladoMax: 1600 },
  ...[1, 2, 3, 4, 5].map((n, i) => ({
    id: `insta${n}`, nome: `Instagram ${n}`, onde: `Foto ${n} de 5 da fileira "Siga no Instagram", perto do fim da página.`,
    largura: 1080, altura: 1350, proporcao: '4:5, em pé (o formato do feed do Instagram)', dica: 'Pode ser a mesma foto de um post do @bloomingclubcafes.',
    padrao: ['img/F0615.webp', 'img/F0619.webp', 'img/F0623.webp', 'img/F0628.webp', 'img/F0613.webp'][i],
    descricao: ['Kit com café, Drip Coffee e duas canecas', 'Kit com moedor manual, coador de vidro e café', 'Kit kraft com café, Drip Coffee e prensa francesa',
      'Kit embrulhado em celofane com laço, ao lado da árvore de Natal', 'Kit com prensa francesa e xícaras à luz de velas'][i],
    ladoMax: 1600,
  })),
];
// Foto do link (WhatsApp e redes): o painel gera sozinho a partir da capa sempre que ela muda; não aparece na aba Site.
LUGARES.push({ id: 'compartilhar', nome: 'Foto do link compartilhado', auto: true, largura: 1200, altura: 630, proporcao: '1,9:1',
  padrao: 'img/compartilhar.jpg', descricao: 'Kit de presente da Blooming Club', ladoMax: 1200 });
export const LUGAR = Object.fromEntries(LUGARES.map(l => [l.id, l]));
