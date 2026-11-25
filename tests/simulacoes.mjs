// Bateria de simulações contra o back end (nginx + APIs oficiais), tentando forçar bugs.
// Uso:  node tests/simulacoes.mjs [baseUrl]   (padrão http://localhost:8000)
//
// Cada caso compara a resposta com um "oráculo" independente em aritmética decimal exata
// (BigInt), que segue as regras do ADR003 das calculadoras:
//   - HALF_EVEN; base arredondada a 2 casas; alíquota efetiva publicada com 4 casas;
//   - valor = arred2(vBC × alíquota publicada ÷ 100); vIBS = vIBSUF + vIBSMun; totais = soma dos itens.
// Também passa pelos montadores de payload da interface (web/assets/js/mapeamento.js).

import { payloadRG, payloadSN, interpretar } from '../web/assets/js/mapeamento.js';

const BASE = process.argv[2] || 'http://localhost:8000';
const URL_RG = `${BASE}/rg/calculadora/observabilidade/regime-geral`;
const URL_RG_CLASSICO = `${BASE}/rg/calculadora/regime-geral`;
const URL_SN = `${BASE}/sn/calculadora/observabilidade/simples-nacional`;

// ------------------------------------------------------------------ decimal exato
class Dec {
  constructor(n, s) { this.n = n; this.s = s; } // valor = n / 10^s
  static of(v) {
    const t = String(v).trim();
    if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error(`decimal inválido: ${v}`);
    const neg = t.startsWith('-');
    const [i, f = ''] = t.replace('-', '').split('.');
    const n = BigInt(i + f) * (neg ? -1n : 1n);
    return new Dec(n, f.length);
  }
  static al(a, b) { const s = Math.max(a.s, b.s); return [a.n * 10n ** BigInt(s - a.s), b.n * 10n ** BigInt(s - b.s), s]; }
  add(o) { const [x, y, s] = Dec.al(this, o); return new Dec(x + y, s); }
  sub(o) { const [x, y, s] = Dec.al(this, o); return new Dec(x - y, s); }
  mul(o) { return new Dec(this.n * o.n, this.s + o.s); }
  pct() { return new Dec(this.n, this.s + 2); } // ÷ 100
  round(k) { // HALF_EVEN
    if (this.s <= k) return new Dec(this.n * 10n ** BigInt(k - this.s), k);
    const f = 10n ** BigInt(this.s - k);
    const neg = this.n < 0n; const a = neg ? -this.n : this.n;
    let q = a / f; const r = a % f; const dobro = r * 2n;
    if (dobro > f || (dobro === f && q % 2n === 1n)) q += 1n;
    return new Dec(neg ? -q : q, k);
  }
  eq(o) { const [x, y] = Dec.al(this, o); return x === y; }
  toString() {
    const neg = this.n < 0n; let d = (neg ? -this.n : this.n).toString().padStart(this.s + 1, '0');
    if (this.s) d = `${d.slice(0, -this.s)}.${d.slice(-this.s)}`;
    return (neg ? '-' : '') + d;
  }
}
const D = (v) => Dec.of(v);
const igual = (api, esperado) => api !== undefined && api !== null && D(api).eq(esperado);

// ------------------------------------------------------------------ infra de teste
const resultados = [];
function registrar(grupo, nome, ok, detalhe = '') { resultados.push({ grupo, nome, ok, detalhe }); }

async function post(url, corpo, headers = {}) {
  const t0 = Date.now();
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...headers },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  const txt = await r.text();
  let json = null; try { json = JSON.parse(txt); } catch { /* não-JSON */ }
  return { status: r.status, json, txt, ms: Date.now() - t0, headers: r.headers };
}

// gerador pseudoaleatório reprodutível
let semente = Number(process.env.SEMENTE || 20261125);
const rnd = () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente / 2147483648; };
const inteiro = (a, b) => Math.floor(a + rnd() * (b - a + 1));
const centavos = (max) => { const c = BigInt(inteiro(0, max)); return new Dec(c, 2).toString(); };
const aliquota = () => new Dec(BigInt(inteiro(0, 300000)), 4).toString(); // 0 .. 30.0000

// ------------------------------------------------------------------ regime regular: oráculo
const MODELOS_RG = [
  { cst: '000', cClassTrib: '000001', ncm: '84713012', red: '0' },
  { cst: '200', cClassTrib: '200014', ncm: '07020000', red: '100' },
  { cst: '200', cClassTrib: '200003', ncm: '10063021', red: '100' },
  { cst: '200', cClassTrib: '200029', nbs: '123012100', red: '60' },
  { cst: '200', cClassTrib: '200028', nbs: '122011200', red: '60' },
];

function esperadoRG(itens) {
  const tot = { vBC: D('0'), vCBS: D('0'), vIBSUF: D('0'), vIBSMun: D('0'), vIBS: D('0') };
  const porItem = itens.map((it) => {
    const vBC = D(it.baseCalculo).round(2);
    const fator = D('100').sub(D(it.red)).pct();
    const pub = (a) => (it.red === '0' ? D(a).round(4) : D(a).mul(fator).round(4));
    const v = (a) => vBC.mul(pub(a)).pct().round(2);
    const r = { vBC, vCBS: v(it.aliqCbs), vIBSUF: v(it.aliqIbsUf), vIBSMun: v(it.aliqIbsMun) };
    r.vIBS = r.vIBSUF.add(r.vIBSMun);
    for (const k of Object.keys(tot)) tot[k] = tot[k].add(r[k]);
    return r;
  });
  return { porItem, tot };
}

function conferirRG(nome, itens, resp, grupo = 'RG cálculo') {
  if (resp.status !== 200 || !resp.json?.objetos) return registrar(grupo, nome, false, `HTTP ${resp.status} ${resp.txt.slice(0, 200)}`);
  const esp = esperadoRG(itens);
  const erros = [];
  resp.json.objetos.forEach((o, i) => {
    if (!['CALCULADO', 'CALCULO_SIMULADO'].includes(o.estadoItem)) { erros.push(`item ${i + 1}: ${o.estadoItem} ${JSON.stringify(o.erros || '').slice(0, 150)}`); return; }
    const g = o.tribCalc.IBSCBS.gIBSCBS; const e = esp.porItem[i];
    const cmp = { vBC: g.vBC, vCBS: g.gCBS?.vCBS, vIBSUF: g.gIBSUF?.vIBSUF, vIBSMun: g.gIBSMun?.vIBSMun, vIBS: g.vIBS };
    for (const [k, api] of Object.entries(cmp)) if (!igual(api, e[k])) erros.push(`item ${i + 1} ${k}: api=${api} esperado=${e[k]} (base ${itens[i].baseCalculo}, red ${itens[i].red}%, aliq cbs ${itens[i].aliqCbs} uf ${itens[i].aliqIbsUf} mun ${itens[i].aliqIbsMun})`);
    if (!igual(g.vIBS, D(g.gIBSUF.vIBSUF).add(D(g.gIBSMun.vIBSMun)))) erros.push(`item ${i + 1}: vIBS ≠ vIBSUF + vIBSMun`);
  });
  const t = resp.json.total?.tribCalc?.IBSCBSTot;
  if (!t) erros.push('sem total');
  else {
    const somaItens = (f) => resp.json.objetos.reduce((s, o) => (o.tribCalc ? s.add(D(f(o.tribCalc.IBSCBS.gIBSCBS))) : s), D('0'));
    const checks = {
      vBCIBSCBS: [t.vBCIBSCBS, esp.tot.vBC], vCBS: [t.gCBS.vCBS, esp.tot.vCBS], vIBS: [t.gIBS.vIBS, esp.tot.vIBS],
      vIBSUF: [t.gIBS.gIBSUF?.vIBSUF, esp.tot.vIBSUF], vIBSMun: [t.gIBS.gIBSMun?.vIBSMun, esp.tot.vIBSMun],
    };
    for (const [k, [api, e]] of Object.entries(checks)) if (!igual(api, e)) erros.push(`total ${k}: api=${api} esperado=${e}`);
    if (!igual(t.gCBS.vCBS, somaItens((g) => g.gCBS.vCBS))) erros.push('total vCBS ≠ soma dos itens publicados');
    if (!igual(t.gIBS.vIBS, somaItens((g) => g.vIBS))) erros.push('total vIBS ≠ soma dos itens publicados');
  }
  registrar(grupo, nome, erros.length === 0, erros.slice(0, 5).join(' | '));
}

const CAB_RG = { data: '2027-03-10', hora: '10:00', uf: 'RN', municipio: '2402006', tpDoc: '', tpEnteGov: '' };
const itemRG = (m, base, cbs, uf, mun) => ({
  ...m, nbs: m.nbs || '', ncm: m.ncm || '', baseCalculo: base, quantidade: '', unidade: '',
  aliqCbs: cbs, aliqIbsUf: uf, aliqIbsMun: mun, usaIS: false,
});

// ------------------------------------------------------------------ Simples: oráculo
function esperadoSN(itens) {
  const tot = { vBC: D('0'), vCBS: D('0'), vIBS: D('0'), totalItem: D('0'), vRBSN: D('0') };
  const porItem = itens.map((it) => {
    const vRBSN = D(it.baseCalculo).round(2);
    const vBC = vRBSN; // tpRBSN 1 (000001) => fator 1,0
    const vCBS = vBC.mul(D(it.pCBSSN)).pct().round(2);
    const vIBS = vBC.mul(D(it.pIBSSN)).pct().round(2);
    const totalItem = vCBS.add(vIBS).add(D(it.valorImpostoSeletivo || '0'));
    const r = { vRBSN, vBC, vCBS, vIBS, totalItem };
    for (const k of Object.keys(tot)) tot[k] = tot[k].add(r[k]);
    return r;
  });
  return { porItem, tot };
}

function conferirSN(nome, itens, resp, grupo = 'SN cálculo') {
  if (resp.status !== 200 || !resp.json?.objetos) return registrar(grupo, nome, false, `HTTP ${resp.status} ${resp.txt.slice(0, 200)}`);
  const esp = esperadoSN(itens);
  const erros = [];
  resp.json.objetos.forEach((o, i) => {
    if (o.estadoItem !== 'CALCULADO') { erros.push(`item ${i + 1}: ${o.estadoItem} ${JSON.stringify(o.erros || o.motivoEstado || '').slice(0, 150)}`); return; }
    const t = o.tribCalc; const e = esp.porItem[i];
    const cmp = { vRBSN: t.vRBSNitem, vBC: t.vBC, vCBS: t.vCBSSN, vIBS: t.vIBSSN, totalItem: t.totalItem };
    for (const [k, api] of Object.entries(cmp)) if (!igual(api, e[k])) erros.push(`item ${i + 1} ${k}: api=${api} esperado=${e[k]} (base ${itens[i].baseCalculo}, pCBS ${itens[i].pCBSSN}, pIBS ${itens[i].pIBSSN})`);
  });
  const t = resp.json.total;
  if (!t) erros.push('sem total');
  else {
    const checks = { vRBSNtot: [t.vRBSNtot, esp.tot.vRBSN], vBC: [t.vBC, esp.tot.vBC], vCBSSNtot: [t.vCBSSNtot, esp.tot.vCBS], vIBSSNtot: [t.vIBSSNtot, esp.tot.vIBS], totalTributos: [t.totalTributos, esp.tot.totalItem] };
    for (const [k, [api, e]] of Object.entries(checks)) if (!igual(api, e)) erros.push(`total ${k}: api=${api} esperado=${e}`);
  }
  registrar(grupo, nome, erros.length === 0, erros.slice(0, 5).join(' | '));
}

const CAB_SN = { data: '2027-03-15', tpDoc: '55', CRT: '1', tpRegimeIBSCBS: '', tpEnteGov: '' };
const itemSN = (base, pCBS, pIBS, vIS = '0.00') => ({ cAtivSN: '01', cClassTrib: '000001', ncm: '84713012', nbs: '', baseCalculo: base, valorImpostoSeletivo: vIS, pIBSSN: pIBS, pCBSSN: pCBS });

// ------------------------------------------------------------------ robustez: nunca 5xx nem FALHA_TECNICA
function conferirRejeicao(grupo, nome, resp, { esperaErroItem = true } = {}) {
  const objs = resp.json?.objetos || [];
  const falhaTec = objs.some((o) => o.estadoItem === 'FALHA_TECNICA');
  const calculouLixo = esperaErroItem && objs.length > 0 && objs.every((o) => ['CALCULADO', 'CALCULO_SIMULADO'].includes(o.estadoItem));
  const ok = resp.status < 500 && !falhaTec && !calculouLixo && resp.json !== null;
  const resumo = objs.length ? objs.map((o) => `${o.estadoItem}${o.erros ? `(${o.erros.map((e) => e.code).join(',')})` : ''}`).join(' ') : `${resp.json?.title || resp.json?.code || ''} ${resp.json?.detail || resp.txt.slice(0, 120)}`;
  registrar(grupo, nome, ok, `HTTP ${resp.status} ${resumo.slice(0, 220)}`);
}

// ================================================================== CASOS
async function casosRG() {
  // 1) exemplo oficial (via montador de payload da interface)
  {
    const itens = [
      itemRG(MODELOS_RG[2], '100.00', '8.8', '0.05', '0.05'),
      itemRG(MODELOS_RG[4], '1200.00', '8.8', '0.05', '0.05'),
    ];
    const r = await post(URL_RG, payloadRG(CAB_RG, itens));
    conferirRG('exemplo oficial (itens válidos)', itens, r);
  }
  // 2) aleatórios: 300 operações de 1 a 8 itens
  for (let k = 0; k < 300; k++) {
    const n = inteiro(1, 8);
    const itens = Array.from({ length: n }, () => itemRG(MODELOS_RG[inteiro(0, MODELOS_RG.length - 1)], centavos(inteiro(0, 1) ? 100000 : 99999999999), aliquota(), aliquota(), aliquota()));
    const r = await post(URL_RG, payloadRG(CAB_RG, itens));
    conferirRG(`aleatório #${k + 1} (${n} itens)`, itens, r, 'RG aleatório');
  }
  // 3) empates de arredondamento (HALF_EVEN)
  const empates = [['950.00', '2.75'], ['0.50', '1.0'], ['1.50', '1.0'], ['0.25', '10.0'], ['0.35', '10.0'], ['12.50', '0.1'], ['2.10', '0.5'], ['1.10', '0.5']];
  for (const [b, a] of empates) {
    const itens = [itemRG(MODELOS_RG[0], b, a, a, a)];
    conferirRG(`empate base ${b} × ${a}%`, itens, await post(URL_RG, payloadRG(CAB_RG, itens)), 'RG arredondamento');
  }
  // 4) limites numéricos
  const limites = [
    ['base zero', '0.00', '8.8'], ['base 1 centavo', '0.01', '8.8'], ['base máxima 13v2', '9999999999999.99', '28.0'],
    ['alíquota 100%', '1234.56', '100'], ['alíquota mínima 0.0001', '1000000.00', '0.0001'], ['alíquota 4 casas', '777.77', '12.3456'],
    ['base máxima × alíq 4 casas', '9999999999999.99', '99.9999'],
  ];
  for (const [nome, b, a] of limites) {
    const itens = [itemRG(MODELOS_RG[0], b, a, a, a)];
    conferirRG(nome, itens, await post(URL_RG, payloadRG(CAB_RG, itens)), 'RG limites');
  }
  // 4b) redução 60% com alíquotas cujo efeito cai na 5ª casa
  for (const a of ['8.8888', '0.0003', '17.77775', '33.3333']) {
    const itens = [itemRG(MODELOS_RG[3], '1000.00', a, a, a)];
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(a)) continue; // 5 casas é inválido por contrato
    conferirRG(`redução 60% alíq ${a}`, itens, await post(URL_RG, payloadRG(CAB_RG, itens)), 'RG limites');
  }

  // 5) entradas inválidas/maliciosas (payload cru) — nunca 5xx/FALHA_TECNICA, nunca calcular lixo
  const op = (itens, extra = {}) => ({ id: 'bug', versao: '1.0.0', dhFatoGerador: '2027-03-10T10:00:00-03:00', municipio: 2402006, uf: 'RN', itens, ...extra });
  const al = { cbs: 8.8, ibsEstadual: 0.1, ibsMunicipal: 0.05 };
  const it = (x = {}) => ({ numero: 1, ncm: '84713012', cst: '000', cClassTrib: '000001', baseCalculo: 100, aliquotasNominais: al, ...x });
  const G = 'RG entradas inválidas';
  const casos = [
    ['base negativa', op([it({ baseCalculo: -100 })])],
    ['base com 3 casas', op([it({ baseCalculo: 100.005 })])],
    ['base acima de 13 inteiros', op([it({ baseCalculo: 99999999999999.99 })])],
    ['base como texto "100,00"', op([it({ baseCalculo: '100,00' })])],
    ['base como texto "abc"', op([it({ baseCalculo: 'abc' })])],
    ['base em notação científica', '{"id":"b","versao":"1","dhFatoGerador":"2027-03-10T10:00:00-03:00","municipio":2402006,"uf":"RN","itens":[{"numero":1,"ncm":"84713012","cst":"000","cClassTrib":"000001","baseCalculo":1e2,"aliquotasNominais":{"cbs":8.8,"ibsEstadual":0.1,"ibsMunicipal":0.05}}]}', false],
    ['base null', op([it({ baseCalculo: null })])],
    ['alíquota negativa', op([it({ aliquotasNominais: { ...al, cbs: -1 } })])],
    ['alíquota > 100', op([it({ aliquotasNominais: { ...al, cbs: 150 } })])],
    ['alíquota com 5 casas', op([it({ aliquotasNominais: { ...al, cbs: 8.12345 } })])],
    ['sem alíquotas em 2027', op([it({ aliquotasNominais: undefined })])],
    ['alíquotas em 2026 (proibidas)', op([it()], { dhFatoGerador: '2026-06-10T10:00:00-03:00' })],
    ['NCM e NBS juntos', op([it({ nbs: '123012100' })])],
    ['sem NCM nem NBS', op([it({ ncm: undefined })])],
    ['NCM com letras', op([it({ ncm: '8471AB12' })])],
    ['NCM com 7 dígitos', op([it({ ncm: '8471301' })])],
    ['CST inexistente', op([it({ cst: '999' })])],
    ['CST incompatível com cClassTrib', op([it({ cst: '200' })])],
    ['cClassTrib inexistente', op([it({ cClassTrib: '999999' })])],
    ['cClassTrib com 5 dígitos', op([it({ cClassTrib: '00001' })])],
    ['numero 0', op([it({ numero: 0 })])],
    ['numero duplicado', op([it(), it()])],
    ['itens vazio', op([])],
    ['itens null', op(null)],
    ['município inexistente', op([it()], { municipio: 9999999 })],
    ['município de outra UF', op([it()], { municipio: 4314902, uf: 'RN' })],
    ['UF inválida', op([it()], { uf: 'XX' })],
    ['sem data do fato gerador', op([it()], { dhFatoGerador: undefined })],
    ['data inválida', op([it()], { dhFatoGerador: '2027-02-30T10:00:00-03:00' })],
    ['data 1999', op([it({ aliquotasNominais: undefined })], { dhFatoGerador: '1999-01-01T10:00:00-03:00' })],
    ['data 2099 (aceita: alíquotas informadas)', op([it()], { dhFatoGerador: '2099-01-01T10:00:00-03:00' }), false],
    ['tpDoc inexistente', op([it()], { tpDoc: 999 })],
    ['compra gov ente inválido', op([it()], { gCompraGov: { tpEnteGov: '9' } })],
    ['campos extras desconhecidos (ignorados)', op([it({ hack: '<script>' })], { __proto__x: 1 }), false],
    ['unicode/injeção em texto livre (inofensivo)', op([it({ unidade: "KG'; DROP TABLE x;--😀" })]), false],
  ];
  for (const [nome, corpo, esperaErro = true] of casos) {
    const r = await post(URL_RG, corpo);
    conferirRejeicao(G, nome, r, { esperaErroItem: esperaErro });
  }
  // 6) JSON malformado / corpo vazio / content-type errado
  conferirRejeicao(G, 'JSON malformado', await post(URL_RG, '{"itens":[{'), { esperaErroItem: false });
  conferirRejeicao(G, 'corpo vazio', await post(URL_RG, ''), { esperaErroItem: false });
  {
    const r = await fetch(URL_RG, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
    const txt = await r.text();
    registrar(G, 'content-type text/plain', r.status < 500, `HTTP ${r.status} ${txt.slice(0, 100)}`);
  }
  // 7) mistura válido + inválido: os válidos continuam certos e o total exclui o inválido
  {
    const validos = [itemRG(MODELOS_RG[0], '333.33', '8.8', '0.1', '0.05'), itemRG(MODELOS_RG[3], '1000.00', '8.8', '0.1', '0.05')];
    const p = payloadRG(CAB_RG, [...validos, itemRG({ cst: '000', cClassTrib: '999999', ncm: '84713012', red: '0' }, '50.00', '8.8', '0.1', '0.05')]);
    const r = await post(URL_RG, p);
    const ultimo = r.json?.objetos?.[2];
    const okErro = ultimo?.estadoItem === 'INCONSISTENCIA_ENTRADA' && ultimo.erros?.[0]?.pointer === '#/itens/2/cClassTrib';
    registrar('RG observabilidade', 'item inválido marcado com ponteiro correto', okErro, JSON.stringify(ultimo?.erros || ultimo).slice(0, 200));
    if (r.json) r.json.objetos = r.json.objetos.slice(0, 2);
    conferirRG('válidos corretos e total sem o item inválido', validos, r, 'RG observabilidade');
    const interp = interpretar(await (await fetch(URL_RG, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) })).json(), 3);
    registrar('RG observabilidade', 'interface interpreta 2 de 3 válidos', interp.validos === 2 && interp.parcial && interp.itens[2].erros[0].alvo.indice === 2, `validos=${interp.validos}`);
  }
  // 8) clássico + XML coerentes com a observabilidade
  {
    const itens = [itemRG(MODELOS_RG[0], '950.00', '2.75', '0.1', '0.05')];
    const p = payloadRG(CAB_RG, itens);
    const c = await post(URL_RG_CLASSICO, p);
    const x = c.status === 200 ? await fetch(`${BASE}/rg/calculadora/xml/generate?tipo=nfe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: c.txt }) : null;
    const xml = x ? await x.text() : '';
    const v = xml ? await fetch(`${BASE}/rg/calculadora/xml/validate?tipo=nfe&subtipo=grupo`, { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: xml }) : null;
    const vtxt = v ? await v.text() : '';
    registrar('RG XML', 'clássico → XML → validação XSD', c.status === 200 && x?.status === 200 && v?.status === 200 && vtxt.trim() === 'true' && xml.includes('<vCBS>26.12</vCBS>'), `classico=${c.status} xml=${x?.status} valid=${v?.status} ${vtxt.slice(0, 80)} vCBS26.12=${xml.includes('<vCBS>26.12</vCBS>')}`);
  }
}

async function casosSN() {
  // 1) aleatórios
  for (let k = 0; k < 300; k++) {
    const n = inteiro(1, 8);
    const itens = Array.from({ length: n }, () => {
      const casas = inteiro(0, 12);
      const p = () => { const v = (rnd() * 20).toFixed(casas); return v; };
      return itemSN(centavos(inteiro(0, 1) ? 100000 : 99999999999), p(), p(), inteiro(0, 3) ? '0.00' : centavos(100000));
    });
    const r = await post(URL_SN, payloadSN(CAB_SN, itens));
    conferirSN(`aleatório #${k + 1} (${n} itens)`, itens, r, 'SN aleatório');
  }
  // 2) empates e precisão de alíquota
  const precisos = [
    ['950.00', '2.75', '1.25'], ['0.50', '1', '1'], ['1.50', '1', '3'], ['100.00', '0.005', '0.015'],
    ['1000.00', '1.2345678901234567890123456789012345', '0.0000000000000000000000000000000001'],
    ['9999999999999.99', '99.9999', '0.0001'], ['0.00', '5', '5'], ['0.01', '50', '49.99'],
  ];
  for (const [b, c, i] of precisos) {
    const itens = [itemSN(b, c, i)];
    conferirSN(`base ${b} pCBS ${c} pIBS ${i}`, itens, await post(URL_SN, payloadSN(CAB_SN, itens)), 'SN limites');
  }
  // 3) entradas inválidas
  const G = 'SN entradas inválidas';
  const op = (itens, extra = {}) => ({ id: 'bug', versao: '2.0.0', data: '2027-03-15', tpDoc: '55', CRT: '1', itens, ...extra });
  const it = (x = {}) => ({ numero: 1, cAtivSN: '01', cClassTrib: '000001', ncm: '84713012', baseCalculo: '100.00', valorImpostoSeletivo: '0.00', pIBSSN: '1', pCBSSN: '2', ...x });
  const casos = [
    ['base negativa', op([it({ baseCalculo: '-100.00' })])],
    ['base 3 casas', op([it({ baseCalculo: '100.005' })])],
    ['base vírgula', op([it({ baseCalculo: '100,00' })])],
    ['base notação científica', op([it({ baseCalculo: '1E2' })])],
    ['base com espaços (aparada pela API)', op([it({ baseCalculo: ' 100.00 ' })]), false],
    ['base 14 inteiros', op([it({ baseCalculo: '99999999999999.00' })])],
    ['base vazia', op([it({ baseCalculo: '' })])],
    ['base número JSON (não texto)', op([it({ baseCalculo: 100.5 })]), false],
    ['alíquota 35 casas', op([it({ pCBSSN: '1.12345678901234567890123456789012345' })])],
    ['alíquota 4 inteiros', op([it({ pCBSSN: '1000' })])],
    ['alíquota negativa', op([it({ pIBSSN: '-1' })])],
    ['alíquota "abc"', op([it({ pIBSSN: 'abc' })])],
    ['alíquota ausente com atividade válida', op([it({ pIBSSN: undefined, pCBSSN: undefined })])],
    ['IS negativo', op([it({ valorImpostoSeletivo: '-5.00' })])],
    ['IS ausente', op([it({ valorImpostoSeletivo: undefined })])],
    ['cAtivSN "1" (sem zero)', op([it({ cAtivSN: '1' })]), false],
    ['cAtivSN inexistente', op([it({ cAtivSN: '77' })]), true],
    ['cClassTrib inexistente', op([it({ cClassTrib: '999999' })])],
    ['NCM e NBS juntos', op([it({ nbs: '123012100' })])],
    ['CRT 4 (MEI)', op([it()], { CRT: '4' })],
    ['CRT 9', op([it()], { CRT: '9' })],
    ['CRT 3 sem tpRegime', op([it()], { CRT: '3' })],
    ['tpDoc 57 (não suportado)', op([it()], { tpDoc: '57' })],
    ['data inválida', op([it()], { data: '2027-13-40' })],
    ['data em outro formato', op([it()], { data: '15/03/2027' })],
    ['sem data', op([it()], { data: undefined })],
    ['itens vazio', op([])],
    ['itens null', op(null)],
    ['numero duplicado', op([it(), it()])],
    ['tpEnteGov inválido', op([it()], { tpEnteGov: '7' })],
  ];
  for (const [nome, corpo, esperaErro = true] of casos) conferirRejeicao(G, nome, await post(URL_SN, corpo), { esperaErroItem: esperaErro });
  conferirRejeicao(G, 'JSON malformado', await post(URL_SN, '{"itens":['), { esperaErroItem: false });

  // 4) regimes especiais: resultados coerentes
  {
    const r = await post(URL_SN, op([it()], { CRT: '1', tpRegimeIBSCBS: '1' }));
    // No endpoint principal, optante pelo regime regular (tpRegimeIBSCBS=1) está fora do escopo: 422 VSN-019
    registrar('SN regimes', 'CRT 1 + tpRegime 1 → 422 VSN-019 (fora do escopo)', r.status === 422 && r.json?.errors?.[0]?.code === 'VSN-019' && r.json.errors[0].pointer === '#/tpRegimeIBSCBS', `HTTP ${r.status} ${String(JSON.stringify(r.json?.errors || r.json)).slice(0, 200)}`);
    const r2 = await post(URL_SN, op([it()], { CRT: '2' }));
    const o2 = r2.json?.objetos?.[0];
    registrar('SN regimes', 'CRT 2 → sem IBS na saída, CBS calculada', o2?.estadoItem === 'CALCULADO' && o2.tribCalc.vIBSSN === undefined && igual(o2.tribCalc.vCBSSN, D('2.00')), String(JSON.stringify(o2?.tribCalc || o2)).slice(0, 200));
    const r3 = await post(URL_SN, op([it({ cAtivSN: undefined })]));
    const o3 = r3.json?.objetos?.[0];
    registrar('SN regimes', 'sem cAtivSN → NAO_CALCULADO sem vBC e fora do total vBC', o3?.estadoItem === 'NAO_CALCULADO' && o3.tribCalc?.vBC === undefined && igual(r3.json.total?.vRBSNtot, D('100.00')), String(JSON.stringify(r3.json)).slice(0, 220));
  }
}

// ------------------------------------------------------------------ gateway: bugs corrigidos
function codigosItem(o) { return (o?.erros || []).map((e) => e.code).join(','); }
async function casosGateway() {
  const G = 'Gateway (correções)';
  const al = { cbs: 8.8, ibsEstadual: 0.1, ibsMunicipal: 0.05 };
  const op = (itens, extra = {}) => ({ id: 'gw', versao: '1.0.0', dhFatoGerador: '2027-03-10T10:00:00-03:00', municipio: 2402006, uf: 'RN', itens, ...extra });
  const it = (x = {}) => ({ numero: 1, ncm: '84713012', cst: '000', cClassTrib: '000001', baseCalculo: 100, aliquotasNominais: al, ...x });
  const itSN = (x = {}) => ({ numero: 1, cAtivSN: '01', cClassTrib: '000001', ncm: '84713012', baseCalculo: '950.00', valorImpostoSeletivo: '0.00', pIBSSN: '1.25', pCBSSN: '2.75', ...x });
  const opSN = (itens) => ({ id: 'gw', versao: '2', data: '2027-03-15', tpDoc: '55', CRT: '1', itens });

  // BUG 1: numero duplicado
  {
    const r = await post(URL_RG, op([it({ numero: 1, baseCalculo: 100 }), it({ numero: 1, baseCalculo: 50 })]));
    const [a, b] = r.json?.objetos || [];
    const t = r.json?.total?.tribCalc?.IBSCBSTot;
    registrar(G, 'RG duplicado: 2º item GW-001, 1º calculado, total só do 1º',
      r.status === 200 && a?.estadoItem === 'CALCULO_SIMULADO' && codigosItem(b) === 'GW-001' && b.erros[0].pointer === '#/itens/1/numero' && igual(t?.gCBS?.vCBS, D('8.80')),
      `HTTP ${r.status} ${a?.estadoItem} / ${b?.estadoItem}(${codigosItem(b)}) total vCBS=${t?.gCBS?.vCBS}`);
    const c = await post(URL_RG_CLASSICO, op([it({ numero: 1 }), it({ numero: 1 })]));
    registrar(G, 'RG clássico duplicado → 422 (não gera XML inválido)', c.status === 422 && c.json?.errors?.[0]?.code === 'GW-001', `HTTP ${c.status} ${c.txt.slice(0, 120)}`);
    const s = await post(URL_SN, opSN([itSN({ numero: 7 }), itSN({ numero: 7, baseCalculo: '10.00' })]));
    const [x, y] = s.json?.objetos || [];
    registrar(G, 'SN duplicado: 2º item GW-001, total só do 1º',
      s.status === 200 && x?.estadoItem === 'CALCULADO' && codigosItem(y) === 'GW-001' && igual(s.json?.total?.vCBSSNtot, D('26.12')) && igual(s.json?.total?.vRBSNtot, D('950.00')),
      `HTTP ${s.status} ${x?.estadoItem}/${y?.estadoItem}(${codigosItem(y)}) vCBS=${s.json?.total?.vCBSSNtot} vRBSN=${s.json?.total?.vRBSNtot}`);
  }
  // BUG 2: NCM fora de 8 dígitos / NBS fora de 9
  const formatos = [['NCM 7 dígitos', { ncm: '8471301' }, 'GW-002'], ['NCM 9 dígitos', { ncm: '847130120' }, 'GW-002'], ['NCM com pontos', { ncm: '8471.30.12' }, 'GW-002'], ['NBS 8 dígitos', { ncm: undefined, nbs: '12301210' }, 'GW-003']];
  for (const [nome, x, cod] of formatos) {
    const r = await post(URL_RG, op([it(x)]));
    registrar(G, `RG ${nome} → ${cod}`, r.status === 200 && codigosItem(r.json?.objetos?.[0]) === cod, `HTTP ${r.status} ${codigosItem(r.json?.objetos?.[0]) || r.txt.slice(0, 100)}`);
  }
  {
    const s = await post(URL_SN, opSN([itSN({ ncm: '8471301' })]));
    registrar(G, 'SN NCM 7 dígitos → GW-002', codigosItem(s.json?.objetos?.[0]) === 'GW-002', `HTTP ${s.status} ${s.txt.slice(0, 120)}`);
  }
  // BUG 3: sem NCM nem NBS
  {
    const r = await post(URL_RG, op([it({ ncm: undefined })], { tpDoc: 55 }));
    registrar(G, 'RG sem NCM/NBS → GW-004', codigosItem(r.json?.objetos?.[0]) === 'GW-004', `HTTP ${r.status} ${codigosItem(r.json?.objetos?.[0])}`);
    const s = await post(URL_SN, opSN([itSN({ ncm: undefined })]));
    registrar(G, 'SN sem NCM/NBS → GW-004', codigosItem(s.json?.objetos?.[0]) === 'GW-004', `HTTP ${s.status} ${codigosItem(s.json?.objetos?.[0])}`);
  }
  // remapeamento de ponteiro: item barrado pelo gateway ANTES de um item com erro oficial
  {
    const r = await post(URL_RG, op([it({ numero: 1, ncm: '123' }), it({ numero: 2 }), it({ numero: 3, cClassTrib: '999999' })]));
    const o = r.json?.objetos || [];
    registrar(G, 'erro oficial mantém o índice original após filtro do gateway',
      o.length === 3 && codigosItem(o[0]) === 'GW-002' && o[1].estadoItem === 'CALCULO_SIMULADO' && o[2].estadoItem === 'INCONSISTENCIA_ENTRADA' && o[2].erros[0].pointer.startsWith('#/itens/2/') && o.map((x) => x.nObj).join() === '1,2,3',
      o.map((x) => `${x.nObj}:${x.estadoItem}:${(x.erros || []).map((e) => e.pointer).join()}`).join(' | '));
    const interp = interpretar(r.json, 3);
    registrar(G, 'interface lê a resposta mesclada (1 de 3, ponteiros certos)', interp.validos === 1 && interp.itens[0].erros[0].alvo.campo === 'ncm' && interp.itens[2].erros[0].alvo.indice === 2, `validos=${interp.validos}`);
  }
  // erro de operação oficial + item barrado: os dois aparecem
  {
    const r = await post(URL_RG, op([it({ ncm: '1' }), it({ numero: 2 })], { municipio: 9999999 }));
    const txt = JSON.stringify(r.json || r.txt);
    registrar(G, 'erro de operação oficial + erro de item do gateway juntos', r.status < 500 && txt.includes('GW-002'), `HTTP ${r.status} ${txt.slice(0, 200)}`);
  }
  // todos inválidos: devolve todos marcados, sem total
  {
    const r = await post(URL_RG, op([it({ ncm: '1' }), it({ numero: 1, ncm: '2' })]));
    const o = r.json?.objetos || [];
    registrar(G, 'todos os itens inválidos → todos marcados, sem total', r.status === 200 && o.length === 2 && o.every((x) => x.estadoItem === 'INCONSISTENCIA_ENTRADA') && !r.json.total, o.map(codigosItem).join(' | '));
  }
  // operação válida passa intacta (gateway transparente)
  {
    const p = op([it({ numero: 1 }), it({ numero: 2, baseCalculo: 33.33 })]);
    const r = await post(URL_RG, p);
    registrar(G, 'operação válida passa sem cabeçalho de validação', r.status === 200 && !r.headers.get('x-gateway-validacao') && r.headers.get('x-warning-dados-simulados') !== null, `HTTP ${r.status} gw=${r.headers.get('x-gateway-validacao')} aviso=${r.headers.get('x-warning-dados-simulados')}`);
  }
  // catálogo de erros GW
  for (const p of ['/rg/calculadora/observabilidade/erros?codigo=GW-001', '/sn/calculadora/observabilidade/simples-nacional/erros?codigo=GW-004']) {
    const r = await fetch(BASE + p); const j = await r.json().catch(() => null);
    registrar(G, `descrição do erro GW via ${p.slice(0, 3)}`, r.status === 200 && !!j?.titulo, `HTTP ${r.status} ${j?.titulo}`);
  }
  {
    const r = await fetch(BASE + '/rg/calculadora/observabilidade/erros?codigo=REG-011'); const j = await r.json().catch(() => null);
    registrar(G, 'códigos oficiais continuam vindo da API', j?.codigo === 'REG-011', String(JSON.stringify(j)).slice(0, 100));
  }
  // corpo grande demais → 413 em JSON
  {
    const enorme = op(Array.from({ length: 30000 }, (_, i) => it({ numero: i + 1, unidade: 'UNIDADE-COM-TEXTO-LONGO-PARA-ENCHER-O-CORPO' })));
    const tam = (JSON.stringify(enorme).length / 1048576).toFixed(1);
    const r = await post(URL_RG, enorme);
    registrar(G, `corpo de ${tam} MiB → 413 em JSON`, r.status === 413 && r.json?.code === 'GW-006', `HTTP ${r.status} ${r.txt.slice(0, 100)}`);
  }
}

async function casosInfra() {
  const G = 'Infra (nginx/proxy)';
  // concorrência: 60 requisições simultâneas idênticas => respostas idênticas
  const itens = [itemRG(MODELOS_RG[0], '12345.67', '8.8', '0.1', '0.05'), itemRG(MODELOS_RG[3], '999.99', '8.8', '0.1', '0.05')];
  const p = payloadRG(CAB_RG, itens); p.id = 'fixo';
  const rs = await Promise.all(Array.from({ length: 60 }, () => post(URL_RG, p)));
  const totais = new Set(rs.map((r) => JSON.stringify(r.json?.total)));
  registrar(G, '60 requisições RG simultâneas, mesmo resultado', rs.every((r) => r.status === 200) && totais.size === 1, `status=${[...new Set(rs.map((r) => r.status))]} variações=${totais.size} maxMs=${Math.max(...rs.map((r) => r.ms))}`);
  const ps = payloadSN(CAB_SN, [itemSN('950.00', '2.75', '1.25')]);
  const rs2 = await Promise.all(Array.from({ length: 60 }, () => post(URL_SN, ps)));
  registrar(G, '60 requisições SN simultâneas, mesmo resultado', rs2.every((r) => r.status === 200) && new Set(rs2.map((r) => JSON.stringify(r.json?.total))).size === 1, `status=${[...new Set(rs2.map((r) => r.status))]}`);

  // operação grande: 500 e 3000 itens (testa limite de corpo do nginx / Spring)
  for (const n of [500, 3000, 8000]) {
    const grandes = Array.from({ length: n }, (_, i) => itemRG(MODELOS_RG[i % 2 ? 0 : 3], centavos(10000000), '8.8', '0.1', '0.05'));
    const corpo = payloadRG(CAB_RG, grandes);
    const tam = JSON.stringify(corpo).length;
    const r = await post(URL_RG, corpo);
    if (r.status === 200) conferirRG(`operação com ${n} itens (${Math.round(tam / 1024)} KB, ${r.ms} ms)`, grandes, r, G);
    else registrar(G, `operação com ${n} itens (${Math.round(tam / 1024)} KB)`, false, `HTTP ${r.status} ${r.txt.slice(0, 160)}`);
  }
  const grandesSN = Array.from({ length: 3000 }, () => itemSN(centavos(10000000), '2.75', '1.25'));
  const rsn = await post(URL_SN, payloadSN(CAB_SN, grandesSN));
  if (rsn.status === 200) conferirSN(`SN com 3000 itens (${rsn.ms} ms)`, grandesSN, rsn, G);
  else registrar(G, 'SN com 3000 itens', false, `HTTP ${rsn.status} ${rsn.txt.slice(0, 160)}`);

  // origens: mesma origem ok; origem estranha não pode quebrar nada (403 é aceitável)
  const ro = await post(URL_SN, ps, { Origin: 'http://evil.example' });
  registrar(G, 'Origin de outro site é recusado (CORS)', ro.status === 403, `HTTP ${ro.status}`);
  const semOrigin = await fetch(URL_SN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ps) });
  registrar(G, 'sem Origin (curl/servidor) funciona', semOrigin.status === 200, `HTTP ${semOrigin.status}`);
  // rota inexistente e método errado
  const r404 = await fetch(`${BASE}/rg/nao-existe`);
  registrar(G, 'rota inexistente → 4xx', r404.status >= 400 && r404.status < 500, `HTTP ${r404.status}`);
  const rget = await fetch(URL_RG);
  registrar(G, 'GET no endpoint de cálculo → 4xx', rget.status >= 400 && rget.status < 500, `HTTP ${rget.status}`);
  // path traversal no proxy
  const rtrav = await fetch(`${BASE}/rg/../../etc/passwd`);
  const ttrav = await rtrav.text();
  registrar(G, 'path traversal não vaza arquivo', !ttrav.includes('root:'), `HTTP ${rtrav.status}`);
  const rtrav2 = await fetch(`${BASE}/rg/..%2f..%2factuator`);
  registrar(G, 'traversal codificado não expõe actuator', rtrav2.status !== 200 || !(await rtrav2.text()).includes('"_links"'), `HTTP ${rtrav2.status}`);
}

// ================================================================== execução
const grupos = (process.env.GRUPOS || 'rg,sn,gateway,infra').split(',');
const t0 = Date.now();
if (grupos.includes('rg')) await casosRG();
if (grupos.includes('sn')) await casosSN();
if (grupos.includes('gateway')) await casosGateway();
if (grupos.includes('infra')) await casosInfra();

const porGrupo = {};
for (const r of resultados) { porGrupo[r.grupo] ??= { ok: 0, falha: 0 }; porGrupo[r.grupo][r.ok ? 'ok' : 'falha']++; }
console.log('\n=== RESUMO ===');
for (const [g, c] of Object.entries(porGrupo)) console.log(`${c.falha ? '✗' : '✓'} ${g.padEnd(24)} ${c.ok} ok, ${c.falha} falha(s)`);
const falhas = resultados.filter((r) => !r.ok);
console.log(`\nTotal: ${resultados.length} casos, ${falhas.length} falha(s), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (falhas.length) { console.log('\n=== FALHAS ==='); for (const f of falhas) console.log(`[${f.grupo}] ${f.nome}\n    ${f.detalhe}`); }
if (process.env.VERBOSO) { console.log('\n=== TODOS ==='); for (const r of resultados) console.log(`${r.ok ? 'ok ' : 'XX '} [${r.grupo}] ${r.nome} :: ${r.detalhe}`); }
process.exitCode = falhas.length ? 1 : 0;
