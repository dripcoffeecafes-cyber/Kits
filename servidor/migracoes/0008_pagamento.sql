-- Pagamento no site pela Pagar.me (Adriano, 15/12/2026). Só acrescenta colunas: o servidor antigo continua funcionando.
-- pag_metodo: '' (pedido pelo WhatsApp), 'pix' ou 'cartao'
-- pag_situacao: '' (WhatsApp), 'aguardando', 'pago', 'falhou' ou 'cancelado' (conferido na API da Pagar.me)
-- pag_pedido: id do pedido na Pagar.me (or_...); frete em centavos; pago_em: quando a Pagar.me confirmou
-- betalabs_cliente: id do cliente criado na Betalabs para a nota (Adriano, 15/12); betalabs_situacao: '', 'enviando',
--   'cadastrado' ou 'conferir: <motivo>' (a equipe cadastra à mão)
ALTER TABLE pedidos ADD COLUMN pag_metodo TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN pag_situacao TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN pag_pedido TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN frete INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN pago_em TEXT;
ALTER TABLE pedidos ADD COLUMN betalabs_cliente TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN betalabs_situacao TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS pedidos_pagarme ON pedidos (pag_pedido);
