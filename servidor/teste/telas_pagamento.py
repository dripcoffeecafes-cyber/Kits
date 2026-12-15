"""Conferência das telas do pagamento no site (Pix e cartão) no navegador, contra o servidor local e o Mercado Pago de mentira.

  1. o mesmo de pagamento.py (Mercado Pago de mentira, servidor local) e python3 teste/semente.py
  2. na raiz do repositório: python3 -m http.server 8080 --bind 127.0.0.1
  3. python3 servidor/teste/telas_pagamento.py   (TELAS=pasta guarda as fotos das telas)
"""
import json, os, re, sys, tempfile, requests
from playwright.sync_api import sync_playwright, expect
LOJA, API, FALSO = 'http://127.0.0.1:8080', 'http://127.0.0.1:8787', 'http://127.0.0.1:8790'
DB = f'{API}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
TELAS = os.environ.get('TELAS') or tempfile.mkdtemp(prefix='kits-pag-')
requests.post(DB, json={'sql': 'DELETE FROM limites', 'params': []})
requests.get(f'{FALSO}/_zerar')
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
    ctx.route('https://exemplo.invalid/**', lambda rota: rota.fulfill(status=200, content_type='text/html', body='<h1>Checkout falso do Mercado Pago</h1>'))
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
def ultimo(): return requests.get(f'{FALSO}/_ultimo').json()['corpo']['external_reference']   # pedido da última order criada
def ordem(pid): return requests.post(DB, json={'sql': 'SELECT pag_pedido FROM pedidos WHERE id = ?', 'params': [pid]}).json()['result'][0]['results']['rows'][0][0]
def marcar(pid, status): requests.get(f'{FALSO}/_marcar/{ordem(pid)}/{status}')
def na_mp(pid): return requests.get(f'{FALSO}/v1/orders/{ordem(pid)}').json()['status']

with sync_playwright() as p:
    nav = p.chromium.launch(args=['--no-sandbox'])
    # --- celular: outra cidade, Pix
    ctx, pg = pagina(nav, {'tipo': 'envio', 'dia': '', 'janela': '', 'chegarAte': ''}, viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg.goto(LOJA + '/#kit/kit-pausa/3')
    # chega só com as três opções, sem campos abertos e sem "Pagar no site" nem "Sem cadastro"
    expect(pg.locator('#formas .forma')).to_have_count(3)
    expect(pg.locator('#caminhoSite')).to_be_hidden()
    expect(pg.locator('#formWhats')).to_be_hidden()
    expect(pg.locator('#t3')).not_to_contain_text('Pagar no site')
    expect(pg.locator('#t3')).not_to_contain_text('Sem cadastro')
    pg.locator('#formas').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/p00-opcoes.png', full_page=True)
    # tocar abre os campos logo embaixo da opção; tocar de novo fecha
    pg.locator('.forma[data-forma=pix]').click()
    expect(pg.locator('#caminhoSite')).to_be_visible()
    assert pg.evaluate("document.querySelector('.forma[data-forma=pix]').nextElementSibling.id") == 'caminhoSite'
    expect(pg.locator('#pagar')).to_have_text('Gerar o Pix')
    pg.locator('.forma[data-forma=pix]').click()
    expect(pg.locator('#caminhoSite')).to_be_hidden()
    pg.locator('.forma[data-forma=whats]').click()
    expect(pg.locator('#formWhats')).to_be_visible()
    expect(pg.locator('#caminhoSite')).to_be_hidden()
    expect(pg.locator('#formWhats .so-sozinho').first).to_be_hidden()
    assert pg.evaluate("document.querySelector('.forma[data-forma=whats]').nextElementSibling.id") == 'formWhats'
    pg.locator('.forma[data-forma=pix]').click()
    expect(pg.locator('#formWhats')).to_be_hidden()
    expect(pg.locator('#caminhoSite')).to_be_visible()
    expect(pg.locator('#totais')).to_contain_text('Frete')
    expect(pg.locator('#totais')).to_contain_text('R$ 30,00')
    expect(pg.locator('#enderecoSite')).to_be_visible()
    expect(pg.locator('#formSite .privacidade a')).to_have_attribute('href', 'https://www.bloomingclub.com.br/politica-de-privacidade')
    pg.locator('#caminhoSite').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/p01-pix-aberto.png', full_page=True)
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
    # trocar para o cartão leva os campos para baixo dele, com o que já foi digitado; volta para o Pix
    pg.locator('.forma[data-forma=cartao]').click()
    assert pg.evaluate("document.querySelector('.forma[data-forma=cartao]').nextElementSibling.id") == 'caminhoSite'
    expect(pg.locator('#formSite [name=nome]')).to_have_value('Maria da Silva')
    expect(pg.locator('#pagar')).to_have_text('Pagar com cartão')
    pg.locator('.forma[data-forma=pix]').click()
    pg.locator('#pagar').click()
    expect(pg.locator('#telaPix')).to_be_visible()
    expect(pg.locator('#pixCodigo')).to_have_value(re.compile('^00020101'))
    expect(pg.locator('#pixEspera')).to_contain_text('vale por 1 hora')
    expect(pg.locator('#barra')).to_be_hidden()
    pg.screenshot(path=f'{TELAS}/p02-pix.png', full_page=True)
    # voltar para trocar a forma de pagamento cancela o Pix que ficou aberto; os dados digitados continuam lá
    primeiro = ultimo()
    pg.locator('#telaPix [data-voltar-pagar]').click()
    expect(pg.locator('#formSite')).to_be_visible()
    expect(pg.locator('#telaPix')).to_be_hidden()
    expect(pg.locator('#formSite [name=nome]')).to_have_value('Maria da Silva')
    assert na_mp(primeiro) == 'canceled', na_mp(primeiro)
    pg.locator('#pagar').click()
    expect(pg.locator('#telaPix')).to_be_visible()
    pid = ultimo()
    assert pid != primeiro
    marcar(pid, 'processed')
    expect(pg.locator('#telaPago')).to_be_visible(timeout=25000)
    expect(pg.locator('#pagoTexto')).to_contain_text(pid[:8].upper())
    pg.screenshot(path=f'{TELAS}/p03-pago.png', full_page=True)
    # recarregar depois de pago não volta para o Pix
    pg.reload(); pg.wait_for_timeout(800)
    expect(pg.locator('#telaPix')).to_be_hidden()
    ctx.close()

    # --- celular: Erechim, cartão: vai para o Mercado Pago na mesma aba e volta em ?pago=<pedido>
    ctx, pg = pagina(nav, {'tipo': 'local', 'dia': '', 'janela': 'manha', 'chegarAte': ''}, viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg.goto(LOJA + '/#kit/kit-pausa/2')
    pg.locator('#dias .dia').first.click()
    pg.goto(LOJA + '/#kit/kit-pausa/3'); pg.wait_for_timeout(500)
    expect(pg.locator('#totais')).to_contain_text('Sem frete')
    expect(pg.locator('[name=cidade]')).to_have_value('Erechim')
    pg.locator('.forma[data-forma=cartao]').click()
    preencher(pg, {'cep': '99700000', 'numero': '50', 'rua': 'Rua Teste', 'bairro': 'Centro'})
    pg.locator('#pagar').click()
    expect(pg).to_have_url(re.compile('exemplo.invalid/checkout'), timeout=15000)
    pidc = ultimo()
    # voltou pelo botão do navegador, sem pagar: a loja está na espera, com o link do pagamento
    pg.go_back()
    expect(pg.locator('#telaCartao')).to_be_visible()
    expect(pg.locator('#cartaoAbrir')).to_be_visible()
    expect(pg.locator('#cartaoAbrir')).to_have_attribute('href', re.compile('exemplo.invalid/checkout'))
    # o Mercado Pago devolve o cliente com os parâmetros dele; a confirmação ainda não chegou
    volta = f'/?pago={pidc}&collection_id=123&collection_status=approved&payment_id=123&status=approved&external_reference={pidc}&payment_type=credit_card&order_id=ORDX&site_id=MLB&processing_mode=manual'
    pg.goto(LOJA + volta)
    expect(pg.locator('#cartaoTitulo')).to_have_text('Confirmando o pagamento')
    expect(pg.locator('#cartaoAbrir')).to_be_hidden()
    expect(pg).to_have_url(LOJA + '/')
    expect(pg.locator('#cartaoVoltar')).to_be_visible()
    pg.screenshot(path=f'{TELAS}/p05-confirmando.png')
    # o Mercado Pago pôs o pagamento em análise: o cliente não troca de forma nem paga de novo
    marcar(pidc, 'processing')
    expect(pg.locator('#cartaoTitulo')).to_have_text('Pagamento em análise', timeout=25000)
    expect(pg.locator('#cartaoVoltar')).to_be_hidden()
    expect(pg.locator('#cartaoEspera')).to_be_hidden()
    pg.screenshot(path=f'{TELAS}/p06-em-analise.png')
    pg.reload()
    expect(pg.locator('#cartaoTitulo')).to_have_text('Pagamento em análise')
    marcar(pidc, 'processed')
    expect(pg.locator('#telaPago')).to_be_visible(timeout=25000)
    expect(pg.locator('#pagoTexto')).to_contain_text(pidc[:8].upper())
    ctx.close()

    # --- computador: Erechim, cartão numa janela por cima da loja; a janela volta do Mercado Pago, avisa a loja e é fechada
    ctx, pg = pagina(nav, {'tipo': 'local', 'dia': '', 'janela': 'manha', 'chegarAte': ''}, viewport={'width': 1366, 'height': 900})
    pg.goto(LOJA + '/#kit/kit-pausa/2')
    pg.locator('#dias .dia').first.click()
    pg.goto(LOJA + '/#kit/kit-pausa/3'); pg.wait_for_timeout(500)
    pg.locator('.forma[data-forma=cartao]').click()
    expect(pg.locator('#caminhoSite')).to_be_visible()
    preencher(pg, {'cep': '99700000', 'numero': '50', 'rua': 'Rua Teste', 'bairro': 'Centro'})
    pg.screenshot(path=f'{TELAS}/p04a-computador-cartao.png', full_page=True)
    with pg.expect_popup() as janela:
        pg.locator('#pagar').click()
    pop = janela.value
    expect(pg.locator('#telaCartao')).to_be_visible()
    expect(pg.locator('#cartaoTitulo')).to_have_text('Finalize no cartão')
    pg.wait_for_timeout(800)
    expect(pop).to_have_url(re.compile('exemplo.invalid/checkout'))
    pg.screenshot(path=f'{TELAS}/p04-cartao.png')
    pidj = ultimo()
    pg.wait_for_timeout(5000)   # a loja já perguntou uma vez; a janela volta depois disso
    marcar(pidj, 'processed')
    # a página do Mercado Pago devolve o cliente (navegação feita pela própria página, como no redirecionamento de verdade)
    pop.evaluate(f"location.href = '{LOJA}/?pago={pidj}&status=approved&external_reference={pidj}'")
    expect(pg.locator('#telaPago')).to_be_visible(timeout=8000)
    pg.wait_for_timeout(500)
    assert pop.is_closed(), 'a janela do pagamento devia ter sido fechada pela loja'
    ctx.close()

    # --- combinar a entrega esconde o pagamento no site; a volta no formato antigo (#pago/<pedido>) continua valendo
    ctx, pg = pagina(nav, {'tipo': 'combinar', 'dia': '', 'janela': '', 'chegarAte': ''}, viewport={'width': 390, 'height': 844}, is_mobile=True)
    pg.goto(LOJA + '/#kit/kit-pausa/3'); pg.wait_for_timeout(600)
    expect(pg.locator('#caminhoSite')).to_be_hidden()
    expect(pg.locator('#formas')).to_be_hidden()
    expect(pg.locator('#formWhats')).to_be_visible()
    expect(pg.locator('#formWhats .so-sozinho').first).to_be_visible()
    pg.screenshot(path=f'{TELAS}/p07-so-whatsapp.png', full_page=True)
    pg.goto(LOJA + f'/#pago/{pid}'); pg.reload()
    expect(pg.locator('#telaPago')).to_be_visible(timeout=10000)
    ctx.close(); nav.close()
erros = [e for e in erros if 'viacep' not in e and 'exemplo.invalid' not in e and 'ERR_NAME' not in e and 'Failed to load resource' not in e]
if erros: print('ERROS:', *erros, sep='\n'); sys.exit(1)
print('TUDO CERTO, telas em', TELAS)
