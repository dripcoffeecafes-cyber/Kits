"""Mercado Pago de mentira para a conferência do pagamento (teste/pagamento.py). Só no computador de teste.

Mercado Pago (API de Orders): POST /v1/orders (Pix ou Checkout Pro), GET /v1/orders/<id> e POST /v1/orders/<id>/cancel.
  /_marcar/<id>/<status> muda a situação da order; /_ultimo devolve o último pedido recebido; /_consultas/<id> diz
  quantas vezes a order foi consultada; /_falhar/<n> faz as próximas n chamadas a /v1/ responderem erro 500;
  /_zerar esquece tudo (começo de cada conferência).
Betalabs: GET /api/clients?document1= (quem já tem cadastro), POST /api/clients, endereços e telefones;
  /_betalabs lista o que chegou.
Rode: python3 teste/pagamento_falso.py (porta 8790).
"""
import json, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
PEDIDOS, ULTIMO, BETALABS, CONSULTAS = {}, {}, [], {}
FALHAR = {'n': 0}
JA_CLIENTE = '39053344705'   # CPF de quem já tem cadastro na Betalabs
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def manda(self, cod, dados):
        b = json.dumps(dados).encode(); self.send_response(cod); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
    def falha(self):
        if self.path.startswith('/v1/') and FALHAR['n'] > 0:
            FALHAR['n'] -= 1; self.manda(500, {'message': 'internal error'}); return True
        return False
    def do_GET(self):
        u = urlparse(self.path)
        if u.path == '/_zerar':
            PEDIDOS.clear(); ULTIMO.clear(); BETALABS.clear(); CONSULTAS.clear(); FALHAR['n'] = 0; return self.manda(200, {'ok': True})
        if u.path == '/_ultimo': return self.manda(200, ULTIMO)
        if u.path == '/_betalabs': return self.manda(200, BETALABS)
        if u.path.startswith('/_falhar/'): FALHAR['n'] = int(u.path.split('/')[2]); return self.manda(200, {'ok': True})
        if u.path.startswith('/_consultas/'): return self.manda(200, {'n': CONSULTAS.get(u.path.split('/')[2], 0)})
        if u.path.startswith('/_marcar/'):
            _, _, oid, st = u.path.split('/'); PEDIDOS[oid]['status'] = st; return self.manda(200, {'ok': True})
        if self.falha(): return
        if u.path.startswith('/v1/orders/'):
            oid = u.path.split('/')[3]; CONSULTAS[oid] = CONSULTAS.get(oid, 0) + 1
            o = PEDIDOS.get(oid); return self.manda(200 if o else 404, o or {'message': 'not found'})
        if u.path == '/api/clients':   # Betalabs: só devolve quem tem exatamente o documento pedido
            doc = (parse_qs(u.query).get('document1') or [''])[0]
            BETALABS.append({'caminho': 'GET /api/clients', 'corpo': {'document1': doc}, 'auth': self.headers.get('Authorization', '')})
            return self.manda(200, {'data': [{'id': 777, 'document1': '390.533.447-05', 'full_name': 'Cliente Antigo'}] if doc == JA_CLIENTE else [{'id': 1, 'document1': '00000000191'}]})
        self.manda(404, {})
    def do_POST(self):
        tam = int(self.headers.get('Content-Length') or 0)
        corpo = json.loads(self.rfile.read(tam)) if tam else {}
        if self.falha(): return
        if self.path.startswith('/v1/orders/') and self.path.endswith('/cancel'):
            o = PEDIDOS.get(self.path.split('/')[3])
            if not o: return self.manda(404, {'message': 'not found'})
            if o['status'] not in ('created', 'action_required'): return self.manda(409, {'errors': [{'code': 'cannot_cancel_order'}]})
            o['status'] = 'canceled'; o['status_detail'] = 'canceled_transaction'; return self.manda(200, o)
        ULTIMO.clear(); ULTIMO.update({'corpo': corpo, 'auth': self.headers.get('Authorization', ''), 'idem': self.headers.get('X-Idempotency-Key', '')})
        if self.path.startswith('/api/clients'):
            BETALABS.append({'caminho': self.path, 'corpo': corpo, 'auth': self.headers.get('Authorization', '')})
            if self.path == '/api/clients':
                if corpo.get('document1') == '11222333000181': return self.manda(422, {'message': 'invalid', 'errors': {'document1': ['O documento já está em uso.']}})
                return self.manda(201, {'data': {'id': 4000 + len(BETALABS)}})
            return self.manda(201, {'data': {'id': 1}})
        if self.path != '/v1/orders': return self.manda(404, {})
        if corpo['payer']['email'].startswith('recusa'): return self.manda(400, {'errors': [{'code': 'invalid', 'message': 'payer invalid'}]})
        for o in PEDIDOS.values():   # mesma chave de idempotência: devolve a mesma order
            if o['external_reference'] == corpo['external_reference']: return self.manda(201, o)
        oid = 'ORD' + uuid.uuid4().hex[:20].upper()
        o = {'id': oid, 'external_reference': corpo['external_reference'], 'status': 'created', 'status_detail': 'created', 'total_amount': corpo['total_amount']}
        if corpo['processing_mode'] == 'automatic':
            o['status'] = 'action_required'; o['status_detail'] = 'waiting_transfer'
            o['transactions'] = {'payments': [{'payment_method': {'id': 'pix', 'qr_code': '00020101PIXFALSO' + oid, 'qr_code_base64': 'iVBORw0KGgo=', 'ticket_url': 'https://exemplo.invalid/pix'}}]}
        else:
            o['checkout_url'] = f'https://exemplo.invalid/checkout/v1/redirect?order_id={oid}'
        PEDIDOS[oid] = o; self.manda(201, o)
ThreadingHTTPServer(('127.0.0.1', 8790), H).serve_forever()
