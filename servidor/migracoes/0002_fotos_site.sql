-- Fotos da vitrine trocadas pelo painel (aba Site). Lugar sem linha aqui usa a foto padrão do site (fotos-site.js).
CREATE TABLE fotos_site (
  lugar TEXT PRIMARY KEY,                  -- id do lugar em fotos-site.js (capa, capaLarga, banner, insta1…)
  foto TEXT NOT NULL REFERENCES fotos(id),
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL DEFAULT ''
);
