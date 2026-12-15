"""Mercado Pago de mentira para a conferência do pagamento (teste/pagamento.py). Só no computador de teste.

Responde POST /v1/orders (Pix ou Checkout Pro) e GET /v1/orders/<id>; /_marcar/<id>/<status> muda a situação e /_ultimo devolve
o último pedido recebido. Também faz o papel da Betalabs (POST /api/clients, endereços e telefones; /_betalabs lista o que chegou). Rode: python3 teste/pagamento_falso.py (porta 8790).
"""
import json, uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
PEDIDOS, ULTIMO, BETALABS = {}, {}, []
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def manda(self, cod, dados):
        b = json.dumps(dados).encode(); self.send_response(cod); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == '/_ultimo': return self.manda(200, ULTIMO)
        if self.path == '/_betalabs': return self.manda(200, BETALABS)
        if self.path.startswith('/_marcar/'):
            _, _, oid, st = self.path.split('/'); PEDIDOS[oid]['status'] = st; return self.manda(200, {'ok': True})
        if self.path.startswith('/v1/orders/'):
            o = PEDIDOS.get(self.path.split('/')[3]); return self.manda(200 if o else 404, o or {'message': 'not found'})
        self.manda(404, {})
    def do_POST(self):
        corpo = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        ULTIMO.clear(); ULTIMO.update({'corpo': corpo, 'auth': self.headers.get('Authorization', ''), 'idem': self.headers.get('X-Idempotency-Key', '')})
        if self.path.startswith('/api/clients'):
            BETALABS.append({'caminho': self.path, 'corpo': corpo, 'auth': self.headers.get('Authorization', '')})
            if self.path == '/api/clients':
                if corpo.get('document1') == '11222333000181': return self.manda(422, {'message': 'invalid', 'errors': {'document1': ['O documento já está em uso.']}})
                return self.manda(201, {'data': {'id': 4000 + len(BETALABS)}})
            return self.manda(201, {'data': {'id': 1}})
        if self.path != '/v1/orders': return self.manda(404, {})
        if corpo['payer']['email'].startswith('recusa'): return self.manda(400, {'errors': [{'code': 'invalid', 'message': 'payer invalid'}]})
        oid = 'ORD' + uuid.uuid4().hex[:20].upper()
        o = {'id': oid, 'external_reference': corpo['external_reference'], 'status': 'created', 'total_amount': corpo['total_amount']}
        if corpo['processing_mode'] == 'automatic':
            o['status'] = 'action_required'
            o['transactions'] = {'payments': [{'payment_method': {'id': 'pix', 'qr_code': '00020101PIXFALSO' + oid, 'qr_code_base64': 'iVBORw0KGgo=', 'ticket_url': 'https://exemplo.invalid/pix'}}]}
        else:
            o['checkout_url'] = f'https://exemplo.invalid/checkout/v1/redirect?order_id={oid}'
        PEDIDOS[oid] = o; self.manda(201, o)
HTTPServer(('127.0.0.1', 8790), H).serve_forever()
