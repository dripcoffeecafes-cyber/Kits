"""Conferência da loja no navegador (celular e computador), contra o servidor local com os dados de semente.py.

  1. servidor local no ar (veja servidor.py) e python3 teste/semente.py
  2. na raiz do repositório: python3 -m http.server 8080 --bind 127.0.0.1
  3. python3 servidor/teste/telas_loja.py     (TELAS=pasta guarda as fotos das telas; CHROME=caminho do navegador)
"""
import json, sys, urllib.parse, requests
from playwright.sync_api import sync_playwright, expect

LOJA = 'http://127.0.0.1:8080'
API = 'http://127.0.0.1:8787'
import os, pathlib, tempfile
RAIZ = pathlib.Path(__file__).resolve().parents[2]  # raiz do repositório
TELAS = os.environ.get('TELAS') or tempfile.mkdtemp(prefix='kits-telas-')  # onde ficam as fotos das telas
CHROME = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
erros = []
INICIO = f"localStorage.setItem('kits_api', '{API}'); localStorage.setItem('kits_entrada', 'ok');"

def pagina(nav, **ctx_args):
    ctx = nav.new_context(locale='pt-BR', timezone_id='America/Sao_Paulo', **ctx_args)
    ctx.add_init_script(INICIO)
    pg = ctx.new_page()
    pg.on('console', lambda m: erros.append(f'console {m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: erros.append(f'erro de página: {e}'))
    return ctx, pg

with sync_playwright() as p:
    nav = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    # ---------------- celular ----------------
    ctx, pg = pagina(nav, viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg.goto(LOJA + '/')
    expect(pg.locator('#kitsProntos .kp')).to_have_count(4)
    pg.wait_for_timeout(700)
    pg.screenshot(path=f'{TELAS}/l01-capa.png')
    pg.locator('#kits').scroll_into_view_if_needed()
    pg.evaluate("document.querySelector('#kits').scrollIntoView()")
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{TELAS}/l02-kits.png')
    # abre o kit pela foto
    # tocar na foto do cartão só amplia a foto do kit
    pg.click('#kitsProntos .kp:has-text("Kit Pausa") .kp-foto')
    expect(pg.locator('#folhaFoto')).to_be_visible(); expect(pg.locator('#folhaFotoNome')).to_have_text('Kit Pausa')
    pg.wait_for_timeout(250); pg.screenshot(path=f'{TELAS}/l02c-foto-kit.png')
    pg.locator('#folhaFoto').click(); expect(pg.locator('#folhaFoto')).to_be_hidden()
    # Personalizar aparece escrito também no celular
    expect(pg.locator('#kitsProntos .kp:has-text("Kit Pausa") .kp-personalizar span')).to_be_visible()
    pg.click('#kitsProntos .kp:has-text("Kit Pausa") .kp-personalizar')
    # personalizar também pede a moagem antes, sem nada marcado
    expect(pg.locator('#folhaMoagem')).to_be_visible()
    expect(pg.locator('#folhaSeguir')).to_have_text('Escolha a moagem')
    pg.click('#folhaCafes .folha-opcao:has-text("Média")')
    expect(pg.locator('#folhaSeguir')).to_have_text('Continuar: personalizar')
    pg.wait_for_timeout(250); pg.screenshot(path=f'{TELAS}/l02b-moagem-personalizar.png')
    pg.click('#folhaSeguir')
    expect(pg.locator('#kitPagina h1')).to_have_text('Kit Pausa')
    expect(pg.locator('#kitPagina .moagem.on')).to_have_text('Média')
    assert pg.url.endswith('#kit/kit-pausa'), pg.url
    expect(pg.locator('#barra')).to_be_visible()
    expect(pg.locator('#barraSub')).to_have_text('R$ 213,70')
    pg.wait_for_timeout(600)
    pg.screenshot(path=f'{TELAS}/l03-kit.png', full_page=True)
    # tocar na foto do item amplia; tocar de novo fecha
    pg.locator('#kitPagina .kl-foto-botao').first.click()
    expect(pg.locator('#folhaFoto')).to_be_visible()
    expect(pg.locator('#folhaFotoNome')).not_to_be_empty()
    pg.wait_for_timeout(300); pg.screenshot(path=f'{TELAS}/l03b-foto-item.png')
    pg.locator('#folhaFoto').click()
    expect(pg.locator('#folhaFoto')).to_be_hidden()
    # moagem do café
    pg.click('#kitPagina .moagem:has-text("Grossa")')
    expect(pg.locator('#kitPagina .moagem.on')).to_have_text('Grossa')
    # tira o drip (qtd 1: botão Tirar) e uma das duas xícaras
    pg.click('#kitPagina .kl:has-text("Drip Coffee") .kl-botao')
    expect(pg.locator('#kitPagina .kl.fora')).to_have_count(1)
    expect(pg.locator('#barraSub')).to_contain_text('168,70')
    pg.click('#kitPagina .kl:has-text("Xícara de cerâmica") [data-delta="-1"]')
    expect(pg.locator('#barraSub')).to_contain_text('128,80')
    # acrescenta prensa e 2 cafés
    pg.click('#kitPagina .kl:has-text("Prensa Francesa") .kl-mais')
    pg.click('#kitPagina .kitpag-lista:last-of-type .kl:has-text("Café Especial") .kl-mais')
    pg.click('#kitPagina .kitpag-lista:last-of-type .kl:has-text("Café Especial") [data-delta="1"]')
    # sem limite de opcional (13/12): o + continua ativo depois de 2
    expect(pg.locator('#kitPagina .kitpag-lista:last-of-type .kl:has-text("Café Especial") [data-delta="1"]')).to_be_enabled()
    # 21370 - 4500 - 3990 + 8990 + 2*5990 = 33850 (kit: adicional 2000 + soma dos itens)
    expect(pg.locator('#barraSub')).to_have_text('R$ 338,50 com as mudanças')
    pg.screenshot(path=f'{TELAS}/l04-kit-mudado.png', full_page=True)
    # devolve o drip
    pg.click('#kitPagina .kl:has-text("Drip Coffee") .kl-botao')
    expect(pg.locator('#barraSub')).to_contain_text('383,50')
    pg.click('#barraAvancar')
    expect(pg.locator('#t2')).to_be_visible()
    assert pg.url.endswith('#kit/kit-pausa/2'), pg.url
    # cartão começa desligado; ligado sem mensagem não deixa seguir
    expect(pg.locator('#cartaoLigado')).not_to_be_checked(); expect(pg.locator('#cartaoCampos')).to_be_hidden()
    pg.locator('label:has(#cartaoLigado)').click()
    pg.click('#barraAvancar')
    expect(pg.locator('#aviso')).to_contain_text('mensagem do cartão')
    pg.fill('#cartaoPara', 'Ana'); pg.fill('#cartaoDe', 'Maria'); pg.fill('#cartaoMsg', 'Feliz Natal! Com carinho.')
    pg.click('#barraAvancar')
    expect(pg.locator('#aviso')).to_contain_text('Escolha como receber')
    # retirar e combinar: sem dia nem período, e o resumo mostra a escolha
    pg.check('input[name=entrega][value=retirar]')
    expect(pg.locator('#agenda')).to_be_hidden()
    expect(pg.locator('#painelConteudo')).to_contain_text('Retirar na Blooming')
    pg.check('input[name=entrega][value=combinar]')
    expect(pg.locator('#painelConteudo')).to_contain_text('Combinar pelo WhatsApp')
    pg.wait_for_timeout(300); pg.screenshot(path=f'{TELAS}/l05b-como-receber.png')
    # tocar de novo na opção escolhida desmarca e fecha
    pg.locator('.opcao:has(input[value=local])').click(); expect(pg.locator('#agenda')).to_be_visible()
    pg.locator('.opcao:has(input[value=local])').click(); expect(pg.locator('#agenda')).to_be_hidden()
    expect(pg.locator('input[name=entrega]:checked')).to_have_count(0)
    pg.check('input[name=entrega][value=local]')
    pg.locator('#dias .dia').first.click()
    pg.click('#janelas .janela:has-text("Tarde")')
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/l05-presente.png', full_page=True)
    pg.click('#barraAvancar')
    expect(pg.locator('#t3')).to_be_visible()
    expect(pg.locator('#barra')).to_be_hidden()
    expect(pg.locator('#totais .valor-total strong')).to_have_text('R$ 383,50')
    pg.click('.bloco-qtd [data-qtd="1"]')
    expect(pg.locator('#totais .valor-geral strong')).to_have_text('R$ 767,00')
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/l06-fechar.png', full_page=True)
    # voltar do celular volta um passo e mantém tudo
    pg.go_back(); expect(pg.locator('#t2')).to_be_visible(); assert pg.input_value('#cartaoMsg') == 'Feliz Natal! Com carinho.'
    pg.go_forward(); expect(pg.locator('#t3')).to_be_visible()
    # recarregar no passo 3 mantém o rascunho
    pg.reload(); expect(pg.locator('#t3')).to_be_visible(); expect(pg.locator('#totais .valor-geral strong')).to_have_text('R$ 767,00')
    # envia
    if pg.locator('#formas').is_visible(): pg.click('.forma[data-forma=whats]')   # com o pagamento no site ligado, o WhatsApp é uma das opções
    pg.click('#enviar'); expect(pg.locator('#erroForm')).to_have_text('Digite o seu nome.')
    pg.fill('#formWhats input[name=nome]', 'Maria Souza'); pg.fill('#formWhats input[name=contato]', '54999991234')
    assert pg.input_value('#formWhats input[name=contato]') == '(54) 99999-1234'
    pg.fill('#formWhats textarea[name=obs]', 'Portão azul')
    pg.route('https://wa.me/**', lambda r: r.abort())   # o teste não abre o WhatsApp de verdade
    pg.click('#enviar')
    expect(pg.locator('#enviado')).to_be_visible()
    link = pg.get_attribute('#abrirWhats', 'href')
    msg = urllib.parse.unquote(link.split('text=')[1])
    print('--- mensagem do WhatsApp ---'); print(msg); print('---')
    assert link.startswith('https://wa.me/5554997081666?text=')
    assert 'R$ 383,50 por kit (R$ 767,00 os 2 kits)' in msg and 'Sem frete' in msg and 'Sem: 1× Xícara de cerâmica grande' in msg and '3× Café Especial 250g · Moagem Grossa (Prensa Francesa) · 2 a mais' in msg and '1× Prensa Francesa · acrescentado' in msg, msg
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/l07-enviado.png')
    # o pedido chegou ao servidor com o mesmo valor
    ped = requests.post(f'{API}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw', json={'sql': 'SELECT nome, contato, kit_nome, mudou, qtd_kits, valor_kit, teste, detalhe FROM pedidos ORDER BY criado_em DESC LIMIT 1', 'params': []}).json()['result'][0]['results']
    linha = dict(zip(ped['columns'], ped['rows'][0]))
    print('pedido no banco:', {k: v for k, v in linha.items() if k != 'detalhe'})
    assert linha['valor_kit'] == 38350 and linha['qtd_kits'] == 2 and linha['mudou'] == 1 and linha['teste'] == (1 if 'emConstrucao: true' in (RAIZ / 'loja.js').read_text(encoding='utf-8') else 0)
    d = json.loads(linha['detalhe']); print('itens:', [(i['qtd'], i['nome'], i['moagem'], i['extra']) for i in d['itens']], '| retirados:', d['retirados'], '| entrega:', d['entrega'])
    pg.click('#outroKit'); expect(pg.locator('#kitsProntos .kp')).to_have_count(4); assert '#kit' not in pg.url

    # kit sem nada para mudar; link direto; kit que não existe; servidor fora do ar
    pg.goto(LOJA + '/#kit/kit-coado'); expect(pg.locator('#kitPagina h1')).to_have_text('Kit Coado')
    expect(pg.locator('#kitPagina .kl-botao, #kitPagina .kl-mais')).to_have_count(0)
    pg.goto(LOJA + '/#kit/kit-moagem-na-hora'); pg.reload(); expect(pg.locator('#kitPagina .moagem.on')).to_have_text('Em grãos')
    pg.goto(LOJA + '/#kit/nao-existe'); expect(pg.locator('#aviso')).to_contain_text('não está mais na loja'); expect(pg.locator('#kitsProntos .kp')).to_have_count(4); assert '#kit' not in pg.url
    pg.goto('about:blank'); pg.goto(LOJA + '/#kit/nao-existe'); expect(pg.locator('#aviso')).to_contain_text('não está mais na loja')   # chegando de fora, direto no link
    ctx.close()

    ctx, pg = pagina(nav, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg.route(f'{API}/api/catalogo', lambda r: r.abort())
    pg.goto(LOJA + '/'); expect(pg.locator('#kitsProntos')).to_contain_text('Não foi possível carregar os kits agora', timeout=15000)
    pg.unroute(f'{API}/api/catalogo'); pg.click('[data-recarregar]'); expect(pg.locator('#kitsProntos .kp')).to_have_count(4)
    # com cópia guardada, a loja abre mesmo sem servidor
    pg.route(f'{API}/api/catalogo', lambda r: r.abort()); pg.reload(); expect(pg.locator('#kitsProntos .kp')).to_have_count(4)
    ctx.close()
    erros_esperados = [e for e in erros if 'ERR_FAILED' in e or 'Failed to fetch' in e or 'catalogo' in e or 'wa.me' in e]
    erros = [e for e in erros if e not in erros_esperados]

    # ---------------- computador ----------------
    ctx, pg = pagina(nav, viewport={'width': 1440, 'height': 900})
    pg.goto(LOJA + '/')
    expect(pg.locator('#kitsProntos .kp')).to_have_count(4)
    pg.wait_for_timeout(700)
    pg.screenshot(path=f'{TELAS}/c01-capa.png')
    pg.evaluate("window.scrollTo(0, document.querySelector('#kits').offsetTop - 90)"); pg.wait_for_timeout(400)
    pg.screenshot(path=f'{TELAS}/c02-kits.png')
    pg.click('#kitsProntos .kp:has-text("Kit Prensa Francesa") .kp-personalizar')
    expect(pg.locator('#folhaMoagem')).to_be_visible()
    for b in pg.locator('#folhaCafes .folha-opcoes').all(): b.locator('.folha-opcao:has-text("Grossa")').click()
    pg.click('#folhaSeguir')
    expect(pg.locator('#kitPagina h1')).to_have_text('Kit Prensa Francesa')
    expect(pg.locator('#kitPagina .moagem.on')).to_have_text('Grossa')
    expect(pg.locator('#painel')).to_be_hidden(); expect(pg.locator('#barra')).to_be_hidden()
    pg.click('#kitPagina .kl:has-text("Drip Coffee") .kl-mais')
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{TELAS}/c03-kit.png')
    pg.click('#kitPagina [data-avancar]')
    expect(pg.locator('#t2')).to_be_visible(); expect(pg.locator('#painel')).to_be_visible()
    # outra visita: como receber começa com as opções fechadas
    expect(pg.locator('input[name=entrega]:checked')).to_have_count(0); expect(pg.locator('#agenda')).to_be_hidden()
    pg.locator('label:has(#cartaoLigado)').click(); pg.fill('#cartaoMsg', 'Parabéns!'); pg.check('input[name=entrega][value=envio]')
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/c04-presente.png')
    pg.click('#painelAvancar'); expect(pg.locator('#t3')).to_be_visible()
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{TELAS}/c05-fechar.png', full_page=True)
    pg.click('.etapa[data-ir="1"]'); expect(pg.locator('#kitPagina h1')).to_be_visible()
    pg.click('.voltar-vitrine'); expect(pg.locator('.capa')).to_be_visible()
    expect(pg.locator('[data-n-kit]').first).to_have_text('1')
    # entrou direto pelo endereço do kit (sem passar pela vitrine): ao continuar, a moagem é pedida
    pg.goto(LOJA + '/#kit/kit-coado'); expect(pg.locator('#kitPagina h1')).to_have_text('Kit Coado')
    pg.click('#kitPagina [data-avancar]')
    expect(pg.locator('#folhaMoagem')).to_be_visible(); expect(pg.locator('#t2')).to_be_hidden()
    for b in pg.locator('#folhaCafes .folha-opcoes').all(): b.locator('.folha-opcao:has-text("Fina")').click()
    pg.click('#folhaSeguir')
    expect(pg.locator('#t2')).to_be_visible()
    ctx.close(); nav.close()

print('avisos do navegador:', erros if erros else 'nenhum')
print('LOJA OK')
