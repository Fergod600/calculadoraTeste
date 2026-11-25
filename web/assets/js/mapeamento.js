// Monta os payloads das duas calculadoras da Receita e interpreta as respostas
// dos endpoints de observabilidade. Nenhum valor tributário é calculado aqui:
// tudo o que é exibido vem das APIs oficiais.

export const API = {
  rg: '/rg/calculadora',
  sn: '/sn/calculadora',
};

// ---------------------------------------------------------------- estados
export const ESTADOS = {
  CALCULADO:              { rotulo: 'Calculado',               cor: 'bg-emerald-100 text-emerald-800', valido: true },
  CALCULO_SIMULADO:       { rotulo: 'Calculado (simulado)',    cor: 'bg-sky-100 text-sky-800',         valido: true },
  NAO_CALCULADO:          { rotulo: 'Não calculado',           cor: 'bg-slate-200 text-slate-700',     valido: false },
  INCONSISTENCIA_ENTRADA: { rotulo: 'Erro nos dados',          cor: 'bg-red-100 text-red-800',         valido: false },
  NAO_IMPLEMENTADO:       { rotulo: 'Não implementado',        cor: 'bg-amber-100 text-amber-800',     valido: false },
  FALHA_TECNICA:          { rotulo: 'Falha técnica',           cor: 'bg-red-200 text-red-900',         valido: false },
};

export function infoEstado(estado) {
  return ESTADOS[estado] || { rotulo: estado || 'Desconhecido', cor: 'bg-slate-200 text-slate-700', valido: false };
}

// ---------------------------------------------------------------- utilidades
const vazio = (v) => v === undefined || v === null || String(v).trim() === '';
const txt = (v) => (vazio(v) ? undefined : String(v).trim());
const num = (v) => (vazio(v) ? undefined : Number(String(v).replace(',', '.')));
const dec = (v) => (vazio(v) ? undefined : String(v).trim().replace(',', '.'));

/** Remove chaves undefined (e objetos que ficaram vazios). */
function limpar(obj) {
  if (Array.isArray(obj)) return obj.map(limpar);
  if (obj && typeof obj === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(obj)) {
      const c = limpar(v);
      if (c === undefined) continue;
      if (c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length === 0) continue;
      r[k] = c;
    }
    return r;
  }
  return obj;
}

export function idOperacao() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** "#/itens/3/ncm" -> { indice: 3, campo: "ncm" }  (índice 0-based do array enviado) */
export function ponteiroParaCampo(pointer) {
  if (!pointer) return null;
  const m = /^#?\/itens\/(\d+)(?:\/(.+))?$/.exec(pointer);
  if (!m) return { indice: null, campo: pointer.replace(/^#?\//, '') };
  return { indice: Number(m[1]), campo: m[2] ? m[2].split('/').join('.') : null };
}

/** Busca, em profundidade, o primeiro valor da chave informada. */
export function acharChave(obj, chave) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, chave)) return obj[chave];
  for (const v of Object.values(obj)) {
    const r = acharChave(v, chave);
    if (r !== undefined) return r;
  }
  return undefined;
}

// ---------------------------------------------------------------- validação local de formato
// Só regras de formato do contrato. Regras de negócio ficam com a API.
const RE = {
  ncm: /^\d{8}$/,
  nbs: /^\d{9}$/,
  cst: /^\d{3}$/,
  cClassTrib: /^\d{6}$/,
  dec13v2: /^\d{1,13}([.,]\d{1,2})?$/,
  aliq: /^\d{1,3}([.,]\d{1,4})?$/,
  aliqSN: /^\d{1,3}([.,]\d{1,34})?$/,
};

export function validarItemRG(it, exigeAliquotas) {
  const e = {};
  if (vazio(it.ncm) && vazio(it.nbs) && !it.usaIS) e.ncm = 'Informe NCM ou NBS';
  if (!vazio(it.ncm) && !vazio(it.nbs)) e.nbs = 'Não informe NCM e NBS juntos';
  if (!vazio(it.ncm) && !RE.ncm.test(it.ncm)) e.ncm = 'NCM tem 8 dígitos';
  if (!vazio(it.nbs) && !RE.nbs.test(it.nbs)) e.nbs = 'NBS tem 9 dígitos';
  if (!RE.cst.test(it.cst || '')) e.cst = 'CST tem 3 dígitos';
  if (!RE.cClassTrib.test(it.cClassTrib || '')) e.cClassTrib = 'cClassTrib tem 6 dígitos';
  if (!it.usaIS && vazio(it.baseCalculo)) e.baseCalculo = 'Base obrigatória (sem Imposto Seletivo)';
  if (!vazio(it.baseCalculo) && !RE.dec13v2.test(it.baseCalculo)) e.baseCalculo = 'Até 13 inteiros e 2 decimais';
  if (exigeAliquotas) {
    for (const k of ['aliqCbs', 'aliqIbsUf', 'aliqIbsMun']) {
      if (vazio(it[k])) e[k] = 'Obrigatória a partir de 2027';
      else if (!RE.aliq.test(it[k])) e[k] = 'Até 3 inteiros e 4 decimais';
    }
  }
  if (it.usaIS) {
    if (!RE.cst.test(it.isCst || '')) e.isCst = 'CST do IS tem 3 dígitos';
    if (!RE.cClassTrib.test(it.isCClassTrib || '')) e.isCClassTrib = 'cClassTrib do IS tem 6 dígitos';
    if (vazio(it.isBase) || !RE.dec13v2.test(it.isBase)) e.isBase = 'Base do IS obrigatória (13v2)';
    if (!vazio(it.isImposto) && !RE.dec13v2.test(it.isImposto)) e.isImposto = 'Formato 13v2';
  }
  return e;
}

export function validarItemSN(it) {
  const e = {};
  if (!RE.cClassTrib.test(it.cClassTrib || '')) e.cClassTrib = 'cClassTrib tem 6 dígitos';
  if (!vazio(it.ncm) && !vazio(it.nbs)) e.nbs = 'Não informe NCM e NBS juntos';
  if (!vazio(it.ncm) && !RE.ncm.test(it.ncm)) e.ncm = 'NCM tem 8 dígitos';
  if (!vazio(it.nbs) && !RE.nbs.test(it.nbs)) e.nbs = 'NBS tem 9 dígitos';
  if (vazio(it.baseCalculo) || !RE.dec13v2.test(it.baseCalculo)) e.baseCalculo = 'Base obrigatória (13v2)';
  if (!vazio(it.valorImpostoSeletivo) && !RE.dec13v2.test(it.valorImpostoSeletivo)) e.valorImpostoSeletivo = 'Formato 13v2';
  if (!vazio(it.pIBSSN) && !RE.aliqSN.test(it.pIBSSN)) e.pIBSSN = 'Alíquota inválida';
  if (!vazio(it.pCBSSN) && !RE.aliqSN.test(it.pCBSSN)) e.pCBSSN = 'Alíquota inválida';
  return e;
}

// ---------------------------------------------------------------- payloads
/** cab: { data (YYYY-MM-DD), hora (HH:MM), uf, municipio, tpDoc, tpEnteGov } */
export function payloadRG(cab, itens) {
  const ano = Number(String(cab.data).slice(0, 4));
  const comAliquotas = ano >= 2027;
  return limpar({
    id: idOperacao(),
    versao: '1.0.0',
    dhFatoGerador: `${cab.data}T${cab.hora || '12:00'}:00-03:00`,
    municipio: num(cab.municipio),
    uf: txt(cab.uf),
    tpDoc: num(cab.tpDoc),
    gCompraGov: vazio(cab.tpEnteGov) ? undefined : { tpEnteGov: txt(cab.tpEnteGov) },
    itens: itens.map((it, i) => ({
      numero: i + 1,
      ncm: txt(it.ncm),
      nbs: txt(it.nbs),
      cst: txt(it.cst),
      cClassTrib: txt(it.cClassTrib),
      baseCalculo: num(it.baseCalculo),
      quantidade: num(it.quantidade),
      unidade: txt(it.unidade),
      impostoSeletivo: it.usaIS
        ? {
            cst: txt(it.isCst),
            cClassTrib: txt(it.isCClassTrib),
            baseCalculo: num(it.isBase),
            quantidade: num(it.quantidade),
            unidade: txt(it.unidade),
            impostoInformado: num(it.isImposto),
          }
        : undefined,
      aliquotasNominais: comAliquotas
        ? {
            cbs: num(it.aliqCbs),
            ibsEstadual: num(it.aliqIbsUf),
            ibsMunicipal: num(it.aliqIbsMun),
            impostoSeletivo: it.usaIS ? { adValorem: num(it.isAdValorem), adRem: num(it.isAdRem) } : undefined,
          }
        : undefined,
    })),
  });
}

/** cab: { data, tpDoc, CRT, tpRegimeIBSCBS, tpEnteGov }. Todos os campos vão como texto (contrato do Simples). */
export function payloadSN(cab, itens) {
  return limpar({
    id: idOperacao(),
    versao: '2.0.0',
    data: txt(cab.data),
    tpDoc: txt(cab.tpDoc),
    CRT: txt(cab.CRT),
    tpRegimeIBSCBS: txt(cab.tpRegimeIBSCBS),
    tpEnteGov: txt(cab.tpEnteGov),
    itens: itens.map((it, i) => ({
      numero: i + 1,
      cAtivSN: txt(it.cAtivSN),
      cClassTrib: txt(it.cClassTrib),
      ncm: txt(it.ncm),
      nbs: txt(it.nbs),
      baseCalculo: dec(it.baseCalculo),
      valorImpostoSeletivo: dec(it.valorImpostoSeletivo) ?? '0.00',
      pIBSSN: dec(it.pIBSSN),
      pCBSSN: dec(it.pCBSSN),
    })),
  });
}

// ---------------------------------------------------------------- interpretação
/**
 * Normaliza a resposta de observabilidade (as duas APIs) em uma lista por item,
 * na mesma ordem do array enviado.
 */
export function interpretar(resposta, qtdItens) {
  const objetos = resposta?.objetos || [];
  const itens = [];
  for (let i = 0; i < qtdItens; i++) {
    const o = objetos.find((x) => x.nObj === i + 1) || objetos[i];
    if (!o) {
      itens.push({ indice: i, estado: 'FALHA_TECNICA', erros: [{ title: 'Item ausente na resposta' }] });
      continue;
    }
    const erros = (o.erros || []).map((e) => ({ ...e, alvo: ponteiroParaCampo(e.pointer) }));
    itens.push({
      indice: i,
      estado: o.estadoItem,
      motivo: o.motivoEstado || null,
      tribCalc: o.tribCalc || null,
      erros,
    });
  }
  const validos = itens.filter((x) => infoEstado(x.estado).valido).length;
  return { itens, validos, total: qtdItens, parcial: validos < qtdItens, bruto: resposta };
}

/** Colunas-resumo por item (procura as chaves pelo nome, sem depender do aninhamento). */
export function resumoItemRG(tribCalc) {
  if (!tribCalc) return null;
  const ibscbs = tribCalc.IBSCBS || {};
  return {
    vBC: acharChave(ibscbs, 'vBC'),
    vCBS: acharChave(ibscbs, 'vCBS'),
    vIBS: acharChave(ibscbs, 'vIBS'),
    vIS: tribCalc.IS ? acharChave(tribCalc.IS, 'vIS') : undefined,
  };
}

export function resumoItemSN(t) {
  if (!t) return null;
  return {
    vRBSNitem: t.vRBSNitem, tpRBSN: t.tpRBSN, tpRBSNDescricao: t.tpRBSNDescricao,
    vBC: t.vBC, pIBSSN: t.pIBSSN, vIBSSN: t.vIBSSN, pCBSSN: t.pCBSSN, vCBSSN: t.vCBSSN,
    totalItem: t.totalItem,
  };
}

export function totaisRG(resp) {
  const t = resp?.total?.tribCalc;
  if (!t) return null;
  return {
    'Base CBS/IBS': acharChave(t.IBSCBSTot, 'vBCIBSCBS'),
    CBS: t.IBSCBSTot?.gCBS?.vCBS ?? acharChave(t.IBSCBSTot, 'vCBS'),
    IBS: t.IBSCBSTot?.gIBS?.vIBS ?? acharChave(t.IBSCBSTot, 'vIBS'),
    'Imposto Seletivo': t.ISTot ? acharChave(t.ISTot, 'vIS') : undefined,
  };
}

export function totaisSN(resp) {
  const t = resp?.total;
  if (!t) return null;
  return {
    'Receita bruta (vRBSNtot)': t.vRBSNtot,
    'Base CBS/IBS': t.vBC,
    CBS: t.vCBSSNtot,
    IBS: t.vIBSSNtot,
    'CBS pendente/suspensa': t.vCBSSNtotPendSusp,
    'IBS pendente/suspenso': t.vIBSSNtotPendSusp,
    'Imposto Seletivo': t.totalIs,
    'Total de tributos': t.totalTributos,
  };
}

// ---------------------------------------------------------------- HTTP
export async function chamar(url, opcoes = {}) {
  let r;
  // 429 (limite de pedidos do servidor) e 503: espera um pouco e tenta de novo, até 3 vezes.
  for (let tentativa = 0; ; tentativa++) {
    r = await fetch(url, {
      ...opcoes,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(opcoes.headers || {}) },
    });
    if (![429, 503].includes(r.status) || tentativa >= 3) break;
    await new Promise((ok) => setTimeout(ok, 500 * (tentativa + 1)));
  }
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await r.json().catch(() => null) : await r.text();
  return { ok: r.ok, status: r.status, corpo, aviso: r.headers.get('x-warning-dados-simulados'), headers: r.headers };
}
