"""Conferência das telas do pagamento no site (Pix e cartão) no navegador, contra o servidor local e o Mercado Pago de mentira.

  1. o mesmo de pagamento.py (Mercado Pago de mentira, servidor local) e python3 teste/semente.py
  2. na raiz do repositório: python3 -m http.server 8080 --bind 127.0.0.1
  3. python3 servidor/teste/telas_pagamento.py   (TELAS=pasta guarda as fotos das telas)
"""
import json, os, sys, tempfile, requests
from playwright.sync_api import sync_playwright, expect
LOJA, API, FALSO = 'http://127.0.0.1:8080', 'http://127.0.0.1:8787', 'http://127.0.0.1:8790'
DB = f'{API}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
TELAS = os.environ.get('TELAS') or tempfile.mkdtemp(prefix='kits-pag-')
requests.post(DB, json={'sql': 'DELETE FROM limites', 'params': []})
erros = []
def pagina(nav, entrega, **ctx_args):
    ctx = nav.new_context(locale='pt-BR', timezone_id='America/Sao_Paulo', **ctx_args)
    rasc = {'kitId': 'kit-pausa', 'escolha': {'itens': {}, 'extras': {}}, 'moagens': {'teste-cafe-0001': 'Moagem Média (Coado, Filtro)'},
            'cartao': {'ligado': False, 'para': '', 'de': '', 'msg': ''}, 'qtdKits': 1}
    ctx.add_init_script(f"""localStorage.setItem('kits_api', '{API}'); localStorage.setItem('kits_entrada', 'ok');
      localStorage.setItem('kits_previa_pagamento', '1');
      if (!sessionStorage.getItem('ja')) {{ sessionStorage.setItem('ja', '1');
        localStorage.setItem('kit_cliente_rascunho_v3', {json.dumps(json.dumps(rasc))});
        sessionStorage.setItem('kits_entrega', {json.dumps(json.dumps(entrega))}); }}""")
    pg = ctx.new_page()
    pg.on('console', lambda m: erros.append(f'console {m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: erros.append(f'erro de página: {e}'))
    return ctx, pg
def preencher(pg, endereco):
    f = pg.locator('#formSite')
    f.locator('[name=nome]').fill('Maria da Silva')
    f.locator('[name=documento]').press_sequentially('52998224725')
    f.locator('[name=email]').fill('maria@exemplo.com.br')
    f.locator('[name=telefone]').press_sequentially('54999991234')
    if endereco:
        for k, v in endereco.items(): f.locator(f'[name={k}]').fill(v)

with sync_playwright() as p:
    nav = p.chromium.launch(args=['--no-sandbox'])
    # --- celular: outra cidade, Pix
    ctx, pg = pagina(nav, {'tipo': 'envio', 'dia': '', 'janela': '', 'chegarAte': ''}, viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg.goto(LOJA + '/#kit/kit-pausa/3')
    expect(pg.locator('#caminhoSite')).to_be_visible()
    expect(pg.locator('#totais')).to_contain_text('Frete')
    expect(pg.locator('#totais')).to_contain_text('R$ 30,00')
    expect(pg.locator('#enderecoSite')).to_be_visible()
    pg.locator('#caminhoSite').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/p01-pagar-no-site.png', full_page=True)
    preencher(pg, {'cep': '90010000', 'numero': '100', 'rua': 'Rua Teste', 'bairro': 'Centro', 'cidade': 'Porto Alegre', 'uf': 'rs'})
    expect(pg.locator('[name=documento]')).to_have_value('529.982.247-25')
    expect(pg.locator('#empresaSite')).to_be_hidden()
    pg.locator('[name=documento]').fill(''); pg.locator('[name=documento]').press_sequentially('11444777000161')
    expect(pg.locator('[name=documento]')).to_have_value('11.444.777/0001-61')
    expect(pg.locator('#empresaSite')).to_be_visible()
    pg.locator('#pagar').click()
    expect(pg.locator('#erroSite')).to_contain_text('razão social')
    pg.locator('[name=razao]').fill('Café e Cia Ltda'); pg.locator('[name=semIe]').check()
    expect(pg.locator('[name=ie]')).to_be_disabled()
    expect(pg.locator('[name=telefone]')).to_have_value('(54) 99999-1234')
    expect(pg.locator('[name=cep]')).to_have_value('90010-000')
    pg.locator('#pagar').click()
    expect(pg.locator('#erroSite')).to_contain_text('Pix ou cartão')
    pg.locator('.metodos .opcao', has_text='Pix').click()
    pg.locator('#pagar').click()
    expect(pg.locator('#telaPix')).to_be_visible()
    expect(pg.locator('#pixCodigo')).to_have_value(__import__('re').compile('^00020101'))
    expect(pg.locator('#barra')).to_be_hidden()
    pg.screenshot(path=f'{TELAS}/p02-pix.png', full_page=True)
    oid = requests.get(f'{FALSO}/_ultimo').json()
    pid = oid['corpo']['external_reference']
    r = requests.post(DB, json={'sql': 'SELECT pag_pedido FROM pedidos WHERE id = ?', 'params': [pid]}).json()
    requests.get(f"{FALSO}/_marcar/{r['result'][0]['results']['rows'][0][0]}/processed")
    expect(pg.locator('#telaPago')).to_be_visible(timeout=10000)
    expect(pg.locator('#pagoTexto')).to_contain_text(pid[:8].upper())
    pg.screenshot(path=f'{TELAS}/p03-pago.png', full_page=True)
    # recarregar depois de pago não volta para o Pix
    pg.reload(); pg.wait_for_timeout(800)
    expect(pg.locator('#telaPix')).to_be_hidden()
    ctx.close()

    # --- computador: Erechim, cartão (janela do Mercado Pago)
    ctx, pg = pagina(nav, {'tipo': 'local', 'dia': '', 'janela': 'manha', 'chegarAte': ''}, viewport={'width': 1366, 'height': 900})
    ctx.route('https://exemplo.invalid/**', lambda rota: rota.fulfill(status=200, content_type='text/html', body='<h1>Checkout falso do Mercado Pago</h1>'))
    pg.goto(LOJA + '/#kit/kit-pausa/2')
    pg.locator('#dias .dia').first.click()
    pg.locator('[data-avancar]').first.click() if pg.locator('[data-avancar]').first.is_visible() else None
    pg.goto(LOJA + '/#kit/kit-pausa/3'); pg.wait_for_timeout(500)
    expect(pg.locator('#caminhoSite')).to_be_visible()
    expect(pg.locator('#totais')).to_contain_text('Sem frete')
    expect(pg.locator('[name=cidade]')).to_have_value('Erechim')
    preencher(pg, {'cep': '99700000', 'numero': '50', 'rua': 'Rua Teste', 'bairro': 'Centro'})
    pg.locator('.metodos .opcao', has_text='Cartão').click()
    with pg.expect_popup() as janela:
        pg.locator('#pagar').click()
    pop = janela.value
    expect(pg.locator('#telaCartao')).to_be_visible()
    pg.wait_for_timeout(800)
    expect(pop).to_have_url(__import__('re').compile('exemplo.invalid/checkout'))
    pg.screenshot(path=f'{TELAS}/p04-cartao.png')
    # combinar esconde o pagamento no site
    ctx.close()
    ctx, pg = pagina(nav, {'tipo': 'combinar', 'dia': '', 'janela': '', 'chegarAte': ''}, viewport={'width': 390, 'height': 844}, is_mobile=True)
    pg.goto(LOJA + '/#kit/kit-pausa/3'); pg.wait_for_timeout(600)
    expect(pg.locator('#caminhoSite')).to_be_hidden()
    expect(pg.locator('#formWhats')).to_be_visible()
    # volta do Mercado Pago (#pago/<id>) confere e mostra a confirmação
    pg.goto(LOJA + f'/#pago/{pid}'); pg.reload()
    expect(pg.locator('#telaPago')).to_be_visible(timeout=10000)
    ctx.close(); nav.close()
erros = [e for e in erros if 'viacep' not in e and 'exemplo.invalid' not in e and 'ERR_NAME' not in e and 'Failed to load resource' not in e]
if erros: print('ERROS:', *erros, sep='\n'); sys.exit(1)
print('TUDO CERTO, telas em', TELAS)
