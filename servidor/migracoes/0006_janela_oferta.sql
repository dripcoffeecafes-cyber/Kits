-- Janela "Quer incluir?" antes de fechar o pedido (Adriano, 14/12/2026): a equipe liga e desliga no painel (Ajustes)
-- e escolhe até 3 produtos. O preço é o avulso do produto, cadastrado no painel.
CREATE TABLE IF NOT EXISTS oferta (
  produto_id TEXT PRIMARY KEY REFERENCES produtos(id),
  ordem INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO ajustes (chave, valor, atualizado_em, atualizado_por)
  VALUES ('oferta_ligada', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Claude (14/12)');
-- Textos da janela, editáveis no painel. Vazio = o texto padrão da loja (kit.js > OFERTA_PADRAO).
CREATE TABLE IF NOT EXISTS textos (
  chave TEXT PRIMARY KEY,                -- oferta_titulo, oferta_sub
  valor TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL DEFAULT ''
);
