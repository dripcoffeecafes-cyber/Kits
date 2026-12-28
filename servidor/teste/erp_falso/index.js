// Responde /api/eu como o servidor do ERP: a sessão "aaa..." é de pessoa ativa, a "bbb..." de pessoa bloqueada.
const PESSOAS = { ['a'.repeat(64)]: true, ['b'.repeat(64)]: false };
export default {
  async fetch(req) {
    const sessao = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/api/eu') return Response.json({ erro: 'rota' }, { status: 404 });
    if (!(sessao in PESSOAS)) return Response.json({ erro: 'sem-sessao' }, { status: 401 });
    if (!PESSOAS[sessao]) return Response.json({ erro: 'sem-acesso' }, { status: 403 });
    return Response.json({ uid: 'u-teste', perfil: { nome: 'Teste', ativo: true, papel: 'equipe' }, temSenha: true });
  },
};
