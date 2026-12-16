"""Conferência do pagamento no site (Mercado Pago): validações, valor e frete, Pix, cartão, situação, cancelamento, estorno,
webhook com assinatura, conferência agendada e cadastro do cliente na Betalabs.

Roda contra o servidor local e um Mercado Pago de mentira, nunca contra o que está no ar nem contra o de verdade.
  1. python3 teste/pagamento_falso.py   (porta 8790)
  2. cd servidor && npx wrangler d1 migrations apply kits --local
     e um arquivo de variáveis só do teste (fora do repositório) com:
       MP_ACCESS_TOKEN_TESTE=APP_USR-local
       MP_API_TESTE_LOCAL=http://127.0.0.1:8790
       MP_WEBHOOK_SECRET=segredo-local
       BETALABS_LOJA=teste
       BETALABS_TOKEN=token_local
       BETALABS_NO_TESTE=sim
       BETALABS_API_TESTE_LOCAL=http://127.0.0.1:8790
     npx wrangler dev --port 8787 --ip 127.0.0.1 --test-scheduled --env-file <esse arquivo>
  3. python3 teste/semente.py && python3 teste/pagamento.py   (leva cerca de 1 minuto: espera o intervalo entre consultas)
"""
import hashlib, hmac, sys, time, requests
BASE = 'http://127.0.0.1:8787'
FALSO = 'http://127.0.0.1:8790'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
O = {'Origin': 'http://localhost:8000'}
SEGREDO = 'segredo-local'
ok = 0
def confere(cond, texto):
    global ok
    if not cond:
        print('FALHOU:', texto); sys.exit(1)
    ok += 1
def sql(q, params=None):
    r = requests.post(DB, json={'sql': q, 'params': params or []}); r.raise_for_status(); return r.json()
def linha(q, params=None):   # primeira linha do resultado, como dicionário
    r = sql(q, params)['result'][0]['results']; return dict(zip(r['columns'], r['rows'][0])) if r['rows'] else {}
def pedido(pid): return linha('SELECT * FROM pedidos WHERE id = ?', [pid])
def espera(cond, texto, segundos=6):   # o que roda em segundo plano (webhook, Betalabs) leva um instante
    fim = time.time() + segundos
    while time.time() < fim:
        if cond(): break
        time.sleep(0.2)
    confere(cond(), texto)
def marcar(pid, status): requests.get(f"{FALSO}/_marcar/{pedido(pid)['pag_pedido']}/{status}")
def consultas(pid): return requests.get(f"{FALSO}/_consultas/{pedido(pid)['pag_pedido']}").json()['n']
def situacao(pid): return requests.get(f'{BASE}/api/pagamentos/{pid}', headers=O).json()['situacao']
def webhook(ordem, assinar=True, segredo=SEGREDO, corpo=None):
    ts, rid = str(int(time.time() * 1000)), 'req-123'
    v1 = hmac.new(segredo.encode(), f'id:{ordem.lower()};request-id:{rid};ts:{ts};'.encode(), hashlib.sha256).hexdigest()
    cab = {'x-signature': f'ts={ts},v1={v1}', 'x-request-id': rid} if assinar else {}
    return requests.post(f'{BASE}/api/mercadopago/webhook?data.id={ordem}&type=order', headers=cab,
                         json=corpo or {'type': 'order', 'action': 'order.processed', 'data': {'id': ordem}})
def betalabs(): return requests.get(f'{FALSO}/_betalabs').json()
sql('DELETE FROM limites')
sql("DELETE FROM pedidos WHERE pag_metodo != ''")
requests.get(f'{FALSO}/_zerar')

kits = requests.get(f'{BASE}/api/catalogo', headers=O).json()['kits']
kit = next(k for k in kits if k['nome'] == 'Kit Pausa')
CLIENTE = {'nome': 'Maria da Silva', 'documento': '529.982.247-25', 'email': 'maria@exemplo.com.br', 'telefone': '(54) 99999-1234'}
END_ERECHIM = {'cep': '99700-000', 'rua': 'Rua Teste', 'numero': '100', 'complemento': 'ap 2', 'bairro': 'Centro', 'cidade': 'Erechim', 'uf': 'RS'}
END_POA = {**END_ERECHIM, 'cep': '90010-000', 'cidade': 'Porto Alegre'}
def corpo(**mudar):
    c = {'kit': kit['id'], 'escolha': {'itens': {}, 'extras': {}}, 'qtdKits': 2, 'moagens': {}, 'cartao': {'ligado': False},
         'entrega': {'tipo': 'envio', 'chegarAte': ''}, 'metodo': 'pix', 'cliente': {**CLIENTE, 'endereco': END_POA}}
    c.update(mudar); return c
def paga(c):
    sql("DELETE FROM limites WHERE chave LIKE 'pagar:%'")   # o limite de tentativas por hora tem conferência própria, mais abaixo
    return requests.post(f'{BASE}/api/pagamentos', json=c, headers=O)

# --- validações
confere(paga(corpo(metodo='boleto')).status_code == 400, 'só Pix ou cartão')
r = paga(corpo(entrega={'tipo': 'combinar'}))
confere(r.status_code == 200 and r.json()['frete'] == 0, 'combinar a entrega também paga no site, sem frete')
confere(paga(corpo(cliente={**CLIENTE, 'documento': '111.111.111-11', 'endereco': END_POA})).status_code == 400, 'CPF inválido')
confere(paga(corpo(cliente={**CLIENTE, 'nome': 'Maria', 'endereco': END_POA})).status_code == 400, 'nome completo')
confere(paga(corpo(cliente={**CLIENTE, 'email': 'maria@', 'endereco': END_POA})).status_code == 400, 'e-mail')
confere(paga(corpo(cliente={**CLIENTE, 'endereco': {**END_POA, 'numero': ''}})).status_code == 400, 'endereço incompleto')
r = paga(corpo(entrega={'tipo': 'local', 'dia': '2030-01-07', 'janela': 'manha'}))
confere(r.status_code == 400 and 'Erechim' in r.json()['erro'], 'entrega em Erechim com endereço de outra cidade')
r = paga(corpo(cliente={**CLIENTE, 'endereco': END_ERECHIM}))
confere(r.status_code == 400 and 'Erechim' in r.json()['erro'], 'envio para Erechim vira entrega local')
confere(paga(corpo(entrega={'tipo': 'local', 'dia': '', 'janela': ''}, cliente={**CLIENTE, 'endereco': END_ERECHIM})).status_code == 400, 'local sem dia')
confere(paga(corpo(cliente={**CLIENTE, 'documento': '11.222.333/0001-81', 'endereco': END_POA})).status_code == 400, 'CNPJ sem razão social')
confere(paga(corpo(cliente={**CLIENTE, 'documento': '11.222.333/0001-81', 'razao': 'Café & Cia Ltda.', 'endereco': END_POA})).status_code == 400, 'CNPJ sem IE nem a marca')
confere(paga(corpo(entrega={'tipo': 'retirar'}, cliente=CLIENTE)).status_code == 400, 'retirada também pede o endereço (nota)')

# --- Pix, outra cidade: valor do kit refeito aqui + R$ 30 de frete; a primeira chamada ao Mercado Pago falha e a segunda passa
requests.get(f'{FALSO}/_falhar/1')
r = paga(corpo(teste=False))
confere(r.status_code == 201, f'Pix abre, mesmo com uma falha passageira do Mercado Pago ({r.status_code} {r.text[:200]})')
d = r.json()
confere(d['frete'] == 3000 and d['valorKit'] == kit['preco'] and d['total'] == kit['preco'] * 2 + 3000, 'valor e frete')
confere(d['pix']['codigo'].startswith('00020101') and d['pix']['imagem'].startswith('data:image/png;base64,'), 'Pix com código e QR code')
confere(d['teste'] is True and pedido(d['id'])['teste'] == 1, 'em modo teste o pedido é sempre teste, mande a loja o que mandar')
u = requests.get(f'{FALSO}/_ultimo').json()
pc = u['corpo']
confere(u['auth'] == 'Bearer APP_USR-local' and u['idem'] == d['id'], 'token de teste e chave de idempotência')
confere(pc['external_reference'] == d['id'] and pc['payer']['identification'] == {'type': 'CPF', 'number': '52998224725'}, 'cliente no Mercado Pago')
confere(pc['payer']['first_name'] == 'Maria' and pc['payer']['last_name'] == 'da Silva' and pc['payer']['email'] == 'maria@exemplo.com.br', 'nome e e-mail')
confere(pc['total_amount'] == f"{d['total'] / 100:.2f}" and pc['transactions']['payments'][0]['amount'] == pc['total_amount'], 'total em reais')
confere(pc['transactions']['payments'][0]['payment_method'] == {'id': 'pix', 'type': 'bank_transfer'} and pc['processing_mode'] == 'automatic', 'Pix')
confere(pc['transactions']['payments'][0]['expiration_time'] == 'PT1H', 'Pix vale 1 hora')
confere(pc['shipment']['address']['zip_code'] == '90010000' and pc['shipment']['address']['city'] == 'Porto Alegre', 'endereço no Mercado Pago')
p = pedido(d['id'])
confere(p['pag_situacao'] == 'aguardando' and p['pag_metodo'] == 'pix' and p['frete'] == 3000, 'pedido gravado esperando')

# --- a loja pergunta em ciclo, mas o Mercado Pago só é consultado de tempos em tempos (4 s por pedido)
confere(situacao(d['id']) == 'aguardando' and consultas(d['id']) == 1, 'primeira pergunta consulta o Mercado Pago')
marcar(d['id'], 'processed')
confere(situacao(d['id']) == 'aguardando' and situacao(d['id']) == 'aguardando' and consultas(d['id']) == 1, 'perguntas seguidas não repetem a consulta')
time.sleep(4.6)
s = requests.get(f'{BASE}/api/pagamentos/{d["id"]}', headers=O).json()
confere(s['situacao'] == 'pago' and s['total'] == d['total'] and consultas(d['id']) == 2, 'passado o intervalo, confere e vira pago')
confere(pedido(d['id'])['pago_em'], 'hora do pagamento')
n = consultas(d['id'])
confere(situacao(d['id']) == 'pago' and consultas(d['id']) == n, 'pedido pago não é mais consultado pela loja')

# --- Betalabs: o pedido pago vira cliente lá (nome, CPF, e-mail, endereço e telefone), em segundo plano e uma vez só
espera(lambda: pedido(d['id'])['betalabs_situacao'] == 'cadastrado', 'pedido marcado como cadastrado na Betalabs')
bl = betalabs()
cli = [b for b in bl if b['caminho'] == '/api/clients']
confere(len(cli) == 1 and cli[0]['corpo']['name1'] == 'Maria' and cli[0]['corpo']['name2'] == 'da Silva' and cli[0]['corpo']['document1'] == '52998224725'
        and cli[0]['corpo']['legal_personality'] == 0 and cli[0]['corpo']['email'] == 'maria@exemplo.com.br' and cli[0]['auth'] == 'Bearer token_local', 'cliente PF na Betalabs')
confere([b for b in bl if b['caminho'] == 'GET /api/clients'][0]['corpo'] == {'document1': '52998224725'}, 'antes de criar, consulta se já existe')
end = [b for b in bl if b['caminho'].endswith('/addresses')][0]['corpo']
confere(end['zip_code'] == '90010000' and end['city'] == 'Porto Alegre' and end['state'] == 'RS' and end['number'] == '100', 'endereço na Betalabs')
tel = [b for b in bl if b['caminho'].endswith('/telephones')][0]['corpo']
confere(tel['ddd'] == '54' and tel['number'] == '999991234', 'telefone na Betalabs')
confere(pedido(d['id'])['betalabs_cliente'] != '', 'id do cliente guardado')

# --- webhook: assinatura conferida; não confia no corpo, confere no Mercado Pago; estorno de pedido pago
oc = pedido(d['id'])['pag_pedido']
confere(webhook(oc, assinar=False).status_code == 401 and webhook(oc, segredo='outro').status_code == 401, 'aviso sem assinatura ou com assinatura errada é recusado')
confere(webhook(oc).status_code == 200, 'aviso assinado é aceito')
time.sleep(1)
confere(len([b for b in betalabs() if b['caminho'] == '/api/clients']) == 1, 'aviso repetido não cadastra o cliente de novo')
marcar(d['id'], 'refunded')
webhook(oc, corpo={'type': 'order', 'action': 'order.refunded', 'data': {'id': oc}})
espera(lambda: pedido(d['id'])['pag_situacao'] == 'estornado', 'estorno feito no Mercado Pago aparece no pedido')
confere(pedido(d['id'])['pago_em'], 'a hora do pagamento fica guardada depois do estorno')

# --- cartão, Erechim: sem frete, Checkout Pro, à vista, sem boleto, volta para a loja em ?pago=
r = paga(corpo(metodo='cartao', qtdKits=1, entrega={'tipo': 'local', 'dia': '2030-01-07', 'janela': 'tarde'}, cliente={**CLIENTE, 'endereco': END_ERECHIM}))
confere(r.status_code == 201 and r.json()['checkout'].startswith('https://') and r.json()['frete'] == 0, 'cartão abre o Checkout Pro, sem frete')
idc = r.json()['id']
pc = requests.get(f'{FALSO}/_ultimo').json()['corpo']
confere(pc['processing_mode'] == 'manual' and pc['config']['payment_method'] == {'max_installments': 1, 'not_allowed_types': ['ticket']}, 'Checkout Pro à vista e sem boleto')
confere(sum(float(i['unit_price']) * i['quantity'] for i in pc['items']) == float(pc['total_amount']), 'itens somam o total')
on = pc['config']['online']
confere(on['success_url'] == f'https://kits.bloomingclub.com.br/?pago={idc}' and on['pending_url'] == on['success_url'] and on['failure_url'] == on['success_url'], 'volta para a loja')
confere(on['auto_return'] == 'approved' and pc['payer']['phone'] == {'area_code': '54', 'number': '999991234'}, 'volta sozinho quando aprovado; telefone')
# aviso falso (a order continua aberta no Mercado Pago) não marca pago; com a order paga, marca
webhook(pedido(idc)['pag_pedido']); time.sleep(1)
confere(pedido(idc)['pag_situacao'] == 'aguardando', 'aviso sem pagamento de verdade não marca pago')
marcar(idc, 'failed'); webhook(pedido(idc)['pag_pedido'])
espera(lambda: pedido(idc)['pag_situacao'] == 'falhou', 'cartão recusado')
marcar(idc, 'processed'); webhook(pedido(idc)['pag_pedido'].lower())
espera(lambda: pedido(idc)['pag_situacao'] == 'pago', 'aprovação que chega depois da recusa vale (id em minúsculas no aviso)')
confere(requests.post(f'{BASE}/api/mercadopago/webhook', data='lixo').status_code == 401, 'aviso com lixo e sem assinatura é recusado')

# --- cartão em análise no Mercado Pago: ainda não é pago, não se cancela, e a loja acompanha até a aprovação
r = paga(corpo(metodo='cartao', qtdKits=1)); idn = r.json()['id']
marcar(idn, 'processing'); webhook(pedido(idn)['pag_pedido'])
espera(lambda: pedido(idn)['pag_situacao'] == 'analise', 'cartão em análise')
c = requests.post(f'{BASE}/api/pagamentos/{idn}/cancelar', headers=O)
confere(c.json()['situacao'] == 'analise' and requests.get(f"{FALSO}/v1/orders/{pedido(idn)['pag_pedido']}").json()['status'] == 'processing', 'pagamento em análise não é cancelado')
marcar(idn, 'processed')
confere(situacao(idn) == 'pago' and pedido(idn)['pago_em'], 'a loja acompanha o pagamento em análise até aprovar')

# --- o cliente volta para trocar a forma de pagamento: a order aberta é cancelada; a que já foi paga, não
r = paga(corpo(qtdKits=1, entrega={'tipo': 'retirar'}, cliente={**CLIENTE, 'endereco': END_POA}))
confere(r.status_code == 201 and r.json()['frete'] == 0, 'retirada sem frete, com o endereço da nota')
idx = r.json()['id']
c = requests.post(f'{BASE}/api/pagamentos/{idx}/cancelar', headers=O)
confere(c.status_code == 200 and c.json()['situacao'] == 'cancelado' and pedido(idx)['pag_situacao'] == 'cancelado', 'pagamento aberto é cancelado')
confere(requests.get(f"{FALSO}/v1/orders/{pedido(idx)['pag_pedido']}").json()['status'] == 'canceled', 'a order foi cancelada no Mercado Pago')
r = paga(corpo(qtdKits=1, cliente={**CLIENTE, 'documento': '390.533.447-05', 'endereco': END_POA}))
idy = r.json()['id']
marcar(idy, 'processed')
c = requests.post(f'{BASE}/api/pagamentos/{idy}/cancelar', headers=O)
confere(c.json()['situacao'] == 'pago' and pedido(idy)['pag_situacao'] == 'pago', 'quem já pagou não é cancelado: aparece como pago')
# esse CPF já tem cadastro na Betalabs: não cria de novo nem altera
espera(lambda: pedido(idy)['betalabs_situacao'] == 'existente', 'cliente que já existe na Betalabs é só reconhecido')
confere(pedido(idy)['betalabs_cliente'] == '777' and not [b for b in betalabs() if b['caminho'] == '/api/clients' and b['corpo'].get('document1') == '39053344705'], 'sem cadastro em dobro')

# --- empresa: razão social limpa (a Betalabs só aceita letras), IE, contribuinte; erro da Betalabs fica para a equipe
r = paga(corpo(qtdKits=1, cliente={**CLIENTE, 'documento': '11.444.777/0001-61', 'razao': 'Café & Cia Ltda.', 'ie': '123.456.789', 'endereco': END_POA}))
idpj = r.json()['id']
marcar(idpj, 'processed'); webhook(pedido(idpj)['pag_pedido'])
espera(lambda: pedido(idpj)['betalabs_situacao'] == 'cadastrado', 'empresa cadastrada na Betalabs')
pj = [b for b in betalabs() if b['caminho'] == '/api/clients'][-1]['corpo']
confere(pj['legal_personality'] == 1 and pj['name1'] == 'Café e Cia Ltda' and pj['document2'] == '123456789' and pj['icms_tax_payer_type'] == 1, 'cliente PJ na Betalabs')
r = paga(corpo(qtdKits=1, cliente={**CLIENTE, 'documento': '11.222.333/0001-81', 'razao': 'Outra Empresa', 'semIe': True, 'endereco': END_POA}))
idj = r.json()['id']
marcar(idj, 'processed'); webhook(pedido(idj)['pag_pedido'])
espera(lambda: pedido(idj)['pag_situacao'] == 'pago', 'pagamento não depende da Betalabs')
espera(lambda: pedido(idj)['betalabs_situacao'].startswith('conferir: O documento já está em uso'), 'erro da Betalabs fica para a equipe conferir')

# --- conferência agendada: Pix pago com a página fechada e sem aviso; pedido que nem abriu no Mercado Pago sai da espera
r = paga(corpo(qtdKits=1))
ida = r.json()['id']
marcar(ida, 'processed')
sql("INSERT INTO pedidos (id, criado_em, nome, contato, kit_id, kit_nome, detalhe, valor_kit, pag_metodo, pag_situacao) VALUES ('00000000-0000-4000-8000-000000000001', '2020-01-01T00:00:00.000Z', 'Parado', '54999990000', 'x', 'x', '{\"itens\":[]}', 100, 'pix', 'aguardando')")
confere(requests.get(f'{BASE}/__scheduled?cron=*/5+*+*+*+*').status_code == 200, 'conferência agendada roda')
espera(lambda: pedido(ida)['pag_situacao'] == 'pago', 'a conferência agendada acha o Pix pago')
confere(pedido('00000000-0000-4000-8000-000000000001')['pag_situacao'] == 'falhou', 'pedido que não abriu no Mercado Pago sai da espera')
sql("DELETE FROM pedidos WHERE id = '00000000-0000-4000-8000-000000000001'")

# --- Mercado Pago recusa ou está fora do ar: pedido fica como falhou e a loja recebe a mensagem
antes = linha("SELECT COUNT(*) AS n FROM pedidos WHERE pag_situacao = 'falhou'")['n']
r = paga(corpo(cliente={**CLIENTE, 'email': 'recusa@exemplo.com', 'endereco': END_POA}))
confere(r.status_code == 502 and 'WhatsApp' in r.json()['erro'], 'erro do Mercado Pago vira mensagem')
requests.get(f'{FALSO}/_falhar/2')
r = paga(corpo())
confere(r.status_code == 502 and 'WhatsApp' in r.json()['erro'], 'Mercado Pago fora do ar nas duas tentativas vira mensagem')
confere(linha("SELECT COUNT(*) AS n FROM pedidos WHERE pag_situacao = 'falhou'")['n'] == antes + 2, 'pedidos marcados como falhou')
r = paga(corpo(qtdKits=1)); idf = r.json()['id']
requests.get(f'{FALSO}/_falhar/2')
confere(requests.get(f'{BASE}/api/pagamentos/{idf}', headers=O).json()['situacao'] == 'aguardando', 'com o Mercado Pago fora do ar, a loja recebe o que o banco sabe')

# --- limite de tentativas de pagamento por hora (separado do limite dos pedidos pelo WhatsApp)
sql("DELETE FROM limites WHERE chave LIKE 'pagar:%'")
cods = [requests.post(f'{BASE}/api/pagamentos', json=corpo(metodo='boleto'), headers=O).status_code for _ in range(13)]
confere(cods[:12] == [400] * 12 and cods[12] == 429, 'depois de 12 tentativas na hora, pede para falar pelo WhatsApp')
# --- pedido pelo WhatsApp continua igual
r = requests.post(f'{BASE}/api/pedidos', json={**corpo(), 'nome': 'João', 'contato': '(54) 99999-0000'}, headers=O)
confere(r.status_code == 201 and pedido(r.json()['id'])['pag_metodo'] == '', 'WhatsApp sem pagamento')
confere(requests.get(f'{BASE}/api/pagamentos/{r.json()["id"]}', headers=O).status_code == 404, 'pedido do WhatsApp não tem situação de pagamento')
print(f'TUDO CERTO: {ok} conferências')
