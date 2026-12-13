-- Margem dos kits no painel (Adriano, 13/12/2026): custo de cada produto e as taxas sobre o preço de venda.
-- Nada daqui sai no catálogo da loja: só o painel lê.
ALTER TABLE produtos ADD COLUMN custo INTEGER NOT NULL DEFAULT 0;   -- centavos
CREATE TABLE ajustes (
  chave TEXT PRIMARY KEY,                -- imposto, cartao
  valor INTEGER NOT NULL,                -- em centésimos de ponto percentual (390 = 3,90%)
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL DEFAULT ''
);
INSERT INTO ajustes (chave, valor, atualizado_em, atualizado_por) VALUES
  ('imposto', 500, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Adriano (chat, 13/12)'),
  ('cartao', 390, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Adriano (chat, 13/12)');
