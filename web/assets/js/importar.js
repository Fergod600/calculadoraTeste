// Leitura de XML de NF-e/NFC-e e de linhas coladas de planilha. Tudo acontece no navegador:
// nenhum arquivo é enviado nem guardado em servidor.
import { API, chamar } from './mapeamento.js';

// Limites de importação: protegem o navegador (e a calculadora) de arquivos enormes ou maliciosos.
export const LIMITES = {
  bytesPorArquivo: 5 * 1024 * 1024, // uma NF-e de 990 itens tem bem menos que isso
  arquivos: 100,
  itens: 1000,                      // por importação (uma NF-e tem no máximo 990)
  linhasColagem: 1000,
};

// Pelo nome local: funciona com e sem prefixo de namespace (<NFe> e <nfe:NFe>).
const tag = (el, nome) => el?.getElementsByTagNameNS?.('*', nome)?.[0] || null;
const todas = (el, nome) => [...(el?.getElementsByTagNameNS?.('*', nome) || [])];
const txt = (el, nome) => (tag(el, nome)?.textContent || '').trim().slice(0, 500);
// Valores monetários da NF-e: decimal com ponto, não negativo. Qualquer outra coisa vira 0.
const num = (el, nome) => {
  const s = txt(el, nome);
  if (!/^\d{1,15}(\.\d{1,10})?$/.test(s)) return 0;
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
};

/** Soma o primeiro <campo> encontrado dentro de cada grupo (ex.: ICMS00/ICMS20/... → vICMS). */
const valorDoGrupo = (imposto, grupo, campo) => {
  const g = tag(imposto, grupo);
  return g ? num(g, campo) : 0;
};

/**
 * Lê um XML de NF-e/NFC-e (com ou sem nfeProc). Retorna
 * { mod, dhEmi, crt, uf, cMun, emitente, cnpj, numero, itens: [...] } ou lança Error com mensagem amigável.
 */
export function lerNFe(texto) {
  if (typeof texto !== 'string' || !texto.trim()) throw new Error('o arquivo está vazio');
  if (texto.length > LIMITES.bytesPorArquivo) throw new Error('arquivo grande demais para uma nota fiscal');
  // NF-e não usa DTD. DOCTYPE/ENTITY só aparecem em XML forjado ("bomba" de entidades, XXE): recusa antes de ler.
  if (/<!DOCTYPE|<!ENTITY/i.test(texto)) throw new Error('XML com declarações não permitidas (DOCTYPE/ENTITY); não é uma nota fiscal');
  const doc = new DOMParser().parseFromString(texto, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('o arquivo não é um XML válido');
  const inf = tag(doc, 'infNFe');
  if (!inf) throw new Error('não parece uma NF-e/NFC-e (falta o grupo infNFe). NFS-e ainda não é aceita');
  const ide = tag(inf, 'ide');
  const emit = tag(inf, 'emit');
  const ender = tag(emit, 'enderEmit');
  const dets = todas(inf, 'det');
  if (dets.length > LIMITES.itens) throw new Error(`a nota tem ${dets.length} itens; o limite é ${LIMITES.itens}`);
  const itens = dets.map((det) => {
    const prod = tag(det, 'prod');
    const imp = tag(det, 'imposto');
    const ibscbs = tag(imp, 'IBSCBS');
    return {
      xProd: txt(prod, 'xProd'),
      ncm: txt(prod, 'NCM').replace(/\D/g, ''),
      cfop: txt(prod, 'CFOP'),
      qCom: txt(prod, 'qCom'),
      uCom: txt(prod, 'uCom'),
      vProd: num(prod, 'vProd'),
      vDesc: num(prod, 'vDesc'),
      vFrete: num(prod, 'vFrete'),
      vSeg: num(prod, 'vSeg'),
      vOutro: num(prod, 'vOutro'),
      vICMS: valorDoGrupo(imp, 'ICMS', 'vICMS'),
      vIPI: valorDoGrupo(imp, 'IPI', 'vIPI'),
      vPIS: valorDoGrupo(imp, 'PIS', 'vPIS'),
      vCOFINS: valorDoGrupo(imp, 'COFINS', 'vCOFINS'),
      vCredICMSSN: valorDoGrupo(imp, 'ICMS', 'vCredICMSSN'), // crédito de ICMS permitido na compra de fornecedor do Simples
      vISSQN: tag(imp, 'ISSQN') ? num(tag(imp, 'ISSQN'), 'vISSQN') : 0,
      // Notas emitidas já com o grupo da reforma trazem o tratamento informado pelo emitente.
      cClassTrib: ibscbs ? txt(ibscbs, 'cClassTrib') : '',
    };
  });
  if (!itens.length) throw new Error('a nota não tem itens');
  return {
    mod: txt(ide, 'mod'),
    numero: txt(ide, 'nNF'),
    dhEmi: txt(ide, 'dhEmi') || txt(ide, 'dEmi'),
    crt: txt(emit, 'CRT'),
    uf: txt(ender, 'UF'),
    cMun: txt(ender, 'cMun'),
    emitente: txt(emit, 'xNome'),
    cnpj: txt(emit, 'CNPJ') || txt(emit, 'CPF'),
    itens,
  };
}

const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Base de CBS/IBS do item da nota pela própria calculadora oficial
 * (POST /base-calculo/cbs-ibs-mercadorias). PIS e Cofins só entram antes de 2027.
 * Retorna { base, composicao } ou lança erro.
 */
export async function baseOficial(item, ano) {
  const corpo = {
    anoFatoGerador: ano,
    valorBem: r2(item.vProd),
    frete: r2(item.vFrete),
    demaisImportancias: r2(item.vSeg + item.vOutro),
    descontoIncondicional: r2(item.vDesc),
    icms: r2(item.vICMS),
    ipi: r2(item.vIPI),
    ...(ano < 2027 ? { pis: r2(item.vPIS), cofins: r2(item.vCOFINS) } : {}),
  };
  const r = await chamar(`${API.rg}/base-calculo/cbs-ibs-mercadorias`, { method: 'POST', body: JSON.stringify(corpo) });
  if (!r.ok || typeof r.corpo?.baseCalculo !== 'number') throw new Error(r.corpo?.detail || `HTTP ${r.status}`);
  const f = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const partes = [`produto R$ ${f(item.vProd)}`];
  if (item.vFrete) partes.push(`+ frete R$ ${f(item.vFrete)}`);
  if (item.vSeg + item.vOutro) partes.push(`+ seguro/outras R$ ${f(item.vSeg + item.vOutro)}`);
  if (item.vDesc) partes.push(`− desconto R$ ${f(item.vDesc)}`);
  if (item.vICMS) partes.push(`− ICMS R$ ${f(item.vICMS)}`);
  if (item.vIPI) partes.push(`− IPI R$ ${f(item.vIPI)}`);
  if (ano < 2027 && item.vPIS + item.vCOFINS) partes.push(`− PIS/Cofins R$ ${f(item.vPIS + item.vCOFINS)}`);
  return { base: r.corpo.baseCalculo, composicao: partes.join(' ') };
}

/**
 * Base de CBS/IBS de um valor digitado (venda ou compra), pela calculadora oficial
 * (POST /base-calculo/base-calculo-unificada). Valores em centavos. A calculadora tira da base o ICMS e o
 * ISS (2026 a 2032) e o PIS/Cofins (só 2026); o IPI fica fora do valor do produto e não entra.
 * O tipo de documento é obrigatório na calculadora e não muda a base: sem NF-e/NFC-e escolhida, vai NF-e.
 * Sem nada a tirar, a base é o próprio valor e não há chamada.
 */
export async function baseDigitada({ servico = false, valor, icms = 0, iss = 0, pis = 0, cofins = 0 }, ano, tpDoc) {
  const reais = (c) => Math.round(c) / 100;
  const pc = ano < 2027 ? pis + cofins : 0;
  const icmsIss = ano <= 2032 ? icms + iss : 0;
  if (!(icmsIss + pc)) return reais(valor);
  const corpo = {
    anoFatoGerador: ano, tipoDocumento: /^(55|65)$/.test(String(tpDoc)) ? Number(tpDoc) : 55,
    natureza: servico ? 'SERVICO' : 'BEM', vProd: reais(valor),
    ...(icmsIss && icms ? { vICMS: reais(icms) } : {}), ...(icmsIss && iss ? { vISSQN: reais(iss) } : {}),
    ...(pc && pis ? { vPIS: reais(pis) } : {}), ...(pc && cofins ? { vCOFINS: reais(cofins) } : {}),
  };
  const r = await chamar(`${API.rg}/base-calculo/base-calculo-unificada`, { method: 'POST', body: JSON.stringify(corpo) });
  if (!r.ok || typeof r.corpo?.baseRG !== 'number') throw new Error(r.corpo?.detail || `HTTP ${r.status}`);
  return r.corpo.baseRG;
}

/** Receita do item no Simples: valor da operação (produto + frete + seguro/outras − desconto). */
export function receitaSimples(item) {
  return r2(item.vProd + item.vFrete + item.vSeg + item.vOutro - item.vDesc);
}

/**
 * Linhas coladas de uma planilha (Excel/Google Planilhas copiam com TAB; também aceita ";").
 * Em cada linha, procura: um código com 8 (NCM) ou 9 (NBS) dígitos, um valor em reais (o último
 * número com vírgula/centavos) e usa o resto como descrição. Retorna { itens, ignoradas }.
 */
export function lerColagem(texto) {
  const itens = [];
  const ignoradas = [];
  const linhas = String(texto || '').split(/\r?\n/);
  let cortadas = 0;
  for (const bruta of linhas) {
    const linha = bruta.trim();
    if (!linha) continue;
    if (itens.length >= LIMITES.linhasColagem) { cortadas++; continue; }
    const cols = linha.split(/\t|;/).map((c) => c.trim()).filter(Boolean);
    let codigo = '';
    const numeros = [];
    const resto = [];
    for (const c of cols) {
      const dig = c.replace(/[.\s-]/g, '');
      if (!codigo && /^\d{8,9}$/.test(dig)) { codigo = dig; continue; }
      if (/^(R\$\s*)?\d{1,3}(\.\d{3})*(,\d{1,2})?$|^(R\$\s*)?\d+([.,]\d{1,2})?$/.test(c)) { numeros.push(c); continue; }
      resto.push(c);
    }
    // Valor: o último número com centavos ou "R$"; sem isso, o último número (quantidade costuma vir antes).
    const valor = [...numeros].reverse().find((c) => /,|R\$/.test(c)) || numeros[numeros.length - 1] || '';
    if (!codigo || !valor) { ignoradas.push(linha); continue; }
    itens.push({ descricao: resto.join(' ').slice(0, 80), codigo, tipo: codigo.length === 8 ? 'produto' : 'servico', valor });
  }
  return { itens, ignoradas, cortadas };
}
