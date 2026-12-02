# kits.bloomingclub.com.br · loja de kits de presente da Blooming

Loja de kits separada do App Gestão (decisão do Adriano, 02/12). Veio do ramo kits-loja do controle-producao (commit e5395bb). O catálogo continua sendo lido do Firebase do app (coleção catalogo, só leitura); preço sempre do catálogo e do regras-kit.js.

- Em construção: senha na entrada (bloco "Entrada" no index.html) e `KITS_EM_CONSTRUCAO = true` no config.js, que não grava os pedidos de WhatsApp no app (evita lead de teste).
- Abrir ao público: tirar o bloco da senha (head e fim do body), `KITS_EM_CONSTRUCAO = false`, e decidir se o noindex sai.
- regras-kit.js e config.js são cópias do app: mudou lá (preço, taxa, WhatsApp), copiar para cá.
- O main publica na hora pelo GitHub Pages. Voltar atrás: reverter o commit.
