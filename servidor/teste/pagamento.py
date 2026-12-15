"""Conferência do pagamento no site (Pagar.me): validações, valor e frete, Pix, cartão, situação, webhook e painel.

Roda contra o servidor local e uma Pagar.me de mentira, nunca contra o que está no ar nem contra a Pagar.me de verdade.
  1. python3 teste/pagarme_falso.py   (porta 8790)
  2. cd servidor && npx wrangler d1 migrations apply kits --local
     e um arquivo de variáveis só do teste (fora do repositório) com:
       PAGARME_SK_TESTE=sk_test_local
       PAGARME_API_TESTE_LOCAL=http://127.0.0.1:8790
     npx wrangler dev --port 8787 --ip 127.0.0.1 --env-file <esse arquivo>
  3. python3 teste/semente.py && python3 teste/pagamento.py
"""
import sys, requests
BASE = 'http://127.0.0.1:8787'
FALSO = 'http://127.0.0.1:8790'
DB = f'{BASE}/cdn-cgi/local/explorer/api/d1/database/74410078-6497-42ef-ab86-752338721727/raw'
O = {'Origin': 'http://localhost:8000'}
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
sql('DELETE FROM limites')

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
    sql('DELETE FROM limites')   # o limite de 8 pedidos por hora tem conferência própria no servidor.py
    return requests.post(f'{BASE}/api/pagamentos', json=c, headers=O)

# --- validações
confere(paga(corpo(metodo='boleto')).status_code == 400, 'só Pix ou cartão')
confere(paga(corpo(entrega={'tipo': 'combinar'})).status_code == 400, 'combinar só pelo WhatsApp')
confere(paga(corpo(cliente={**CLIENTE, 'documento': '111.111.111-11', 'endereco': END_POA})).status_code == 400, 'CPF inválido')
confere(paga(corpo(cliente={**CLIENTE, 'nome': 'Maria', 'endereco': END_POA})).status_code == 400, 'nome completo')
confere(paga(corpo(cliente={**CLIENTE, 'email': 'maria@', 'endereco': END_POA})).status_code == 400, 'e-mail')
confere(paga(corpo(cliente={**CLIENTE, 'endereco': {**END_POA, 'numero': ''}})).status_code == 400, 'endereço incompleto')
r = paga(corpo(entrega={'tipo': 'local', 'dia': '2030-01-07', 'janela': 'manha'}))
confere(r.status_code == 400 and 'Erechim' in r.json()['erro'], 'entrega em Erechim com endereço de outra cidade')
r = paga(corpo(cliente={**CLIENTE, 'endereco': END_ERECHIM}))
confere(r.status_code == 400 and 'Erechim' in r.json()['erro'], 'envio para Erechim vira entrega local')
confere(paga(corpo(entrega={'tipo': 'local', 'dia': '', 'janela': ''}, cliente={**CLIENTE, 'endereco': END_ERECHIM})).status_code == 400, 'local sem dia')
confere(paga(corpo(cliente={**CLIENTE, 'documento': '11.222.333/0001-81', 'endereco': END_POA})).status_code == 201, 'CNPJ válido passa')
sql('DELETE FROM limites')

# --- Pix, outra cidade: valor do kit refeito aqui + R$ 30 de frete
r = paga(corpo())
confere(r.status_code == 201, f'Pix abre ({r.status_code} {r.text[:200]})')
d = r.json()
confere(d['frete'] == 3000 and d['valorKit'] == kit['preco'] and d['total'] == kit['preco'] * 2 + 3000, 'valor e frete')
confere(d['pix']['codigo'].startswith('00020101') and d['teste'] is True, 'Pix com código, em modo teste')
u = requests.get(f'{FALSO}/_ultimo').json()
pc = u['corpo']
confere(u['auth'].startswith('Basic '), 'chave de teste no cabeçalho')
confere(pc['code'] == d['id'] and pc['customer']['document'] == '52998224725' and pc['customer']['document_type'] == 'CPF', 'cliente na Pagar.me')
confere(pc['customer']['phones']['mobile_phone'] == {'country_code': '55', 'area_code': '54', 'number': '999991234'}, 'telefone')
confere(sum(i['amount'] * i['quantity'] for i in pc['items']) == d['total'] and pc['payments'][0]['amount'] == d['total'], 'itens somam o total')
confere(pc['customer']['address']['zip_code'] == '90010000' and pc['customer']['address']['city'] == 'Porto Alegre', 'endereço na Pagar.me')
p = linha('SELECT pag_situacao, pag_metodo, frete, teste, pag_pedido FROM pedidos WHERE id = ?', [d['id']])
confere(p['pag_situacao'] == 'aguardando' and p['pag_metodo'] == 'pix' and p['frete'] == 3000 and p['teste'] == 1, 'pedido gravado esperando')
s = requests.get(f'{BASE}/api/pagamentos/{d["id"]}', headers=O).json()
confere(s['situacao'] == 'aguardando', 'situação: esperando')
requests.get(f'{FALSO}/_marcar/{p["pag_pedido"]}/paid')
s = requests.get(f'{BASE}/api/pagamentos/{d["id"]}', headers=O).json()
confere(s['situacao'] == 'pago' and s['total'] == d['total'], 'situação: pago depois de conferir na Pagar.me')
confere(linha('SELECT pago_em FROM pedidos WHERE id = ?', [d['id']])['pago_em'], 'hora do pagamento')

# --- cartão, Erechim: sem frete, checkout da Pagar.me, uma parcela
r = paga(corpo(metodo='cartao', qtdKits=1, entrega={'tipo': 'local', 'dia': '2030-01-07', 'janela': 'tarde'}, cliente={**CLIENTE, 'endereco': END_ERECHIM}))
confere(r.status_code == 201 and r.json()['checkout'].startswith('https://') and r.json()['frete'] == 0, 'cartão abre o checkout, sem frete')
pc = requests.get(f'{FALSO}/_ultimo').json()['corpo']
ck = pc['payments'][0]['checkout']
confere(pc['payments'][0]['payment_method'] == 'checkout' and ck['accepted_payment_methods'] == ['credit_card'], 'só cartão no checkout')
confere(ck['credit_card']['installments'] == [{'number': 1, 'total': kit['preco']}], 'à vista')
confere(ck['success_url'].endswith(f'#pago/{r.json()["id"]}') and ck['billing_address_editable'] is False, 'volta para a loja')
idc = r.json()['id']
# --- retirada: sem endereço
r = paga(corpo(metodo='pix', qtdKits=1, entrega={'tipo': 'retirar'}, cliente=CLIENTE))
confere(r.status_code == 201 and r.json()['frete'] == 0 and 'address' not in requests.get(f'{FALSO}/_ultimo').json()['corpo']['customer'], 'retirada sem endereço')

# --- webhook: não confia no corpo, confere na Pagar.me
oc = linha('SELECT pag_pedido FROM pedidos WHERE id = ?', [idc])['pag_pedido']
w = requests.post(f'{BASE}/api/pagarme/webhook', json={'type': 'order.paid', 'data': {'id': oc, 'status': 'paid'}})
confere(w.status_code == 200 and linha('SELECT pag_situacao FROM pedidos WHERE id = ?', [idc])['pag_situacao'] == 'aguardando', 'webhook falso não marca pago')
requests.get(f'{FALSO}/_marcar/{oc}/paid')
requests.post(f'{BASE}/api/pagarme/webhook', json={'type': 'charge.paid', 'data': {'order': {'id': oc}}})
confere(linha('SELECT pag_situacao FROM pedidos WHERE id = ?', [idc])['pag_situacao'] == 'pago', 'webhook + conferência marcam pago')
confere(requests.post(f'{BASE}/api/pagarme/webhook', data='lixo').status_code == 200, 'webhook com lixo responde 200')

# --- Pagar.me recusa: pedido fica como falhou e a loja recebe a mensagem
sql('DELETE FROM limites')
r = paga(corpo(cliente={**CLIENTE, 'email': 'recusa@exemplo.com', 'endereco': END_POA}))
confere(r.status_code == 502 and 'WhatsApp' in r.json()['erro'], 'erro da Pagar.me vira mensagem')
confere(linha("SELECT COUNT(*) AS n FROM pedidos WHERE pag_situacao = 'falhou'")['n'] == 1, 'pedido marcado como falhou')
# --- pedido pelo WhatsApp continua igual
r = requests.post(f'{BASE}/api/pedidos', json={**corpo(), 'nome': 'João', 'contato': '(54) 99999-0000'}, headers=O)
confere(r.status_code == 201 and linha('SELECT pag_metodo FROM pedidos WHERE id = ?', [r.json()['id']])['pag_metodo'] == '', 'WhatsApp sem pagamento')
confere(requests.get(f'{BASE}/api/pagamentos/{r.json()["id"]}', headers=O).status_code == 404, 'pedido do WhatsApp não tem situação de pagamento')
print(f'TUDO CERTO: {ok} conferências')
