// Comparativo "impostos de hoje × com a reforma" (Regime Regular), em centavos inteiros.
//
// O lado "com a reforma" usa os valores de CBS, IBS e Imposto Seletivo que a calculadora oficial devolveu.
// O lado "hoje" usa os impostos da nota (XML) ou, sem nota, uma estimativa com as alíquotas informadas.
//
// Transição (EC 132/2023 e LC 214/2025), só para os anos que a tela simula (2026 a 2028):
//   2026       ano de teste: CBS 0,9% e IBS 0,1% destacados, mas compensados com PIS/Cofins → a conta não muda.
//   2027-2028  PIS e Cofins deixam de existir (entra a CBS); IPI zerado, exceto produtos da Zona Franca de Manaus;
//              começa o Imposto Seletivo; ICMS e ISS continuam inteiros (só diminuem de 2029 a 2032).
// Os dois lados ficam sem créditos de compras (débitos da venda contra débitos da venda).
import { resumoItemRG } from './mapeamento.js';
import { valorBR } from './formato.js';
import { creditosHoje } from './compras.js';

/** PIS/Cofins de hoje, por regime de apuração. */
export const REGIMES_HOJE = {
  presumido: { rotulo: 'Lucro Presumido (PIS 0,65% e Cofins 3%, cumulativo)', pis: 0.65, cofins: 3 },
  real: { rotulo: 'Lucro Real (PIS 1,65% e Cofins 7,6%, não cumulativo)', pis: 1.65, cofins: 7.6 },
};

// Valores digitados ou vindos do localStorage: só número decimal não negativo; o resto é "não informado".
const RE_NUM = /^\d{1,13}(\.\d{1,6})?$/;
const centavosDe = (v) => {
  const s = valorBR(v);
  return RE_NUM.test(s) ? Math.round(Number(s) * 100) : null;
};
const pct = (v) => {
  const s = valorBR(v);
  const n = RE_NUM.test(s) ? Number(s) : 0;
  return n <= 100 ? n : 0;
};
const aplica = (baseCent, aliquota) => Math.round((baseCent * aliquota) / 100);
const CAMPOS_HOJE = ['hojePIS', 'hojeCofins', 'hojeICMS', 'hojeISS', 'hojeIPI'];
export const temHojeInformado = (it) => CAMPOS_HOJE.some((k) => String(it?.[k] ?? '').trim() !== '');

/**
 * Valor da venda e impostos de hoje de um item, em centavos: os da nota ou digitados no item; sem eles, a
 * estimativa pelas alíquotas da operação. Serve ao comparativo e à base de CBS/IBS dos itens digitados
 * (a calculadora oficial tira ICMS, ISS, IPI e, em 2026, PIS/Cofins da base).
 * @param it   item da tela (valorVenda e impostos de hoje)
 * @param valorDigitado  valor do item quando não há valorVenda (o "Valor da venda" digitado), em texto
 */
export function impostosHoje(it, valorDigitado, cab) {
  const regime = REGIMES_HOJE[cab.hojeRegime] || null;
  const v = centavosDe(it.valorVenda) ?? centavosDe(valorDigitado) ?? 0;
  if (temHojeInformado(it)) {
    return { v, informado: true, h: { pis: centavosDe(it.hojePIS) || 0, cofins: centavosDe(it.hojeCofins) || 0, icms: centavosDe(it.hojeICMS) || 0, iss: centavosDe(it.hojeISS) || 0, ipi: centavosDe(it.hojeIPI) || 0 } };
  }
  const produto = !!String(it.ncm || '').trim();
  const icms = produto ? aplica(v, pct(cab.hojeICMS)) : 0;
  const iss = produto ? 0 : aplica(v, pct(cab.hojeISS));
  // PIS/Cofins sem o ICMS na base (STF, Tema 69).
  const basePC = Math.max(0, v - icms);
  return { v, informado: false, semRegime: !regime, h: { pis: regime ? aplica(basePC, regime.pis) : 0, cofins: regime ? aplica(basePC, regime.cofins) : 0, icms, iss, ipi: 0 } };
}

/**
 * @param res      resultado do cálculo (interp, itensEnviados, indices, cab)
 * @param itensTela itens atuais da tela (os campos "hoje" podem ser ajustados depois de calcular)
 * @param cab      cabeçalho atual (hojeRegime, hojeICMS, hojeISS)
 * @param compras  opcional: { tela: compras da tela, industria, calc: { porCompra: { índice → item da resposta } } }
 */
export function compararRG(res, itensTela, cab, compras = null) {
  const ano = Number(String(res.cab?.data || '').slice(0, 4));
  const aliqICMS = pct(cab.hojeICMS);
  const aliqISS = pct(cab.hojeISS);
  const hoje = { pis: 0, cofins: 0, ipi: 0, icms: 0, iss: 0 };
  const novo = { cbs: 0, ibs: 0, is: 0 };
  let venda = 0, base = 0, exatos = 0, estimados = 0, semPisCofins = 0, comIPI = 0, estProd = 0, estServ = 0;
  const itens = [];

  for (const r of res.interp.itens) {
    if (!r.tribCalc) continue; // item fora da conta fica fora dos dois lados
    const enviado = res.itensEnviados[r.indice] || {};
    const it = itensTela?.[res.indices[r.indice]] || enviado;
    const s = resumoItemRG(r.tribCalc);
    const cbs = Math.round(Number(s.vCBS || 0) * 100);
    const ibs = Math.round(Number(s.vIBS || 0) * 100);
    const is = Math.round(Number(s.vIS || 0) * 100);
    // Valor da venda: o da nota (produto + frete + outras − desconto) ou o valor digitado no item.
    const { v, h, informado, semRegime } = impostosHoje({ ...it, ncm: enviado.ncm }, enviado.valorDigitado ?? enviado.baseCalculo, cab);
    if (informado) exatos++;
    else { estimados++; if (semRegime) semPisCofins++; if (String(enviado.ncm || '').trim()) estProd++; else estServ++; }
    if (h.ipi) comIPI++;
    for (const k of Object.keys(hoje)) hoje[k] += h[k];
    novo.cbs += cbs; novo.ibs += ibs; novo.is += is;
    venda += v;
    base += Math.round(Number(s.vBC || 0) * 100);
    itens.push({ indice: r.indice, venda: v, hoje: h, cbs, ibs, is, informado, digitado: !!enviado.valorDigitado });
  }

  const debHoje = hoje.pis + hoje.cofins + hoje.ipi + hoje.icms + hoje.iss;
  // No ano simulado: 2026 é igual a hoje (teste compensado); 2027-2028 troca PIS/Cofins/IPI por CBS/IBS/IS.
  const teste = ano <= 2026;
  const noAno = teste
    ? { pis: hoje.pis, cofins: hoje.cofins, ipi: hoje.ipi, icms: hoje.icms, iss: hoje.iss, cbs: 0, ibs: 0, is: 0 }
    : { pis: 0, cofins: 0, ipi: 0, icms: hoje.icms, iss: hoje.iss, cbs: novo.cbs, ibs: novo.ibs, is: novo.is };
  const debAno = Object.values(noAno).reduce((a, b) => a + b, 0);

  // Créditos das compras (opcional). Compra que a calculadora recusou fica fora dos dois lados.
  let creditos = null;
  if (compras?.tela?.length) {
    const ch = { icms: 0, pisCofins: 0, ipi: 0 };
    const cn = { cbs: 0, ibs: 0 };
    let usadas = 0, simples = 0, fora = 0;
    compras.tela.forEach((c, i) => {
      const r = compras.calc?.porCompra?.[i];
      if (!c.fornecedorSimples && !r?.tribCalc) { fora++; return; }
      const h = creditosHoje(c, cab.hojeRegime, compras.industria);
      ch.icms += h.icms; ch.pisCofins += h.pisCofins; ch.ipi += h.ipi;
      usadas++;
      if (c.fornecedorSimples) { simples++; return; } // CBS/IBS pago no DAS do fornecedor: a nota não informa
      const t = resumoItemRG(r.tribCalc);
      cn.cbs += Math.round(Number(t.vCBS || 0) * 100);
      cn.ibs += Math.round(Number(t.vIBS || 0) * 100);
    });
    const noAnoCred = teste ? { icms: ch.icms, pisCofins: ch.pisCofins, ipi: ch.ipi, cbs: 0, ibs: 0 } : { icms: ch.icms, pisCofins: 0, ipi: 0, cbs: cn.cbs, ibs: cn.ibs };
    creditos = {
      usadas, simples, fora, hoje: ch, novo: cn, noAno: noAnoCred,
      totalHoje: ch.icms + ch.pisCofins + ch.ipi,
      totalAno: noAnoCred.icms + noAnoCred.pisCofins + noAnoCred.ipi + noAnoCred.cbs + noAnoCred.ibs,
    };
  }
  const totalHoje = debHoje - (creditos?.totalHoje || 0);
  const totalAno = debAno - (creditos?.totalAno || 0);
  return {
    ano, teste, regime: cab.hojeRegime || '', aliqICMS, aliqISS,
    venda, base, hoje, debHoje, debAno, creditos, totalHoje, noAno, totalAno, novo,
    diferenca: totalAno - totalHoje,
    itens, exatos, estimados, semPisCofins, comIPI,
    // Produto estimado sem ICMS de hoje, ou serviço estimado sem ISS (0 digitado conta como informado):
    // a carga de hoje sai menor que a real.
    semICMSISS: (estProd > 0 && String(cab.hojeICMS ?? '').trim() === '') || (estServ > 0 && String(cab.hojeISS ?? '').trim() === ''),
  };
}

// ------------------------------------------------------------------ Simples Nacional
// Hoje, PIS e Cofins estão dentro do DAS (uma parte da alíquota efetiva). A partir de 2027, essa parte vira
// CBS dentro do DAS (pCBSSN, que a calculadora oficial aplica) e o IBS do DAS começa pequeno. ICMS, ISS e os
// demais tributos do DAS (IRPJ, CSLL, CPP, IPI) ficam como estão até 2028. 2026 é teste: a conta não muda.
//
// Dentro × fora do DAS (LC 214/2025, art. 41): a partir de 2027 a empresa do Simples pode recolher CBS e IBS
// pelo regime regular. Aí a CBS e o IBS saem do DAS, a empresa paga as alíquotas cheias sobre as vendas,
// desconta o crédito de CBS/IBS das compras e o comprador aproveita o crédito cheio. A calculadora do Simples
// não calcula esse lado (só marca a CBS do DAS como pendente): ele vem da calculadora do Regime Regular,
// com os mesmos itens (res.fora) e as compras do período (créditos).

/** Créditos de CBS/IBS das compras (regime regular), em centavos. Fornecedor do Simples fica fora da conta. */
export function creditosReforma(compras) {
  if (!compras?.tela?.length) return null;
  const r = { cbs: 0, ibs: 0, usadas: 0, simples: 0, fora: 0 };
  compras.tela.forEach((c, i) => {
    if (c.fornecedorSimples) { r.simples++; return; }
    const x = compras.calc?.porCompra?.[i];
    if (!x?.tribCalc) { r.fora++; return; }
    const t = resumoItemRG(x.tribCalc);
    r.cbs += Math.round(Number(t.vCBS || 0) * 100);
    r.ibs += Math.round(Number(t.vIBS || 0) * 100);
    r.usadas++;
  });
  r.total = r.cbs + r.ibs;
  return r;
}

/**
 * @param res      resultado do cálculo do Simples (interp; fora = { porItem, erro } da calculadora do Regime Regular)
 * @param cab      cabeçalho atual: hojeDAS (alíquota efetiva do DAS, %) e hojePartilhaPC (PIS + Cofins, % do DAS)
 * @param compras  opcional: { tela: compras da tela, calc: { porCompra } } (créditos de quem recolhe por fora)
 */
export function compararSN(res, cab, compras = null) {
  const ano = Number(String(res.cab?.data || '').slice(0, 4));
  const porFora = res.cab?.tpRegimeIBSCBS === '2';
  const c = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) : 0);
  const efetiva = pct(cab.hojeDAS);
  const partilha = pct(cab.hojePartilhaPC);
  const incompleto = !efetiva || !partilha;
  const teste = ano <= 2026;
  const calcFora = !teste && !!res.fora && !res.fora.erro;

  // Itens calculados no Simples. Com CRT 3 a calculadora do Simples põe a CBS/IBS do DAS em "pendente":
  // somada de volta, ela é o que a empresa pagaria se ficasse dentro do DAS.
  const linhas = [];
  for (const r of res.interp?.itens || []) {
    if (!r.tribCalc) continue;
    const t = r.tribCalc;
    const rg = calcFora ? res.fora.porItem?.[r.indice] : null;
    const reg = rg?.tribCalc ? resumoItemRG(rg.tribCalc) : null;
    linhas.push({
      indice: r.indice, receita: c(t.vRBSNitem),
      cbs: c(t.vCBSSN) + (porFora ? c(t.vCBSPendSusp) : 0),
      ibs: c(t.vIBSSN) + (porFora ? c(t.vIBSPendSusp) : 0),
      reg: reg ? { cbs: c(reg.vCBS), ibs: c(reg.vIBS) } : null,
    });
  }
  const soma = (ls, f) => ls.reduce((a, l) => a + f(l), 0);
  const dasDe = (receita) => {
    const das = aplica(receita, efetiva);
    const pc = Math.round((das * partilha) / 100);
    return { das, pc, demais: das - pc };
  };

  // Dentro × fora, só com os itens que as duas calculadoras aceitaram.
  let dentroFora = null;
  if (calcFora) {
    const ls = linhas.filter((l) => l.reg);
    const receita = soma(ls, (l) => l.receita);
    const { demais } = dasDe(receita);
    const dentro = { demais, cbs: soma(ls, (l) => l.cbs), ibs: soma(ls, (l) => l.ibs) };
    dentro.total = dentro.demais + dentro.cbs + dentro.ibs;
    dentro.creditoCliente = dentro.cbs + dentro.ibs;
    const creditos = creditosReforma(compras);
    const fora = { demais, cbs: soma(ls, (l) => l.reg.cbs), ibs: soma(ls, (l) => l.reg.ibs), creditos };
    fora.total = fora.demais + fora.cbs + fora.ibs - (creditos?.total || 0);
    fora.creditoCliente = fora.cbs + fora.ibs;
    dentroFora = { receita, itens: ls.length, semFora: linhas.length - ls.length, dentro, fora, diferenca: fora.total - dentro.total, semCompras: !creditos };
  }

  // Hoje × com a reforma. Quem recolhe por fora compara com o lado "por fora" (mesmos itens).
  const base = porFora && dentroFora ? linhas.filter((l) => l.reg) : linhas;
  const receita = soma(base, (l) => l.receita);
  const { pc, demais } = dasDe(receita);
  const hoje = { pc, demais };
  let noAno;
  if (teste) noAno = { pc, demais, cbs: 0, ibs: 0, creditos: 0 };
  else if (porFora && dentroFora) noAno = { pc: 0, demais, cbs: dentroFora.fora.cbs, ibs: dentroFora.fora.ibs, creditos: dentroFora.fora.creditos?.total || 0 };
  else noAno = { pc: 0, demais, cbs: soma(base, (l) => l.cbs), ibs: soma(base, (l) => l.ibs), creditos: 0 };
  const totalHoje = pc + demais;
  const totalAno = noAno.pc + noAno.demais + noAno.cbs + noAno.ibs - noAno.creditos;
  return {
    modo: 'sn', ano, teste, porFora, incompleto, efetiva, partilha,
    semCalculoFora: porFora && !teste && !dentroFora, foraErro: res.fora?.erro || '',
    venda: receita, hoje, noAno, totalHoje, totalAno, diferenca: totalAno - totalHoje, dentroFora,
    aliqFora: { cbs: res.cab?.aliqCbs, uf: res.cab?.aliqIbsUf, mun: res.cab?.aliqIbsMun },
    partilhaICMSISS: pct(cab.hojePartilhaICMSISS), itens: linhas, // para a projeção do Simples
  };
}
