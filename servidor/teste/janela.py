"""Conferência da janela "Quer incluir?" (Ajustes > Janela antes de fechar), contra o servidor local.
  Servidor local no ar (veja servidor.py), depois: python3 teste/semente.py && python3 teste/janela.py
"""
import sys, requests
BASE = 'http://127.0.0.1:8787'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
H = {'Origin': BASE, 'X-Painel': '1'}
ok = 0
def confere(cond, texto):
    global ok
    if not cond: print('FALHOU:', texto); sys.exit(1)
    ok += 1
def sql(q, p=None):
    r = requests.post(DB, json={'sql': q, 'params': p or []}); r.raise_for_status(); return r.json()
sql("UPDATE ajustes SET valor = 0 WHERE chave = 'oferta_ligada'"); sql('DELETE FROM oferta'); sql('DELETE FROM textos')
s = requests.Session()
cod = s.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'Janela teste'}, headers=H).json()['codigo']
sql("UPDATE aparelhos SET situacao = 'liberado', liberado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), usado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE codigo = ?", [cod])
d = s.get(f'{BASE}/painel/api/dados', headers=H).json()
confere(d['oferta'] == {'ligada': False, 'produtos': [], 'titulo': '', 'sub': ''}, 'começa desligada')
confere('oferta_ligada' not in d['taxas'], 'taxas sem a chave da janela')
cat = requests.get(f'{BASE}/api/catalogo').json(); confere(cat['oferta']['produtos'] == [], 'catálogo sem janela')
com = [p for p in d['produtos'] if p['preco'] > 0]; sem = [p for p in d['produtos'] if not p['preco']]
r = s.put(f'{BASE}/painel/api/oferta', json={'ligada': True, 'produtos': []}, headers=H); confere(r.status_code == 400, 'ligar sem produto é recusado')
ids = [p['id'] for p in com[:4]] + ([sem[0]['id']] if sem else [])
r = s.put(f'{BASE}/painel/api/oferta', json={'ligada': True, 'produtos': ids, 'titulo': 'Título teste', 'sub': ''}, headers=H); confere(r.status_code == 200, f'salva {r.text}')
d = s.get(f'{BASE}/painel/api/dados', headers=H).json()
confere(d['oferta']['ligada'] and d['oferta']['produtos'] == ids[:3], f'até 3, na ordem: {d["oferta"]}')
cat = requests.get(f'{BASE}/api/catalogo').json()
confere([o['id'] for o in cat['oferta']['produtos']] == ids[:3], 'catálogo com a janela')
confere(cat['oferta']['titulo'] == 'Título teste' and cat['oferta']['sub'] == '', 'textos da janela')
confere(d['oferta']['titulo'] == 'Título teste', 'painel lê o título')
confere(all(set(o) == {'id', 'nome', 'preco', 'moagem', 'foto'} for o in cat['oferta']['produtos']), 'catálogo sem custo')
# pedido com um produto da janela que não é opcional do kit
kit = cat['kits'][0]
fora = next(o for o in cat['oferta']['produtos'] if o['id'] not in {x['id'] for x in kit['opcionais']} | {x['id'] for x in kit['itens']})
base = {'kit': kit['id'], 'nome': 'Cliente teste', 'contato': '(54) 99999-0000', 'qtdKits': 2, 'entrega': {'tipo': 'combinar'}, 'teste': True}
r = requests.post(f'{BASE}/api/pedidos', json={**base, 'escolha': {'itens': {}, 'extras': {fora['id']: 1}}, 'ofertaVista': True})
confere(r.status_code == 201 and r.json()['valorKit'] == kit['preco'] + fora['preco'], f'valor com o item da janela {r.text}')
pid = r.json()['id']
det = s.get(f'{BASE}/painel/api/dados', headers=H).json()
p = next(x for x in det['pedidos'] if x['id'] == pid)['detalhe']
confere(p['janela'] == {'vista': True, 'incluiu': [fora['nome']]}, f'pedido marca a janela {p.get("janela")}')
confere(any(i['id'] == fora['id'] and i['extra'] for i in p['itens']), 'item entra como acrescentado')
r = requests.post(f'{BASE}/api/pedidos', json={**base, 'escolha': {'itens': {}, 'extras': {}}, 'ofertaVista': True})
p = next(x for x in s.get(f'{BASE}/painel/api/dados', headers=H).json()['pedidos'] if x['id'] == r.json()['id'])['detalhe']
confere(p['janela'] == {'vista': True, 'incluiu': []}, 'viu e não incluiu')
# desligada: o item da janela não vale mais
r = s.put(f'{BASE}/painel/api/oferta', json={'ligada': False, 'produtos': ids[:1]}, headers=H); confere(r.ok, 'desliga')
confere(requests.get(f'{BASE}/api/catalogo').json()['oferta']['produtos'] == [], 'catálogo sem janela de novo')
r = requests.post(f'{BASE}/api/pedidos', json={**base, 'escolha': {'itens': {}, 'extras': {fora['id']: 1}}})
confere(r.status_code == 201 and r.json()['valorKit'] == kit['preco'], 'desligada, o item é ignorado')
sql("DELETE FROM pedidos WHERE nome = 'Cliente teste'")
print(f'TUDO CERTO: {ok} conferências')
