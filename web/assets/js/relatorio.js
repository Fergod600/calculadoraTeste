// Relatório para o cliente (prévia na tela e PDF). Só formata o que as APIs devolveram:
// as únicas contas são somas de valores já publicados (em centavos inteiros) e o percentual
// do total sobre a base, para leitura.
import { infoEstado, resumoItemRG, resumoItemSN, totaisRG, totaisSN } from './mapeamento.js';
import { VERSAO, CALCULADORAS } from './versao.js';
import { valorBR } from './formato.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const centavos = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? 0 : Math.round(Number(v) * 100));
export const reais = (c) => `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const porcento = (parte, todo) => (todo > 0 ? `${((parte / todo) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%` : '—');
export const aliqBR = (v) => esc(String(v ?? '').trim().replace('.', ','));
export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

function nomeItem(it, i) {
  if (String(it?.descricao || '').trim()) return esc(it.descricao.trim());
  const cod = it?.ncm ? `NCM ${esc(it.ncm)}` : it?.nbs ? `NBS ${esc(it.nbs)}` : '';
  return `Item ${i + 1}${cod ? ` <span class="text-slate-500">(${cod})</span>` : ''}`;
}

/** Descrição curta da classificação tributária, vinda dos dados abertos da Receita. */
function tratamento(cClassTrib, csts) {
  for (const c of csts || []) {
    const ct = (c.classificacoesTributarias || []).find((x) => x.codigo === cClassTrib);
    if (ct) {
      const d = String(ct.descricao || '').replace(/\s+/g, ' ').trim();
      return d.length > 110 ? `${d.slice(0, 107)}…` : d;
    }
  }
  return '';
}

/** Motivo em linguagem simples para um item que ficou fora da conta. */
function motivoSimples(r) {
  if (r.motivo?.descricao) return esc(r.motivo.descricao);
  if (r.estado === 'INCONSISTENCIA_ENTRADA') return 'Dados do item em revisão pela Conser.';
  if (r.estado === 'NAO_IMPLEMENTADO') return 'Situação ainda não coberta pela calculadora oficial.';
  return 'Não foi possível calcular este item agora.';
}

const REGIME_RG = { presumido: 'Lucro Presumido', real: 'Lucro Real' };

/** @param regimeHoje 'presumido' | 'real' | '' (do comparativo; sem ele, o rótulo genérico do regime regular) */
export function relatorioRG(res, csts, regimeHoje = res.cab?.hojeRegime) {
  const t = totaisRG(res.interp.bruto) || {};
  const base = centavos(t['Base CBS/IBS']), cbs = centavos(t.CBS), ibs = centavos(t.IBS), is = centavos(t['Imposto Seletivo']);
  const temIS = t['Imposto Seletivo'] !== undefined && t['Imposto Seletivo'] !== null;
  const linhas = [];
  const fora = [];
  let venda = 0;
  for (const r of res.interp.itens) {
    const it = res.itensEnviados[r.indice];
    if (!r.tribCalc) { fora.push(`<li><b>${nomeItem(it, res.indices[r.indice])}</b>: ${motivoSimples(r)}</li>`); continue; }
    const s = resumoItemRG(r.tribCalc);
    const bc = centavos(s.vBC), c = centavos(s.vCBS), i = centavos(s.vIBS), v = centavos(s.vIS);
    // Valor da venda: o digitado (com ICMS/ISS dentro) ou o da nota; sem eles, a própria base.
    venda += centavos(valorBR(it.valorDigitado)) || centavos(valorBR(it.valorVenda)) || bc;
    const trat = tratamento(it.cClassTrib, csts);
    linhas.push(`
      <tr class="border-b border-slate-200">
        <td>${nomeItem(it, res.indices[r.indice])}${trat ? `<div class="mt-0.5 text-[11px] leading-snug text-slate-500">${esc(trat)}</div>` : ''}</td>
        <td class="num">${reais(bc)}</td>
        <td class="num">${reais(c)}</td>
        <td class="num">${reais(i)}</td>
        ${temIS ? `<td class="num">${s.vIS !== undefined ? reais(v) : '—'}</td>` : ''}
        <td class="num font-semibold">${porcento(c + i, bc)}</td>
      </tr>`);
  }
  const simulado = res.interp.itens.some((r) => r.estado === 'CALCULO_SIMULADO');
  const c = res.cab;
  return {
    destaque: `
      <p class="text-sm text-slate-600">${venda > base
        ? `Em vendas de <b class="text-navy-800">${reais(venda)}</b> (base da CBS/IBS de <b class="text-navy-800">${reais(base)}</b>, sem o ICMS/ISS), os novos tributos ficariam assim:`
        : `Em uma venda de <b class="text-navy-800">${reais(base)}</b>, os novos tributos sobre o consumo ficariam assim:`}</p>
      <div class="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded border border-navy-100 bg-navy-100 ${temIS ? 'md:grid-cols-4' : 'md:grid-cols-3'}">
        <div class="bg-white p-3"><div class="text-xs text-slate-500">CBS (federal)</div><div class="text-xl font-bold text-navy-800">${reais(cbs)}</div></div>
        <div class="bg-white p-3"><div class="text-xs text-slate-500">IBS (estado e município)</div><div class="text-xl font-bold text-navy-800">${reais(ibs)}</div></div>
        ${temIS ? `<div class="bg-white p-3"><div class="text-xs text-slate-500">Imposto Seletivo</div><div class="text-xl font-bold text-navy-800">${reais(is)}</div></div>` : ''}
        <div class="col-span-2 bg-navy-800 p-3 text-white md:col-span-1"><div class="text-xs text-navy-200">CBS + IBS sobre a ${venda > base ? 'base' : 'venda'}</div><div class="text-xl font-bold">${porcento(cbs + ibs, base)}</div></div>
      </div>`,
    tabela: `
      <table class="w-full text-sm">
        <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
          <th>Produto ou serviço</th><th class="num">Base</th><th class="num">CBS</th><th class="num">IBS</th>${temIS ? '<th class="num">Seletivo</th>' : ''}<th class="num">Carga</th>
        </tr></thead>
        <tbody>${linhas.join('')}</tbody>
        <tfoot><tr class="font-semibold text-navy-800">
          <td>Total</td><td class="num">${reais(base)}</td><td class="num">${reais(cbs)}</td><td class="num">${reais(ibs)}</td>${temIS ? `<td class="num">${reais(is)}</td>` : ''}<td class="num">${porcento(cbs + ibs, base)}</td>
        </tr></tfoot>
      </table>`,
    fora,
    entenda: [
      '<b>CBS</b> é a contribuição federal que substitui o PIS e a Cofins.',
      '<b>IBS</b> é o imposto de estados e municípios que vai substituir aos poucos o ICMS e o ISS, até 2033.',
      temIS ? '<b>Imposto Seletivo</b> incide sobre produtos prejudiciais à saúde ou ao meio ambiente, como bebidas alcoólicas e cigarros. Quando há Seletivo, ele também entra na base da CBS e do IBS.' : '',
      '<b>Carga</b> é quanto CBS + IBS representam sobre o valor de cada item. Itens com redução prevista em lei (como os da cesta básica) aparecem com carga menor ou zero.',
      simulado ? `As alíquotas de 2027 em diante ainda serão confirmadas oficialmente. Esta simulação usa CBS de <b>${aliqBR(c.aliqCbs)}%</b>, IBS estadual de <b>${aliqBR(c.aliqIbsUf)}%</b> e IBS municipal de <b>${aliqBR(c.aliqIbsMun)}%</b>, salvo quando indicado outro valor no item.` : '',
    ].filter(Boolean),
    regime: REGIME_RG[regimeHoje] ? `${REGIME_RG[regimeHoje]} (regime regular)` : 'Regime regular (Lucro Presumido ou Real)',
  };
}

export function relatorioSN(res) {
  const t = totaisSN(res.interp.bruto) || {};
  const receita = centavos(t['Receita bruta (vRBSNtot)']), cbs = centavos(t.CBS), ibs = centavos(t.IBS);
  const linhas = [];
  const fora = [];
  for (const r of res.interp.itens) {
    const it = res.itensEnviados[r.indice];
    const nome = nomeItem(it, res.indices[r.indice]);
    if (!r.tribCalc || r.estado === 'NAO_CALCULADO' || !infoEstado(r.estado).valido) { fora.push(`<li><b>${nome}</b>: ${motivoSimples(r)}</li>`); continue; }
    const s = resumoItemSN(r.tribCalc);
    const rec = centavos(s.vRBSNitem), c = centavos(s.vCBSSN), i = centavos(s.vIBSSN);
    linhas.push(`
      <tr class="border-b border-slate-200">
        <td>${nome}</td>
        <td class="num">${reais(rec)}</td>
        <td class="num">${reais(c)}</td>
        <td class="num">${reais(i)}</td>
        <td class="num font-semibold">${porcento(c + i, rec)}</td>
      </tr>`);
  }
  const porFora = res.cab.tpRegimeIBSCBS === '2';
  return {
    destaque: `
      <p class="text-sm text-slate-600">Em vendas de <b class="text-navy-800">${reais(receita)}</b> pelo Simples Nacional, a parte de CBS e IBS fica assim:</p>
      <div class="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded border border-navy-100 bg-navy-100 md:grid-cols-3">
        <div class="bg-white p-3"><div class="text-xs text-slate-500">CBS</div><div class="text-xl font-bold text-navy-800">${reais(cbs)}</div></div>
        <div class="bg-white p-3"><div class="text-xs text-slate-500">IBS</div><div class="text-xl font-bold text-navy-800">${reais(ibs)}</div></div>
        <div class="col-span-2 bg-navy-800 p-3 text-white md:col-span-1"><div class="text-xs text-navy-200">CBS + IBS sobre as vendas</div><div class="text-xl font-bold">${porcento(cbs + ibs, receita)}</div></div>
      </div>`,
    tabela: `
      <table class="w-full text-sm">
        <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
          <th>Produto ou serviço</th><th class="num">Receita</th><th class="num">CBS</th><th class="num">IBS</th><th class="num">Carga</th>
        </tr></thead>
        <tbody>${linhas.join('')}</tbody>
        <tfoot><tr class="font-semibold text-navy-800">
          <td>Total</td><td class="num">${reais(receita)}</td><td class="num">${reais(cbs)}</td><td class="num">${reais(ibs)}</td><td class="num">${porcento(cbs + ibs, receita)}</td>
        </tr></tfoot>
      </table>`,
    fora,
    entenda: [
      porFora
        ? 'Nesta simulação, a empresa recolhe <b>CBS e IBS por fora do Simples</b>, pelo regime regular, e o restante dos tributos continua no DAS.'
        : 'A empresa continua no <b>Simples Nacional</b>. A CBS e o IBS mostrados aqui são a parte desses tributos dentro do DAS, e não um imposto a mais.',
      '<b>CBS</b> é a contribuição federal que substitui o PIS e a Cofins. <b>IBS</b> é o imposto de estados e municípios que vai substituir aos poucos o ICMS e o ISS.',
      'Quando quem compra é empresa do regime regular, em regra o crédito que ela aproveita corresponde à CBS e ao IBS calculados nesta venda.',
      'As alíquotas efetivas usadas foram informadas pela Conser a partir do enquadramento da empresa no Simples.',
    ],
    regime: porFora ? 'Simples Nacional, CBS e IBS por fora' : 'Simples Nacional',
  };
}

/**
 * Comparativo "hoje × com a reforma" (veja comparativo.js). Usado na prévia e no relatório do cliente.
 * { cliente: true } tira as orientações para o contador (o que fazer para ficar exato).
 */
/** Comparativo do Simples Nacional: o DAS de hoje contra o DAS com CBS/IBS (veja compararSN). */
function comparativoSNHTML(cmp, { cliente = false } = {}) {
  const a = cmp.ano;
  if (cmp.incompleto) {
    return cliente ? '' : `
      <div class="comparativo">
        <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Hoje × com a reforma (${a})</h3>
        <p class="mt-1 text-sm text-slate-600">Para comparar com o DAS de hoje${cmp.teste ? '' : ' e com recolher CBS e IBS por fora do DAS'}, informe na seção 2, em "Impostos de hoje", a <b>alíquota efetiva do DAS</b> e a <b>parte de PIS + Cofins no DAS</b> (as duas estão no extrato do PGDAS-D).</p>
      </div>`;
  }
  if (cmp.semCalculoFora) {
    return cliente ? '' : `
      <div class="comparativo">
        <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Hoje × com a reforma (${a})</h3>
        <p class="mt-1 text-sm text-red-700">Não foi possível calcular a CBS e o IBS por fora do DAS na calculadora do Regime Regular${cmp.foraErro ? ` (${esc(cmp.foraErro)})` : ''}. Calcule de novo.</p>
      </div>`;
  }
  const h = cmp.hoje;
  const n = cmp.noAno;
  const fora = cmp.porFora && !cmp.teste;
  const traco = '<span class="text-slate-400">—</span>';
  const linha = (rotulo, hoje, ano, nota = '') => `
    <tr class="border-b border-slate-200"><td>${rotulo}${nota ? `<div class="nota-cmp text-[11px] leading-snug text-slate-500">${nota}</div>` : ''}</td><td class="num">${hoje}</td><td class="num">${ano}</td></tr>`;
  const linhas = [
    linha('PIS + Cofins (dentro do DAS)', reais(h.pc), cmp.teste ? reais(n.pc) : traco, cmp.teste ? '' : fora ? 'em 2027 sai do DAS: a empresa passa a pagar a CBS por fora' : 'em 2027 essa parte do DAS vira CBS'),
    linha('Demais tributos do DAS', reais(h.demais), reais(n.demais), 'IRPJ, CSLL, CPP, ICMS, ISS e IPI: iguais até 2028'),
    cmp.teste ? '' : linha(fora ? 'CBS (por fora, regime regular)' : 'CBS (dentro do DAS)', traco, reais(n.cbs)),
    cmp.teste ? '' : linha(fora ? 'IBS (por fora, regime regular)' : 'IBS (dentro do DAS)', traco, reais(n.ibs)),
    fora && n.creditos ? linha('Crédito de CBS/IBS das compras', traco, `−${reais(n.creditos)}`) : '',
  ].join('');
  const dif = cmp.diferenca;
  const manchete = cmp.teste
    ? `Em ${a}, o DAS <b>não muda</b>: a CBS e o IBS de teste não pesam para a empresa do Simples.`
    : dif === 0
      ? `Em ${a}, ${fora ? 'esta venda pagaria' : 'o DAS desta venda ficaria'} <b>igual</b> ao de hoje.`
      : fora
        ? `Em ${a}, recolhendo CBS e IBS por fora do DAS, esta venda pagaria <b class="${dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${reais(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'}</b>: de ${reais(cmp.totalHoje)} para ${reais(cmp.totalAno)}.`
        : `Em ${a}, o DAS desta venda ficaria <b class="${dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${reais(Math.abs(dif))} ${dif > 0 ? 'maior' : 'menor'}</b>: de ${reais(cmp.totalHoje)} para ${reais(cmp.totalAno)}.`;
  const fmt = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  return `
    <div class="comparativo">
      <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Hoje × com a reforma (${a})</h3>
      <p class="mt-1 text-sm text-slate-700">${manchete}</p>
      <table class="mt-3 w-full text-sm">
        <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
          <th>${fora ? 'Tributo' : 'No DAS'}</th><th class="num">Hoje</th><th class="num">Em ${a}</th>
        </tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot>
          <tr class="font-semibold text-navy-800"><td>${fora ? 'Total a pagar' : 'Total do DAS'}</td><td class="num">${reais(cmp.totalHoje)}</td><td class="num">${reais(cmp.totalAno)}</td></tr>
          <tr class="text-slate-600"><td>Sobre a receita de ${reais(cmp.venda)}</td><td class="num">${porcento(cmp.totalHoje, cmp.venda)}</td><td class="num">${porcento(cmp.totalAno, cmp.venda)}</td></tr>
        </tfoot>
      </table>
      <p class="mt-2 text-[11px] leading-snug text-slate-500">DAS de hoje com alíquota efetiva de ${fmt(cmp.efetiva)}%, dos quais ${fmt(cmp.partilha)}% são PIS e Cofins. ${fora ? 'Por fora, a CBS e o IBS são os do regime regular (quadro abaixo).' : 'Com a reforma, a CBS e o IBS usam os percentuais informados para o DAS.'}</p>
    </div>
    ${dentroForaHTML(cmp, { cliente })}`;
}

/** Quadro "dentro × fora do DAS" (a partir de 2027): o que a empresa paga e o crédito que dá a quem compra dela. */
function dentroForaHTML(cmp, { cliente = false } = {}) {
  const df = cmp.dentroFora;
  if (!df || !df.receita) return '';
  const a = cmp.ano;
  const { dentro: d, fora: f } = df;
  const cred = f.creditos;
  const traco = '<span class="text-slate-400">—</span>';
  const linha = (rotulo, x, y, nota = '') => `
    <tr class="border-b border-slate-200"><td>${rotulo}${nota ? `<div class="nota-cmp text-[11px] leading-snug text-slate-500">${nota}</div>` : ''}</td><td class="num">${x}</td><td class="num">${y}</td></tr>`;
  const linhas = [
    linha('DAS sem CBS e IBS', reais(d.demais), reais(f.demais), 'IRPJ, CSLL, CPP, ICMS, ISS e IPI'),
    linha('CBS', reais(d.cbs), reais(f.cbs), 'dentro: percentual do DAS · por fora: alíquota cheia, com as reduções do produto'),
    linha('IBS', reais(d.ibs), reais(f.ibs)),
    cred ? linha('Crédito de CBS/IBS das compras', traco, `−${reais(cred.total)}`, 'só por fora') : '',
  ].join('');
  const dif = df.diferenca;
  const manchete = (dif === 0
    ? 'Recolhendo CBS e IBS por fora do DAS, esta venda pagaria <b>o mesmo</b>.'
    : `Recolhendo CBS e IBS por fora do DAS, esta venda pagaria <b class="${dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${reais(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'}</b> (${reais(d.total)} dentro, ${reais(f.total)} por fora).`)
    + ` Em troca, quem compra da empresa aproveitaria <b>${reais(f.creditoCliente)}</b> de crédito, em vez de ${reais(d.creditoCliente)}.`;
  const avisos = cliente ? [] : [
    df.semCompras ? 'Sem compras informadas: por fora, a empresa desconta o crédito de CBS/IBS das compras. Informe as compras do período em "Compras do período" para a conta ficar justa.' : '',
    cred?.simples ? `${cred.simples} compra(s) de fornecedor do Simples: o crédito (a CBS/IBS do DAS dele) não aparece na nota e ficou fora da conta.` : '',
    cred?.fora ? `${cred.fora} compra(s) não foram aceitas pela calculadora e ficaram fora da conta.` : '',
    df.semFora ? `${df.semFora} item(ns) não foram aceitos pela calculadora do Regime Regular e ficaram fora desta comparação.` : '',
  ].filter(Boolean);
  const al = cmp.aliqFora || {};
  return `
    <div class="comparativo dentro-fora mt-4">
      <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Dentro × fora do DAS (${a})</h3>
      <p class="mt-1 text-sm text-slate-700">${manchete}</p>
      <table class="mt-3 w-full text-sm">
        <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
          <th>Tributo</th><th class="num">Dentro do DAS</th><th class="num">Por fora</th>
        </tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot>
          <tr class="font-semibold text-navy-800"><td>Total a pagar</td><td class="num">${reais(d.total)}</td><td class="num">${reais(f.total)}</td></tr>
          <tr class="text-slate-600"><td>Crédito para quem compra da empresa</td><td class="num">${reais(d.creditoCliente)}</td><td class="num">${reais(f.creditoCliente)}</td></tr>
        </tfoot>
      </table>
      <p class="mt-2 text-[11px] leading-snug text-slate-500">Por fora: CBS de ${aliqBR(al.cbs)}% e IBS de ${aliqBR(al.uf)}% + ${aliqBR(al.mun)}%, calculados pela calculadora oficial do Regime Regular sobre a receita de ${reais(df.receita)}.
        Recolher por fora costuma compensar para quem vende a outras empresas, que aproveitam o crédito maior, e tem muitas compras com crédito. Para quem vende ao consumidor final, o crédito maior não ajuda o comprador.</p>
      ${avisos.length ? `<ul class="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-800">${avisos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    </div>`;
}

export function comparativoHTML(cmp, { cliente = false } = {}) {
  if (cmp?.modo === 'sn') return cmp.venda > 0 ? comparativoSNHTML(cmp, { cliente }) : '';

  if (!cmp || cmp.venda <= 0) return '';
  const a = cmp.ano;
  const h = cmp.hoje;
  const n = cmp.noAno;
  const val = (c, mostrar = true) => (mostrar ? reais(c) : '<span class="text-slate-400">—</span>');
  const linha = (rotulo, hoje, ano, nota = '') => `
    <tr class="border-b border-slate-200"><td>${rotulo}${nota ? `<div class="nota-cmp text-[11px] leading-snug text-slate-500">${nota}</div>` : ''}</td><td class="num">${hoje}</td><td class="num">${ano}</td></tr>`;
  const linhas = [
    linha('PIS + Cofins', val(h.pis + h.cofins), cmp.teste ? val(n.pis + n.cofins) : val(0, false), cmp.teste ? '' : 'deixam de existir em 2027 (no lugar entra a CBS)'),
    h.ipi ? linha('IPI', val(h.ipi), cmp.teste ? val(n.ipi) : val(0, false), cmp.teste ? '' : 'zerado em 2027, exceto produtos da Zona Franca de Manaus') : '',
    // ICMS e ISS só aparecem se houver valor (zerados nos dois lados só ocupariam espaço)
    h.icms || n.icms ? linha('ICMS', val(h.icms), val(n.icms), cmp.teste ? '' : 'continua igual até 2028 e diminui de 2029 a 2032') : '',
    h.iss || n.iss ? linha('ISS', val(h.iss), val(n.iss), cmp.teste ? '' : 'continua igual até 2028 e diminui de 2029 a 2032') : '',
    cmp.teste ? '' : linha('CBS (federal)', val(0, false), val(n.cbs)),
    cmp.teste ? '' : linha('IBS (estado e município)', val(0, false), val(n.ibs)),
    !cmp.teste && n.is ? linha('Imposto Seletivo', val(0, false), val(n.is)) : '',
  ].join('');
  // Créditos das compras: subtotal das vendas, os créditos (negativos) e o total a pagar.
  const cr = cmp.creditos;
  const menos = (c) => (c ? `<span class="text-emerald-700">−${reais(c)}</span>` : '<span class="text-slate-400">—</span>');
  const linhasCredito = cr ? [
    `<tr class="border-b border-slate-300 bg-slate-50 font-medium"><td>Sobre as vendas</td><td class="num">${reais(cmp.debHoje)}</td><td class="num">${reais(cmp.debAno)}</td></tr>`,
    cr.hoje.icms ? linha('Crédito de ICMS das compras', menos(cr.hoje.icms), menos(cr.noAno.icms), cmp.teste ? '' : 'continua enquanto o ICMS existir') : '',
    cr.hoje.pisCofins ? linha('Crédito de PIS/Cofins das compras', menos(cr.hoje.pisCofins), menos(cr.noAno.pisCofins), cmp.teste ? '' : 'acaba com o PIS e a Cofins') : '',
    cr.hoje.ipi ? linha('Crédito de IPI das compras', menos(cr.hoje.ipi), menos(cr.noAno.ipi)) : '',
    cmp.teste ? '' : linha('Crédito de CBS das compras', menos(0), menos(cr.noAno.cbs), 'crédito amplo de tudo que a empresa compra para a atividade'),
    cmp.teste ? '' : linha('Crédito de IBS das compras', menos(0), menos(cr.noAno.ibs)),
  ].join('') : '';
  const dif = cmp.diferenca;
  const manchete = cmp.teste
    ? `Em ${a}, a conta da empresa <b>não muda</b>: a CBS (0,9%) e o IBS (0,1%) são de teste e compensados com PIS e Cofins.`
    : dif === 0
      ? `Em ${a}, os tributos sobre esta venda ficariam <b>iguais</b> aos de hoje.`
      : `Em ${a}, esta venda pagaria <b class="${dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${reais(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'}</b> de tributos sobre o consumo: de ${reais(cmp.totalHoje)} para ${reais(cmp.totalAno)}.`;
  const origem = [];
  if (cmp.exatos) origem.push(`${cmp.exatos} ${cmp.exatos === 1 ? 'item com os impostos informados' : 'itens com os impostos informados'} (da nota fiscal ou digitados)`);
  if (cmp.estimados) {
    const reg = cmp.regime === 'real' ? 'Lucro Real' : cmp.regime === 'presumido' ? 'Lucro Presumido' : 'sem PIS/Cofins';
    const partes = [reg];
    if (cmp.aliqICMS) partes.push(`ICMS ${cmp.aliqICMS.toLocaleString('pt-BR')}%`);
    if (cmp.aliqISS) partes.push(`ISS ${cmp.aliqISS.toLocaleString('pt-BR')}%`);
    origem.push(`${cmp.estimados} ${cmp.estimados === 1 ? 'item estimado' : 'itens estimados'} (${partes.join(', ')})`);
  }
  const avisos = cliente ? [] : [
    cmp.estimados && cmp.semPisCofins ? 'PIS/Cofins de hoje não informado: escolha o regime em "Impostos de hoje" para comparar.' : '',
    cmp.semICMSISS ? 'Falta o ICMS (produtos) ou o ISS (serviços) de hoje em "Impostos de hoje": sem ele, a base da CBS/IBS fica com o imposto dentro, a carga de hoje aparece menor que a real e a projeção não é feita.' : '',
    !cr ? 'Sem compras informadas: o quadro mostra só os tributos sobre as vendas. Informe as compras do período para descontar os créditos.' : '',
    cmp.estimados ? 'Itens com benefício hoje (cesta básica com PIS/Cofins zero, monofásico, substituição tributária) ficam exatos importando a nota ou informando os impostos em "Mais opções do item".' : '',
  ].filter(Boolean);
  return `
    <div class="comparativo">
      <h3 class="text-sm font-bold uppercase tracking-wide text-navy-800">Hoje × com a reforma (${a})</h3>
      <p class="mt-1 text-sm text-slate-700">${manchete}</p>
      <table class="mt-3 w-full text-sm">
        <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
          <th>Tributo</th><th class="num">Hoje</th><th class="num">Em ${a}</th>
        </tr></thead>
        <tbody>${linhas}${linhasCredito}</tbody>
        <tfoot>
          <tr class="font-semibold text-navy-800"><td>${cr ? 'Total a pagar' : 'Total'}</td><td class="num">${reais(cmp.totalHoje)}</td><td class="num">${reais(cmp.totalAno)}</td></tr>
          <tr class="text-slate-600"><td>Carga sobre a venda de ${reais(cmp.venda)}</td><td class="num">${porcento(cmp.totalHoje, cmp.venda)}</td><td class="num">${porcento(cmp.totalAno, cmp.venda)}</td></tr>
        </tfoot>
      </table>
      <p class="mt-2 text-[11px] leading-snug text-slate-500">${cmp.base && cmp.base !== cmp.venda ? `O valor da venda (${reais(cmp.venda)}) inclui impostos que não entram na base da CBS/IBS (${reais(cmp.base)}), como ICMS e IPI. ` : ''}Impostos de hoje: ${origem.join('; ')}. ${cr ? `Créditos de ${cr.usadas} ${cr.usadas === 1 ? 'compra' : 'compras'}${cr.simples ? ` (${cr.simples} de fornecedor do Simples, sem crédito de CBS/IBS na conta)` : ''}${cr.fora ? `; ${cr.fora} fora da conta` : ''}.` : 'Os dois lados não descontam créditos de compras.'}</p>
      ${avisos.length ? `<ul class="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-800">${avisos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${cliente && cmp.semICMSISS ? '<p class="mt-1 text-[11px] text-slate-500">Os valores de hoje não incluem ICMS e ISS, que não foram informados nesta simulação.</p>' : ''}
    </div>`;
}

/**
 * Resumo do topo do relatório (regime regular com comparativo): quanto a venda paga hoje, no ano simulado e,
 * com a projeção, em 2033. É a resposta que o cliente procura primeiro.
 */
function resumoTopo(cmp, total2033) {
  const card = (titulo, valor, base, dif, escuro = false) => `
    <div class="rounded-md border ${escuro ? 'border-navy-800 bg-navy-800 text-white' : 'border-slate-200 bg-white'} p-3">
      <p class="text-[11px] font-medium uppercase tracking-wide ${escuro ? 'text-white/70' : 'text-slate-500'}">${titulo}</p>
      <p class="mt-0.5 text-xl font-bold tabular-nums">${reais(valor)}</p>
      <p class="text-xs ${escuro ? 'text-white/80' : 'text-slate-500'}">${porcento(valor, base)} da venda${dif ? ` · <b class="${escuro ? '' : dif > 0 ? 'text-red-700' : 'text-emerald-700'}">${dif > 0 ? '+' : '−'}${reais(Math.abs(dif))}</b>` : ''}</p>
    </div>`;
  const cards = [card('Hoje', cmp.totalHoje, cmp.venda, 0)];
  if (!cmp.teste) cards.push(card(`Em ${cmp.ano}`, cmp.totalAno, cmp.venda, cmp.totalAno - cmp.totalHoje, total2033 === null));
  if (total2033 !== null && cmp.ano !== 2033) cards.push(card('Em 2033 (reforma completa)', total2033, cmp.venda, total2033 - cmp.totalHoje, true));
  return `
    <p class="text-xs font-semibold uppercase tracking-wide text-navy-800">Tributos sobre o consumo desta venda de ${reais(cmp.venda)}</p>
    <div class="mt-2 grid gap-2 ${['grid-cols-1', 'grid-cols-2', 'grid-cols-3'][cards.length - 1]}">${cards.join('')}</div>`;
}

export function htmlApresentacao(res, cliente, csts, cmp = null, projecao = '', total2033 = null) {
  const rg = res.modo === 'rg';
  const r = rg ? relatorioRG(res, csts, cmp?.regime) : relatorioSN(res);
  const cli = cliente;
  const emitido = res.emitidoEm.toLocaleDateString('pt-BR');
  const mostraCmp = cmp && cmp.venda > 0 && !cmp.incompleto && !cmp.semCalculoFora;
  const topo = rg && mostraCmp ? resumoTopo(cmp, total2033) : '';
  return `
    <div class="nao-imprime mx-auto mb-3 flex max-w-[820px] flex-wrap items-center justify-end gap-2">
      <span class="mr-auto text-sm text-white/80">Prévia do relatório. Use "Salvar PDF" e escolha <b>Salvar como PDF</b> na impressora.</span>
      <button id="btn-imprimir" class="btn-cobre">Salvar PDF / imprimir</button>
      <button id="btn-fechar-apresentacao" class="btn bg-white text-navy-800 hover:bg-navy-50">Fechar</button>
    </div>
    <article class="folha relatorio mx-auto max-w-[820px] bg-white p-6 shadow-2xl md:p-10">
      <header class="flex items-start justify-between gap-4 border-b-2 border-copper-500 pb-4">
        <div class="flex items-center gap-3">
          <img src="assets/img/logo-conser.jpg" alt="" class="h-14 w-14 rounded-full">
          <div>
            <p class="text-lg font-bold leading-tight text-navy-800">Conser Contabilidade</p>
            <p class="text-xs text-slate-500">Caicó/RN · atendendo todo o Seridó</p>
          </div>
        </div>
        <div class="text-right text-xs text-slate-500">
          <p>Emitido em ${esc(emitido)}</p>
          ${cli.responsavel ? `<p>Responsável: ${esc(cli.responsavel)}</p>` : ''}
        </div>
      </header>

      <section class="mt-6">
        <h1 class="text-2xl font-bold leading-tight text-navy-900 md:text-3xl">Como a Reforma Tributária afeta ${cli.nome ? esc(cli.nome) : 'a sua empresa'}</h1>
        <p class="mt-1 text-sm text-slate-500">
          ${cli.cnpj ? `CNPJ ${esc(cli.cnpj)} · ` : ''}${esc(r.regime)} · operação simulada em ${esc(dataBR(res.cab.data))}
        </p>
      </section>

      ${topo ? `<section class="mt-6 quebra-evitar">${topo}</section>` : ''}

      <section class="mt-6 quebra-evitar">${r.destaque}</section>

      ${res.interp.parcial ? `<p class="mt-4 rounded border border-copper-200 bg-copper-50 p-3 text-sm text-copper-900">${res.interp.validos} de ${res.interp.total} itens entraram nesta conta. Os demais estão listados no fim do relatório.</p>` : ''}

      <section class="tabela-rolavel mt-6 quebra-evitar overflow-x-auto">${r.tabela}</section>

      ${mostraCmp ? `<section class="mt-6 quebra-evitar">${comparativoHTML(cmp, { cliente: true })}</section>` : ''}

      ${projecao ? `<section class="mt-6 quebra-evitar">${projecao}</section>` : ''}

      ${cli.obs ? `
      <section class="mt-6 quebra-evitar border-l-4 border-copper-500 bg-slate-50 p-4">
        <p class="text-xs font-semibold uppercase tracking-wide text-copper-700">Recado da Conser</p>
        <p class="mt-1 whitespace-pre-line text-sm text-slate-800">${esc(cli.obs)}</p>
      </section>` : ''}

      <section class="mt-6 quebra-evitar">
        <h2 class="text-sm font-bold text-navy-800">Para entender os números</h2>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">${r.entenda.map((x) => `<li>${x}</li>`).join('')}</ul>
      </section>

      ${r.fora.length ? `
      <section class="mt-6 quebra-evitar">
        <h2 class="text-sm font-bold text-navy-800">Itens fora desta conta</h2>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">${r.fora.join('')}</ul>
      </section>` : ''}

      <footer class="mt-8 border-t border-slate-200 pt-4 text-[11px] leading-relaxed text-slate-500">
        <p>Estimativa feita com as calculadoras oficiais da Receita Federal para a Reforma Tributária do Consumo (LC 214/2025)
        ${rg ? `— calculadora do Regime Regular, versão ${CALCULADORAS.rg}` : `— calculadora do Simples Nacional, versão ${CALCULADORAS.sn}`}. Os valores dependem dos dados
        informados e das regras vigentes na data da emissão. É uma simulação: não é apuração, declaração nem guia de pagamento,
        e não substitui a análise da Conser para decisões da sua empresa.${mostraCmp || projecao ? ' Os impostos de hoje vêm da nota fiscal ou são estimados pelo regime e pelas alíquotas informadas.' : ''}${projecao ? ' As alíquotas de 2029 em diante ainda não foram fixadas: a projeção usa uma referência estimada.' : ''}
        Simulador independente, não oficial da Receita Federal. <span data-versao>Simulador v${VERSAO}.</span></p>
        <p class="mt-2 font-medium text-navy-800">Conser Contabilidade · Rua Joaquim Gorgônio, 310, Centro, Caicó/RN · (84) 3417-2309</p>
      </footer>
    </article>`;
}
