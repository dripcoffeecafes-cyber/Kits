-- Selo da ocasião de cada kit no catálogo PDF (Adriano, 14/12): ex. "PARA COMPARTILHAR". Editável no painel (Kits). Vazio = sem selo.
ALTER TABLE kits ADD COLUMN selo TEXT NOT NULL DEFAULT '';
