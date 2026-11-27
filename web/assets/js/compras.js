// Compras do período (Regime Regular), para descontar os créditos no comparativo e na projeção.
//
// Hoje:  crédito de ICMS das compras (destacado na nota; do fornecedor do Simples, o vCredICMSSN);
//        PIS/Cofins só no Lucro Real (não cumulativo): 1,65% + 7,6% sobre a compra sem o ICMS;
//        IPI só para a indústria (destacado na nota).
// Reforma: crédito de CBS e IBS das compras, calculado pela calculadora oficial como a venda do fornecedor.
//        Compra de fornecedor do Simples: o crédito é só a CBS/IBS que ele paga no DAS, que a nota não informa;
//        fica fora da conta (avisado). ICMS continua com o seu crédito enquanto existir (até 2032).
import { valorBR, texto } from './formato.js';

export const LIMITE_COMPRAS = 1000;

export const compraVazia = () => ({
  descricao: '', ncm: '', cClassTrib: '000001', baseCalculo: '', // base de CBS/IBS da compra
  hojeValorCompra: '', hojeCredICMS: '', hojeCredIPI: '',          // para os créditos de hoje
  hojeCredPisCofins: '',                                            // Lucro Real: em branco = estimar 9,25%
  fornecedorSimples: false,
});

/** Lista de compras vinda do localStorage ou de arquivo: só campos conhecidos, texto com tamanho máximo. */
export function normalizarCompras(l) {
  if (!Array.isArray(l)) return [];
  const modelo = compraVazia();
  return l.slice(0, LIMITE_COMPRAS).filter((c) => c && typeof c === 'object' && !Array.isArray(c)).map((c) => {
    const r = { ...modelo };
    for (const k of Object.keys(modelo)) {
      if (typeof modelo[k] === 'boolean') r[k] = c[k] === true;
      else if (k in c) r[k] = texto(c[k], k === 'descricao' ? 120 : 20);
    }
    return r;
  });
}

/** Compra que dá para mandar à calculadora: NCM com 8 dígitos e base válida. */
const RE_BASE = /^\d{1,13}(\.\d{1,2})?$/;
export const compraCalculavel = (c) => /^\d{8}$/.test(String(c.ncm)) && RE_BASE.test(valorBR(c.baseCalculo)) && /^\d{6}$/.test(String(c.cClassTrib));

/** Compras no formato de item que payloadRG espera (alíquotas da operação; compras não levam Seletivo). */
export function comprasParaApi(compras, cab) {
  return compras.map((c) => ({
    ncm: c.ncm, nbs: '', cClassTrib: c.cClassTrib, cst: String(c.cClassTrib).slice(0, 3),
    baseCalculo: valorBR(c.baseCalculo), quantidade: '', unidade: '',
    aliqCbs: cab.aliqCbs, aliqIbsUf: cab.aliqIbsUf, aliqIbsMun: cab.aliqIbsMun, usaIS: false,
  }));
}

const RE_NUM = /^\d{1,13}(\.\d{1,6})?$/;
const centavosDe = (v) => { const s = valorBR(v); return RE_NUM.test(s) ? Math.round(Number(s) * 100) : 0; };

/** Créditos de hoje de uma compra, em centavos. */
export function creditosHoje(c, regime, industria) {
  const icms = centavosDe(c.hojeCredICMS);
  const valor = centavosDe(c.hojeValorCompra) || centavosDe(c.baseCalculo);
  // Lucro Real: o valor informado (compra com alíquota zero ou monofásica não dá crédito) ou a estimativa de 9,25%.
  const informado = String(c.hojeCredPisCofins ?? '').trim() !== '';
  const pisCofins = regime !== 'real' ? 0 : informado ? centavosDe(c.hojeCredPisCofins) : Math.round((Math.max(0, valor - icms) * 9.25) / 100);
  return { icms, pisCofins, ipi: industria ? centavosDe(c.hojeCredIPI) : 0 };
}
