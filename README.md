# Loja de kits de presente da Blooming

Loja independente, no ar em https://kits.bloomingclub.com.br. Não depende mais do sistema de gestão: o catálogo, as fotos dos kits e os pedidos ficam num servidor próprio no Cloudflare (decisão do Adriano, 12/12/2026).

## Como funciona
- **Kits prontos**: cada kit tem a foto principal e o adicional de serviço que o Adriano define. O cliente escolhe o kit, pode retirar ou incluir só o que o cadastro do kit permite, escolhe a moagem dos cafés, escreve o cartão, escolhe a entrega e fecha pelo WhatsApp.
- **Preço** (desde 13/12/2026): o preço do kit é a soma do preço avulso dos itens (quantidade × preço) mais o adicional de serviço do kit, que o cliente não vê separado. Retirar um item desconta o preço avulso dele; incluir um opcional soma o preço avulso. Produto sem preço avulso tira o kit da loja. A conta está em `regras.js` (`precoDoKit` e `valorDoKit`), um arquivo só para a loja e para o servidor.
- **Janela "Quer incluir?"** (desde 14/12/2026): ligada e desligada no painel (Ajustes > Janela antes de fechar), com até 3 produtos escolhidos pela equipe e o título e a frase de apoio editáveis (vazio = o texto padrão em `kit.js`, OFERTA_PADRAO). Abre uma vez por pedido quando o cliente vai para a revisão do pedido ("Revisar e fechar"), só com o que ainda não está no kit; o produto entra no kit pelo preço avulso, como opcional (`comOferta` em `regras.js`, a mesma conta na loja e no servidor). Café incluído pede a moagem ali mesmo. O pedido guarda se o cliente viu a janela e o que incluiu (painel, aba Pedidos). Banco: tabela `oferta` e a chave `oferta_ligada` em `ajustes` e a tabela `textos` (migração 0006).
- **Catálogo PDF** (painel, aba Kits; desenho de 14/12/2026 à tarde): capa, 2 kits por página do menor para o maior preço e página final (Deixe do seu jeito com Cookie Cup, Como funciona, empresas com a Drip Coffee Label, WhatsApp). Paleta própria (creme #F7F5F0, verde-sálvia #4F6452, café #2B2623), Cormorant Garamond e DM Sans em `publico/painel/fontes/`. Selo da ocasião de cada kit no campo `selo` (migração 0007). Fotos refeitas em JPEG no tamanho de uso, para o PDF ficar leve (cerca de 1,5 MB). Links clicáveis: cada kit no site (utm_source=catalogo), WhatsApp, Instagram e Drip Coffee Label.
- **Margem** (só no painel, desde 13/12/2026): preço na loja menos o custo dos produtos (campo custo de cada produto) e as taxas sobre a venda (imposto e cartão, em Ajustes, tabela `ajustes`). Custo e taxas nunca saem no catálogo.
- **Painel dos kits** (https://kits.cafes-a81.workers.dev/painel/): onde a equipe cadastra kits, produtos, fotos e preços, troca as fotos da vitrine (aba Site) e vê os pedidos. Sem senha: cada aparelho pede acesso uma vez e alguém já liberado aprova pelo código, em Ajustes. O primeiro aparelho, ou quando nenhum liberado está à mão, é liberado pelo Claude direto no banco, com o código que o Adriano manda no chat.

## O que tem aqui
| Onde | O quê |
|---|---|
| `index.html`, `kit.css`, `kit.js` | A loja (vitrine + página do kit + cartão e entrega + fechamento). Publicada pelo GitHub Pages a cada commit no `main`. |
| `loja.js` | Configuração da loja: endereço do servidor, WhatsApp, prazo de montagem, janelas de entrega. |
| `fotos-site.js` | Os lugares de foto da vitrine (capa, blocos, faixa, Instagram): onde ficam, tamanho e proporção certos e a foto padrão. Usado pela loja, pelo servidor e pela aba Site do painel, onde a equipe troca as fotos. |
| `regras.js` | Regra de preço e moagens. Usado pela loja e pelo servidor. |
| `img/` | Fotos padrão da vitrine (`F0000.webp`, do Banco da Fábrica) e fotos de produto sem fundo (`recortes/`). As fotos dos kits e as fotos da vitrine trocadas pela equipe não ficam aqui: sobem pelo painel. |
| `servidor/` | Servidor no Cloudflare (Worker `kits` + banco D1 `kits`): `src/index.js` (catálogo, fotos, pedidos, painel), `publico/painel/` (telas do painel), `migracoes/` (estrutura do banco), `teste/` (conferências da regra de preço, do servidor e das telas). Publicado pelo Workers Builds do Cloudflare, que lê o `main` (veja "Mexer e voltar atrás"). |

## Aberta ao público (12/12/2026)
- Sem senha e liberada para o Google (`robots.txt` com o `sitemap.xml`, canonical no `index.html`). Os pedidos entram no painel como reais (`emConstrucao: false` no `loja.js`; `true` volta a marcá-los como teste).
- Fechar de novo: reverter o commit da abertura no GitHub (volta a entrada fechada, o noindex e o modo construção).

## Painel dentro do ERP de gestão (13/12/2026)
- O ERP (cafes.bloomingclub.com.br, repositório controle-producao, de outro projeto) abre o painel num quadro (iframe), igual ao painel do endereço direto.
- Como entra: o ERP manda `POST https://kits.cafes-a81.workers.dev/api/erp/sessao` com o corpo `{"firebaseToken": "<ID token do Firebase>"}` (no ERP: `await auth.currentUser.getIdToken()`), sem cabeçalho Authorization. O servidor confere o token (assinatura do Google, projeto `FIREBASE_PROJETO`, validade) e se a pessoa é membro ativo (`membros/{uid}.ativo`). Resposta 201: `{"url": ".../painel/#erp=<sessão>", "validadeHoras": 12}`; o ERP põe a `url` no `src` do iframe. Recusa: 403.
- A sessão vale 12 h, vai em cada pedido no cabeçalho `X-Kits-Sessao` (num quadro de outro site o navegador não manda cookie) e fica na tabela aparelhos com navegador `ERP`, fora da lista de Ajustes. Vencida, o painel pede para abrir de novo pelo sistema.
- Quem pode abrir num quadro e pedir sessão: `ERP_ORIGENS` (wrangler.jsonc) e o `frame-ancestors` de `servidor/publico/_headers`. Mudou um, mude o outro.
- Mudança no painel é feita aqui; o ERP só abre o quadro.

## Mexer e voltar atrás
- Loja: commit no `main` publica em cerca de um minuto. Voltar: reverter o commit.
- Servidor: `cd servidor && npm install && npx wrangler dev` roda no computador com um banco de teste; `npm run teste` confere a regra de preço; `teste/servidor.py`, `teste/telas_painel.py` e `teste/telas_loja.py` conferem o servidor e as telas contra esse servidor local, nunca contra o que está no ar (como rodar: começo de cada arquivo). Publicar: commit no `main` que mexe em `servidor/` ou em `regras.js` e, em seguida, o Claude dispara o build pelo conector do Cloudflare (Workers Builds do Worker `kits`, ramo `main`) e confere a versão no ar. O disparo não é automático: em 12/12/2026 o commit não publicou sozinho, pelo visto porque o aplicativo do Cloudflare no GitHub não enxerga este repositório; se um dia ele ganhar esse acesso, a publicação passa a sair a cada commit, sem mudar mais nada. Voltar uma versão publicada: painel do Cloudflare > Workers > kits > Deployments > Rollback, ou reverter o commit.
- Banco: o D1 volta a qualquer minuto dos últimos 7 dias no plano gratuito do Cloudflare, 30 no pago (Time Travel), e a tabela `historico` registra quem mudou preço, kit e acesso. Mudança de estrutura entra como arquivo novo em `servidor/migracoes/`, aplicada pelo Claude.
- Segredo nenhum fica neste repositório (ele é público).
