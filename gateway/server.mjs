// Gateway de validação entre o nginx e as calculadoras oficiais da Receita.
//
// Por que existe: as APIs oficiais aceitam algumas entradas que geram documento fiscal inválido
// (número de item duplicado, NCM fora do formato de 8 dígitos, item sem NCM nem NBS). O cálculo
// sai certo, mas o XML resultante seria rejeitado na autorização. O gateway barra esses itens
// antes, no mesmo formato de observabilidade das APIs (o item vira INCONSISTENCIA_ENTRADA com um
// erro GW-xxx), e manda os itens válidos para a API oficial. Os valores tributários continuam
// vindo só das APIs oficiais. Todo o resto é repassado sem alteração.
//
// Sem dependências: só módulos nativos do Node.

import http from 'node:http';

const PORTA = Number(process.env.PORT || 3000);
const DESTINOS = {
  rg: { host: process.env.RG_HOST || 'api-rg', port: Number(process.env.RG_PORT || 8080) },
  sn: { host: process.env.SN_HOST || 'api-sn', port: Number(process.env.SN_PORT || 8082) },
};
const LIMITE_CORPO = Number(process.env.LIMITE_CORPO || 5 * 1024 * 1024); // 5 MiB
// Uma NF-e tem no máximo 990 itens. O limite folgado barra o ataque de "amplificação":
// poucos MB de itens vazios virariam centenas de MB de resposta com um erro por item.
const LIMITE_ITENS = Number(process.env.LIMITE_ITENS || 10000);
const TEMPO_LIMITE_MS = Number(process.env.TEMPO_LIMITE_MS || 60000); // espera máxima pela calculadora oficial
// Swagger e /api-docs ficam fechados ao público. Para desenvolvimento: GW_DOCUMENTACAO=1.
const DOCUMENTACAO = process.env.GW_DOCUMENTACAO === '1';

// ------------------------------------------------------------------ catálogo de erros do gateway
export const ERROS_GW = {
  'GW-001': { titulo: 'Número de item duplicado', descricao: 'Cada item da operação precisa de um número único (nItem). Itens repetidos geram documento fiscal rejeitado na autorização.' },
  'GW-002': { titulo: 'NCM fora do formato', descricao: 'O NCM deve ter exatamente 8 dígitos numéricos.' },
  'GW-003': { titulo: 'NBS fora do formato', descricao: 'O NBS deve ter exatamente 9 dígitos numéricos.' },
  'GW-004': { titulo: 'Nomenclatura ausente', descricao: 'Informe o NCM (mercadoria) ou o NBS (serviço) do item.' },
  'GW-005': { titulo: 'Número de item inválido', descricao: 'O número do item deve ser um inteiro entre 1 e 9999999.' },
  'GW-006': { titulo: 'Corpo da requisição muito grande', descricao: `O limite é de ${Math.round(LIMITE_CORPO / 1024 / 1024)} MiB por operação.` },
  'GW-007': { titulo: 'Itens demais na operação', descricao: `O limite é de ${LIMITE_ITENS} itens por operação. Divida a simulação em partes.` },
  'GW-008': { titulo: 'Calculadora oficial demorou demais', descricao: `A calculadora não respondeu em ${Math.round(TEMPO_LIMITE_MS / 1000)} segundos. Tente de novo.` },
};

const erroGW = (code, pointer, detail) => ({
  type: `/calculadora/observabilidade/erros?codigo=${code}`,
  title: ERROS_GW[code].titulo,
  code,
  pointer,
  detail: detail || ERROS_GW[code].descricao,
});

/** Validações estruturais por item. Retorna { indice: [erros] }. */
export function validarItens(itens) {
  const problemas = {};
  const add = (i, e) => { (problemas[i] ||= []).push(e); };
  const vistos = new Map();
  itens.forEach((it, i) => {
    if (!it || typeof it !== 'object') { add(i, erroGW('GW-004', `#/itens/${i}`, 'Item vazio ou em formato inválido.')); return; }
    const n = it.numero;
    if (n !== undefined && n !== null) {
      if (!Number.isInteger(n) || n < 1 || n > 9999999) add(i, erroGW('GW-005', `#/itens/${i}/numero`, `Número de item inválido: ${JSON.stringify(n)}.`));
      else if (vistos.has(n)) add(i, erroGW('GW-001', `#/itens/${i}/numero`, `O número ${n} já foi usado no item da posição ${vistos.get(n) + 1}.`));
      else vistos.set(n, i);
    }
    const ncm = it.ncm ?? it.NCM;
    const nbs = it.nbs ?? it.NBS;
    const temNcm = ncm !== undefined && ncm !== null && String(ncm) !== '';
    const temNbs = nbs !== undefined && nbs !== null && String(nbs) !== '';
    if (temNcm && !/^\d{8}$/.test(String(ncm))) add(i, erroGW('GW-002', `#/itens/${i}/ncm`, `NCM "${String(ncm).slice(0, 20)}" deve ter exatamente 8 dígitos numéricos.`));
    if (temNbs && !/^\d{9}$/.test(String(nbs))) add(i, erroGW('GW-003', `#/itens/${i}/nbs`, `NBS "${String(nbs).slice(0, 20)}" deve ter exatamente 9 dígitos numéricos.`));
    if (!temNcm && !temNbs) add(i, erroGW('GW-004', `#/itens/${i}/ncm`));
  });
  return problemas;
}

/** Troca "#/itens/k/..." (índice no lote enviado) pelo índice original. */
function remapearPonteiros(obj, mapa) {
  if (Array.isArray(obj)) return obj.map((x) => remapearPonteiros(x, mapa));
  if (obj && typeof obj === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'pointer' && typeof v === 'string') {
        r[k] = v.replace(/^#\/itens\/(\d+)/, (m, idx) => (mapa[Number(idx)] !== undefined ? `#/itens/${mapa[Number(idx)]}` : m));
      } else r[k] = remapearPonteiros(v, mapa);
    }
    return r;
  }
  return obj;
}

// ------------------------------------------------------------------ HTTP util
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = []; let tam = 0; let estourou = false;
    req.on('data', (c) => {
      if (estourou) return; // descarta o resto sem derrubar a conexão (senão o nginx devolve 502)
      tam += c.length;
      if (tam > LIMITE_CORPO) { estourou = true; partes.length = 0; reject(Object.assign(new Error('grande'), { grande: true })); return; }
      partes.push(c);
    });
    req.on('end', () => { if (!estourou) resolve(Buffer.concat(partes)); });
    req.on('error', reject);
  });
}

function cabecalhosRepasse(h) {
  const r = { ...h };
  delete r['content-length']; delete r['transfer-encoding']; delete r.connection;
  return r;
}

function chamarApi(alvo, caminho, metodo, headers, corpo) {
  return new Promise((resolve, reject) => {
    // identity: o gateway precisa ler o JSON (a API comprime respostas > 1 KB quando o cliente aceita gzip)
    const h = { ...cabecalhosRepasse(headers), 'accept-encoding': 'identity', 'content-length': corpo ? Buffer.byteLength(corpo) : 0 };
    const req = http.request({ host: alvo.host, port: alvo.port, path: caminho, method: metodo, headers: h, timeout: TEMPO_LIMITE_MS }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('tempo esgotado'), { tempo: true })));
    req.on('error', reject);
    if (corpo) req.write(corpo);
    req.end();
  });
}

const respostaIndisponivel = (res, e) => (e?.tempo
  ? json(res, 504, { title: ERROS_GW['GW-008'].titulo, status: 504, code: 'GW-008', detail: ERROS_GW['GW-008'].descricao })
  : json(res, 502, { title: 'API indisponível', status: 502, detail: 'A calculadora oficial não respondeu. Verifique se o container está rodando.' }));

function repassar(req, res, alvo, caminho, corpo = null) {
  const opcoes = {
    host: alvo.host, port: alvo.port, path: caminho, method: req.method, timeout: TEMPO_LIMITE_MS,
    headers: corpo ? { ...cabecalhosRepasse(req.headers), 'content-length': corpo.length } : req.headers,
  };
  const up = http.request(opcoes, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
    r.on('error', () => res.destroy()); // calculadora caiu no meio da resposta
  });
  up.on('timeout', () => up.destroy(Object.assign(new Error('tempo esgotado'), { tempo: true })));
  // Se a resposta já começou, não dá para mandar outro status: só encerra a conexão (antes, isso derrubava o gateway).
  up.on('error', (e) => (res.headersSent ? res.destroy() : respostaIndisponivel(res, e)));
  res.on('close', () => { if (!res.writableFinished) up.destroy(); }); // cliente desistiu: não segura a calculadora
  if (corpo) up.end(corpo); else req.pipe(up);
}

function json(res, status, obj, extra = {}) {
  if (res.headersSent) { res.destroy(); return; }
  const b = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), ...extra });
  res.end(b);
}

// ------------------------------------------------------------------ observabilidade com pré-validação
async function observabilidade(req, res, alvo, caminho) {
  let bruto;
  try { bruto = await lerCorpo(req); } catch (e) {
    return json(res, 413, { title: ERROS_GW['GW-006'].titulo, status: 413, code: 'GW-006', detail: ERROS_GW['GW-006'].descricao });
  }
  let op; try { op = JSON.parse(bruto.toString('utf8')); } catch { return repassar(req, res, alvo, caminho, bruto); }
  if (!op || !Array.isArray(op.itens) || op.itens.length === 0) return repassar(req, res, alvo, caminho, bruto);
  if (op.itens.length > LIMITE_ITENS) return itensDemais(res, op.itens.length);

  const problemas = validarItens(op.itens);
  if (Object.keys(problemas).length === 0) return repassar(req, res, alvo, caminho, bruto);

  const validos = op.itens.map((_, i) => i).filter((i) => !problemas[i]);
  const objetoInvalido = (i) => ({ nObj: Number.isInteger(op.itens[i]?.numero) ? op.itens[i].numero : i + 1, estadoItem: 'INCONSISTENCIA_ENTRADA', erros: problemas[i] });

  if (validos.length === 0) {
    return json(res, 200, { objetos: op.itens.map((_, i) => objetoInvalido(i)) }, { 'x-gateway-validacao': 'itens-rejeitados' });
  }

  const sub = JSON.stringify({ ...op, itens: validos.map((i) => op.itens[i]) });
  let up;
  try { up = await chamarApi(alvo, caminho, 'POST', req.headers, sub); } catch (e) {
    return respostaIndisponivel(res, e);
  }
  let resp; try { resp = JSON.parse(up.corpo.toString('utf8')); } catch { res.writeHead(up.status, up.headers); return res.end(up.corpo); }

  // ponteiros do lote reduzido -> índices originais
  resp = remapearPonteiros(resp, validos);
  const extra = { 'x-gateway-validacao': 'itens-rejeitados' };
  if (up.headers['x-warning-dados-simulados']) extra['x-warning-dados-simulados'] = up.headers['x-warning-dados-simulados'];

  if (up.status !== 200 || !Array.isArray(resp.objetos)) {
    // erro no nível da operação: devolve o erro oficial junto com os erros de item do gateway
    const errosGw = Object.values(problemas).flat();
    if (Array.isArray(resp.errors)) resp.errors = [...resp.errors, ...errosGw];
    else resp.errosGateway = errosGw;
    return json(res, up.status, resp, extra);
  }

  // junta: objetos oficiais (na ordem do lote) + itens rejeitados, na ordem original
  const porIndice = {};
  resp.objetos.forEach((o, k) => { porIndice[validos[k]] = o; });
  resp.objetos = op.itens.map((_, i) => porIndice[i] || objetoInvalido(i));
  return json(res, 200, resp, extra);
}

// ------------------------------------------------------------------ roteamento
const ROTAS_OBS = {
  rg: /^\/api\/calculadora\/observabilidade\/regime-geral\/?$/,
  sn: /^\/api\/calculadora\/observabilidade\/simples-nacional\/?$/,
};
const ROTA_CLASSICA_RG = /^\/api\/calculadora\/regime-geral\/?$/;
const ROTA_ERROS = /^\/api\/calculadora\/observabilidade\/(simples-nacional\/)?erros$/;

function itensDemais(res, n) {
  return json(res, 413, { title: ERROS_GW['GW-007'].titulo, status: 413, code: 'GW-007', detail: `${ERROS_GW['GW-007'].descricao} Recebidos: ${n}.` });
}

// Rotas liberadas ao público: só o que a tela e os testes usam. Todo o resto responde 404.
const ROTAS_LIBERADAS = {
  rg: [
    ['GET', /^\/api\/calculadora\/dados-abertos(\/[\w.-]+)*\/?$/],
    ['GET', /^\/api\/calculadora\/observabilidade\/erros$/],
    ['GET', /^\/api\/versao\/status$/],
    ['POST', /^\/api\/calculadora\/observabilidade\/regime-geral\/?$/],
    ['POST', /^\/api\/calculadora\/regime-geral\/?$/],
    ['POST', /^\/api\/calculadora\/base-calculo\/[\w-]+$/],
    ['POST', /^\/api\/calculadora\/xml\/(generate|validate)$/],
  ],
  sn: [
    ['GET', /^\/api\/calculadora\/simples-nacional\/atividades(\/\w+)?$/],
    ['GET', /^\/api\/calculadora\/observabilidade\/simples-nacional\/erros$/],
    ['GET', /^\/api\/versao(\/status)?$/],
    ['POST', /^\/api\/calculadora\/observabilidade\/simples-nacional\/?$/],
  ],
};
const DOCS = /^\/api\/(swagger-ui(\.html|\/.*)?|api-docs(\/.*)?|v3\/api-docs.*)$/;

function liberada(api, metodo, caminho) {
  if (caminho.split('/').some((s) => s === '.' || s === '..')) return false; // sem "subir pasta"
  if (DOCUMENTACAO && metodo === 'GET' && DOCS.test(caminho)) return true;
  const m = metodo === 'HEAD' ? 'GET' : metodo;
  return ROTAS_LIBERADAS[api].some(([mm, re]) => mm === m && re.test(caminho));
}

async function classicoRG(req, res, alvo, caminho) {
  let bruto;
  try { bruto = await lerCorpo(req); } catch {
    return json(res, 413, { title: ERROS_GW['GW-006'].titulo, status: 413, code: 'GW-006', detail: ERROS_GW['GW-006'].descricao });
  }
  let op; try { op = JSON.parse(bruto.toString('utf8')); } catch { return repassar(req, res, alvo, caminho, bruto); }
  if (op && Array.isArray(op.itens) && op.itens.length > LIMITE_ITENS) return itensDemais(res, op.itens.length);
  const problemas = op && Array.isArray(op.itens) ? validarItens(op.itens) : {};
  const erros = Object.values(problemas).flat();
  if (erros.length) {
    return json(res, 422, { type: 'about:blank', title: 'Entrada rejeitada pela validação do gateway', status: 422, detail: `A operação contém ${erros.length} erro(s) de item.`, errors: erros });
  }
  return repassar(req, res, alvo, caminho, bruto);
}

const servidor = http.createServer(async (req, res) => {
  const m = /^\/(rg|sn)(\/.*)?$/.exec(req.url.split('?')[0]);
  if (req.url === '/saude') return json(res, 200, { status: 'ok' });
  if (!m) return json(res, 404, { title: 'Rota inexistente', status: 404 });
  const alvo = DESTINOS[m[1]];
  const resto = req.url.slice(m[1].length + 1) || '/';
  const caminho = `/api${resto}`;
  const semQuery = caminho.split('?')[0];
  if (!liberada(m[1], req.method, semQuery)) return json(res, 404, { title: 'Rota inexistente', status: 404 });
  try {
    if (req.method === 'GET' && ROTA_ERROS.test(semQuery)) {
      const codigo = new URL(caminho, 'http://x').searchParams.get('codigo') || '';
      if (ERROS_GW[codigo]) return json(res, 200, { codigo, titulo: ERROS_GW[codigo].titulo, descricao: ERROS_GW[codigo].descricao });
    }
    if (req.method === 'POST' && ROTAS_OBS[m[1]].test(semQuery)) return await observabilidade(req, res, alvo, caminho);
    if (req.method === 'POST' && m[1] === 'rg' && ROTA_CLASSICA_RG.test(semQuery)) return await classicoRG(req, res, alvo, caminho);
    return repassar(req, res, alvo, caminho);
  } catch (e) {
    console.error(JSON.stringify({ evento: 'erro_gateway', mensagem: e.message }));
    if (!res.headersSent) json(res, 500, { title: 'Erro no gateway', status: 500 });
  }
});

if (process.env.NODE_ENV !== 'test') servidor.listen(PORTA, () => console.log(JSON.stringify({ evento: 'gateway_pronto', porta: PORTA })));
export { servidor };
