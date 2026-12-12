# Loja de kits de presente da Blooming

Loja independente, no ar em https://kits.bloomingclub.com.br. Não depende mais do sistema de gestão: o catálogo, as fotos dos kits e os pedidos ficam num servidor próprio no Cloudflare (decisão do Adriano, 12/12/2026).

## Como funciona
- **Kits prontos**: cada kit tem a foto principal e o preço que o Adriano define. O cliente escolhe o kit, pode retirar ou incluir só o que o cadastro do kit permite, escolhe a moagem dos cafés, escreve o cartão, escolhe a entrega e fecha pelo WhatsApp.
- **Preço**: preço do kit, menos o preço avulso de cada item retirado, mais o preço avulso de cada item incluído. A conta está em `regras.js`, um arquivo só para a loja e para o servidor.
- **Painel dos kits** (https://kits.cafes-a81.workers.dev/painel/): onde a equipe cadastra kits, produtos, fotos e preços e vê os pedidos. Sem senha: cada aparelho pede acesso uma vez e alguém já liberado aprova pelo código, em Ajustes. O primeiro aparelho, ou quando nenhum liberado está à mão, é liberado pelo Claude direto no banco, com o código que o Adriano manda no chat.

## O que tem aqui
| Onde | O quê |
|---|---|
| `index.html`, `kit.css`, `kit.js` | A loja (vitrine + página do kit + cartão e entrega + fechamento). Publicada pelo GitHub Pages a cada commit no `main`. |
| `loja.js` | Configuração da loja: endereço do servidor, WhatsApp, prazo de montagem, janelas de entrega, fotos da vitrine. |
| `regras.js` | Regra de preço e moagens. Usado pela loja e pelo servidor. |
| `img/` | Fotos da vitrine (`F0000.webp`, do Banco da Fábrica) e fotos de produto sem fundo (`recortes/`). As fotos dos kits não ficam aqui: sobem pelo painel. |
| `servidor/` | Servidor no Cloudflare (Worker `kits` + banco D1 `kits`): `src/index.js` (catálogo, fotos, pedidos, painel), `publico/painel/` (telas do painel), `migracoes/` (estrutura do banco), `teste/` (conferências da regra de preço, do servidor e das telas). Publicado pelo Workers Builds do Cloudflare, que lê o `main` (veja "Mexer e voltar atrás"). |

## Em construção
- Entrada fechada (bloco "Entrada" no `index.html`): quem chega vê o aviso de que os kits estão chegando, com o botão do WhatsApp (desde 12/12, porque o menu do site aponta para cá); a equipe entra pela senha em "Sou da equipe". A senha só esconde a página, o código é público. Também: `noindex`, e os pedidos feitos agora entram no painel marcados como teste (`emConstrucao: true` no `loja.js`).
- Abrir ao público: tirar os dois blocos da senha do `index.html` (no `head` e no fim do `body`), pôr `emConstrucao: false` no `loja.js` e decidir se o `noindex` sai.

## Mexer e voltar atrás
- Loja: commit no `main` publica em cerca de um minuto. Voltar: reverter o commit.
- Servidor: `cd servidor && npm install && npx wrangler dev` roda no computador com um banco de teste; `npm run teste` confere a regra de preço; `teste/servidor.py`, `teste/telas_painel.py` e `teste/telas_loja.py` conferem o servidor e as telas contra esse servidor local, nunca contra o que está no ar (como rodar: começo de cada arquivo). Publicar: commit no `main` que mexe em `servidor/` ou em `regras.js` e, em seguida, o Claude dispara o build pelo conector do Cloudflare (Workers Builds do Worker `kits`, ramo `main`) e confere a versão no ar. O disparo não é automático: em 12/12/2026 o commit não publicou sozinho, pelo visto porque o aplicativo do Cloudflare no GitHub não enxerga este repositório; se um dia ele ganhar esse acesso, a publicação passa a sair a cada commit, sem mudar mais nada. Voltar uma versão publicada: painel do Cloudflare > Workers > kits > Deployments > Rollback, ou reverter o commit.
- Banco: o D1 volta a qualquer minuto dos últimos 7 dias no plano gratuito do Cloudflare, 30 no pago (Time Travel), e a tabela `historico` registra quem mudou preço, kit e acesso. Mudança de estrutura entra como arquivo novo em `servidor/migracoes/`, aplicada pelo Claude.
- Segredo nenhum fica neste repositório (ele é público).
