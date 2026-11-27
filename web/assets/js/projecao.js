// Projeção ano a ano da transição (2026 a 2033), Regime Regular.
//
// Cada ano de 2027 a 2033 é calculado pela calculadora oficial (que aplica as reduções de cada item), com:
//   CBS   a alíquota da operação (ou a do item), igual em todos os anos;
//   IBS   2027-2028: a alíquota da operação (padrão 0,05% + 0,05%);
//         2029-2032: 10%, 20%, 30% e 40% da alíquota de referência estimada; 2033: a referência inteira;
//   IS    a alíquota do item, igual em todos os anos.
// Os impostos de hoje vêm do comparativo (comparativo.js): PIS, Cofins e IPI até 2026; ICMS e ISS inteiros até
// 2028 e depois 90%, 80%, 70% e 60% (2029 a 2032); em 2033 deixam de existir. 2026 é o ano de teste: igual a hoje.
// A alíquota de referência do IBS ainda não foi fixada: o valor usado é uma estimativa e aparece no quadro.
import { esc, reais, porcento } from './relatorio.js';

export const ANOS = [2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033];
export const RESTA_ICMS_ISS = { 2026: 1, 2027: 1, 2028: 1, 2029: 0.9, 2030: 0.8, 2031: 0.7, 2032: 0.6, 2033: 0 };
export const PARTE_IBS = { 2029: 0.1, 2030: 0.2, 2031: 0.3, 2032: 0.4, 2033: 1 };
export const IBS_REFERENCIA_PADRAO = '17.7'; // estimativa: IVA de referência de ~26,5% menos a CBS de 8,8%

const num = (v) => {
  const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  return /^\d{1,3}(\.\d{1,4})?$/.test(s) ? Number(s) : null;
};
const casa4 = (n) => String(Math.round(n * 10000) / 10000);

/** Alíquotas de IBS (estadual e municipal) de um ano. Divide a referência na mesma proporção da operação. */
export function ibsDoAno(ano, cab, referencia) {
  if (ano <= 2028) return { uf: String(cab.aliqIbsUf ?? ''), mun: String(cab.aliqIbsMun ?? '') };
  const uf = num(cab.aliqIbsUf) ?? 0;
  const mun = num(cab.aliqIbsMun) ?? 0;
  const parteUf = uf + mun > 0 ? uf / (uf + mun) : 0.5;
  const total = referencia * PARTE_IBS[ano];
  return { uf: casa4(total * parteUf), mun: casa4(total * (1 - parteUf)) };
}

export const referenciaValida = (v) => { const n = num(v); return n !== null && n > 0 && n <= 50 ? n : null; };

/**
 * Calcula 2027 a 2033 na calculadora oficial, com os itens que entraram no cálculo.
 * deps: { chamar, payloadRG, interpretar, resumoItemRG, url }
 */
export async function calcularProjecao(res, cab, referencia, deps) {
  const validos = res.interp.itens.filter((r) => r.tribCalc);
  const itens = validos.map((r) => res.itensEnviados[r.indice]);
  const servico = itens.some((x) => String(x.nbs || '').trim());
  const anos = {};
  await Promise.all(ANOS.filter((a) => a >= 2027).map(async (ano) => {
    const ibs = ibsDoAno(ano, cab, referencia);
    const itensAno = itens.map((x) => ({ ...x, aliqIbsUf: ibs.uf, aliqIbsMun: ibs.mun }));
    const cabAno = { ...res.cab, data: `${ano}${String(res.cab.data).slice(4)}`, ...(servico ? { tpDoc: '' } : {}) };
    const r = await deps.chamar(deps.url, { method: 'POST', body: JSON.stringify(deps.payloadRG(cabAno, itensAno)) });
    if (!r.ok || !r.corpo || typeof r.corpo !== 'object') throw new Error(`a calculadora não respondeu para ${ano} (HTTP ${r.status})`);
    const interp = deps.interpretar(r.corpo, itensAno.length);
    // Compras (créditos de CBS/IBS do ano), quando houver: mesmas alíquotas do ano.
    let creditos = null;
    const compras = res.compras?.enviadas || [];
    if (compras.length) {
      const comprasAno = compras.map((x) => ({ ...x, aliqIbsUf: ibs.uf, aliqIbsMun: ibs.mun }));
      const rc = await deps.chamar(deps.url, { method: 'POST', body: JSON.stringify(deps.payloadRG({ ...cabAno, tpDoc: '' }, comprasAno)) });
      if (!rc.ok || !rc.corpo || typeof rc.corpo !== 'object') throw new Error(`a calculadora não respondeu para as compras de ${ano} (HTTP ${rc.status})`);
      const ic = deps.interpretar(rc.corpo, comprasAno.length);
      creditos = { cbs: 0, ibs: 0, fora: 0 };
      for (const x of ic.itens) {
        if (!x.tribCalc) { creditos.fora++; continue; }
        const t = deps.resumoItemRG(x.tribCalc);
        creditos.cbs += Math.round(Number(t.vCBS || 0) * 100);
        creditos.ibs += Math.round(Number(t.vIBS || 0) * 100);
      }
    }
    anos[ano] = {
      ibs, creditos,
      itens: interp.itens.map((x, i) => {
        const s = x.tribCalc ? deps.resumoItemRG(x.tribCalc) : {};
        const c = (v) => Math.round(Number(v || 0) * 100);
        return { indice: validos[i].indice, ok: !!x.tribCalc, cbs: c(s.vCBS), ibs: c(s.vIBS), is: c(s.vIS) };
      }),
    };
  }));
  return { referencia, anos };
}

/**
 * Junta a projeção com os impostos de hoje (do comparativo) e devolve uma linha por ano, em centavos.
 * Itens que a calculadora recusou em algum ano ficam fora daquele ano nos dois lados.
 */
export function linhasProjecao(proj, cmp) {
  const hojePorItem = new Map(cmp.itens.map((x) => [x.indice, x.hoje]));
  const hoje = cmp.totalHoje;
  return ANOS.map((ano) => {
    if (ano === 2026) {
      return { ano, pisCofinsIpi: cmp.hoje.pis + cmp.hoje.cofins + cmp.hoje.ipi, icmsIss: cmp.hoje.icms + cmp.hoje.iss, cbs: 0, ibs: 0, is: 0, creditos: cmp.creditos?.totalHoje || 0, total: hoje, dif: 0, foraDaConta: 0, teste: true };
    }
    const a = proj.anos[ano];
    let icmsIss = 0, cbs = 0, ibs = 0, is = 0, fora = 0;
    for (const it of a?.itens || []) {
      if (!it.ok) { fora++; continue; }
      const h = hojePorItem.get(it.indice) || { icms: 0, iss: 0 };
      icmsIss += Math.round((h.icms + h.iss) * RESTA_ICMS_ISS[ano]);
      cbs += it.cbs; ibs += it.ibs; is += it.is;
    }
    // Créditos: o de ICMS das compras encolhe junto com o ICMS; os de CBS/IBS vêm da calculadora para o ano.
    const creditos = Math.round((cmp.creditos?.hoje.icms || 0) * RESTA_ICMS_ISS[ano]) + (a?.creditos ? a.creditos.cbs + a.creditos.ibs : 0);
    const total = icmsIss + cbs + ibs + is - creditos;
    return { ano, pisCofinsIpi: 0, icmsIss, cbs, ibs, is, creditos, total, dif: total - hoje, foraDaConta: fora, ibsAliq: a?.ibs };
  });
}

/** Quadro da projeção (painel e relatório do cliente). */
export function projecaoHTML(linhas, cmp, referencia, { cliente = false } = {}) {
  const maior = Math.max(cmp.totalHoje, ...linhas.map((l) => l.total), 1);
  const temIS = linhas.some((l) => l.is);
  const temCred = linhas.some((l) => l.creditos);
  const fmtPct = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  // Barras em SVG: a CSP do site não permite style="" inline; atributos do SVG são permitidos.
  const largura = (c) => Math.max(0.5, Math.round((c / maior) * 1000) / 10);
  const barra = (l) => `
    <div class="flex items-center gap-2">
      <span class="w-10 text-xs font-semibold text-navy-800">${l.ano}</span>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" class="h-4 flex-1" role="img" aria-label="${l.ano}: ${esc(reais(l.total))}">
        <rect x="0" y="0" width="100" height="10" rx="1" class="fill-slate-100"></rect>
        <rect x="0" y="0" width="${largura(l.total)}" height="10" rx="1" class="${l.teste ? 'fill-slate-400' : l.dif > 0 ? 'fill-red-400' : 'fill-emerald-500'}"></rect>
        <rect x="${Math.min(99.4, largura(cmp.totalHoje))}" y="0" width="0.6" height="10" class="fill-navy-800"></rect>
      </svg>
      <span class="w-24 text-right text-xs tabular-nums">${reais(l.total)}</span>
    </div>`;
  const linhaTab = (l) => `
    <tr class="border-b border-slate-200">
      <td class="font-semibold">${l.ano}${l.teste ? ' <span class="text-[11px] font-normal text-slate-500">(teste)</span>' : ''}</td>
      <td class="num">${l.pisCofinsIpi ? reais(l.pisCofinsIpi) : '—'}</td>
      <td class="num">${l.icmsIss ? reais(l.icmsIss) : '—'}</td>
      <td class="num">${l.cbs ? reais(l.cbs) : '—'}</td>
      <td class="num">${l.ibs ? reais(l.ibs) : '—'}</td>
      ${temIS ? `<td class="num">${l.is ? reais(l.is) : '—'}</td>` : ''}
      ${temCred ? `<td class="num text-emerald-700">${l.creditos ? `−${reais(l.creditos)}` : '—'}</td>` : ''}
      <td class="num font-semibold">${reais(l.total)}</td>
      <td class="num ${l.dif > 0 ? 'text-red-700' : l.dif < 0 ? 'text-emerald-700' : ''}">${l.dif ? `${l.dif > 0 ? '+' : '−'}${reais(Math.abs(l.dif))}` : '—'}</td>
    </tr>`;
  const final = linhas[linhas.length - 1];
  const fora = linhas.filter((l) => l.foraDaConta).map((l) => l.ano);
  return `
    <div class="projecao">
      <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Ano a ano até 2033</h3>
      <p class="mt-1 text-sm text-slate-700">Hoje esta venda paga <b>${reais(cmp.totalHoje)}</b> (${porcento(cmp.totalHoje, cmp.venda)} da venda).
        Em 2033, com a reforma completa, pagaria <b class="${final.dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${reais(final.total)}</b> (${porcento(final.total, cmp.venda)}).</p>
      <div class="mt-3 space-y-1">${linhas.map(barra).join('')}</div>
      <p class="mt-1 text-[11px] text-slate-500">A linha escura marca o valor de hoje. Verde: menos que hoje · vermelho: mais que hoje.</p>
      <div class="tabela-rolavel mt-3 overflow-x-auto">
        <table class="w-full text-xs">
          <thead><tr class="border-b-2 border-navy-800 uppercase tracking-wide text-navy-800">
            <th>Ano</th><th class="num">PIS/Cofins/IPI</th><th class="num">ICMS/ISS</th><th class="num">CBS</th><th class="num">IBS</th>${temIS ? '<th class="num">Seletivo</th>' : ''}${temCred ? '<th class="num">Créditos</th>' : ''}<th class="num">Total</th><th class="num">× hoje</th>
          </tr></thead>
          <tbody>${linhas.map(linhaTab).join('')}</tbody>
        </table>
      </div>
      <p class="mt-2 text-[11px] leading-snug text-slate-500">ICMS e ISS caem para 90%, 80%, 70% e 60% de 2029 a 2032 e acabam em 2033; o IBS cresce no mesmo ritmo.
        Alíquota de referência do IBS usada: <b>${fmtPct(referencia)}%</b> (estimativa; a oficial ainda será fixada). CBS e Seletivo iguais em todos os anos.
        ${fora.length ? `Em ${fora.join(', ')}, algum item não foi aceito pela calculadora e ficou fora daquele ano.` : ''}</p>
      ${cliente ? '' : '<p class="mt-1 text-[11px] text-amber-800">Os valores de hoje seguem o comparativo acima (nota fiscal ou estimativa). Mudou a referência do IBS? Clique em "Calcular projeção" de novo.</p>'}
    </div>`;
}
