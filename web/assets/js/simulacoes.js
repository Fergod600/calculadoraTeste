// Simulações salvas e planilha do resultado. Tudo fica no navegador do contador (localStorage) ou em
// arquivos que ele mesmo baixa: nenhum dado de cliente vai para servidor.
import { infoEstado, resumoItemRG, resumoItemSN, totaisRG, totaisSN } from './mapeamento.js';
import { centavos } from './relatorio.js';
import { texto } from './formato.js';
import { VERSAO, CALCULADORAS } from './versao.js';

export const CHAVE_SALVAS = 'conser-simulador-rtc-salvas';
export const FORMATO = 'conser-simulador-rtc';
export const LIMITES_SALVAS = { simulacoes: 300, bytesArquivo: 10 * 1024 * 1024 };

const RE_ID = /^[a-z0-9-]{4,40}$/;
export const novoId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const dataValida = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const inteiro = (v) => (Number.isSafeInteger(v) ? v : Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

/**
 * Confere um registro vindo do localStorage ou de um arquivo (nada disso é confiável):
 * só campos conhecidos, texto com tamanho máximo e o estado passado pelo normalizar da tela.
 */
export function validarRegistro(r, normalizar) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const estado = normalizar(r.estado);
  if (!estado) return null;
  const res = r.resumo && typeof r.resumo === 'object' && !Array.isArray(r.resumo) ? r.resumo : null;
  return {
    id: RE_ID.test(String(r.id)) ? String(r.id) : novoId(),
    salvoEm: dataValida(r.salvoEm) || new Date().toISOString(),
    versao: texto(r.versao, 20),
    resumo: res ? {
      base: inteiro(res.base), cbs: inteiro(res.cbs), ibs: inteiro(res.ibs), is: inteiro(res.is),
      itens: inteiro(res.itens), calculados: inteiro(res.calculados), calculadoEm: dataValida(res.calculadoEm),
    } : null,
    estado,
  };
}

export function listar(normalizar) {
  let bruto;
  try { bruto = JSON.parse(localStorage.getItem(CHAVE_SALVAS)); } catch { return []; }
  if (!Array.isArray(bruto)) return [];
  const vistos = new Set();
  const lista = [];
  for (const r of bruto.slice(0, LIMITES_SALVAS.simulacoes)) {
    const v = validarRegistro(r, normalizar);
    if (!v || vistos.has(v.id)) continue;
    vistos.add(v.id);
    lista.push(v);
  }
  return lista.sort((a, b) => b.salvoEm.localeCompare(a.salvoEm));
}

/** Grava a lista inteira. Lança Error com mensagem amigável se o navegador não tiver espaço. */
export function gravarLista(lista) {
  if (lista.length > LIMITES_SALVAS.simulacoes) {
    throw new Error(`o limite é de ${LIMITES_SALVAS.simulacoes} simulações salvas neste navegador. Baixe um backup e exclua as antigas`);
  }
  try {
    localStorage.setItem(CHAVE_SALVAS, JSON.stringify(lista));
  } catch {
    throw new Error('o navegador não tem mais espaço para simulações. Baixe um backup em arquivo e exclua as antigas');
  }
}

/** Insere ou atualiza (pelo id) e devolve a lista nova. */
export function guardar(lista, registro) {
  const outras = lista.filter((r) => r.id !== registro.id);
  const nova = [registro, ...outras];
  gravarLista(nova);
  return nova;
}

export function excluir(lista, id) {
  const nova = lista.filter((r) => r.id !== id);
  gravarLista(nova);
  return nova;
}

/** Resumo do último cálculo, em centavos, para mostrar na lista sem recalcular. */
export function resumoDoResultado(res) {
  if (!res?.interp?.bruto) return null;
  const rg = res.modo === 'rg';
  const t = (rg ? totaisRG(res.interp.bruto) : totaisSN(res.interp.bruto)) || {};
  return {
    base: centavos(rg ? t['Base CBS/IBS'] : t['Receita bruta (vRBSNtot)']),
    cbs: centavos(t.CBS),
    ibs: centavos(t.IBS),
    is: centavos(t['Imposto Seletivo']),
    itens: res.interp.total,
    calculados: res.interp.validos,
    calculadoEm: res.emitidoEm instanceof Date ? res.emitidoEm.toISOString() : new Date().toISOString(),
  };
}

// ------------------------------------------------------------------ arquivos
export function paraArquivo(registros) {
  return JSON.stringify({
    formato: FORMATO,
    versaoFormato: 1,
    simulador: VERSAO,
    exportadoEm: new Date().toISOString(),
    simulacoes: registros,
  }, null, 1);
}

/** Lê um arquivo .json de simulações (uma ou várias). Devolve os registros válidos ou lança Error amigável. */
export function lerArquivo(conteudo, normalizar) {
  if (typeof conteudo !== 'string' || !conteudo.trim()) throw new Error('o arquivo está vazio');
  if (conteudo.length > LIMITES_SALVAS.bytesArquivo) throw new Error('arquivo grande demais');
  let j;
  try { j = JSON.parse(conteudo); } catch { throw new Error('o arquivo não é uma simulação salva por este simulador'); }
  if (!j || j.formato !== FORMATO || !Array.isArray(j.simulacoes)) throw new Error('o arquivo não é uma simulação salva por este simulador');
  const validos = j.simulacoes.slice(0, LIMITES_SALVAS.simulacoes).map((r) => validarRegistro(r, normalizar)).filter(Boolean);
  if (!validos.length) throw new Error('o arquivo não tem nenhuma simulação válida');
  return { registros: validos, ignorados: Math.min(j.simulacoes.length, LIMITES_SALVAS.simulacoes) - validos.length };
}

export function baixar(nome, conteudo, tipo) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([conteudo], { type: tipo })), download: nome });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sem-nome';

// ------------------------------------------------------------------ planilha (CSV para o Excel)
// Ponto e vírgula e vírgula decimal (Excel em português) e BOM para os acentos. Células que
// começam com = + - @ recebem um apóstrofo: impede que uma descrição vinda de XML vire fórmula.
const celula = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const linha = (cols) => cols.map(celula).join(';');
const num = (c) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const carga = (parte, todo) => (todo > 0 ? ((parte / todo) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

export function planilhaCSV(res, cliente, cmp = null, projecao = null) {
  const rg = res.modo === 'rg';
  const nomeItem = (it, i) => String(it?.descricao || '').trim() || `Item ${i + 1}`;
  const cab = [
    ['Simulação da Reforma Tributária (CBS/IBS) · Conser Contabilidade'],
    ['Cliente', cliente?.nome || ''],
    ['CNPJ', cliente?.cnpj || ''],
    ['Regime', rg ? 'Lucro Presumido ou Lucro Real (regime regular)' : 'Simples Nacional'],
    ['Data da venda', dataBR(res.cab?.data)],
    ['Calculado em', (res.emitidoEm instanceof Date ? res.emitidoEm : new Date()).toLocaleString('pt-BR')],
    ['Calculadora oficial', rg ? `Regime Regular ${CALCULADORAS.rg}` : `Simples Nacional ${CALCULADORAS.sn}`],
    ['Simulador', `v${VERSAO}`],
    [],
  ];
  const linhas = [];
  let tb = 0, tc = 0, ti = 0, ts = 0;
  if (rg) {
    // A coluna do Seletivo só aparece quando algum item tem Imposto Seletivo.
    const temIS = res.interp.itens.some((r) => r.tribCalc && resumoItemRG(r.tribCalc).vIS !== undefined);
    const sel = (v) => (temIS ? [v] : []);
    linhas.push(['Item', 'Código', 'Tratamento (cClassTrib)', 'Situação', 'Base (R$)', 'CBS (R$)', 'IBS (R$)', ...sel('Seletivo (R$)'), 'Carga CBS+IBS (%)']);
    for (const r of res.interp.itens) {
      const it = res.itensEnviados[r.indice];
      const nome = nomeItem(it, res.indices[r.indice]);
      const cod = it?.ncm || it?.nbs || '';
      const situacao = infoEstado(r.estado).rotulo || r.estado;
      if (!r.tribCalc) { linhas.push([nome, cod, it?.cClassTrib, `${situacao} (fora da conta)`, '', '', '', ...sel(''), '']); continue; }
      const s = resumoItemRG(r.tribCalc);
      const b = centavos(s.vBC), c = centavos(s.vCBS), i = centavos(s.vIBS), v = centavos(s.vIS);
      tb += b; tc += c; ti += i; ts += v;
      linhas.push([nome, cod, it?.cClassTrib, situacao, num(b), num(c), num(i), ...sel(s.vIS !== undefined ? num(v) : ''), carga(c + i, b)]);
    }
    linhas.push(['Total', '', '', '', num(tb), num(tc), num(ti), ...sel(num(ts)), carga(tc + ti, tb)]);
  } else {
    linhas.push(['Item', 'Código', 'Situação', 'Receita (R$)', 'CBS (R$)', 'IBS (R$)', 'Carga CBS+IBS (%)']);
    for (const r of res.interp.itens) {
      const it = res.itensEnviados[r.indice];
      const nome = nomeItem(it, res.indices[r.indice]);
      const cod = it?.ncm || it?.nbs || '';
      const situacao = infoEstado(r.estado).rotulo || r.estado;
      if (!r.tribCalc || !infoEstado(r.estado).valido) { linhas.push([nome, cod, `${situacao} (fora da conta)`, '', '', '', '']); continue; }
      const s = resumoItemSN(r.tribCalc);
      const b = centavos(s.vRBSNitem), c = centavos(s.vCBSSN), i = centavos(s.vIBSSN);
      tb += b; tc += c; ti += i;
      linhas.push([nome, cod, situacao, num(b), num(c), num(i), carga(c + i, b)]);
    }
    linhas.push(['Total', '', '', num(tb), num(tc), num(ti), carga(tc + ti, tb)]);
  }
  // Comparativo hoje × com a reforma (regime regular), quando houver
  if (cmp?.modo === 'sn' && cmp.venda > 0 && !cmp.incompleto && !cmp.semCalculoFora) {
    const n = cmp.noAno, h = cmp.hoje, a = cmp.ano;
    const fora = cmp.porFora && !cmp.teste;
    linhas.push([], [`Hoje × com a reforma (${a}) · ${fora ? 'CBS e IBS por fora do DAS' : 'DAS'}`], [fora ? 'Tributo' : 'No DAS', 'Hoje (R$)', `Em ${a} (R$)`],
      ['PIS + Cofins', num(h.pc), num(n.pc)],
      ['Demais tributos do DAS', num(h.demais), num(n.demais)],
      [fora ? 'CBS (por fora)' : 'CBS', '', num(n.cbs)],
      [fora ? 'IBS (por fora)' : 'IBS', '', num(n.ibs)],
      ...(fora && n.creditos ? [['(−) Crédito de CBS/IBS das compras', '', num(n.creditos)]] : []),
      [fora ? 'Total a pagar' : 'Total do DAS', num(cmp.totalHoje), num(cmp.totalAno)],
      ['Diferença', '', num(cmp.diferenca)],
      [`Sobre a receita de ${num(cmp.venda)} (%)`, carga(cmp.totalHoje, cmp.venda), carga(cmp.totalAno, cmp.venda)],
      [`DAS de hoje: alíquota efetiva ${String(cmp.efetiva).replace('.', ',')}%, com ${String(cmp.partilha).replace('.', ',')}% de PIS e Cofins.`]);
    const df = cmp.dentroFora;
    if (df?.receita) {
      const d = df.dentro, f = df.fora;
      linhas.push([], [`Dentro × fora do DAS (${a})`], ['Tributo', 'Dentro do DAS (R$)', 'Por fora (R$)'],
        ['DAS sem CBS e IBS', num(d.demais), num(f.demais)],
        ['CBS', num(d.cbs), num(f.cbs)],
        ['IBS', num(d.ibs), num(f.ibs)],
        ['(−) Crédito de CBS/IBS das compras', '', num(f.creditos?.total || 0)],
        ['Total a pagar', num(d.total), num(f.total)],
        ['Diferença (por fora − dentro)', '', num(df.diferenca)],
        ['Crédito para quem compra da empresa', num(d.creditoCliente), num(f.creditoCliente)],
        [`Por fora: CBS ${String(cmp.aliqFora?.cbs ?? '').replace('.', ',')}% e IBS ${String(cmp.aliqFora?.uf ?? '').replace('.', ',')}% + ${String(cmp.aliqFora?.mun ?? '').replace('.', ',')}%, pela calculadora do Regime Regular, sobre a receita de ${num(df.receita)}.${df.semCompras ? ' Sem compras informadas (sem créditos).' : ''}`]);
    }
    if (projecao?.length && projecao[0].dentro) {
      linhas.push([], ['Projeção ano a ano: dentro × fora do DAS (R$)'],
        ['Ano', 'Receita', 'Dentro: DAS sem CBS/IBS', 'Dentro: CBS', 'Dentro: IBS', 'Dentro: total', 'Por fora: CBS', 'Por fora: IBS', 'Por fora: créditos', 'Por fora: total', 'Fora − dentro', 'Crédito ao comprador (dentro)', 'Crédito ao comprador (por fora)'],
        ...projecao.map((l) => [String(l.ano), num(l.receita), num(l.dentro.das), num(l.dentro.cbs), num(l.dentro.ibs), num(l.dentro.total),
          ...(l.fora ? [num(l.fora.cbs), num(l.fora.ibs), num(l.fora.creditos), num(l.fora.total), num(l.fora.total - l.dentro.total), num(l.dentro.credComprador), num(l.fora.credComprador)] : ['', '', '', '', '', '', ''])]));
    }
  } else if (cmp && cmp.modo !== 'sn' && cmp.venda > 0) {
    const n = cmp.noAno, h = cmp.hoje, a = cmp.ano;
    linhas.push([], [`Hoje × com a reforma (${a})`], ['Tributo', 'Hoje (R$)', `Em ${a} (R$)`],
      ['PIS + Cofins', num(h.pis + h.cofins), num(n.pis + n.cofins)],
      ['IPI', num(h.ipi), num(n.ipi)],
      ['ICMS', num(h.icms), num(n.icms)],
      ['ISS', num(h.iss), num(n.iss)],
      ['CBS', '', num(n.cbs)],
      ['IBS', '', num(n.ibs)],
      ['Imposto Seletivo', '', num(n.is)],
      ...(cmp.creditos ? [
        ['Sobre as vendas', num(cmp.debHoje), num(cmp.debAno)],
        ['(−) Crédito de ICMS das compras', num(cmp.creditos.hoje.icms), num(cmp.creditos.noAno.icms)],
        ['(−) Crédito de PIS/Cofins das compras', num(cmp.creditos.hoje.pisCofins), num(cmp.creditos.noAno.pisCofins)],
        ['(−) Crédito de IPI das compras', num(cmp.creditos.hoje.ipi), num(cmp.creditos.noAno.ipi)],
        ['(−) Crédito de CBS das compras', '', num(cmp.creditos.noAno.cbs)],
        ['(−) Crédito de IBS das compras', '', num(cmp.creditos.noAno.ibs)],
      ] : []),
      [cmp.creditos ? 'Total a pagar' : 'Total', num(cmp.totalHoje), num(cmp.totalAno)],
      ['Diferença', '', num(cmp.diferenca)],
      [`Carga sobre a venda de ${num(cmp.venda)} (%)`, carga(cmp.totalHoje, cmp.venda), carga(cmp.totalAno, cmp.venda)],
      [cmp.teste ? `Em ${a} a CBS e o IBS são de teste e compensados com PIS/Cofins.` : 'PIS/Cofins deixam de existir e o IPI é zerado em 2027 (exceto Zona Franca de Manaus); ICMS e ISS continuam até 2028.'],
      [`Impostos de hoje: ${cmp.exatos} item(ns) informado(s) e ${cmp.estimados} estimado(s). Sem créditos de compras nos dois lados.`]);
    if (projecao?.length) {
      linhas.push([], ['Projeção ano a ano (R$)'], ['Ano', 'PIS/Cofins/IPI', 'ICMS/ISS', 'CBS', 'IBS', 'Seletivo', 'Total', 'Diferença para hoje'],
        ...projecao.map((l) => [String(l.ano), num(l.pisCofinsIpi), num(l.icmsIss), num(l.cbs), num(l.ibs), num(l.is), num(l.total), num(l.dif)]));
      if (projecao.some((l) => l.creditos)) linhas.push(['Créditos das compras já descontados do total', ...projecao.map((l) => `${l.ano}: ${num(l.creditos || 0)}`)]);
    }
  }
  return `﻿${[...cab, ...linhas].map(linha).join('\r\n')}\r\n`;
}
