-- Preço do kit (Adriano, 13/12/2026): passa a ser a soma do preço avulso dos itens (qtd × preço) mais um
-- adicional de serviço por kit, que o cliente não vê separado. Retirar um item desconta o preço avulso dele.
-- Antes o kit tinha um preço fixo (coluna preco, removida no 0004 depois da publicação do servidor novo).
ALTER TABLE kits ADD COLUMN adicional INTEGER NOT NULL DEFAULT 0;
