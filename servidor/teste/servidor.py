"""Conferência do servidor dos kits inteiro (acesso, fotos, produtos, kits, catálogo, pedidos, histórico).

Roda contra o servidor local, nunca contra o que está no ar: apaga o banco de teste no começo.
  1. cd servidor && npx wrangler d1 migrations apply kits --local && npx wrangler dev -c wrangler.jsonc -c teste/erp_falso/wrangler.jsonc --port 8787 --ip 127.0.0.1
  2. pip install requests pillow && python3 teste/servidor.py
"""
import io, json, sys, requests
import xml.etree.ElementTree as ET
from PIL import Image

BASE = 'http://127.0.0.1:8787'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
H = {'Origin': BASE, 'X-Painel': '1'}
ok = 0
def confere(cond, texto):
    global ok
    if not cond:
        print('FALHOU:', texto); sys.exit(1)
    ok += 1
def sql(q, params=None):
    r = requests.post(DB, json={'sql': q, 'params': params or []}); r.raise_for_status(); return r.json()

for t in ['textos', 'oferta', 'fotos_site', 'kit_itens', 'kits', 'produtos', 'pedidos', 'aparelhos', 'historico', 'limites', 'fotos']:
    sql(f'DELETE FROM {t}')
s = requests.Session()
# --- acesso
r = s.get(f'{BASE}/painel/api/sessao'); confere(r.json() == {'situacao': 'sem'}, 'sessão sem aparelho')
r = s.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'Teste'}); confere(r.status_code == 403, f'pedido sem origem é recusado ({r.status_code})')
r = s.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'T'}, headers=H); confere(r.status_code == 400, 'nome curto')
r = s.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'Celular de teste'}, headers=H)
confere(r.status_code == 201 and r.json()['situacao'] == 'pendente', 'pede acesso'); codigo = r.json()['codigo']
confere('HttpOnly' in r.headers['Set-Cookie'] and 'SameSite=Strict' in r.headers['Set-Cookie'] and 'Path=/painel' in r.headers['Set-Cookie'], 'cookie protegido')
r = s.get(f'{BASE}/painel/api/sessao'); confere(r.json()['situacao'] == 'pendente' and r.json()['codigo'] == codigo, 'sessão pendente mostra o código')
r = s.get(f'{BASE}/painel/api/dados'); confere(r.status_code == 401, 'pendente não entra')
# liberação pelo banco (o que o Claude faz pelo conector no primeiro aparelho)
sql("UPDATE aparelhos SET situacao = 'liberado', liberado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), liberado_por = 'Claude (chat)', usado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE codigo = ? AND situacao = 'pendente'", [codigo])
r = s.get(f'{BASE}/painel/api/sessao'); confere(r.json() == {'situacao': 'liberado', 'nome': 'Celular de teste'}, 'liberado')
r = s.get(f'{BASE}/painel/api/dados'); d = r.json()
confere(r.status_code == 200 and d['produtos'] == [] and d['kits'] == [] and len(d['moagens']) == 4, 'dados vazios')
confere(d['aparelhos'][0]['este'] is True, 'aparelho atual marcado')
# cookie falsificado
r = requests.get(f'{BASE}/painel/api/dados', cookies={'kits_aparelho': s.cookies.get('kits_aparelho')[:-1] + ('0' if s.cookies.get('kits_aparelho')[-1] != '0' else '1')}); confere(r.status_code == 401, 'segredo errado não entra')
r = s.put(f'{BASE}/painel/api/produtos/aaaaaaaa-1111', json={'nome': 'X', 'categoria': 'Cafés'}); confere(r.status_code == 403, 'mudança sem origem é recusada')

# --- fotos
def foto(cor, tam, fmt='WEBP'):
    b = io.BytesIO(); Image.new('RGB', tam, cor).save(b, fmt, quality=80); return b.getvalue()
r = s.post(f'{BASE}/painel/api/fotos', data=b'isto nao e foto, e texto bem comprido', headers=H); confere(r.status_code == 400, 'arquivo que não é foto')
r = s.post(f'{BASE}/painel/api/fotos', data=b'\xff\xd8\xff' + b'0' * 1_300_000, headers=H); confere(r.status_code == 413, 'foto grande demais')
r = s.post(f'{BASE}/painel/api/fotos', data=foto((200, 120, 80), (900, 1200)), headers={**H, 'X-Largura': '900', 'X-Altura': '1200'}); confere(r.status_code == 201, 'envia foto do kit'); foto_kit = r.json()['id']
r = s.post(f'{BASE}/painel/api/fotos', data=foto((90, 60, 40), (600, 600), 'JPEG'), headers={**H, 'X-Largura': '600', 'X-Altura': '600'}); foto_prod = r.json()['id']
r = requests.get(f'{BASE}/api/foto/{foto_kit}'); confere(r.status_code == 200 and r.headers['Content-Type'] == 'image/webp' and 'immutable' in r.headers['Cache-Control'] and Image.open(io.BytesIO(r.content)).size == (900, 1200), 'foto volta inteira')
r = requests.get(f'{BASE}/api/foto/{foto_prod}.jpg'); confere(r.headers['Content-Type'] == 'image/jpeg', 'jpg')
r = requests.get(f'{BASE}/api/foto/{foto_kit}.jpg'); confere(r.headers['Content-Type'] == 'image/jpeg' and Image.open(io.BytesIO(r.content)).format == 'JPEG' and Image.open(io.BytesIO(r.content)).size == (900, 1200), 'foto WebP sai em JPG para a Meta')
r = requests.get(f'{BASE}/api/foto/' + '0' * 24); confere(r.status_code == 404, 'foto que não existe')

# --- produtos
P = {'cafe': 'p-cafe-0001', 'drip': 'p-drip-0001', 'xic': 'p-xicara-01', 'caixa': 'p-caixa-001', 'prensa': 'p-prensa-01'}
def produto(chave, **c): return s.put(f"{BASE}/painel/api/produtos/{P[chave]}", json=c, headers=H)
confere(produto('cafe', nome='Café Especial 250g', categoria='Cafés', preco=5990, moagem=True).status_code == 200, 'café')
confere(produto('drip', nome='Drip Coffee (caixa)', categoria='Cafés', preco=4500, moagem=False).status_code == 200, 'drip')
confere(produto('xic', nome='Xícara de cerâmica', categoria='Xícaras', preco=3990, foto=foto_prod).status_code == 200, 'xícara')
confere(produto('caixa', nome='Caixa Kraft', categoria='Caixas').status_code == 200, 'caixa sem preço')
confere(produto('prensa', nome='Prensa Francesa', categoria='Acessórios').status_code == 200, 'prensa sem preço')
confere(produto('prensa', categoria='Nada').status_code == 400, 'categoria inválida')
confere(produto('prensa', nome='').status_code == 400, 'nome vazio')
confere(produto('xic', foto='f' * 24).status_code == 400, 'foto inexistente')
confere(produto('xic', preco=4290).status_code == 200, 'muda só o preço')
d = s.get(f'{BASE}/painel/api/dados').json()
x = next(p for p in d['produtos'] if p['id'] == P['xic'])
confere(produto('xic', custo=1777).ok and next(p for p in s.get(f'{BASE}/painel/api/dados').json()['produtos'] if p['id'] == P['xic'])['custo'] == 1777, 'custo do produto gravado')
d = s.get(f'{BASE}/painel/api/dados').json()
x = next(p for p in d['produtos'] if p['id'] == P['xic'])
confere(d['taxas'] == {'imposto': 500, 'cartao': 390}, f"taxas padrão: {d['taxas']}")
confere(s.put(f'{BASE}/painel/api/taxas', json={'imposto': 600, 'cartao': 420}, headers=H).ok and s.get(f'{BASE}/painel/api/dados').json()['taxas'] == {'imposto': 600, 'cartao': 420}, 'muda as taxas')
confere(s.put(f'{BASE}/painel/api/taxas', json={'imposto': 500, 'cartao': 390}, headers=H).ok, 'volta as taxas')
confere(requests.put(f'{BASE}/painel/api/taxas', json={'imposto': 0}, headers=H).status_code in (401, 403), 'taxas sem acesso: recusa')
confere(x['preco'] == 4290 and x['nome'] == 'Xícara de cerâmica' and x['foto'] == foto_prod and x['fotoUrl'].endswith(foto_prod), 'preço muda e o resto fica')

# --- kits
kit = {'nome': 'Kit Pausa Às 3', 'texto': 'Café, drip e xícara.', 'adicional': 2000, 'foto': foto_kit, 'moagem': '', 'naLoja': True,
       'itens': [{'produto': P['caixa'], 'qtd': 1, 'retiravel': False}, {'produto': P['cafe'], 'qtd': 2, 'retiravel': False},
                 {'produto': P['xic'], 'qtd': 2, 'retiravel': True}, {'produto': P['prensa'], 'qtd': 1, 'retiravel': True}, {'produto': 'nao-existe-0', 'qtd': 1}],
       'opcionais': [{'produto': P['drip'], 'max': 3}, {'produto': P['caixa'], 'max': 1}]}
r = s.post(f'{BASE}/painel/api/kits', json=kit, headers=H); confere(r.status_code == 201 and r.json()['id'] == 'kit-pausa-as-3', f'cria kit com endereço do nome ({r.text})'); kid = r.json()['id']
r = s.post(f'{BASE}/painel/api/kits', json={**kit, 'naLoja': False, 'foto': None, 'adicional': 0}, headers=H); confere(r.json()['id'] == 'kit-pausa-as-3-2', 'segundo kit de mesmo nome ganha -2'); kid2 = r.json()['id']
c = requests.get(f'{BASE}/api/catalogo', headers={'Origin': 'https://kits.bloomingclub.com.br'})
confere(c.headers.get('Access-Control-Allow-Origin') == 'https://kits.bloomingclub.com.br', 'catálogo liberado para a loja')
confere('Access-Control-Allow-Origin' not in requests.get(f'{BASE}/api/catalogo', headers={'Origin': 'https://outro.site'}).headers, 'outro site não lê pelo navegador')
confere(c.json()['kits'] == [], 'kit com produto sem preço avulso não aparece')
confere(produto('caixa', preco=1000).ok and produto('prensa', preco=8990).ok, 'preço avulso da caixa e da prensa')
ks = requests.get(f'{BASE}/api/catalogo').json()['kits']; confere(len(ks) == 1 and ks[0]['id'] == kid, 'só o kit ligado, com foto e preço, aparece')
r = requests.get(f'{BASE}/api/catalogo-meta.xml'); g = '{http://base.google.com/ns/1.0}'; im = ET.fromstring(r.content).findall('.//item')
confere(len(im) == 1 and im[0].findtext(g + 'id') == kid and im[0].findtext(g + 'price') == f"{ks[0]['preco'] / 100:.2f} BRL" and im[0].findtext(g + 'image_link').endswith(f'{foto_kit}.jpg'), 'arquivo da Meta traz o kit com o preço da loja')
k = ks[0]
PRECO = 2000 + 1000 + 2 * 5990 + 2 * 4290 + 8990   # adicional + soma dos itens (qtd × avulso)
confere(k['preco'] == PRECO and k['foto']['largura'] == 900 and k['foto']['altura'] == 1200, 'preço e foto do kit')
confere([i['id'] for i in k['itens']] == [P['caixa'], P['cafe'], P['xic'], P['prensa']], 'itens na ordem, sem o produto que não existe')
it = {i['id']: i for i in k['itens']}
confere(it[P['xic']]['retiravel'] and it[P['xic']]['preco'] == 4290, 'xícara pode sair e mostra o preço')
confere(it[P['prensa']]['retiravel'] and it[P['prensa']]['preco'] == 8990, 'prensa pode sair e mostra o preço')
confere('preco' not in it[P['cafe']] and it[P['cafe']]['moagem'] is True, 'item fixo não mostra preço; café pede moagem')
confere([o['id'] for o in k['opcionais']] == [P['drip'], P['caixa']] and k['opcionais'][0]['max'] == 99, 'opcionais com preço e sem limite')
confere('2000' not in json.dumps(k), 'adicional não vaza no catálogo')
confere(k['moagem'] == 'Moagem Média (Coado, Filtro)', 'moagem padrão')
texto = json.dumps(c.json())
confere('5990' not in texto, 'preço de item fixo não vaza no catálogo')
confere('custo' not in texto and '1777' not in texto, 'custo não vaza no catálogo')

# --- pedido
pedido = {'kit': kid, 'escolha': {'itens': {P['xic']: 1, P['prensa']: 0, P['cafe']: 0}, 'extras': {P['drip']: 2, P['caixa']: 5}},
          'moagens': {P['cafe']: 'Moagem Grossa (Prensa Francesa)'}, 'qtdKits': 3, 'nome': 'Maria Teste', 'contato': '(54) 99999-0000',
          'cartao': {'ligado': True, 'para': 'Ana', 'de': 'Maria', 'msg': 'Feliz Natal!\nCom carinho.'}, 'entrega': {'tipo': 'local', 'dia': '2026-12-16', 'janela': 'manha'}, 'obs': 'Portão azul', 'teste': True}
r = requests.post(f'{BASE}/api/pedidos', json=pedido, headers={'Origin': 'https://kits.bloomingclub.com.br'})
confere(r.status_code == 201, f'pedido aceito ({r.text})')
VALOR = PRECO - 4290 - 8990 + 2 * 4500 + 5 * 1000   # opcional sem limite (13/12): as 5 caixas contam
confere(r.json()['valorKit'] == VALOR and r.json()['total'] == 3 * VALOR, f"valor recalculado no servidor: {r.json()}")
confere(requests.post(f'{BASE}/api/pedidos', json={**pedido, 'kit': kid2}).status_code == 409, 'kit fora da loja não aceita pedido')
confere(requests.post(f'{BASE}/api/pedidos', json={**pedido, 'kit': ''}).status_code == 400, 'pedido sem kit')
confere(requests.post(f'{BASE}/api/pedidos', json={**pedido, 'contato': '123'}).status_code == 400, 'pedido sem WhatsApp')
confere(requests.post(f'{BASE}/api/pedidos', data='x' * 20000, headers={'Content-Type': 'application/json'}).status_code == 413, 'pedido grande demais')
d = s.get(f'{BASE}/painel/api/dados').json(); p = d['pedidos'][0]
confere(p['nome'] == 'Maria Teste' and p['qtd_kits'] == 3 and p['mudou'] and p['teste'], 'pedido aparece no painel')
nomes = [(i['nome'], i['qtd'], i['moagem'], i['extra']) for i in p['detalhe']['itens']]
confere(nomes == [('Caixa Kraft', 6, '', False), ('Café Especial 250g', 2, 'Moagem Grossa (Prensa Francesa)', False), ('Xícara de cerâmica', 1, '', False), ('Drip Coffee (caixa)', 2, '', True)], f'itens finais: {nomes}')
confere(p['detalhe']['retirados'] == [{'id': P['xic'], 'nome': 'Xícara de cerâmica', 'qtd': 1}, {'id': P['prensa'], 'nome': 'Prensa Francesa', 'qtd': 1}], 'retirados')
confere(p['detalhe']['cartao']['msg'] == 'Feliz Natal!\nCom carinho.' and p['detalhe']['entrega'] == {'tipo': 'local', 'dia': '2026-12-16', 'janela': 'manha'}, 'cartão e entrega')
# --- cartão pronto (15/12): só no painel; a loja não mostra modelo e o pedido não grava modelo
confere('modelo' not in p['detalhe']['cartao'], 'pedido sem modelo')
confere(s.put(f'{BASE}/painel/api/cartao', json={'ligado': True, 'modelos': []}, headers=H).status_code == 400, 'ligar sem modelo é recusado')
confere(s.put(f'{BASE}/painel/api/cartao', json={'ligado': True, 'modelos': ['natal-cruzados', 'inventado']}, headers=H).ok, 'liga o cartão pronto')
dc = s.get(f'{BASE}/painel/api/dados').json()['cartao']
confere(dc['ligado'] and dc['ativos'] == ['natal-cruzados'] and len(dc['modelos']) >= 2, f'cartão no painel: {dc}')
confere('cartao' not in requests.get(f'{BASE}/api/catalogo').json(), 'catálogo da loja sem cartão pronto')
r = requests.post(f'{BASE}/api/pedidos', json={**pedido, 'cartao': {**pedido['cartao'], 'modelo': 'natal-cruzados'}}, headers={'Origin': 'https://kits.bloomingclub.com.br'})
confere('modelo' not in {x['id']: x for x in s.get(f'{BASE}/painel/api/dados').json()['pedidos']}[r.json()['id']]['detalhe']['cartao'], 'modelo vindo da loja é ignorado')
confere(s.put(f'{BASE}/painel/api/cartao', json={'ligado': False, 'modelos': ['natal-pendurado', 'natal-cruzados']}, headers=H).ok, 'desliga')
confere('cartao_ligado' not in json.dumps(s.get(f'{BASE}/painel/api/dados').json()['taxas']), 'ajuste do cartão não entra nas taxas')
s.delete(f"{BASE}/painel/api/pedidos/{r.json()['id']}", headers=H)
r = s.patch(f"{BASE}/painel/api/pedidos/{p['id']}", json={'situacao': 'atendido'}, headers=H); confere(r.ok, 'marca atendido')
confere(s.get(f'{BASE}/painel/api/dados').json()['pedidos'][0]['situacao'] == 'atendido', 'atendido gravado')

# --- mudar kit, ordem, excluir
r = s.put(f'{BASE}/painel/api/kits/{kid}', json={**kit, 'nome': 'Kit Pausa', 'adicional': 3000}, headers=H); confere(r.status_code == 200 and r.json()['id'] == kid, 'muda nome e adicional sem mudar o endereço')
confere(requests.get(f'{BASE}/api/catalogo').json()['kits'][0]['preco'] == PRECO + 1000, 'adicional novo entra no preço')
confere(requests.get(f'{BASE}/api/catalogo').json()['kits'][0]['nome'] == 'Kit Pausa', 'nome novo no catálogo')
confere(s.delete(f"{BASE}/painel/api/produtos/{P['xic']}", headers=H).status_code == 409, 'produto em uso não exclui')
confere(s.post(f'{BASE}/painel/api/kits/ordem', json={'ids': [kid2, kid]}, headers=H).ok, 'ordem')
confere([k['id'] for k in s.get(f'{BASE}/painel/api/dados').json()['kits']] == [kid2, kid], 'ordem gravada')
confere(s.delete(f'{BASE}/painel/api/kits/{kid2}', headers=H).ok, 'exclui kit 2')
confere(s.delete(f'{BASE}/painel/api/kits/{kid2}', headers=H).status_code == 404, 'kit já excluído')
h = sql('SELECT acao, alvo, detalhe FROM historico ORDER BY id')
acoes = [l[0] for l in h['result'][0]['results']['rows']] if 'rows' in h['result'][0]['results'] else [l['acao'] for l in h['result'][0]['results']]
confere('adicional do kit' in acoes and 'preço do produto' in acoes and 'kit excluído' in acoes, f'histórico: {acoes}')

# --- segundo aparelho, liberado pelo painel
s2 = requests.Session()
c2 = s2.post(f'{BASE}/painel/api/aparelhos', json={'nome': 'Celular da Manoela'}, headers=H).json()['codigo']
ap = next(a for a in s.get(f'{BASE}/painel/api/dados').json()['aparelhos'] if a['situacao'] == 'pendente')
confere(ap['codigo'] == c2 and ap['nome'] == 'Celular da Manoela', 'pedido de acesso aparece para quem já entrou')
confere(s2.post(f"{BASE}/painel/api/aparelhos/{ap['id']}/liberar", headers=H).status_code == 401, 'pendente não se libera sozinho')
confere(s.post(f"{BASE}/painel/api/aparelhos/{ap['id']}/liberar", headers=H).ok, 'libera pelo painel')
confere(s2.get(f'{BASE}/painel/api/dados').status_code == 200, 'segundo aparelho entra')
confere(s.delete(f"{BASE}/painel/api/aparelhos/{ap['id']}", headers=H).ok, 'tira o acesso')
confere(s2.get(f'{BASE}/painel/api/dados').status_code == 401 and s2.get(f'{BASE}/painel/api/sessao').json() == {'situacao': 'sem'}, 'aparelho bloqueado fica de fora')
eu = next(a for a in s.get(f'{BASE}/painel/api/dados').json()['aparelhos'] if a['este'])
confere(s.delete(f"{BASE}/painel/api/aparelhos/{eu['id']}", headers=H).status_code == 409, 'o último aparelho não perde o acesso por engano')
confere(requests.get(f'{BASE}/api/nada').status_code == 404 and requests.get(f'{BASE}/qualquer').status_code == 404, '404')
r = requests.options(f'{BASE}/api/pedidos', headers={'Origin': 'https://kits.bloomingclub.com.br', 'Access-Control-Request-Method': 'POST'}); confere(r.status_code == 204 and 'POST' in r.headers['Access-Control-Allow-Methods'], 'preflight')
# --- fotos do site (aba Site)
d = s.get(f'{BASE}/painel/api/dados').json()
confere(len(d['lugares']) == 12 and d['site'] == {} and d['lugares'][0]['padrao'].endswith('/img/F0612.webp'), 'lugares do site e padrão')
r = s.post(f'{BASE}/painel/api/fotos', data=foto((10, 120, 80), (2400, 960)), headers={**H, 'X-Largura': '2400', 'X-Altura': '960'}); f_larga = r.json()['id']
confere(s.put(f'{BASE}/painel/api/site/capaLarga', json={'foto': f_larga}, headers=H).ok, 'troca a capa do computador')
confere(s.put(f'{BASE}/painel/api/site/naoExiste', json={'foto': f_larga}, headers=H).status_code == 404, 'lugar que não existe')
confere(s.put(f'{BASE}/painel/api/site/banner', json={'foto': 'f' * 24}, headers=H).status_code == 400, 'foto que não existe')
confere(requests.put(f'{BASE}/painel/api/site/banner', json={'foto': f_larga}, headers=H).status_code == 401, 'sem acesso não troca')
c = requests.get(f'{BASE}/api/catalogo').json()
confere(c['site'] == {'capaLarga': {'url': f'{BASE}/api/foto/{f_larga}', 'largura': 2400, 'altura': 960}}, f"catálogo traz a foto do site ({c['site']})")
sql("UPDATE fotos SET criado_em = '2000-01-01T00:00:00Z'")
confere(s.put(f'{BASE}/painel/api/produtos/{P["cafe"]}', json={'nome': 'Café Especial 250g', 'categoria': 'Cafés', 'preco': 5990, 'moagem': True}, headers=H).ok, 'salvar produto não apaga a foto do site')
confere(requests.get(f'{BASE}/api/foto/{f_larga}').status_code == 200, 'foto do site continua guardada')
confere(s.delete(f'{BASE}/painel/api/site/capaLarga', headers=H).ok and requests.get(f'{BASE}/api/catalogo').json()['site'] == {}, 'volta à padrão')

# --- painel dentro do ERP (login do ERP; servidor de mentira em teste/erp_falso): a sessão vai num cabeçalho, vale 12 h e não aparece em Ajustes
import hashlib
ERP = 'https://cafes.bloomingclub.com.br'
r = requests.options(f'{BASE}/api/erp/sessao', headers={'Origin': ERP, 'Access-Control-Request-Method': 'POST'})
confere(r.status_code == 204 and r.headers.get('Access-Control-Allow-Origin') == ERP, 'ERP pode pedir a sessão')
r = requests.options(f'{BASE}/api/erp/sessao', headers={'Origin': 'https://outro.site', 'Access-Control-Request-Method': 'POST'})
confere('Access-Control-Allow-Origin' not in r.headers, 'outro site não pode pedir a sessão')
pede = lambda corpo: requests.post(f'{BASE}/api/erp/sessao', json=corpo, headers={'Origin': ERP})
for corpo, caso in [({'erpSessao': 'c' * 64}, 'sessão desconhecida'), ({'erpSessao': 'b' * 64}, 'pessoa bloqueada'), ({'erpSessao': 'a.b.c'}, 'sessão malformada'), ({}, 'sem sessão')]:
    r = pede(corpo); confere(r.status_code == 403 and r.headers.get('Access-Control-Allow-Origin') == ERP, f'{caso} é recusada ({r.status_code})')
r = pede({'erpSessao': 'a' * 64}); confere(r.status_code == 201 and '/painel/#erp=' in r.json()['url'], f'pessoa ativa no ERP recebe o endereço do painel ({r.status_code} {r.text[:80]})')
r = requests.get(f'{BASE}/painel/api/dados', headers={'X-Kits-Sessao': r.json()['url'].split('#erp=')[1]}); confere(r.status_code == 200, 'o endereço recebido abre o painel')
def sessao_erp(idade_h):
    i, seg = hashlib.sha256(f'i{idade_h}'.encode()).hexdigest()[:24], hashlib.sha256(f's{idade_h}'.encode()).hexdigest()
    sql("INSERT INTO aparelhos (id, segredo, codigo, nome, navegador, situacao, criado_em) VALUES (?, ?, '', 'Sistema de gestão', 'ERP', 'liberado', strftime('%Y-%m-%dT%H:%M:%fZ','now', ?))",
        [i, hashlib.sha256(seg.encode()).hexdigest(), f'-{idade_h} hours'])
    return {'X-Kits-Sessao': f'{i}.{seg}'}
nova, velha = sessao_erp(1), sessao_erp(13)
r = requests.get(f'{BASE}/painel/api/dados', headers=nova); d = r.json()
confere(r.status_code == 200 and len(d['produtos']) > 0, 'sessão do ERP abre o painel sem cookie')
confere(all(a['nome'] != 'Sistema de gestão' for a in d['aparelhos']), 'sessão do ERP não aparece em Ajustes')
confere(requests.get(f'{BASE}/painel/api/dados', headers=velha).status_code == 401, 'sessão do ERP vence em 12 h')
r = requests.put(f'{BASE}/painel/api/produtos/{P["cafe"]}', json={'nome': 'Café Especial 250g', 'categoria': 'Cafés', 'preco': 5990, 'moagem': True}, headers={**H, **nova})
confere(r.ok, f'sessão do ERP comanda igual ({r.status_code} {r.text[:80]})')
confere(requests.put(f'{BASE}/painel/api/produtos/{P["cafe"]}', json={'nome': 'X', 'categoria': 'Cafés'}, headers={**H, **velha}).status_code == 401, 'sessão vencida não comanda')
r = requests.get(f'{BASE}/painel/'); csp = r.headers.get('Content-Security-Policy', '')
confere(f"frame-ancestors 'self' {ERP}" in csp and 'X-Frame-Options' not in r.headers, 'só o ERP abre o painel num quadro')

print(f'TUDO CERTO: {ok} conferências')
