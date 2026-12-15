-- Pagamento no site no site (Pagar.me, depois Mercado Pago; Adriano, 15/12/2026). Só acrescenta colunas: o servidor antigo continua funcionando.
-- pag_metodo: '' (pedido pelo WhatsApp), 'pix' ou 'cartao'
-- pag_situacao: '' (WhatsApp), 'aguardando', 'analise' (em análise no Mercado Pago), 'pago', 'falhou', 'cancelado' ou
--   'estornado' (conferido na API de pagamento)
-- pag_pedido: id da order no Mercado Pago (ORD...); frete em centavos; pago_em: quando o pagamento foi confirmado
-- betalabs_cliente: id do cliente criado na Betalabs para a nota (Adriano, 15/12); betalabs_situacao: '', 'enviando',
--   'cadastrado', 'existente' (já tinha cadastro) ou 'conferir: <motivo>' (a equipe cadastra à mão)
ALTER TABLE pedidos ADD COLUMN pag_metodo TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN pag_situacao TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN pag_pedido TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN frete INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN pago_em TEXT;
ALTER TABLE pedidos ADD COLUMN betalabs_cliente TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN betalabs_situacao TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS pedidos_pagarme ON pedidos (pag_pedido);
