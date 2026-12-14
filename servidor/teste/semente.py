"""Dados de TESTE no servidor local, para o telas_loja.py: kits, nomes e preços inventados só para conferir as telas.

Nada daqui vai para o ar nem vale como preço: os kits e preços de verdade são os que o Adriano cadastra no painel.
Apaga o banco de teste no começo.
"""
import requests, sys
BASE = 'http://127.0.0.1:8787'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
H = {'Origin': BASE, 'X-Painel': '1'}
def sql(q, params=None):
    r = requests.post(DB, json={'sql': q, 'params': params or []}); r.raise_for_status(); return r.json()
for t in ['textos', 'oferta', 'fotos_site', 'kit_itens', 'kits', 'produtos', 'pedidos', 'aparelhos', 'historico', 'limites', 'fotos']:
    sql(f'DELETE FROM {t}')
s = requests.Session()
cod = s.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'Semente de teste'}, headers=H).json()['codigo']
sql("UPDATE aparelhos SET situacao = 'liberado', liberado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), usado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE codigo = ?", [cod])
def foto(caminho, w, h):
    r = s.post(f'{BASE}/painel/api/fotos', data=open(caminho, 'rb').read(), headers={**H, 'X-Largura': str(w), 'X-Altura': str(h)}); assert r.status_code == 201, r.text; return r.json()['id']
from PIL import Image
def foto_arq(caminho):
    w, h = Image.open(caminho).size; return foto(caminho, w, h)
import pathlib
R = str(pathlib.Path(__file__).resolve().parents[2] / 'img')
ids = {}
def prod(chave, nome, cat, preco=0, recorte=None, moagem=False):
    pid = f'teste-{chave}-0001'
    c = {'nome': nome, 'categoria': cat, 'preco': preco, 'moagem': moagem}
    if recorte: c['foto'] = foto_arq(f'{R}/recortes/{recorte}.webp')
    r = s.put(f'{BASE}/painel/api/produtos/{pid}', json=c, headers=H); assert r.ok, r.text
    ids[chave] = pid
prod('cafe', 'Café Especial 250g', 'Cafés', 5990, moagem=True)
prod('drip', 'Drip Coffee (caixa com 10 sachês)', 'Cafés', 4500)
prod('xic', 'Xícara de cerâmica grande', 'Xícaras', 3990, '6f65a543-6ff1-4433-a1d2-01bc7a55a921')
prod('xart', 'Xícara artesanal Blooming', 'Xícaras', 4990, 'ccf753ce-7f49-45c4-900a-6e43ff607ef3')
prod('prensa', 'Prensa Francesa', 'Acessórios', 8990, '740272cf-ae5a-4d4f-af69-b5547b984675')
prod('v60', 'Coador V60', 'Acessórios', 6990, '43b99159-8be1-4469-89d7-52c52bcdd04a')
prod('presca', 'Presca | Medida Certa', 'Acessórios', 2990, '785f766c-0886-480d-a340-18c484a6a745')
prod('moedor', 'Moedor Manual', 'Acessórios', 24990, 'e8dfc94c-0644-427f-ace0-8ffadd33c66f')
prod('kraft', 'Caixa Kraft Quadrada', 'Caixas', 900, 'ad726fe6-875b-4478-9bf5-03ef8333cef9')
prod('branca', 'Caixa Premium Branca', 'Caixas', 1500, '737bb96f-592a-4fdd-8863-e7f096e744b5')
def kit(nome, texto, adicional, img, itens, opcionais, moagem=''):
    c = {'nome': nome, 'texto': texto, 'adicional': adicional, 'foto': foto_arq(f'{R}/{img}.webp'), 'naLoja': True, 'moagem': moagem,
         'itens': [{'produto': ids[p], 'qtd': q, 'retiravel': r} for p, q, r in itens], 'opcionais': [{'produto': ids[p], 'max': m} for p, m in opcionais]}
    r = s.post(f'{BASE}/painel/api/kits', json=c, headers=H); assert r.status_code == 201, r.text; return r.json()['id']
kit('Kit Pausa', 'Um café de microlote em pacote, Drip Coffees para o dia a dia e duas xícaras.', 2000, 'F0615',
    [('kraft', 1, False), ('cafe', 1, False), ('drip', 1, True), ('xic', 2, True)], [('cafe', 2), ('presca', 1), ('prensa', 1)])
kit('Kit Prensa Francesa', 'Dois cafés, a prensa francesa e duas xícaras artesanais: o presente para quem prepara em casa.', 2000, 'F0613',
    [('branca', 1, False), ('cafe', 2, False), ('prensa', 1, False), ('xart', 2, True)], [('drip', 2)], 'Moagem Grossa (Prensa Francesa)')
kit('Kit Coado', 'Dois cafés, o coador V60 e a Presca, a colher que mede a dose certa.', 2000, 'F0619',
    [('branca', 1, False), ('cafe', 2, False), ('v60', 1, False), ('presca', 1, False)], [])
kit('Kit Moagem na Hora', 'Dois cafés em grãos, o moedor manual e a Presca, para moer cada xícara na hora.', 2000, 'F0623',
    [('kraft', 1, False), ('cafe', 2, False), ('moedor', 1, False), ('presca', 1, True)], [('xic', 2)], 'Torrado em Grãos')
c = requests.get(f'{BASE}/api/catalogo').json()
print('kits de teste:', [(k['nome'], k['preco'], len(k['itens']), len(k['opcionais'])) for k in c['kits']])
