"""Conferência das telas do Painel dos kits no navegador (celular e computador), contra o servidor local.

Apaga o banco de teste no começo. Precisa do servidor local no ar (veja servidor.py) e de: pip install requests pillow playwright.
  python3 teste/telas_painel.py     (TELAS=pasta guarda as fotos das telas; CHROME=caminho do navegador)
"""
import sys, requests
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:8787'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
import os, pathlib, tempfile
RAIZ = pathlib.Path(__file__).resolve().parents[2]  # raiz do repositório
TELAS = os.environ.get('TELAS') or tempfile.mkdtemp(prefix='kits-telas-')  # onde ficam as fotos das telas
CHROME = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
def sql(q, params=None):
    r = requests.post(DB, json={'sql': q, 'params': params or []}); r.raise_for_status(); return r.json()
# começa limpo
for t in ['textos', 'oferta', 'fotos_site', 'kit_itens', 'kits', 'produtos', 'pedidos', 'aparelhos', 'historico', 'limites', 'fotos']:
    sql(f'DELETE FROM {t}')

# Foto de celular de mentira (3000 x 4000): o painel tem de reduzir para 1600 no lado maior antes de enviar.
from PIL import Image
FOTO_GRANDE = os.path.join(TELAS, 'foto-de-teste.jpg')
(Image.open(os.environ['FOTO_KIT']).convert('RGB') if os.environ.get('FOTO_KIT') else Image.merge('RGB', [Image.linear_gradient('L').resize((3000, 4000)).point(lambda v, k=k: (v * k) // 255) for k in (201, 122, 78)])).save(FOTO_GRANDE, 'JPEG', quality=90)

erros = []
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR', timezone_id='America/Sao_Paulo')
    pg = ctx.new_page()
    pg.on('console', lambda m: erros.append(f'console {m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: erros.append(f'erro de página: {e}'))
    pg.goto(f'{BASE}/painel/')
    expect(pg.locator('#formAcesso')).to_be_visible()
    pg.screenshot(path=f'{TELAS}/p01-entrada.png')
    pg.fill('#formAcesso input[name=nome]', 'Celular do Adriano')
    pg.click('#formAcesso button[type=submit]')
    expect(pg.locator('#esperando')).to_be_visible()
    codigo = pg.inner_text('#codigo').strip()
    assert len(codigo) == 6 and codigo.isdigit(), codigo
    pg.screenshot(path=f'{TELAS}/p02-esperando.png')
    sql("UPDATE aparelhos SET situacao = 'liberado', liberado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now'), liberado_por = 'Claude (chat)', usado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE codigo = ? AND situacao = 'pendente'", [codigo])
    expect(pg.locator('#app')).to_be_visible(timeout=8000)   # abre sozinho
    expect(pg.locator('#abaKits .vazio')).to_be_visible()
    pg.screenshot(path=f'{TELAS}/p03-kits-vazio.png')

    # --- produtos
    pg.click('.abas [data-aba=produtos]')
    def novo_produto(nome, categoria, preco='', foto=None, moagem=None):
        pg.click('#abaProdutos [data-acao=novo-produto]')
        pg.fill('#formProduto input[name=nome]', nome)
        pg.select_option('#formProduto select[name=categoria]', categoria)
        if preco: pg.fill('#formProduto input[name=preco]', preco)
        if foto:
            with pg.expect_file_chooser() as fc: pg.click('#produtoFoto')
            fc.value.set_files(foto)
            expect(pg.locator('#dlgFotoSite')).to_be_visible(timeout=8000)
            pg.click('#enviarFotoSite')
            expect(pg.locator('#produtoFotoImg')).to_be_visible(timeout=8000)
        if moagem is not None:
            marcado = pg.is_checked('#formProduto input[name=moagem]')
            if marcado != moagem: pg.click('#produtoMoagemLinha')
        pg.click('#salvarProduto')
        expect(pg.locator('#dlgProduto')).to_be_hidden()
    rec = str(RAIZ / 'img' / 'recortes')
    novo_produto('Café Especial 250g', 'Cafés', '59,90')
    assert True
    novo_produto('Drip Coffee (caixa com 10)', 'Cafés', '45')
    novo_produto('Xícara de cerâmica grande', 'Xícaras', '39,9', f'{rec}/6f65a543-6ff1-4433-a1d2-01bc7a55a921.webp')
    novo_produto('Prensa Francesa', 'Acessórios', '', f'{rec}/740272cf-ae5a-4d4f-af69-b5547b984675.webp')
    novo_produto('Caixa Kraft Quadrada', 'Caixas', '9', f'{rec}/ad726fe6-875b-4478-9bf5-03ef8333cef9.webp')
    expect(pg.locator('#abaProdutos .linhas li')).to_have_count(5)
    d = requests.get(f'{BASE}/api/catalogo').json()
    linhas = sql('SELECT nome, categoria, preco, moagem, foto IS NOT NULL AS tem FROM produtos ORDER BY nome')['result'][0]['results']
    print('produtos no banco:', linhas)
    pg.screenshot(path=f'{TELAS}/p04-produtos.png', full_page=True)
    # preço direto na lista
    campo = pg.locator('#abaProdutos li', has_text='Prensa Francesa').locator('input[data-campo=preco]')
    campo.fill('89,90'); campo.press('Enter')
    expect(pg.locator('#aviso')).to_contain_text('Prensa Francesa: preço R$')
    # custo direto na lista, e o Tab leva ao próximo campo sem perder o que foi digitado
    custo = pg.locator('#abaProdutos li', has_text='Prensa Francesa').locator('input[data-campo=custo]')
    custo.fill('41,5'); custo.press('Tab')
    expect(pg.locator('#aviso')).to_contain_text('Prensa Francesa: custo R$')
    expect(pg.locator('#abaProdutos li', has_text='Prensa Francesa').locator('input[data-campo=custo]')).to_have_value('41,50')
    assert sql("SELECT custo FROM produtos WHERE nome = 'Prensa Francesa'")['result'][0]['results']['rows'][0][0] == 4150
    pg.screenshot(path=f'{TELAS}/p04b-produtos-custo.png')
    # abrir e conferir a moagem sugerida
    pg.click('#abaProdutos li:has-text("Drip Coffee") .prod-abrir')
    assert not pg.is_checked('#formProduto input[name=moagem]'), 'drip não deve pedir moagem'
    pg.screenshot(path=f'{TELAS}/p05-produto-form.png')
    pg.click('#dlgProduto [data-fechar]')
    expect(pg.locator('#dlgProduto')).to_be_hidden()

    # --- kit
    pg.click('.abas [data-aba=kits]')
    pg.click('#abaKits [data-acao=novo-kit]')
    with pg.expect_file_chooser() as fc: pg.click('#kitFoto')
    fc.value.set_files(FOTO_GRANDE)
    expect(pg.locator('#dlgFotoSite')).to_be_visible(timeout=15000)
    # ajuste: arrasta e dá zoom antes de usar
    caixa = pg.locator('#previaSiteMoldura').bounding_box()
    cx, cy = caixa['x'] + caixa['width'] / 2, caixa['y'] + caixa['height'] / 2
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx - 40, cy - 20, steps=5); pg.mouse.up()
    pg.mouse.move(cx, cy); pg.mouse.wheel(0, -300)
    pg.wait_for_timeout(200)
    pg.screenshot(path=f'{TELAS}/p06a-ajuste-kit.png')
    pg.click('#fotoInteira'); pg.wait_for_timeout(150)
    pg.screenshot(path=f'{TELAS}/p06b-ajuste-inteira.png')
    pg.click('#fotoPreencher')
    pg.click('#enviarFotoSite')
    expect(pg.locator('#kitFotoImg')).to_be_visible(timeout=15000)
    ultima = sql('SELECT largura, altura FROM fotos ORDER BY rowid DESC LIMIT 1')['result'][0]['results']['rows'][0]
    assert tuple(ultima) == (1200, 1600), f'recorte do kit fora da medida: {ultima}'
    pg.fill('#formKit input[name=nome]', 'Kit Pausa')
    pg.fill('#formKit textarea[name=texto]', 'Um café de microlote em pacote, Drip Coffees para o dia a dia e a xícara grande.')
    pg.fill('#formKit input[name=adicional]', '10')
    def add(lista, nome):
        pg.click(f'#formKit [data-acao=escolher-{lista}]')
        pg.click(f'#dlgEscolher .escolher-linha:has-text("{nome}")')
        pg.click('#escolherAdicionar')
        expect(pg.locator('#dlgEscolher')).to_be_hidden()
    add('item', 'Caixa Kraft'); add('item', 'Café Especial'); add('item', 'Xícara de cerâmica'); add('item', 'Drip Coffee')
    # 2 cafés; xícara pode sair
    pg.locator('#kitItens li', has_text='Café Especial').locator('[data-passo="1"]').click()
    pg.locator('#kitItens li', has_text='Xícara').locator('input[type=checkbox]').check()
    expect(pg.locator('#kitItens li', has_text='Xícara')).to_contain_text('desconta R$')
    add('opcional', 'Prensa Francesa'); add('opcional', 'Xícara de cerâmica')
    # opcional sem limite (13/12): não tem mais o contador "até"
    assert pg.locator('#kitOpcionais li', has_text='Xícara').locator('[data-passo]').count() == 0
    expect(pg.locator('#kitConta .resumo div').first).to_contain_text('223,70')
    expect(pg.locator('#kitConta')).to_contain_text('produtos R$ 213,70 + adicional R$ 10,00')
    # sem custo cadastrado: custo = só imposto 5% (11,19) + cartão 3,9% (8,72)
    expect(pg.locator('#kitConta')).to_contain_text('faltam 4 produtos')
    expect(pg.locator('#kitConta .resumo div').nth(1)).to_contain_text('—')
    pg.screenshot(path=f'{TELAS}/p06-kit-form.png', full_page=False)
    pg.evaluate("document.querySelector('#dlgKit').scrollTo(0, 99999)")
    pg.screenshot(path=f'{TELAS}/p07-kit-form-baixo.png')
    # fechar sem salvar pede segundo toque
    pg.click('#dlgKit [data-fechar]')
    expect(pg.locator('#dlgKit')).to_be_visible()
    expect(pg.locator('#aviso')).to_contain_text('mudanças não salvas')
    pg.wait_for_timeout(300)
    pg.click('#salvarKit')
    expect(pg.locator('#dlgKit')).to_be_hidden()
    expect(pg.locator('#abaKits .kit-linha')).to_have_count(1)
    expect(pg.locator('#abaKits .selo-ok')).to_have_text('Na loja')
    # segundo kit, sem foto: fica como falta
    pg.click('#abaKits [data-acao=novo-kit]')
    pg.fill('#formKit input[name=nome]', 'Kit Prensa Francesa')
    pg.fill('#formKit input[name=adicional]', '20')
    pg.click('#salvarKit')
    expect(pg.locator('#abaKits .kit-linha')).to_have_count(2)
    expect(pg.locator('#abaKits .selo-falta')).to_have_text('Falta a foto e os produtos')
    pg.wait_for_timeout(2800)
    pg.screenshot(path=f'{TELAS}/p08-kits.png')
    # ordem: sobe o segundo
    pg.locator('#abaKits .kit-linha', has_text='Kit Prensa').locator('[data-acao=subir]').click()
    pg.wait_for_timeout(500)
    ordem = [k['nome'] for k in requests.get(f'{BASE}/painel/api/dados', cookies={c['name']: c['value'] for c in ctx.cookies()}).json()['kits']]
    assert ordem == ['Kit Prensa Francesa', 'Kit Pausa'], ordem

    cat = requests.get(f'{BASE}/api/catalogo').json()
    assert len(cat['kits']) == 1, cat
    k = cat['kits'][0]
    print('kit no catálogo:', {a: k[a] for a in ('id', 'nome', 'preco', 'moagem')}, 'foto', k['foto']['largura'], 'x', k['foto']['altura'])
    print('itens:', [(i['nome'], i['qtd'], i['retiravel'], i.get('preco')) for i in k['itens']])
    print('opcionais:', [(o['nome'], o['max'], o['preco']) for o in k['opcionais']])
    assert k['preco'] == 1000 + 900 + 2 * 5990 + 3990 + 4500 and max(k['foto']['largura'], k['foto']['altura']) == 1600
    f = requests.get(k['foto']['url']); print('foto do kit:', f.headers['Content-Type'], len(f.content), 'bytes')

    # --- pedido de teste e tela de pedidos
    r = requests.post(f'{BASE}/api/pedidos', json={'kit': k['id'], 'escolha': {'itens': {k['itens'][2]['id']: 0}, 'extras': {k['opcionais'][0]['id']: 1}}, 'moagens': {}, 'qtdKits': 2,
        'nome': 'Maria Souza', 'contato': '(54) 99999-1234', 'cartao': {'ligado': True, 'para': 'Ana', 'de': 'Maria', 'msg': 'Feliz Natal! Com carinho.'}, 'entrega': {'tipo': 'local', 'dia': '2026-12-16', 'janela': 'tarde'}, 'obs': 'Tocar o interfone 12'})
    assert r.status_code == 201, r.text
    pg.click('.abas [data-aba=pedidos]')
    expect(pg.locator('#abaPedidos .pedido')).to_have_count(1)
    expect(pg.locator('#nPedidos')).to_have_text('1')
    pg.screenshot(path=f'{TELAS}/p09-pedidos.png', full_page=True)
    pg.click('#abaPedidos [data-acao=atender]')
    expect(pg.locator('#abaPedidos .pedido.atendido')).to_have_count(1)

    # --- segundo aparelho pede acesso e é liberado pelo painel
    ctx2 = nav.new_context(viewport={'width': 1280, 'height': 800}, locale='pt-BR')
    pg2 = ctx2.new_page()
    pg2.on('pageerror', lambda e: erros.append(f'erro de página (2): {e}'))
    pg2.goto(f'{BASE}/painel/')
    pg2.fill('#formAcesso input[name=nome]', 'Notebook da Manoela')
    pg2.click('#formAcesso button[type=submit]')
    expect(pg2.locator('#esperando')).to_be_visible()
    cod2 = pg2.inner_text('#codigo').strip()
    pg.click('.abas [data-aba=ajustes]')
    expect(pg.locator('#abaAjustes .codigo-p')).to_have_text(cod2)
    pg.screenshot(path=f'{TELAS}/p10-ajustes.png', full_page=True)
    pg.click('#abaAjustes [data-acao=liberar]')
    expect(pg2.locator('#app')).to_be_visible(timeout=8000)
    pg2.wait_for_timeout(600)
    pg2.screenshot(path=f'{TELAS}/p11-computador-kits.png')
    pg2.click('#abaKits .kit-linha:has-text("Kit Pausa") .kit-abrir')
    pg2.wait_for_timeout(400)
    pg2.screenshot(path=f'{TELAS}/p12-computador-kit.png')
    nav.close()

print('avisos do navegador:', erros if erros else 'nenhum')
print('TELAS OK')
