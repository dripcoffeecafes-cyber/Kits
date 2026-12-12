-- Banco próprio da loja de kits (Cloudflare D1, banco "kits"). Criado em 12/12/2026.
-- Valores em centavos (inteiros). Datas em texto ISO (UTC).

-- Produtos: o que entra nos kits (o que vem no kit, o que o cliente pode retirar e o que pode incluir).
CREATE TABLE IF NOT EXISTS produtos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Acessórios' CHECK (categoria IN ('Cafés', 'Acessórios', 'Xícaras', 'Caixas')),
  preco INTEGER NOT NULL DEFAULT 0 CHECK (preco >= 0),   -- preço avulso; 0 = sem preço (não pode ser retirado nem incluído)
  foto TEXT REFERENCES fotos(id),                          -- foto enviada pelo painel
  foto_fixa TEXT,                                          -- arquivo do site (ex.: img/recortes/<id>.webp), usado enquanto não há foto enviada
  moagem INTEGER NOT NULL DEFAULT 0,                       -- 1 = café em pacote: o cliente escolhe a moagem
  apagado_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL DEFAULT ''
);

-- Kits prontos: foto principal e preço definidos pelo Adriano.
CREATE TABLE IF NOT EXISTS kits (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  texto TEXT NOT NULL DEFAULT '',
  preco INTEGER NOT NULL DEFAULT 0 CHECK (preco >= 0),
  foto TEXT REFERENCES fotos(id),
  moagem TEXT NOT NULL DEFAULT '',                         -- moagem sugerida para os cafés do kit ('' = a padrão da loja)
  na_loja INTEGER NOT NULL DEFAULT 0,                      -- 1 = aparece na loja (se tiver foto e preço)
  ordem INTEGER NOT NULL DEFAULT 0,
  apagado_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL DEFAULT ''
);

-- O que vem em cada kit (tipo 'item') e o que o cliente pode incluir (tipo 'opcional').
CREATE TABLE IF NOT EXISTS kit_itens (
  kit_id TEXT NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  produto_id TEXT NOT NULL REFERENCES produtos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('item', 'opcional')),
  qtd INTEGER NOT NULL DEFAULT 1 CHECK (qtd BETWEEN 1 AND 99), -- item: quantas unidades vêm no kit; opcional: até quantas o cliente pode incluir
  retiravel INTEGER NOT NULL DEFAULT 0,                    -- item: o cliente pode retirar
  ordem INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kit_id, produto_id, tipo)
);
CREATE INDEX IF NOT EXISTS kit_itens_produto ON kit_itens (produto_id);

-- Fotos enviadas pelo painel. O id é o começo do SHA-256 do arquivo: a mesma foto tem sempre o mesmo endereço.
CREATE TABLE IF NOT EXISTS fotos (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('image/webp', 'image/jpeg', 'image/png')),
  largura INTEGER NOT NULL DEFAULT 0,
  altura INTEGER NOT NULL DEFAULT 0,
  tamanho INTEGER NOT NULL,
  dados BLOB NOT NULL,
  criado_em TEXT NOT NULL
);

-- Pedidos enviados pela loja (o cliente fecha pelo WhatsApp; aqui fica o registro para a equipe e para medir).
CREATE TABLE IF NOT EXISTS pedidos (
  id TEXT PRIMARY KEY,
  criado_em TEXT NOT NULL,
  nome TEXT NOT NULL,
  contato TEXT NOT NULL,
  kit_id TEXT NOT NULL,
  kit_nome TEXT NOT NULL,
  mudou INTEGER NOT NULL DEFAULT 0,                        -- 1 = o cliente retirou ou incluiu itens
  detalhe TEXT NOT NULL,                                   -- JSON: itens finais, retirados, cartão, entrega, observações
  qtd_kits INTEGER NOT NULL DEFAULT 1,
  valor_kit INTEGER NOT NULL,                              -- calculado pelo servidor
  situacao TEXT NOT NULL DEFAULT 'novo' CHECK (situacao IN ('novo', 'atendido')),
  teste INTEGER NOT NULL DEFAULT 0                         -- 1 = feito com a loja em construção
);
CREATE INDEX IF NOT EXISTS pedidos_data ON pedidos (criado_em);

-- Aparelhos com acesso ao painel. Cada aparelho pede acesso, mostra um código e alguém já liberado aprova.
CREATE TABLE IF NOT EXISTS aparelhos (
  id TEXT PRIMARY KEY,
  segredo TEXT NOT NULL,                                   -- SHA-256 do segredo guardado no aparelho (o segredo em si nunca fica aqui)
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  navegador TEXT NOT NULL DEFAULT '',
  situacao TEXT NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'liberado', 'bloqueado')),
  criado_em TEXT NOT NULL,
  liberado_em TEXT,
  liberado_por TEXT,
  usado_em TEXT
);
CREATE INDEX IF NOT EXISTS aparelhos_codigo ON aparelhos (codigo);

-- Registro do que foi mudado no painel (quem, quando, o quê). Serve para conferir e para voltar atrás.
CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quando TEXT NOT NULL,
  quem TEXT NOT NULL,
  acao TEXT NOT NULL,
  alvo TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT ''
);

-- Contadores para limitar abuso (pedidos de acesso e pedidos da loja).
CREATE TABLE IF NOT EXISTS limites (
  chave TEXT PRIMARY KEY,
  inicio INTEGER NOT NULL,
  contagem INTEGER NOT NULL
);
