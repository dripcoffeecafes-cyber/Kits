-- Cartão pronto para imprimir (Adriano, 15/12/2026): com ele ligado, a loja mostra os modelos ativos para o cliente
-- escolher e o painel baixa o cartão de cada pedido em PDF A6. Modelos: regras.js > CARTOES.
INSERT OR IGNORE INTO ajustes (chave, valor, atualizado_em, atualizado_por)
  VALUES ('cartao_ligado', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Claude (15/12)');
INSERT OR IGNORE INTO textos (chave, valor, atualizado_em, atualizado_por)
  VALUES ('cartao_modelos', 'natal-pendurado,natal-cruzados', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'Claude (15/12)');
