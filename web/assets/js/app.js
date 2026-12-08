// Simulador da Reforma Tributária — edição Conser Contabilidade.
// Uma tela só: rápida para quem está começando e completa para o contador
// (ajustes finos ficam em "Mais opções", sem trocar de modo).
import {
  API, chamar, infoEstado, interpretar, payloadRG, payloadSN, validarItemRG, validarItemSN,
  resumoItemRG, resumoItemSN, totaisRG, totaisSN, ponteiroParaCampo,
} from './mapeamento.js';
import { buscar, acharPorCodigo, carregarIndice, formatarCodigo, rotuloIndice, tratamentosPara } from './busca.js';
import { esc, aliqBR, relatorioRG, relatorioSN, htmlApresentacao, comparativoHTML } from './relatorio.js';
import { lerNFe, baseOficial, baseDigitada, receitaSimples, lerColagem, LIMITES } from './importar.js';
import { valorBR, valorTela, resumir, texto } from './formato.js';
import { VERSAO, CALCULADORAS } from './versao.js';
import * as Salvas from './simulacoes.js';
import { botaoAjuda, alternarAjuda } from './ajuda.js';
import { compararRG, compararSN, impostosHoje, REGIMES_HOJE } from './comparativo.js';
import { calcularProjecao, baseNoAno, linhasProjecao, projecaoHTML, IBS_REFERENCIA_PADRAO, referenciaValida, resultadoForaSN, linhasProjecaoSN, projecaoSNHTML } from './projecao.js';
import { compraVazia, normalizarCompras, compraCalculavel, comprasParaApi, creditosHoje, LIMITE_COMPRAS } from './compras.js';

// ============================================================ estado
const hoje = new Date().toISOString().slice(0, 10);
const CHAVE = 'conser-simulador-rtc'; // localStorage
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

// Alíquotas nominais usadas a partir de 2027 (a API exige). Valores do exemplo oficial da calculadora.
const ALIQ_PADRAO = { aliqCbs: '8.8', aliqIbsUf: '0.05', aliqIbsMun: '0.05' };
// Simulação padrão: 2027, primeiro ano em que a CBS vale de verdade.
const DATA_PADRAO = hoje >= '2027-01-01' ? hoje : '2027-01-15';

/**
 * Um item serve aos dois regimes. Campos vazios usam o padrão da operação.
 * descricao só aparece na tela e no relatório; não vai para as APIs.
 */
const itemVazio = () => ({
  descricao: '', ncm: '', nbs: '', cClassTrib: '000001', baseCalculo: '', quantidade: '', unidade: '',
  temIS: false, aliqIS: '', aliqISAdRem: '', valorIS: '',   // Imposto Seletivo (regular: alíquotas; Simples: valor já calculado)
  aliqCbs: '', aliqIbsUf: '', aliqIbsMun: '',                // regular: alíquotas diferentes do padrão
  cAtivSN: '', pCBSSN: '', pIBSSN: '',                       // Simples: atividade/alíquotas diferentes do padrão
  origemBase: '',                                             // texto explicando a base (itens importados de XML)
  // Impostos de hoje (R$), para o comparativo: vêm da nota importada ou são digitados. Vazios = estimar.
  hojePIS: '', hojeCofins: '', hojeICMS: '', hojeISS: '', hojeIPI: '',
  valorVenda: '',                                             // valor da venda na nota (sem ele, o valor do item)
});

const estadoInicial = () => ({
  modo: 'rg',
  cliente: { nome: '', cnpj: '', responsavel: '', obs: '' },
  rg: { cab: { data: DATA_PADRAO, hora: '12:00', uf: 'RN', municipio: '2402006', tpDoc: '55', tpEnteGov: '', ...ALIQ_PADRAO, hojeRegime: 'presumido', hojeICMS: '', hojeISS: '', ibsReferencia: IBS_REFERENCIA_PADRAO, hojeIndustria: false }, itens: [itemVazio()], compras: [] },
  // Simples: uf, município e alíquotas servem ao lado "recolher CBS/IBS por fora do DAS" (calculadora do Regime Regular).
  sn: { cab: { data: DATA_PADRAO, tpDoc: '55', CRT: '1', tpRegimeIBSCBS: '', tpEnteGov: '', cAtivSN: '', pCBSSN: '', pIBSSN: '', hojeDAS: '', hojePartilhaPC: '', hojePartilhaICMSISS: '', pCBSSNAuto: false, uf: 'RN', municipio: '2402006', ...ALIQ_PADRAO, ibsReferencia: IBS_REFERENCIA_PADRAO }, itens: [itemVazio()], compras: [] },
});

/**
 * Completa um estado salvo (inclusive de versões anteriores da tela). O localStorage pode estar
 * corrompido ou ter sido editado à mão: só campos conhecidos passam, sempre como texto e com
 * tamanho máximo, e listas são limitadas. Nada de lá é confiável.
 */
const MAX_ITENS_TELA = 1000;
function normalizar(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const base = estadoInicial();
  const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  const campos = (modelo, origem, max = 200) => {
    const o = obj(origem);
    const r = { ...modelo };
    for (const k of Object.keys(modelo)) {
      if (typeof modelo[k] === 'boolean') r[k] = o[k] === true;
      else if (k in o) r[k] = texto(o[k], k === 'obs' ? 600 : max);
    }
    return r;
  };
  const item = (it) => {
    const o = obj(it);
    const n = campos(itemVazio(), o, 120);
    if (o.usaIS === true) { n.temIS = true; n.aliqIS = n.aliqIS || texto(o.isAdValorem, 20); n.aliqISAdRem = n.aliqISAdRem || texto(o.isAdRem, 20); }
    return n;
  };
  const lista = (l) => (Array.isArray(l) && l.length ? l.slice(0, MAX_ITENS_TELA).map(item) : [itemVazio()]);
  const rg = obj(s.rg);
  const sn = obj(s.sn);
  return {
    simId: /^[a-z0-9-]{4,40}$/.test(String(s.simId)) ? String(s.simId) : '',
    modo: s.modo === 'sn' ? 'sn' : 'rg',
    cliente: campos(base.cliente, s.cliente, 120),
    rg: { cab: campos(base.rg.cab, rg.cab, 20), itens: lista(rg.itens), compras: normalizarCompras(rg.compras) },
    sn: { cab: campos(base.sn.cab, sn.cab, 20), itens: lista(sn.itens), compras: normalizarCompras(sn.compras) },
  };
}

function salvar() {
  try { localStorage.setItem(CHAVE, JSON.stringify(S)); } catch { /* sem storage */ }
  avisoDesatualizado();
  statusSimulacao();
}

// Resultado ao lado dos itens: se algo do cálculo mudar depois de calcular, avisa que o resultado é o anterior.
// Os campos "de hoje" só entram no comparativo, com uma exceção no regime regular: o ICMS/ISS de hoje (e, em
// 2026, o PIS/Cofins) sai da base de CBS/IBS dos itens digitados, então mudar esses campos muda o cálculo.
const SO_COMPARATIVO = /^(hoje|valorVenda$|ibsReferencia$)/;
const MUDA_BASE = /^hoje(ICMS|ISS)$/;
const MUDA_BASE_2026 = /^hoje(PIS|Cofins|Regime)$/;
const soComparativo = (k) => SO_COMPARATIVO.test(k)
  && !(S.modo === 'rg' && (MUDA_BASE.test(k) || (ano() < 2027 && MUDA_BASE_2026.test(k))));
const assinatura = () => JSON.stringify({ modo: S.modo, cab: cur().cab, itens: cur().itens, compras: cur().compras }, (k, v) => (soComparativo(k) ? undefined : v));
function avisoDesatualizado() {
  const el = document.getElementById('aviso-desatualizado');
  if (!el) return;
  const velho = !!(resultado?.assinatura && resultado.modo === S.modo && resultado.assinatura !== assinatura());
  el.classList.toggle('hidden', !velho);
}
function carregar() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } }

let S = normalizar(carregar()) || estadoInicial();

// ============================================================ simulações salvas
// O que é guardado de uma simulação (sem o simId): os dois regimes, o cliente e o regime escolhido.
const conteudo = (e) => JSON.stringify({ modo: e.modo, cliente: e.cliente, rg: e.rg, sn: e.sn });
let salvas = Salvas.listar(normalizar);
let assinaturaSalva = (() => {
  const r = salvas.find((x) => x.id === S.simId);
  if (!r) { S.simId = ''; return null; }
  return conteudo(r.estado);
})();

const horaBR = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const mudouDesdeSalvar = () => !S.simId || assinaturaSalva !== conteudo(S);
const semAcento = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const reaisC = (c) => `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function statusSimulacao() {
  const el = document.getElementById('sim-atual');
  if (!el) return;
  const reg = S.simId && salvas.find((x) => x.id === S.simId);
  if (!reg) { el.innerHTML = 'Simulação nova<br><span class="text-navy-300">ainda não salva</span>'; return; }
  el.innerHTML = mudouDesdeSalvar()
    ? '<span class="font-semibold text-amber-300">Alterações não salvas</span><br><span class="text-navy-300">clique em Salvar</span>'
    : `Salva em ${esc(horaBR(reg.salvoEm))}<br><span class="text-navy-300">${esc(resumir(reg.estado.cliente.nome || 'sem nome', 34))}</span>`;
}

function salvarSimulacao() {
  const atual = !!(resultado && resultado.modo === S.modo && resultado.assinatura === assinatura());
  const anterior = salvas.find((x) => x.id === S.simId);
  const estado = normalizar(S);
  delete estado.simId;
  const registro = {
    id: anterior ? anterior.id : Salvas.novoId(),
    salvoEm: new Date().toISOString(),
    versao: VERSAO,
    // Guarda o resumo do último cálculo só se ele corresponde ao que está na tela; senão, mantém o que já havia.
    resumo: atual ? Salvas.resumoDoResultado(resultado)
      : (anterior && conteudo(anterior.estado) === conteudo(S) ? anterior.resumo : null),
    estado,
  };
  try {
    salvas = Salvas.guardar(salvas, registro);
  } catch (e) {
    $('#msg-acao').innerHTML = `<span class="text-red-700">Não foi possível salvar: ${esc(e.message)}.</span>`;
    return false;
  }
  S.simId = registro.id;
  assinaturaSalva = conteudo(S);
  salvar();
  $('#sim-atual').innerHTML = '<span class="font-semibold text-emerald-300">Simulação salva ✓</span><br><span class="text-navy-300">neste computador</span>';
  setTimeout(statusSimulacao, 2500);
  return true;
}

/** Antes de trocar a simulação da tela: confirma se há alterações que não foram salvas. */
function podeTrocar() {
  const ini = estadoInicial();
  const vazia = conteudo({ ...ini, cliente: { ...ini.cliente, responsavel: S.cliente.responsavel } });
  if (!mudouDesdeSalvar() || conteudo(S) === vazia) return true;
  return confirm('A simulação que está na tela tem alterações que não foram salvas. Continuar mesmo assim e perder essas alterações?');
}

function abrirSalva(id) {
  const reg = salvas.find((x) => x.id === id);
  if (!reg || !podeTrocar()) return;
  S = { ...normalizar(reg.estado), simId: reg.id };
  assinaturaSalva = conteudo(S);
  resultado = null; resultadoClassico = null; errosLocais = {};
  msgImport('');
  salvar();
  fecharSalvas();
  renderTudo();
}

function abrirSalvas() {
  $('#painel-salvas').classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  $('#msg-salvas').innerHTML = '';
  renderSalvas();
  $('#busca-salvas').focus();
}
function fecharSalvas() {
  $('#painel-salvas').classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
}

function renderSalvas() {
  const termo = semAcento($('#busca-salvas').value);
  const digitos = termo.replace(/\D/g, '');
  const lista = salvas.filter((r) => !termo || semAcento(r.estado.cliente.nome).includes(termo)
    || (digitos && String(r.estado.cliente.cnpj).replace(/\D/g, '').includes(digitos)));
  if (!salvas.length) {
    $('#lista-salvas').innerHTML = '<p class="py-8 text-center text-sm text-slate-500">Nenhuma simulação salva ainda. Monte uma simulação e clique em <b>Salvar</b> (ou <kbd class="rounded border px-1">Ctrl</kbd>+<kbd class="rounded border px-1">S</kbd>).</p>';
    return;
  }
  if (!lista.length) {
    $('#lista-salvas').innerHTML = '<p class="py-8 text-center text-sm text-slate-500">Nenhuma simulação encontrada com esse nome ou CNPJ.</p>';
    return;
  }
  const linhas = lista.map((r) => {
    const e = r.estado;
    const itens = e[e.modo].itens.filter((it) => it.ncm || it.nbs || it.baseCalculo).length;
    const res = r.resumo;
    const total = res
      ? `${reaisC(res.cbs + res.ibs)}<div class="text-[11px] text-slate-500">CBS+IBS sobre ${reaisC(res.base)}${res.calculados < res.itens ? ` · ${res.calculados} de ${res.itens} itens` : ''}</div>`
      : '<span class="text-xs text-slate-400">não calculada</span>';
    const naTela = r.id === S.simId ? ' <span class="selo bg-copper-100 text-copper-800">na tela</span>' : '';
    return `
      <tr class="border-b border-slate-200 align-top" data-sim="${esc(r.id)}">
        <td class="py-2 pr-3"><b class="text-navy-800">${esc(e.cliente.nome || 'Sem nome')}</b>${naTela}<div class="text-xs text-slate-500">${esc(e.cliente.cnpj || '')}</div></td>
        <td class="py-2 pr-3 text-sm">${e.modo === 'sn' ? 'Simples' : 'Regular'}<div class="text-xs text-slate-500">${itens} ${itens === 1 ? 'item' : 'itens'} · venda em ${esc(String(e[e.modo].cab.data).slice(0, 4))}</div></td>
        <td class="py-2 pr-3 text-right text-sm">${total}</td>
        <td class="py-2 pr-3 text-sm text-slate-600">${esc(horaBR(r.salvoEm))}</td>
        <td class="whitespace-nowrap py-2 text-right">
          <button class="btn-pri py-1" data-sim-abrir="${esc(r.id)}">Abrir</button>
          <button class="btn-sec py-1" data-sim-arquivo="${esc(r.id)}" title="Baixa um arquivo .json desta simulação">Arquivo</button>
          <button class="btn-sec py-1 text-red-700" data-sim-excluir="${esc(r.id)}">Excluir</button>
        </td>
      </tr>`;
  }).join('');
  $('#lista-salvas').innerHTML = `
    <table class="w-full text-left">
      <thead><tr class="border-b-2 border-navy-800 text-xs uppercase tracking-wide text-navy-800">
        <th class="py-2 pr-3">Cliente</th><th class="py-2 pr-3">Regime</th><th class="py-2 pr-3 text-right">Último cálculo</th><th class="py-2 pr-3">Salva em</th><th></th>
      </tr></thead>
      <tbody>${linhas}</tbody>
    </table>
    <p class="ajuda mt-3">${salvas.length} de ${Salvas.LIMITES_SALVAS.simulacoes} simulações. Ao abrir uma simulação, clique em Calcular para ver o resultado com a calculadora atual.</p>`;
}

function excluirSalva(id) {
  const reg = salvas.find((x) => x.id === id);
  if (!reg) return;
  if (!confirm(`Excluir a simulação de "${reg.estado.cliente.nome || 'Sem nome'}" deste computador? Não dá para desfazer (a não ser que você tenha baixado o arquivo dela).`)) return;
  try { salvas = Salvas.excluir(salvas, id); } catch (e) { $('#msg-salvas').innerHTML = `<span class="text-red-700">${esc(e.message)}</span>`; return; }
  if (S.simId === id) { S.simId = ''; assinaturaSalva = null; salvar(); }
  renderSalvas();
}

const dataArquivo = () => new Date().toLocaleDateString('sv-SE');
function baixarSalva(id) {
  const reg = salvas.find((x) => x.id === id);
  if (reg) Salvas.baixar(`simulacao-${Salvas.slug(reg.estado.cliente.nome)}-${dataArquivo()}.json`, Salvas.paraArquivo([reg]), 'application/json');
}
function baixarBackup() {
  if (!salvas.length) { $('#msg-salvas').innerHTML = '<span class="text-slate-600">Não há simulações salvas para baixar.</span>'; return; }
  Salvas.baixar(`simulacoes-conser-${dataArquivo()}.json`, Salvas.paraArquivo(salvas), 'application/json');
}

let abrindoArquivos = false;
async function abrirArquivos(arquivos) {
  if (abrindoArquivos) return;
  abrindoArquivos = true;
  try {
    const lista = [...(arquivos || [])].slice(0, 20);
    const avisos = [];
    let novos = 0, atualizados = 0, ultimo = null;
    for (const f of lista) {
      if (f.size > Salvas.LIMITES_SALVAS.bytesArquivo) { avisos.push(`${esc(f.name)}: arquivo grande demais`); continue; }
      try {
        const { registros, ignorados } = Salvas.lerArquivo(await f.text(), normalizar);
        for (const r of registros) {
          const existente = salvas.find((x) => x.id === r.id);
          if (existente && existente.salvoEm >= r.salvoEm) continue; // o deste computador é igual ou mais novo
          if (existente) atualizados++; else novos++;
          salvas = Salvas.guardar(salvas, r);
          ultimo = r;
        }
        if (ignorados) avisos.push(`${esc(f.name)}: ${ignorados} simulação(ões) com defeito ignorada(s)`);
      } catch (e) {
        avisos.push(`${esc(f.name)}: ${esc(e.message)}`);
      }
    }
    const partes = [];
    if (novos) partes.push(`${novos} simulação(ões) nova(s)`);
    if (atualizados) partes.push(`${atualizados} atualizada(s)`);
    $('#msg-salvas').innerHTML = [
      partes.length ? `<span class="text-emerald-700">Importado: ${partes.join(' e ')}.</span>`
        : (avisos.length ? '' : '<span class="text-slate-600">Nada novo: as simulações do arquivo já estavam aqui.</span>'),
      ...avisos.map((a) => `<span class="block text-red-700">${a}</span>`),
    ].join(' ');
    renderSalvas();
    statusSimulacao();
    // Arquivo com uma simulação só (ex.: recebida de um colega): abre direto.
    if (lista.length === 1 && novos + atualizados === 1 && ultimo) abrirSalva(ultimo.id);
  } finally {
    abrindoArquivos = false;
  }
}

function baixarPlanilha() {
  if (!resultado || resultado.modo !== S.modo) return;
  Salvas.baixar(`simulacao-${Salvas.slug(S.cliente.nome)}-${dataArquivo()}.csv`, Salvas.planilhaCSV(resultado, S.cliente, comparativoAtual(), linhasDaProjecao()?.linhas || null), 'text/csv;charset=utf-8');
}

let resultado = null;          // último cálculo
let resultadoClassico = null;  // resposta de POST /regime-geral (para gerar XML)
let errosLocais = {};          // { "i:campo" | "cab:campo": mensagem }
const cache = { csts: {}, atividades: {}, municipios: {} };
const abertos = new Set();     // <details data-lembrar> abertos (sobrevivem ao redesenho)

const $ = (s) => document.querySelector(s);
const cur = () => S[S.modo];
const ano = () => Number(String(cur().cab.data).slice(0, 4));
const vazio = (v) => String(v ?? '').trim() === '';
const tipoItem = (it) => (it.ncm ? 'produto' : it.nbs ? 'servico' : null);
const codigoItem = (it) => it.ncm || it.nbs || '';
const moeda = (v) => (v === undefined || v === null || v === '' ? '—' : Number.isFinite(Number(v)) ? valorTela(v) : esc(v));
const pct = (v) => (v === undefined || v === null ? '—' : `${esc(v)}%`);

/** Itens no formato que mapeamento.js (payloadRG/payloadSN) espera. */
function itensParaApi(itens) {
  const c = cur().cab;
  const pad = (v, p) => (vazio(v) ? p : v);
  if (S.modo === 'sn') {
    return itens.map((it) => ({
      ...it,
      baseCalculo: valorBR(it.baseCalculo),
      cAtivSN: pad(it.cAtivSN, c.cAtivSN),
      pCBSSN: pad(it.pCBSSN, c.pCBSSN),
      pIBSSN: pad(it.pIBSSN, c.pIBSSN),
      valorImpostoSeletivo: it.temIS ? valorBR(it.valorIS) || '0.00' : '0.00',
    }));
  }
  return itens.map((it) => ({
    ...it,
    baseCalculo: valorBR(it.baseCalculo),
    cst: /^\d{6}$/.test(it.cClassTrib || '') ? it.cClassTrib.slice(0, 3) : '',
    aliqCbs: pad(it.aliqCbs, c.aliqCbs),
    aliqIbsUf: pad(it.aliqIbsUf, c.aliqIbsUf),
    aliqIbsMun: pad(it.aliqIbsMun, c.aliqIbsMun),
    // Imposto Seletivo: a base do IS é o valor do item; a calculadora soma o IS na base da CBS/IBS.
    usaIS: !!it.temIS,
    isCst: '000', isCClassTrib: '000001', isBase: valorBR(it.baseCalculo), isImposto: '',
    isAdValorem: it.aliqIS, isAdRem: it.aliqISAdRem,
  }));
}

// ============================================================ dados abertos
async function carregarCsts(data) {
  if (cache.csts[data]) return cache.csts[data];
  const r = await chamar(`${API.rg}/dados-abertos/situacoes-tributarias/cbs-ibs?data=${data}`).catch(() => null);
  cache.csts[data] = r?.ok && Array.isArray(r.corpo) ? r.corpo : [];
  return cache.csts[data];
}
async function carregarAtividades(data, tpDoc) {
  const k = `${data}|${tpDoc}`;
  if (cache.atividades[k]) return cache.atividades[k];
  const q = new URLSearchParams({ data });
  if (tpDoc) q.set('tpDoc', tpDoc);
  const r = await chamar(`${API.sn}/simples-nacional/atividades?${q}`).catch(() => null);
  cache.atividades[k] = r?.ok && Array.isArray(r.corpo) ? r.corpo : [];
  return cache.atividades[k];
}
async function carregarMunicipios(uf) {
  if (cache.municipios[uf]) return cache.municipios[uf];
  const r = await chamar(`${API.rg}/dados-abertos/ufs/municipios?siglaUf=${uf}`).catch(() => null);
  cache.municipios[uf] = r?.ok && Array.isArray(r.corpo) ? r.corpo : [];
  return cache.municipios[uf];
}
const codMun = (m) => m.codigo ?? m.codigoIbge ?? m.id;
const nomeMun = (m) => m.nome ?? m.descricao ?? m.nomeMunicipio ?? codMun(m);

/** Lista de cClassTrib para o campo "código manual" (datalist). */
function montarDatalist(csts) {
  $('#dl-cclasstrib-todos').innerHTML = csts.flatMap((c) => (c.classificacoesTributarias || [])
    .map((ct) => `<option value="${esc(ct.codigo)}">${esc(resumir(ct.descricao, 90))}</option>`)).join('');
}

// ============================================================ render: cliente e regime
function renderCliente() {
  const c = S.cliente;
  const f = (k, rotulo, attrs = '', col = '') => `<div class="${col}"><label class="rotulo" for="cli-${k}">${rotulo}</label><input id="cli-${k}" data-cli="${k}" class="campo" value="${esc(c[k])}" ${attrs}></div>`;
  $('#cliente').innerHTML = [
    f('nome', 'Empresa / cliente', 'maxlength="90" placeholder="Ex.: Mercadinho Bom Preço"', 'md:col-span-2'),
    f('cnpj', 'CNPJ (opcional)', 'maxlength="18" inputmode="numeric" placeholder="00.000.000/0000-00"'),
    f('responsavel', 'Responsável na Conser', 'maxlength="60" placeholder="Seu nome"'),
  ].join('');
}

const TEXTO_REGIME = {
  rg: ['Lucro Presumido ou Lucro Real', 'Empresa fora do Simples (regime regular)'],
  sn: ['Simples Nacional', 'Empresa optante pelo Simples'],
};
function renderAbas() {
  document.querySelectorAll('.aba').forEach((b) => {
    const ativo = b.dataset.modo === S.modo;
    const [titulo, sub] = TEXTO_REGIME[b.dataset.modo];
    b.className = `aba flex items-center gap-3 rounded border-2 px-3 py-2.5 text-left transition-colors ${ativo ? 'border-navy-700 bg-navy-50' : 'border-slate-200 bg-white hover:border-navy-300'}`;
    b.innerHTML = `<span class="flex h-4 w-4 flex-none items-center justify-center rounded-full border-2 ${ativo ? 'border-navy-700' : 'border-slate-400'}">${ativo ? '<span class="h-2 w-2 rounded-full bg-navy-700"></span>' : ''}</span>
      <span><span class="block text-sm font-semibold text-navy-900">${titulo}</span><span class="block text-xs text-slate-500">${sub}</span></span>`;
    b.setAttribute('aria-selected', ativo);
  });
}

// ============================================================ render: operação
// Campos com termo técnico ganham o botão "?" (explicação em ajuda.js).
const AJUDA_CAMPO = {
  ano: 'ano', tpDoc: 'tpDoc', hojeICMS: 'icmsHoje', hojeISS: 'issHoje', hojeRegime: 'pisCofinsHoje', cAtivSN: 'atividadeSN',
  hojeDAS: 'hojeDAS', hojePartilhaPC: 'partilhaPC', hojePartilhaICMSISS: 'partilhaICMS', pCBSSN: 'pCBSSN', pIBSSN: 'pIBSSN',
};
function campoCab(k, rotulo, html, col = '') {
  const err = errosLocais[`cab:${k}`];
  return `<div class="${col}"><label class="rotulo" for="cab-${k}">${rotulo}${botaoAjuda(AJUDA_CAMPO[k])}</label>${html.replace('class="campo"', `class="campo${err ? ' campo-erro' : ''}"`)}${err ? `<p class="mt-1 text-xs text-red-700">${esc(err)}</p>` : ''}</div>`;
}
const inp = (k, v, attrs = '') => `<input id="cab-${k}" data-cab="${k}" class="campo" value="${esc(v)}" ${attrs}>`;
const sel = (k, v, ops) => `<select id="cab-${k}" data-cab="${k}" class="campo">${ops.map(([val, t]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const OPS_ENTE = [['', 'Não é venda para o governo'], ['1', 'União'], ['2', 'Estado'], ['3', 'Distrito Federal'], ['4', 'Município']];
const OPS_DESTINO = [['55', 'Outra empresa (nota fiscal NF-e)'], ['65', 'Consumidor final (cupom NFC-e)']];
const ANOS = [2026, 2027, 2028];
function campoAno(c) {
  const a = Number(String(c.data).slice(0, 4));
  const base = S.modo === 'sn' ? ANOS.filter((y) => y >= 2027) : ANOS; // o Simples só calcula a partir de 2027
  const anos = base.includes(a) ? base : [...base, a].sort();
  return `<select id="cab-ano" data-ano class="campo">${anos.map((y) => `<option value="${y}" ${y === a ? 'selected' : ''}>${y}${y === 2026 ? ' (ano de teste)' : ''}</option>`).join('')}</select>`;
}
const detalhes = (id, resumo, corpo, classe = '') => `
  <details data-lembrar="${id}" class="${classe}" ${abertos.has(id) ? 'open' : ''}>
    <summary class="cursor-pointer select-none text-xs font-medium text-copper-700">${resumo}</summary>
    <div class="mt-2">${corpo}</div>
  </details>`;

// Situação da empresa no Simples (CRT e regime do IBS/CBS juntos, em linguagem do dia a dia)
const SITUACAO_SN = [['1|', 'Simples Nacional (CRT 1)'], ['2|', 'Excesso de sublimite (CRT 2)'], ['3|2', 'Recolhe CBS/IBS por fora do Simples (CRT 3)']];

// ------------------------------------------------------------ Simples: CBS do DAS a partir do DAS de hoje
const numBR = (v) => { const s = valorBR(v); return /^\d{1,13}(\.\d{1,6})?$/.test(s) ? Number(s) : null; };
const pctTela = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
/** CBS dentro do DAS = alíquota efetiva × parte de PIS + Cofins (a CBS ocupa o lugar do PIS e da Cofins no DAS). */
function cbsDoDas(c) {
  const ef = numBR(c.hojeDAS), pc = numBR(c.hojePartilhaPC);
  return ef !== null && pc !== null && ef <= 100 && pc <= 100 ? Math.round(ef * pc * 100) / 10000 : null;
}
function textoCbsDoDas(c) {
  const v = cbsDoDas(c);
  return v === null
    ? 'Preencha o DAS de hoje acima e o sistema calcula a CBS. Ou digite o valor.'
    : c.pCBSSNAuto ? `Calculada: ${pctTela(numBR(c.hojeDAS))}% × ${pctTela(numBR(c.hojePartilhaPC))}% = ${pctTela(v)}%.` : `Pelo DAS de hoje seria ${pctTela(v)}%.`;
}
/** Preenche a CBS do DAS quando está em branco ou foi o sistema que preencheu. */
function preencherCbsDoDas() {
  const c = cur().cab;
  if (S.modo !== 'sn' || !(vazio(c.pCBSSN) || c.pCBSSNAuto)) return;
  const v = cbsDoDas(c);
  if (v === null) return;
  c.pCBSSN = pctTela(v); c.pCBSSNAuto = true;
  const el = document.getElementById('cab-pCBSSN');
  if (el) { el.value = c.pCBSSN; el.classList.remove('campo-erro'); }
  delete errosLocais['cab:pCBSSN'];
}
function dasDoMes() {
  const val = (id) => numBR(document.getElementById(id)?.value);
  const rec = val('das-receita'), tot = val('das-total'), pc = val('das-pc'), icms = val('das-icms');
  const msg = document.getElementById('msg-das-mes');
  if (!rec || !tot || pc === null || tot > rec || pc > tot || (icms ?? 0) > tot) {
    msg.innerHTML = '<span class="text-red-700">Preencha a receita do mês, o total do DAS e o PIS + Cofins (o ICMS/ISS é opcional). O DAS não pode ser maior que a receita.</span>';
    return;
  }
  const c = cur().cab;
  const r4 = (n) => pctTela(Math.round(n * 10000) / 10000);
  c.hojeDAS = r4((tot / rec) * 100);
  c.hojePartilhaPC = r4((pc / tot) * 100);
  if (icms !== null) c.hojePartilhaICMSISS = r4((icms / tot) * 100);
  if (vazio(c.pCBSSN) || c.pCBSSNAuto) { c.pCBSSN = ''; c.pCBSSNAuto = false; }
  preencherCbsDoDas();
  salvar();
  renderCabecalho().then(() => { renderComparativo(); const m = document.getElementById('msg-das-mes'); if (m) m.innerHTML = '<span class="text-emerald-800">Percentuais preenchidos.</span>'; });
}

async function renderCabecalho() {
  const c = cur().cab;
  const comAliq = ano() >= 2027;
  let html;
  if (S.modo === 'rg') {
    const muns = await carregarMunicipios(c.uf);
    const campoMun = muns.length
      ? sel('municipio', c.municipio, muns.map((m) => [codMun(m), nomeMun(m)]))
      : inp('municipio', c.municipio, 'inputmode="numeric" placeholder="Código IBGE"');
    html = [
      campoCab('ano', 'Ano da venda', campoAno(c)),
      campoCab('uf', 'Estado', sel('uf', c.uf, UFS.map((u) => [u, u]))),
      campoCab('municipio', 'Cidade da empresa', campoMun, 'col-span-2'),
      campoCab('tpDoc', 'Para quem a empresa vende?', sel('tpDoc', c.tpDoc, OPS_DESTINO), 'col-span-2'),
      `<div id="box-hoje" class="col-span-2 rounded border p-3 md:col-span-6 ${vazio(c.hojeICMS) && vazio(c.hojeISS) ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}">
        <p class="rotulo">Impostos de hoje <span class="font-normal text-slate-500">· itens importados da nota já trazem os valores exatos</span></p>
        <div class="grid grid-cols-2 gap-3 md:grid-cols-6">
          ${campoCab('hojeICMS', 'ICMS hoje (%)', inp('hojeICMS', c.hojeICMS, 'inputmode="decimal" maxlength="6" placeholder="Ex.: 18"'))}
          ${campoCab('hojeISS', 'ISS hoje (%)', inp('hojeISS', c.hojeISS, 'inputmode="decimal" maxlength="6" placeholder="Ex.: 5"'))}
          ${campoCab('hojeRegime', 'PIS e Cofins hoje', sel('hojeRegime', c.hojeRegime, [...Object.entries(REGIMES_HOJE).map(([k, r]) => [k, r.rotulo]), ['', 'Não comparar PIS/Cofins']]), 'col-span-2 md:col-span-4')}
        </div>
        <span class="ajuda">Informe o ICMS dos produtos ou o ISS dos serviços (0 se não houver). Ele sai da base da CBS/IBS e entra no comparativo e na projeção.</span>
      </div>`,
      `<div class="col-span-2 md:col-span-6">${detalhes('op-mais', `Mais opções da operação ${comAliq ? `<span class="font-normal text-slate-500">· alíquotas: CBS ${aliqBR(c.aliqCbs)}%, IBS ${aliqBR(c.aliqIbsUf)}% + ${aliqBR(c.aliqIbsMun)}%</span>` : ''}`, `
        <div class="grid grid-cols-2 gap-3 rounded border border-slate-200 p-3 md:grid-cols-6">
          ${campoCab('data', 'Data exata da venda', inp('data', c.data, 'type="date"'))}
          ${campoCab('tpEnteGov', 'Venda para o governo?', sel('tpEnteGov', c.tpEnteGov, OPS_ENTE))}
          ${comAliq ? `
            ${campoCab('aliqCbs', 'CBS padrão (%)', inp('aliqCbs', c.aliqCbs, 'inputmode="decimal"'))}
            ${campoCab('aliqIbsUf', 'IBS estadual padrão (%)', inp('aliqIbsUf', c.aliqIbsUf, 'inputmode="decimal"'))}
            ${campoCab('aliqIbsMun', 'IBS municipal padrão (%)', inp('aliqIbsMun', c.aliqIbsMun, 'inputmode="decimal"'))}` : ''}
        </div>`)}</div>`,
    ].join('');
    $('#dica-cabecalho').textContent = comAliq
      ? 'A partir de 2027 a CBS passa a valer de verdade. Como as alíquotas oficiais ainda não saíram, a simulação usa as de "Mais opções" (iguais ao exemplo oficial da Receita).'
      : '2026 é o ano de teste da reforma: a calculadora usa as alíquotas oficiais de teste (CBS de 0,9% e IBS de 0,1%).';
  } else {
    const atividades = await carregarAtividades(c.data, c.tpDoc);
    const opsAtiv = [['', 'Escolha a atividade…'], ...atividades.map((a) => [a.codigo, `${a.codigo} · ${resumir(a.descricao, 85)}${a.rotuloCurtoAnexo ? ` (Anexo ${a.rotuloCurtoAnexo})` : ''}`])];
    const situacao = `${c.CRT}|${c.tpRegimeIBSCBS || ''}`;
    const muns = comAliq ? await carregarMunicipios(c.uf) : [];
    const campoMun = muns.length
      ? sel('municipio', c.municipio, muns.map((m) => [codMun(m), nomeMun(m)]))
      : inp('municipio', c.municipio, 'inputmode="numeric" placeholder="Código IBGE"');
    html = [
      campoCab('ano', 'Ano da venda', campoAno(c)),
      campoCab('tpDoc', 'Para quem a empresa vende?', sel('tpDoc', c.tpDoc, OPS_DESTINO), 'col-span-2'),
      campoCab('cAtivSN', 'Atividade no Simples', sel('cAtivSN', c.cAtivSN, opsAtiv), 'col-span-2 md:col-span-3'),
      `<div id="box-das" class="col-span-2 rounded border p-3 md:col-span-6 ${vazio(c.hojeDAS) || vazio(c.hojePartilhaPC) ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}">
        <p class="rotulo">DAS de hoje <span class="font-normal text-slate-500">· do extrato do PGDAS-D do último mês</span></p>
        <div class="grid grid-cols-2 gap-3 md:grid-cols-6">
          ${campoCab('hojeDAS', 'Alíquota efetiva do DAS (%)', inp('hojeDAS', c.hojeDAS, 'inputmode="decimal" maxlength="7" placeholder="Ex.: 7,3"'), 'col-span-2')}
          ${campoCab('hojePartilhaPC', 'Parte de PIS + Cofins no DAS (%)', inp('hojePartilhaPC', c.hojePartilhaPC, 'inputmode="decimal" maxlength="7" placeholder="Ex.: 15,5"'), 'col-span-2')}
          ${campoCab('hojePartilhaICMSISS', 'Parte de ICMS ou ISS no DAS (%)', inp('hojePartilhaICMSISS', c.hojePartilhaICMSISS, 'inputmode="decimal" maxlength="7" placeholder="Ex.: 34"'), 'col-span-2')}
        </div>
        ${detalhes('das-mes', 'Não sabe os percentuais? Calcule pelo DAS do mês', `
          <div class="grid grid-cols-2 gap-3 rounded border border-slate-200 bg-white p-3 md:grid-cols-4">
            <div><label class="rotulo" for="das-receita">Receita do mês (R$)</label><input id="das-receita" class="campo text-right" inputmode="decimal" placeholder="Ex.: 50.000,00"></div>
            <div><label class="rotulo" for="das-total">Valor total do DAS (R$)</label><input id="das-total" class="campo text-right" inputmode="decimal" placeholder="Ex.: 2.000,00"></div>
            <div><label class="rotulo" for="das-pc">PIS + Cofins no DAS (R$)</label><input id="das-pc" class="campo text-right" inputmode="decimal" placeholder="Ex.: 310,00"></div>
            <div><label class="rotulo" for="das-icms">ICMS ou ISS no DAS (R$)</label><input id="das-icms" class="campo text-right" inputmode="decimal" placeholder="Ex.: 680,00"></div>
            <div class="col-span-2 flex flex-wrap items-center gap-2 md:col-span-4">
              <button type="button" data-acao="das-mes" class="btn-sec">Preencher os percentuais</button>
              <span id="msg-das-mes" class="text-xs text-slate-600">Os valores estão no extrato do PGDAS-D ou na própria guia do DAS (composição por tributo).</span>
            </div>
          </div>`, 'mt-2')}
      </div>`,
      campoCab('pCBSSN', 'CBS dentro do DAS a partir de 2027 (%)',
        `${inp('pCBSSN', c.pCBSSN, 'inputmode="decimal" placeholder="Ex.: 0,62"')}<span id="ajuda-pCBSSN" class="ajuda">${textoCbsDoDas(c)}</span>`, 'col-span-2 md:col-span-3'),
      campoCab('pIBSSN', 'IBS dentro do DAS em 2027 e 2028 (%)',
        `${inp('pIBSSN', c.pIBSSN, 'inputmode="decimal" placeholder="0"')}<span class="ajuda">Na dúvida, deixe 0.</span>`, 'col-span-2 md:col-span-3'),
      `<div class="col-span-2 md:col-span-6">${detalhes('op-mais', `Mais opções da operação ${comAliq ? `<span class="font-normal text-slate-500">· por fora do DAS: CBS ${aliqBR(c.aliqCbs)}%, IBS ${aliqBR(c.aliqIbsUf)}% + ${aliqBR(c.aliqIbsMun)}%</span>` : ''}`, `
        <div class="grid grid-cols-2 gap-3 rounded border border-slate-200 p-3 md:grid-cols-6">
          ${campoCab('data', 'Data exata da venda', inp('data', c.data, 'type="date"'))}
          <div class="col-span-2">${campoCab('situacao', 'Situação da empresa', `<select id="cab-situacao" data-situacao class="campo">${SITUACAO_SN.map(([v, t]) => `<option value="${v}" ${v === situacao ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}</div>
          <div class="col-span-2">${campoCab('tpEnteGov', 'Venda para o governo?', sel('tpEnteGov', c.tpEnteGov, OPS_ENTE))}</div>
          ${comAliq ? `
          <p class="col-span-2 text-xs text-slate-600 md:col-span-6">Para comparar com <b>recolher CBS e IBS por fora do DAS</b> (regime regular), a partir de 2027:</p>
          ${campoCab('uf', 'Estado', sel('uf', c.uf, UFS.map((u) => [u, u])))}
          ${campoCab('municipio', 'Cidade da empresa', campoMun, 'col-span-2')}
          ${campoCab('aliqCbs', 'CBS por fora (%)', inp('aliqCbs', c.aliqCbs, 'inputmode="decimal"'))}
          ${campoCab('aliqIbsUf', 'IBS estadual por fora (%)', inp('aliqIbsUf', c.aliqIbsUf, 'inputmode="decimal"'))}
          ${campoCab('aliqIbsMun', 'IBS municipal por fora (%)', inp('aliqIbsMun', c.aliqIbsMun, 'inputmode="decimal"'))}` : ''}
        </div>`)}</div>`,
    ].join('');
    $('#dica-cabecalho').textContent = 'A atividade e as alíquotas efetivas valem para todos os itens. Se algum item for diferente, ajuste em "Mais opções" do próprio item.';
  }
  $('#cabecalho').innerHTML = html;
}

// ============================================================ render: itens
const temIS = new Set(); // NCMs com Imposto Seletivo vistos na tela

function errosDoItem(i) {
  return Object.entries(errosLocais).filter(([k]) => k.startsWith(`${i}:`)).map(([, v]) => v);
}
const campoItem = (i, k, rotulo, v, attrs = '', col = '') => {
  const err = errosLocais[`${i}:${k}`];
  return `<div class="${col}"><label class="rotulo" for="it-${i}-${k}">${rotulo}</label><input id="it-${i}-${k}" data-i="${i}" data-k="${k}" value="${esc(v)}" class="campo${err ? ' campo-erro' : ''}" ${attrs}></div>`;
};

function seloItem(i) {
  if (!resultado || resultado.modo !== S.modo) return '';
  const r = resultado.porOriginal?.[i];
  if (!r) return resultado.soValidos ? '<span class="selo bg-slate-100 text-slate-500">fora do recálculo</span>' : '';
  const e = infoEstado(r.estado);
  return e.valido ? '' : `<span class="selo ${e.cor}">${esc(e.rotulo)}</span>`; // item calculado não precisa de selo
}

async function blocoTratamento(i, it) {
  let t;
  try { t = await tratamentosPara(tipoItem(it), codigoItem(it), cur().cab.data); } catch { t = null; }
  if (!t) return '<p class="mt-2 text-xs text-red-700">Não consegui consultar a lista oficial agora. Dá para calcular mesmo assim.</p>';
  const { opcoes, condicionais } = t;
  const conhecidas = [...opcoes, ...condicionais];
  const extra = conhecidas.some((o) => o.cClassTrib === it.cClassTrib) ? []
    : [{ cClassTrib: it.cClassTrib, rotulo: 'Código informado manualmente', detalhe: tratamentoTexto(it.cClassTrib) || 'ver "Mais opções"' }];
  const reducoes = opcoes.length - 1;
  const nota = reducoes === 0 ? 'Sem redução na lista oficial: alíquota cheia.'
    : reducoes === 1 ? 'Item com benefício na lista oficial, já escolhido.'
      : 'Mais de um benefício possível: escolhi o de maior redução. Confira.';
  const opcao = (o) => `<option value="${esc(o.cClassTrib)}" ${o.cClassTrib === it.cClassTrib ? 'selected' : ''}>${esc(o.rotulo)} · ${esc(o.detalhe)} (${esc(o.cClassTrib)})</option>`;
  return `
    <div class="mt-3">
      <label class="rotulo" for="trat-${i}">Tratamento tributário (benefício na reforma)${botaoAjuda('tratamento')}</label>
      <select id="trat-${i}" data-trat="${i}" class="campo">
        ${[...opcoes, ...extra].map(opcao).join('')}
        ${condicionais.length ? `<optgroup label="Só se a empresa se enquadrar na condição">${condicionais.map(opcao).join('')}</optgroup>` : ''}
      </select>
      <span class="ajuda">${nota}</span>
    </div>`;
}

/** Descrição oficial curta de um cClassTrib (dados abertos). */
function tratamentoTexto(cClassTrib) {
  for (const c of cache.csts[cur().cab.data] || []) {
    const ct = (c.classificacoesTributarias || []).find((x) => x.codigo === cClassTrib);
    if (ct) return resumir(ct.descricao, 70);
  }
  return '';
}

function blocoSeletivo(i, it) {
  if (!it.temIS) return '';
  if (S.modo === 'sn') {
    return `<div class="mt-3 grid gap-3 rounded border border-amber-300 bg-amber-50 p-3 sm:grid-cols-[1fr_11rem]">
      <p class="text-sm text-amber-900"><b>Produto com Imposto Seletivo.</b> No Simples, a calculadora usa o valor do Seletivo já calculado para a venda (fica fora da base da CBS/IBS).</p>
      ${campoItem(i, 'valorIS', 'Seletivo já calculado (R$)', it.valorIS, 'inputmode="decimal" placeholder="0,00"')}
    </div>`;
  }
  if (ano() < 2027) return '<p class="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">Produto com Imposto Seletivo, que só começa em 2027. Em 2026 ele não entra na conta.</p>';
  return `<div class="mt-3 grid gap-3 rounded border border-amber-300 bg-amber-50 p-3 sm:grid-cols-[1fr_11rem_11rem]">
    <p class="text-sm text-amber-900"><b>Produto com Imposto Seletivo</b> (bebidas, cigarros, veículos…). As alíquotas ainda serão definidas em lei: informe a que deseja simular. O Seletivo entra na base da CBS e do IBS.</p>
    ${campoItem(i, 'aliqIS', 'Alíquota do Seletivo (%)', it.aliqIS, 'inputmode="decimal" placeholder="Ex.: 10"')}
    ${campoItem(i, 'aliqISAdRem', 'Valor fixo por unidade (R$)', it.aliqISAdRem, 'inputmode="decimal" placeholder="opcional"')}
  </div>`;
}

function blocoMaisOpcoes(i, it) {
  const rg = S.modo === 'rg';
  const comAliq = ano() >= 2027;
  const c = cur().cab;
  const corpo = `
    <div class="grid grid-cols-2 gap-3 rounded border border-slate-200 p-3 md:grid-cols-6">
      ${campoItem(i, 'quantidade', 'Quantidade', it.quantidade, 'inputmode="decimal"')}
      ${campoItem(i, 'unidade', 'Unidade', it.unidade, 'maxlength="6" placeholder="UN, KG…"')}
      ${campoItem(i, 'cClassTrib', 'Código do tratamento (cClassTrib)', it.cClassTrib, 'maxlength="6" inputmode="numeric" list="dl-cclasstrib-todos" data-redesenha', 'col-span-2')}
      ${rg && comAliq ? `
        ${campoItem(i, 'aliqCbs', 'CBS deste item (%)', it.aliqCbs, `inputmode="decimal" placeholder="padrão ${aliqBR(c.aliqCbs)}"`)}
        ${campoItem(i, 'aliqIbsUf', 'IBS UF deste item (%)', it.aliqIbsUf, `inputmode="decimal" placeholder="padrão ${aliqBR(c.aliqIbsUf)}"`)}
        ${campoItem(i, 'aliqIbsMun', 'IBS mun. deste item (%)', it.aliqIbsMun, `inputmode="decimal" placeholder="padrão ${aliqBR(c.aliqIbsMun)}"`)}` : ''}
      ${rg ? `
        <p class="rotulo col-span-2 mt-1 md:col-span-6">Impostos de hoje deste item, em R$ <span class="font-normal text-slate-500">· em branco, usa os percentuais da seção 2</span></p>
        ${campoItem(i, 'valorVenda', 'Valor da venda', it.valorVenda, 'inputmode="decimal" placeholder="= valor do item"')}
        ${campoItem(i, 'hojePIS', 'PIS', it.hojePIS, 'inputmode="decimal"')}
        ${campoItem(i, 'hojeCofins', 'Cofins', it.hojeCofins, 'inputmode="decimal"')}
        ${campoItem(i, 'hojeICMS', 'ICMS', it.hojeICMS, 'inputmode="decimal"')}
        ${campoItem(i, 'hojeISS', 'ISS', it.hojeISS, 'inputmode="decimal"')}
        ${campoItem(i, 'hojeIPI', 'IPI', it.hojeIPI, 'inputmode="decimal"')}` : ''}
      ${!rg ? `
        ${campoItem(i, 'cAtivSN', 'Atividade deste item', it.cAtivSN, `maxlength="2" inputmode="numeric" placeholder="padrão ${esc(c.cAtivSN || '—')}"`)}
        ${campoItem(i, 'pCBSSN', 'CBS efetiva deste item (%)', it.pCBSSN, `inputmode="decimal" placeholder="padrão ${aliqBR(c.pCBSSN) || '—'}"`)}
        ${campoItem(i, 'pIBSSN', 'IBS efetivo deste item (%)', it.pIBSSN, `inputmode="decimal" placeholder="padrão ${aliqBR(c.pIBSSN) || '—'}"`)}` : ''}
    </div>
    <p class="ajuda">Deixe em branco para usar o padrão da operação. O CST é o começo do código de tratamento (${esc(String(it.cClassTrib || '').slice(0, 3) || '—')}).</p>`;
  return detalhes(`mais-${i}`, 'Mais opções do item', corpo, 'mt-2');
}

// Regime regular: o valor digitado é o da venda (com ICMS/ISS dentro); o de item da nota já é a base.
const ROTULO_VALOR = { venda: 'Valor da venda (R$)', nota: 'Base da nota (R$)', sn: 'Receita da venda (R$)' };

/**
 * Itens importados da nota guardam a base do ano em que foram importados. Mudou o ano, a base acompanha:
 * volta para ela o ICMS/ISS (2033) ou o PIS/Cofins (saindo de 2026), com os valores da própria nota.
 */
let anoDaData = null;
function reajustarBasesDaNota(anoAntes) {
  const novo = ano();
  if (S.modo !== 'rg' || !anoAntes || anoAntes === novo || !(novo >= 2026)) return;
  for (const it of cur().itens) {
    if (!it.origemBase || !RE_VALOR.test(valorBR(it.baseCalculo))) continue;
    const { h } = impostosHoje(it, it.baseCalculo, cur().cab);
    const base = baseNoAno(valorBR(it.baseCalculo), anoAntes, novo, h, novo <= 2032 ? 1 : 0);
    it.baseCalculo = valorTela(base);
    it.origemBase = `${it.origemBase.replace(/ · base ajustada para d{4}$/, '')} · base ajustada para ${novo}`;
  }
}

async function renderItens() {
  const m = cur();
  await carregarIndice().catch(() => null);
  montarDatalist(await carregarCsts(m.cab.data));
  const cards = await Promise.all(m.itens.map(async (it, i) => {
    const tipo = tipoItem(it);
    const entrada = tipo ? await acharPorCodigo(tipo, codigoItem(it)).catch(() => null) : null;
    if (entrada?.is && !it.temIS) { it.temIS = true; salvar(); }
    if (entrada?.is) temIS.add(entrada.codigo);
    const erros = errosDoItem(i);
    const chip = tipo
      ? `<div data-ancora-ajuda class="mt-1 flex items-start gap-2 text-xs text-slate-600">
           <span class="flex-none rounded bg-slate-100 px-1.5 py-0.5 font-mono">${tipo === 'produto' ? 'NCM' : 'NBS'} ${esc(formatarCodigo(tipo, codigoItem(it)))}</span>${botaoAjuda('ncm')}
           <span class="line-clamp-2">${entrada ? esc(rotuloIndice(entrada)) : '<span class="text-red-700">código não encontrado na tabela oficial</span>'}</span>
           <button data-trocar="${i}" class="flex-none text-copper-700 underline">trocar</button>
         </div>`
      : '<span class="ajuda">Digite o nome (ex.: "queijo", "corte de cabelo") ou o código NCM/NBS e escolha na lista.</span>';
    return `
      <article id="item-${i}" class="rounded border ${erros.length ? 'border-red-300' : 'border-slate-200'} p-3">
        <div class="grid items-start gap-3 sm:grid-cols-[1fr_11rem_auto]">
          <div>
            <label class="rotulo" for="busca-${i}">${i + 1}. Produto ou serviço${botaoAjuda('produto')} ${seloItem(i)}</label>
            <div class="relative">
              <input id="busca-${i}" data-i="${i}" data-k="descricao" data-busca="${i}" value="${esc(it.descricao)}" autocomplete="off" maxlength="120"
                class="campo${errosLocais[`${i}:descricao`] ? ' campo-erro' : ''}" placeholder="Ex.: queijo de coalho, arroz, consulta médica, 0406.10.90">
              <div id="sug-${i}" class="absolute left-0 right-0 top-full z-30 mt-1 hidden max-h-80 overflow-auto rounded border border-slate-200 bg-white shadow-lg"></div>
            </div>
            ${chip}
          </div>
          <div>
            <label class="rotulo" for="valor-${i}">${S.modo === 'sn' ? ROTULO_VALOR.sn : it.origemBase ? ROTULO_VALOR.nota : ROTULO_VALOR.venda}${botaoAjuda(S.modo === 'sn' ? 'receita' : it.origemBase ? 'baseNota' : 'valorVenda')}</label>
            <input id="valor-${i}" data-i="${i}" data-k="baseCalculo" data-valor="${i}" value="${esc(it.baseCalculo)}" inputmode="decimal" maxlength="22"
              class="campo text-right${errosLocais[`${i}:baseCalculo`] ? ' campo-erro' : ''}" placeholder="0,00">
          </div>
          <button data-remover="${i}" class="self-end pb-2 text-xs text-slate-500 hover:text-red-700" title="Remover este item">Remover</button>
        </div>
        ${it.origemBase ? `<p id="origem-${i}" class="mt-1 text-[11px] text-slate-500">Base calculada pela Receita a partir da nota: ${esc(it.origemBase)}.</p>` : ''}
        ${blocoSeletivo(i, it)}
        ${tipo ? await blocoTratamento(i, it) : ''}
        ${blocoMaisOpcoes(i, it)}
        ${erros.length ? `<ul class="mt-2 space-y-1">${[...new Set(erros)].map((e) => `<li class="rounded bg-red-50 px-2 py-1 text-sm text-red-800">${esc(e)}</li>`).join('')}</ul>` : ''}
      </article>`;
  }));
  $('#itens').innerHTML = cards.join('');
  $('#dica-itens').textContent = S.modo === 'sn'
    ? 'Importe o XML da nota, cole da planilha ou digite. No Simples, a calculadora oficial ainda só calcula mercadorias (NF-e e NFC-e).'
    : 'Importe o XML da nota, cole da planilha ou digite. O sistema sugere o tratamento de cada item pela lista oficial da Receita.';
}

async function renderTudo() {
  renderCliente();
  renderAbas();
  await renderCabecalho();
  await renderItens();
  renderCompras();
  renderResultado();
}

// ============================================================ busca de produto
let timerBusca = null;
const sugestoesAtuais = {}; // i -> [{tipo, codigo, nome, titulo}]

let ultimaBusca = 0;
async function mostrarSugestoes(i, texto) {
  const box = document.getElementById(`sug-${i}`);
  if (!box) return;
  const minha = ++ultimaBusca;
  let achados;
  try {
    achados = await buscar(texto, 8, { soProdutos: S.modo === 'sn' });
  } catch {
    box.innerHTML = '<p class="p-3 text-sm text-red-700">Não consegui carregar a lista de produtos. Confira a conexão e digite de novo.</p>';
    box.classList.remove('hidden');
    return;
  }
  // Resposta de uma busca antiga (digitação rápida): descarta para não sobrescrever a atual.
  if (minha !== ultimaBusca || !document.getElementById(`sug-${i}`)) return;
  const { atalhos, resultados } = achados;
  const ops = [
    ...atalhos.map((a) => ({ tipo: a.tipo, codigo: a.codigo, nome: a.nome, titulo: a.nome, sub: 'mais usado' })),
    ...resultados.filter((r) => !atalhos.some((a) => a.codigo === r.codigo)).map((r) => ({ tipo: r.tipo, codigo: r.codigo, nome: '', titulo: rotuloIndice(r), sub: r.is ? 'tem Imposto Seletivo' : '' })),
  ];
  sugestoesAtuais[i] = ops;
  if (!ops.length) {
    box.innerHTML = String(texto).trim().length >= 3 ? '<p class="p-3 text-sm text-slate-500">Nada encontrado. Tente outra palavra (ex.: "queijo" em vez de "queijinho") ou o código da nota.</p>' : '';
    box.classList.toggle('hidden', !box.innerHTML);
    return;
  }
  box.innerHTML = ops.map((o, k) => `
    <button type="button" data-sug="${k}" data-i="${i}" class="sug block w-full border-b border-slate-100 px-3 py-2 text-left text-sm hover:bg-copper-50 focus:bg-copper-50 focus:outline-none">
      <span class="line-clamp-2 text-slate-800">${esc(o.titulo)}</span>
      <span class="text-xs text-slate-500">${o.tipo === 'produto' ? 'Produto · NCM' : 'Serviço · NBS'} ${esc(formatarCodigo(o.tipo, o.codigo))}${o.sub ? ` · <b class="text-copper-700">${o.sub}</b>` : ''}</span>
    </button>`).join('');
  box.classList.remove('hidden');
}
const esconderSugestoes = (i) => document.getElementById(`sug-${i}`)?.classList.add('hidden');

/** Aplica um produto/serviço ao item: código, tratamento sugerido e Seletivo. */
async function aplicarCodigo(it, tipo, codigo) {
  if (tipo === 'produto') { it.ncm = codigo; it.nbs = ''; } else { it.nbs = codigo; it.ncm = ''; }
  const entrada = await acharPorCodigo(tipo, codigo).catch(() => null);
  it.temIS = !!entrada?.is;
  const t = await tratamentosPara(tipo, codigo, cur().cab.data).catch(() => null);
  it.cClassTrib = t?.opcoes?.[0]?.cClassTrib || '000001';
  return entrada;
}

async function escolherSugestao(i, k) {
  const o = sugestoesAtuais[i]?.[k];
  if (!o) return;
  const it = cur().itens[i];
  const digitado = String(it.descricao || '').trim();
  const ultimo = o.titulo.split(' › ').pop();
  if (o.nome) it.descricao = o.nome;
  else if (!digitado || /^\d[\d.\s-]*$/.test(digitado)) it.descricao = resumir(/^outr[oa]s$/i.test(ultimo) ? o.titulo.split(' › ')[0] : ultimo, 60);
  else it.descricao = digitado.charAt(0).toUpperCase() + digitado.slice(1);
  await aplicarCodigo(it, o.tipo, o.codigo);
  Object.keys(errosLocais).filter((x) => x.startsWith(`${i}:`)).forEach((x) => delete errosLocais[x]);
  salvar();
  await renderItens();
  document.getElementById(it.temIS && S.modo === 'rg' && ano() >= 2027 ? `it-${i}-aliqIS` : `valor-${i}`)?.focus();
}

// ============================================================ importar XML / colar planilha
const msgImport = (html) => { $('#msg-import').innerHTML = html; };
const soItemVazio = () => cur().itens.length === 1 && !tipoItem(cur().itens[0]) && vazio(cur().itens[0].descricao) && vazio(cur().itens[0].baseCalculo);

/** Executa tarefas assíncronas com no máximo n ao mesmo tempo. */
async function emLotes(lista, n, fn) {
  const saida = new Array(lista.length);
  let prox = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (prox < lista.length) { const k = prox++; saida[k] = await fn(lista[k], k); }
  }));
  return saida;
}

let importando = false;
async function importarXmls(arquivos) {
  if (importando) return; // um clique/arraste de cada vez
  importando = true;
  try { await importarXmlsAgora(arquivos); } finally { importando = false; }
}

async function importarXmlsAgora(arquivos) {
  const todosArquivos = [...arquivos];
  const lista = todosArquivos.filter((f) => /\.xml$/i.test(f.name) || f.type.includes('xml'));
  if (!lista.length) { msgImport('<span class="text-red-700">Escolha arquivos .xml de NF-e ou NFC-e.</span>'); return; }
  const falhas = [];
  if (lista.length > LIMITES.arquivos) falhas.push(`${lista.length - LIMITES.arquivos} arquivo(s) além do limite de ${LIMITES.arquivos} por vez`);
  msgImport(`Lendo ${Math.min(lista.length, LIMITES.arquivos)} arquivo(s)…`);
  const notas = [];
  let totalItens = 0;
  for (const f of lista.slice(0, LIMITES.arquivos)) {
    const nome = esc(resumir(f.name, 60));
    if (f.size > LIMITES.bytesPorArquivo) { falhas.push(`${nome}: arquivo grande demais para uma nota fiscal`); continue; }
    try {
      const nota = lerNFe(await f.text());
      if (totalItens + nota.itens.length > LIMITES.itens) { falhas.push(`${nome}: passaria do limite de ${LIMITES.itens} itens por importação`); continue; }
      totalItens += nota.itens.length;
      notas.push({ arquivo: f.name, ...nota });
    } catch (e) { falhas.push(`${nome}: ${esc(e.message)}`); }
  }
  if (!notas.length) { msgImport(`<span class="text-red-700">Nenhuma nota lida. ${falhas.join('; ')}</span>`); return; }

  // A primeira nota define a empresa quando a simulação ainda está vazia.
  const n0 = notas[0];
  const vazia = soItemVazio();
  const avisos = [];
  if (vazia) {
    const modoNota = n0.crt === '3' ? 'rg' : 'sn';
    if (modoNota !== S.modo) { S.modo = modoNota; resultado = null; }
    const c = cur().cab;
    if (S.modo === 'rg') { if (n0.uf) c.uf = n0.uf; if (/^\d{7}$/.test(n0.cMun)) c.municipio = n0.cMun; }
    if (n0.mod === '55' || n0.mod === '65') c.tpDoc = n0.mod;
    if (S.modo === 'sn') {
      if (n0.crt === '2') { c.CRT = '2'; c.tpRegimeIBSCBS = ''; }
      if (vazio(c.cAtivSN)) { c.cAtivSN = '01'; avisos.push('Atividade preenchida como 01 (revenda/venda de mercadorias); confira em "Atividade no Simples".'); }
    }
    if (vazio(S.cliente.nome) && n0.emitente) S.cliente.nome = n0.emitente;
    if (vazio(S.cliente.cnpj) && /^\d{14}$/.test(n0.cnpj)) S.cliente.cnpj = n0.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    cur().itens = [];
  } else if ((n0.crt === '3') !== (S.modo === 'rg')) {
    avisos.push(`A nota é de empresa ${n0.crt === '3' ? 'do regime regular' : 'do Simples'}, mas a simulação está em "${TEXTO_REGIME[S.modo][0]}". Os itens entraram mesmo assim.`);
  }

  const detalhesNotas = notas.flatMap((n) => n.itens.map((d) => ({ n, d })));
  msgImport(`Calculando a base de ${detalhesNotas.length} item(ns) pela calculadora oficial…`);
  const a = ano();
  const novos = await emLotes(detalhesNotas, 6, async ({ d }) => {
    const it = {
      ...itemVazio(), descricao: resumir(d.xProd, 80), quantidade: d.qCom ? String(Number(d.qCom)) : '', unidade: (d.uCom || '').slice(0, 6),
      // impostos de hoje destacados na nota (para o comparativo)
      hojePIS: valorTela(d.vPIS), hojeCofins: valorTela(d.vCOFINS), hojeICMS: valorTela(d.vICMS), hojeISS: valorTela(d.vISSQN || 0), hojeIPI: valorTela(d.vIPI),
      valorVenda: valorTela(receitaSimples(d)),
    };
    if (/^\d{8}$/.test(d.ncm)) await aplicarCodigo(it, 'produto', d.ncm);
    if (/^\d{6}$/.test(d.cClassTrib)) it.cClassTrib = d.cClassTrib; // tratamento que veio na própria nota
    if (S.modo === 'rg') {
      try {
        const b = await baseOficial(d, a);
        it.baseCalculo = valorTela(b.base);
        it.origemBase = b.composicao;
      } catch {
        it.baseCalculo = valorTela(receitaSimples(d));
        // Sem a base da nota agora: o item fica como digitado (valor da venda) e a base sai no cálculo.
        it.origemBase = '';
      }
    } else {
      it.baseCalculo = valorTela(receitaSimples(d));
      it.origemBase = '';
    }
    return it;
  });
  cur().itens.push(...novos);
  if (!cur().itens.length) cur().itens.push(itemVazio());
  resultado = null; errosLocais = {}; salvar();
  await renderTudo();
  const numeros = notas.map((n) => n.numero).filter(Boolean);
  msgImport(`<span class="text-emerald-800">Importei <b>${novos.length}</b> item(ns) de ${notas.length} nota(s)${numeros.length ? ` (nº ${numeros.slice(0, 5).map(esc).join(', ')}${numeros.length > 5 ? '…' : ''})` : ''}.
    ${S.modo === 'rg' ? 'A base de cada item foi calculada pela Receita com os valores da nota (produto, frete, desconto, ICMS, IPI).' : ''}
    Confira o tratamento de cada item e clique em Calcular.</span>
    ${avisos.map((x) => `<span class="block text-amber-800">${esc(x)}</span>`).join('')}
    ${falhas.length ? `<span class="block text-red-700">Não li: ${falhas.join('; ')}</span>` : ''}`);
}

async function adicionarColagem() {
  if (importando) return;
  importando = true;
  try { await adicionarColagemAgora(); } finally { importando = false; }
}

async function adicionarColagemAgora() {
  const { itens, ignoradas, cortadas } = lerColagem($('#txt-colar').value);
  if (!itens.length) { msgImport('<span class="text-red-700">Não achei linhas com código (NCM de 8 ou NBS de 9 dígitos) e valor. Confira o exemplo abaixo da caixa.</span>'); return; }
  if (soItemVazio()) cur().itens = [];
  const naoAchados = [];
  const novos = await emLotes(itens, 6, async (l) => {
    const it = { ...itemVazio(), baseCalculo: l.valor.replace(/R\$\s*/i, '') };
    const entrada = await aplicarCodigo(it, l.tipo, l.codigo);
    if (!entrada) naoAchados.push(l.codigo);
    it.descricao = l.descricao || (entrada ? resumir(rotuloIndice(entrada).split(' › ').pop(), 60) : `Código ${l.codigo}`);
    return it;
  });
  cur().itens.push(...novos);
  $('#txt-colar').value = '';
  $('#painel-colar').classList.add('hidden');
  resultado = null; errosLocais = {}; salvar();
  await renderItens(); renderResultado();
  msgImport(`<span class="text-emerald-800">Adicionei <b>${novos.length}</b> item(ns) da planilha.</span>
    ${ignoradas.length ? `<span class="block text-amber-800">${ignoradas.length} linha(s) sem código ou valor foram ignoradas (ex.: "${esc(resumir(ignoradas[0], 50))}").</span>` : ''}
    ${naoAchados.length ? `<span class="block text-red-700">Código(s) fora da tabela oficial: ${naoAchados.map(esc).join(', ')}.</span>` : ''}
    ${cortadas ? `<span class="block text-amber-800">${cortadas} linha(s) passaram do limite de ${LIMITES.linhasColagem} por vez e não entraram; cole o resto em seguida.</span>` : ''}`);
}

// ============================================================ validação
const RE_VALOR = /^\d{1,13}(\.\d{1,2})?$/;
const RE_ALIQ = /^\d{1,3}([.,]\d{1,4})?$/;

function validar() {
  errosLocais = {};
  const m = cur();
  const c = m.cab;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.data || ''))) errosLocais['cab:data'] = 'Informe a data da venda';
  if (S.modo === 'rg') {
    if (!/^\d{7}$/.test(String(c.municipio || ''))) errosLocais['cab:municipio'] = 'Escolha a cidade';
    if (ano() >= 2027) for (const k of ['aliqCbs', 'aliqIbsUf', 'aliqIbsMun']) if (!RE_ALIQ.test(String(c[k] ?? '').trim())) { errosLocais[`cab:${k}`] = 'Use só números, ex.: 8,8'; abertos.add('op-mais'); }
  } else {
    // A calculadora oficial do Simples só calcula de 2027 em diante (em 2026 recusa qualquer documento).
    if (ano() < 2027) errosLocais['cab:ano'] = 'A calculadora do Simples calcula a partir de 2027';
    else {
      // Lado "por fora do DAS" (calculadora do Regime Regular)
      if (!/^\d{7}$/.test(String(c.municipio || ''))) { errosLocais['cab:municipio'] = 'Escolha a cidade'; abertos.add('op-mais'); }
      for (const k of ['aliqCbs', 'aliqIbsUf', 'aliqIbsMun']) if (!RE_ALIQ.test(String(c[k] ?? '').trim())) { errosLocais[`cab:${k}`] = 'Use só números, ex.: 8,8'; abertos.add('op-mais'); }
    }
    if (vazio(c.cAtivSN)) errosLocais['cab:cAtivSN'] = 'Escolha a atividade da empresa';
    preencherCbsDoDas();
    if (vazio(c.pIBSSN)) c.pIBSSN = '0'; // em branco: sem IBS no DAS
    for (const k of ['pCBSSN', 'pIBSSN']) {
      const v = String(c[k] ?? '').trim();
      if (!v) errosLocais[`cab:${k}`] = k === 'pCBSSN' ? 'Preencha o DAS de hoje (o sistema calcula a CBS) ou digite a CBS do DAS' : 'Informe a alíquota (pode ser 0)';
      else if (!RE_ALIQ.test(v)) errosLocais[`cab:${k}`] = 'Use só números, ex.: 0,62';
    }
  }
  m.itens.forEach((it, i) => {
    if (!tipoItem(it)) {
      errosLocais[`${i}:descricao`] = vazio(it.descricao)
        ? 'Digite o nome do produto ou serviço e escolha uma opção da lista.'
        : `Escolha "${resumir(it.descricao, 30)}" na lista que aparece ao digitar (o sistema precisa do código oficial).`;
    }
    if (S.modo === 'sn' && tipoItem(it) === 'servico') errosLocais[`${i}:descricao`] = 'No Simples, a calculadora oficial ainda não calcula serviços. Remova o item ou simule como Lucro Presumido/Real.';
    const v = valorBR(it.baseCalculo);
    if (!v) errosLocais[`${i}:baseCalculo`] = 'Informe o valor (ex.: 150,00).';
    else if (!RE_VALOR.test(v)) errosLocais[`${i}:baseCalculo`] = 'Valor inválido. Escreva só o número, por exemplo 1.500,00.';
    if (!/^\d{6}$/.test(it.cClassTrib || '')) { errosLocais[`${i}:cClassTrib`] = 'O código de tratamento tem 6 dígitos.'; abertos.add(`mais-${i}`); }
    if (it.temIS && S.modo === 'rg' && ano() >= 2027 && vazio(it.aliqIS) && vazio(it.aliqISAdRem)) errosLocais[`${i}:aliqIS`] = 'Informe a alíquota do Imposto Seletivo que deseja simular.';
  });
  // Formato fino (mesmas regras do contrato das APIs), em linguagem simples.
  if (!Object.keys(errosLocais).length) {
    itensParaApi(m.itens).forEach((it, i) => {
      const e = S.modo === 'rg' ? validarItemRG(it, ano() >= 2027) : validarItemSN(it);
      const mapa = { isAdValorem: 'aliqIS', isAdRem: 'aliqISAdRem', isBase: 'baseCalculo' };
      for (const [k, msg] of Object.entries(e)) {
        const campo = mapa[k] || k;
        errosLocais[`${i}:${campo}`] = msg;
        if (['aliqCbs', 'aliqIbsUf', 'aliqIbsMun', 'pCBSSN', 'pIBSSN', 'cAtivSN', 'quantidade', 'unidade'].includes(campo)) abertos.add(`mais-${i}`);
      }
    });
  }
  return Object.keys(errosLocais).length === 0;
}

/** Mensagem de erro da API em linguagem simples, com o código para o contador. */
function erroSimples(er) {
  const c = er.code || '';
  const cod = c ? ` (código ${c})` : '';
  if (c === 'REG-011') return `Este tratamento não vale para este produto. Escolha outro em "Tratamento tributário"${cod}.`;
  if (c === 'REG-002' || c === 'REG-003') return `Código do produto não encontrado na tabela oficial. Clique em "trocar" e escolha de novo${cod}.`;
  if (c === 'REG-013') return `Informe a alíquota do Imposto Seletivo deste item${cod}.`;
  if (/^GW-00[1-5]$/.test(c)) return 'Escolha o produto ou serviço na lista que aparece ao digitar.';
  return `${er.title || 'Problema neste item'}${er.detail ? `: ${er.detail}` : ''}${cod}.`.replace(/\.\.$/, '.');
}

function marcarErrosApi(interp, indices) {
  errosLocais = {};
  for (const r of interp.itens) {
    r.erros.forEach((er, k) => { errosLocais[`${indices[r.indice]}:api${k}`] = erroSimples(er); });
    if (r.estado === 'NAO_CALCULADO' && r.motivo?.descricao) errosLocais[`${indices[r.indice]}:motivo`] = `Não calculado: ${r.motivo.descricao}`;
  }
}

function mostrarErroHttp(r) {
  const c = r.corpo;
  const lista = (c && typeof c === 'object' && (c.erros || c.errors)) || [];
  errosLocais = {};
  for (const e of lista) {
    const alvo = ponteiroParaCampo(e.pointer || e.campo || e.name);
    const msg = erroSimples(e);
    if (alvo?.indice !== null && alvo?.indice !== undefined) errosLocais[`${alvo.indice}:api`] = msg;
    else errosLocais[`cab:${alvo?.campo || 'geral'}`] = msg;
  }
  const geral = lista.length ? lista.map(erroSimples).join(' ') : (c?.detail || c?.title || (r.status === 429 ? 'Muitos cálculos ao mesmo tempo. Espere alguns segundos e clique em Calcular de novo.' : `A calculadora não respondeu como esperado (código ${r.status}). Clique em Calcular de novo; se continuar, avise o responsável pelo sistema.`));
  $('#msg-acao').innerHTML = `<span class="text-red-700">${esc(geral)}</span>`;
}

// ============================================================ cálculo
let calculando = false;
async function calcular(somenteIndices = null) {
  if (calculando) return; // Ctrl+Enter repetido ou clique duplo não dispara dois cálculos
  calculando = true;
  try { await calcularAgora(somenteIndices); } finally { calculando = false; }
}

async function calcularAgora(somenteIndices) {
  const m = cur();
  if (!somenteIndices && !validar()) {
    $('#msg-acao').innerHTML = '<span class="text-red-700">Há campos para corrigir (em vermelho).</span>';
    await renderCabecalho(); await renderItens();
    document.querySelector('.campo-erro, #itens .border-red-300')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const indices = somenteIndices || m.itens.map((_, i) => i);
  const itens = itensParaApi(indices.map((i) => m.itens[i]));
  $('#btn-calcular').disabled = true;
  $('#msg-acao').textContent = 'Calculando na calculadora oficial…';
  try {
    const rg = S.modo === 'rg';
    // A calculadora recusa serviço (NBS) em NF-e/NFC-e: havendo serviço, o tipo de documento não é informado.
    const cabEnvio = rg && itens.some((x) => !vazio(x.nbs)) ? { ...m.cab, tpDoc: '' } : m.cab;
    const semAjuste = rg ? await basesDigitadas(indices, itens, m.cab, cabEnvio.tpDoc) : 0;
    const corpo = rg ? payloadRG(cabEnvio, itens) : payloadSN(m.cab, itens);
    const url = rg ? `${API.rg}/observabilidade/regime-geral` : `${API.sn}/observabilidade/simples-nacional`;
    const r = await chamar(url, { method: 'POST', body: JSON.stringify(corpo) });
    if (!r.ok || !r.corpo || typeof r.corpo !== 'object') { mostrarErroHttp(r); await renderCabecalho(); await renderItens(); return; }
    const interp = interpretar(r.corpo, itens.length);
    const porOriginal = {};
    interp.itens.forEach((x) => { porOriginal[indices[x.indice]] = x; });
    resultado = { modo: S.modo, interp, aviso: r.aviso, indices, porOriginal, soValidos: !!somenteIndices,
      itensEnviados: itens.map((x) => ({ ...x })), cab: { ...m.cab }, emitidoEm: new Date() };
    resultadoClassico = null;
    resultado.compras = rg || ano() >= 2027 ? await calcularCompras(m) : null;
    if (!rg) resultado.fora = await calcularForaSN(m, itens);
    if (!somenteIndices) marcarErrosApi(interp, indices);
    // Com todos os itens válidos no regime regular, a resposta clássica permite gerar o XML do grupo.
    if (rg && !interp.parcial) {
      const c = await chamar(`${API.rg}/regime-geral`, { method: 'POST', body: JSON.stringify(corpo) });
      if (c.ok) resultadoClassico = c.corpo;
    }
    $('#msg-acao').innerHTML = semAjuste
      ? `<span class="text-amber-800">A calculadora não tirou o ICMS/ISS da base de ${semAjuste} item(ns) agora; para eles a base é o valor da venda.</span>` : '';
    await renderItens();
    resultado.assinatura = assinatura();
    renderResultado();
    $('#painel-resultado').scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    $('#msg-acao').innerHTML = `<span class="text-red-700">Não foi possível falar com a calculadora da Receita. Espere um pouco e clique em Calcular de novo; se continuar, avise o responsável pelo sistema.</span> <span class="block text-[11px] text-slate-500">Detalhe técnico: ${esc(e.message)}</span>`;
  } finally {
    $('#btn-calcular').disabled = false;
  }
}

/**
 * Regime regular, item digitado: o valor é o da venda, com ICMS/ISS (e, em 2026, PIS/Cofins) dentro. A base de
 * CBS/IBS sem esses impostos vem da calculadora oficial de base, como nos itens importados da nota. Altera
 * `itens` (o que vai para a API) e devolve quantos itens ficaram sem o ajuste por falha na calculadora.
 */
async function basesDigitadas(indices, itens, cab, tpDoc) {
  let falhas = 0;
  await emLotes(itens, 6, async (x, k) => {
    const it = cur().itens[indices[k]];
    if (!it || it.origemBase || !RE_VALOR.test(x.baseCalculo)) return;
    const { v, h } = impostosHoje(it, it.baseCalculo, cab);
    x.valorDigitado = x.baseCalculo;
    try {
      const base = await baseDigitada({ servico: !vazio(x.nbs), valor: v, ...h }, ano(), tpDoc);
      x.baseCalculo = base.toFixed(2);
    } catch { falhas++; }
  });
  return falhas;
}

async function recalcularValidos() {
  if (!resultado) return;
  const validos = Object.entries(resultado.porOriginal).filter(([, r]) => infoEstado(r.estado).valido).map(([i]) => Number(i)).sort((a, b) => a - b);
  if (validos.length) await calcular(validos);
}

async function baixarXml() {
  if (!resultadoClassico) return;
  const r = await fetch(`${API.rg}/xml/generate?tipo=nfe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(resultadoClassico) });
  if (!r.ok) { $('#msg-acao').innerHTML = `<span class="text-red-700">Falha ao gerar o XML (HTTP ${r.status}).</span>`; return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: 'grupo-ibscbs-nfe.xml' });
  a.click();
  URL.revokeObjectURL(a.href);
}

async function explicar(codigo, alvo) {
  const url = codigo.startsWith('VSN') ? `${API.sn}/observabilidade/simples-nacional/erros?codigo=${encodeURIComponent(codigo)}` : `${API.rg}/observabilidade/erros?codigo=${encodeURIComponent(codigo)}`;
  const r = await chamar(url).catch(() => null);
  const c = r?.corpo;
  alvo.textContent = c && typeof c === 'object' ? Object.values(c).filter((v) => typeof v === 'string' && v !== codigo).join(' — ') : 'Descrição indisponível.';
}

// ============================================================ resultado
function memoria(trib) {
  const textos = [];
  (function busca(o) {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (/memoriaCalculo/i.test(k)) {
        if (typeof v === 'string') textos.push(v);
        else if (v && typeof v === 'object') Object.entries(v).forEach(([kk, vv]) => typeof vv === 'string' && textos.push(`[${kk.toUpperCase()}] ${vv}`));
      } else busca(v);
    }
  })(trib);
  return textos.length ? `<div class="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-700">${textos.map(esc).join('\n\n')}</div>` : '';
}
const json = (obj) => `<pre class="max-h-80 overflow-auto rounded bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">${esc(JSON.stringify(obj, null, 2))}</pre>`;

function detalhesTecnicos(interp, aviso, indices, rg) {
  const totais = rg ? totaisRG(interp.bruto) : totaisSN(interp.bruto);
  const cards = totais ? Object.entries(totais).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) =>
    `<div class="rounded bg-slate-50 p-2"><div class="text-xs text-slate-500">${esc(k)}</div><div class="font-semibold">R$ ${moeda(v)}</div></div>`).join('') : '';
  const linhas = interp.itens.map((r) => {
    const e = infoEstado(r.estado);
    let resumo = '';
    if (r.tribCalc) {
      if (rg) {
        const s = resumoItemRG(r.tribCalc);
        resumo = `Base R$ ${moeda(s.vBC)} · CBS R$ ${moeda(s.vCBS)} · IBS R$ ${moeda(s.vIBS)}${s.vIS !== undefined ? ` · IS R$ ${moeda(s.vIS)}` : ''}`;
      } else {
        const s = resumoItemSN(r.tribCalc);
        resumo = `Receita R$ ${moeda(s.vRBSNitem)} · tipo ${esc(s.tpRBSN)} · CBS (${pct(s.pCBSSN)}) R$ ${moeda(s.vCBSSN)} · IBS (${pct(s.pIBSSN)}) R$ ${moeda(s.vIBSSN)}`;
      }
    }
    const erros = r.erros.map((er) => `<li class="text-red-800"><b>${esc(er.code || '')}</b> ${esc(er.title || '')}${er.detail ? ` — ${esc(er.detail)}` : ''}
      ${er.code ? `<button data-explicar="${esc(er.code)}" class="ml-1 underline">o que significa?</button><span class="block text-red-700"></span>` : ''}</li>`).join('');
    return `<div class="rounded border border-slate-200 p-2 text-xs">
      <div class="flex flex-wrap items-center gap-2"><b>Item ${indices[r.indice] + 1}</b><span class="selo ${e.cor}">${esc(e.rotulo)}</span><span class="text-slate-600">${resumo}</span></div>
      ${erros ? `<ul class="mt-1">${erros}</ul>` : ''}
      ${r.tribCalc ? `<details class="mt-1"><summary class="cursor-pointer text-slate-500">memória de cálculo e grupo do documento</summary>${memoria(r.tribCalc)}${json(r.tribCalc)}</details>` : ''}
    </div>`;
  }).join('');
  return `
    <details data-lembrar="tecnico" class="rounded-md bg-white p-3 shadow-sm" ${abertos.has('tecnico') ? 'open' : ''}>
      <summary class="cursor-pointer text-xs font-medium text-slate-600">Detalhes técnicos: memória de cálculo, grupo IBS/CBS e XML</summary>
      <div class="mt-3 space-y-3">
        ${aviso ? `<p class="rounded bg-sky-50 p-2 text-xs text-sky-900">Cálculo simulado: usa as alíquotas nominais informadas (aviso ${esc(aviso)} da calculadora).</p>` : ''}
        <div class="grid grid-cols-2 gap-2 md:grid-cols-4">${cards}</div>
        <div class="space-y-2">${linhas}</div>
        ${rg && resultadoClassico ? '<button data-acao="xml" class="btn-sec">Baixar XML do grupo IBS/CBS (NF-e)</button>' : ''}
        <details><summary class="cursor-pointer text-xs text-slate-500">Resposta completa da calculadora (JSON)</summary>${json(interp.bruto)}</details>
      </div>
    </details>`;
}

/** Calculou, mas falta um dado de hoje que muda a conta ou a comparação: diz qual e leva até o campo. */
function faltaHoje() {
  const cmp = comparativoAtual();
  if (!cmp) return '';
  const caixa = (titulo, texto, campo) => `<div class="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><p><b>${titulo}</b> ${texto}</p>
    <button data-acao="ir-hoje" data-campo="${campo}" class="btn-sec mt-2 border-amber-400">Preencher agora</button></div>`;
  if (cmp.modo !== 'sn' && cmp.semICMSISS) {
    const servico = (resultado.itensEnviados || []).some((x) => !vazio(x.nbs)) && !(resultado.itensEnviados || []).some((x) => !vazio(x.ncm));
    return caixa(`Calculado, mas falta o ${servico ? 'ISS' : 'ICMS'} de hoje.`,
      `Sem ele, a base da CBS/IBS fica com o imposto dentro e a comparação com hoje sai errada. Informe o percentual (ou 0) em "Impostos de hoje" e calcule de novo.`,
      servico ? 'cab-hojeISS' : 'cab-hojeICMS');
  }
  if (cmp.modo === 'sn' && cmp.incompleto) {
    return caixa('Calculado. Falta o DAS de hoje para comparar.', 'Preencha a alíquota efetiva e a parte de PIS + Cofins do DAS (do extrato do PGDAS-D) para ver quanto muda.', 'cab-hojeDAS');
  }
  return '';
}
function irParaCampo(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
}

function renderResultado() {
  const box = $('#resultado');
  const btnValidos = $('#btn-validos');
  avisoDesatualizado();
  const vazio = !resultado || resultado.modo !== S.modo;
  $('#resultado-vazio').classList.toggle('hidden', !vazio);
  if (vazio) { box.classList.add('hidden'); btnValidos.classList.add('hidden'); return; }
  const { interp, aviso, indices, soValidos } = resultado;
  const rg = S.modo === 'rg';
  const n = interp.total;
  const banner = !interp.validos
    ? '<div class="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900"><b>Nenhum item foi calculado.</b> Veja as mensagens em vermelho nos itens, corrija e calcule de novo.</div>'
    : interp.parcial
      ? `<div class="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><b>${interp.validos} de ${n} itens foram calculados.</b> Os itens com problema estão em vermelho na lista ao lado. Corrija e calcule de novo, ou use "Calcular sem os itens com problema".</div>`
      : faltaHoje()
        || `<div class="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"><b>Pronto!</b> ${n === 1 ? 'O item foi calculado' : `Todos os ${n} itens foram calculados`} pela calculadora oficial. Confira e clique em <b>Apresentar ao cliente</b>.</div>`;
  let previa = '';
  if (interp.validos) {
    const r = rg ? relatorioRG(resultado, cache.csts[resultado.cab.data], cur().cab.hojeRegime) : relatorioSN(resultado);
    previa = `<div class="relatorio rounded-md bg-white p-4 shadow-sm">${r.destaque}<div class="mt-4 overflow-x-auto">${r.tabela}</div>
      <div class="mt-3 flex justify-end"><button data-acao="planilha" class="btn-sec" title="Arquivo .csv que abre no Excel">Baixar planilha (Excel)</button></div></div>`;
  }
  const blocoComparativo = interp.validos ? '<div id="comparativo" class="relatorio rounded-md bg-white p-4 shadow-sm"></div>' : '';
  // Simples: a projeção compara dentro × fora do DAS, então precisa do cálculo "por fora" (2027 em diante).
  const snSemProjecao = !rg && (Number(String(resultado.cab.data).slice(0, 4)) < 2027
    ? 'A projeção do Simples começa num ano a partir de 2027: escolha 2027 ou 2028 em "Ano da venda" e calcule de novo.'
    : !resultado.fora || resultado.fora.erro ? 'A projeção do Simples precisa do cálculo por fora do DAS, que não respondeu. Calcule de novo.' : '');
  const blocoProjecao = !interp.validos ? ''
    : !snSemProjecao ? `<div class="relatorio rounded-md bg-white p-4 shadow-sm">
        <div class="flex flex-wrap items-end gap-2">
          <div class="flex-1"><p class="text-sm font-bold uppercase tracking-wide text-navy-800">Projeção 2026 a 2033${rg ? '' : ': dentro × fora do DAS'}</p>
            <p class="text-xs text-slate-500">Calcula cada ano da transição na calculadora oficial${rg ? '' : ' do Regime Regular (lado por fora)'}.</p></div>
          <div class="w-40"><label class="rotulo" for="cab-ibsReferencia">IBS de referência (%)${botaoAjuda('referencia')}</label>
            <input id="cab-ibsReferencia" data-cab="ibsReferencia" class="campo" inputmode="decimal" maxlength="7" value="${esc(cur().cab.ibsReferencia ?? IBS_REFERENCIA_PADRAO)}" title="Estimativa: IVA de referência de ~26,5% menos a CBS de 8,8%. A alíquota oficial ainda será fixada."></div>
          <button data-acao="projecao" class="btn-pri">Calcular projeção</button>
        </div>
        <div id="projecao-corpo" class="mt-3"></div>
      </div>`
      : `<p class="rounded-md bg-white/70 p-3 text-xs text-slate-500">${esc(snSemProjecao)}</p>`;
  const apresentar = interp.validos ? `
    <div class="flex flex-col gap-3 rounded-md bg-navy-800 p-4 text-white md:flex-row md:items-end">
      <div class="flex-1">
        <label class="mb-1 block text-xs font-medium text-navy-100" for="cli-obs">Recado da Conser para o cliente (opcional, sai no relatório)</label>
        <textarea id="cli-obs" data-cli="obs" rows="2" maxlength="600" class="campo text-slate-800" placeholder="Ex.: Para a sua empresa, vale revisar os preços dos produtos fora da cesta básica até março.">${esc(S.cliente.obs)}</textarea>
      </div>
      <button id="btn-apresentar" class="btn-cobre whitespace-nowrap px-5 py-3 text-base">Apresentar ao cliente</button>
    </div>` : '';
  box.innerHTML = `
    <h2 class="px-1 font-semibold text-navy-800"><span class="passo">4</span> Resultado</h2>
    ${soValidos ? '<div class="rounded-md bg-slate-200 p-2 text-xs text-slate-700">Resultado só com os itens válidos.</div>' : ''}
    ${banner}${previa}${blocoComparativo}${blocoProjecao}${apresentar}
    ${detalhesTecnicos(interp, aviso, indices, rg)}`;
  box.classList.remove('hidden');
  btnValidos.classList.toggle('hidden', !(interp.parcial && interp.validos > 0) || soValidos);
  renderComparativo();
}

/** Comparativo hoje × reforma do último cálculo (regime regular), com os impostos de hoje que estão na tela. */
function comparativoAtual() {
  if (!resultado || resultado.modo !== S.modo || !resultado.interp.validos) return null;
  const compras = cur().compras || [];
  if (S.modo !== 'rg') return compararSN(resultado, cur().cab, compras.length ? { tela: compras, calc: resultado.compras } : null);
  return compararRG(resultado, cur().itens, cur().cab, compras.length ? { tela: compras, industria: cur().cab.hojeIndustria === true, calc: resultado.compras } : null);
}
// ============================================================ Simples: recolher CBS/IBS por fora do DAS
/** Os itens do Simples na calculadora do Regime Regular, com as alíquotas cheias (lado "por fora"). */
async function calcularForaSN(m, itensSN) {
  if (ano() < 2027) return null;
  const itens = itensSN.map((it) => ({
    ncm: it.ncm, nbs: it.nbs, cClassTrib: it.cClassTrib, cst: /^\d{6}$/.test(it.cClassTrib || '') ? it.cClassTrib.slice(0, 3) : '',
    baseCalculo: it.baseCalculo, quantidade: '', unidade: '',
    aliqCbs: m.cab.aliqCbs, aliqIbsUf: m.cab.aliqIbsUf, aliqIbsMun: m.cab.aliqIbsMun, usaIS: false,
  }));
  const cab = { ...m.cab, hora: '12:00', ...(itens.some((x) => !vazio(x.nbs)) ? { tpDoc: '' } : {}) };
  try {
    const r = await chamar(`${API.rg}/observabilidade/regime-geral`, { method: 'POST', body: JSON.stringify(payloadRG(cab, itens)) });
    if (!r.ok || !r.corpo || typeof r.corpo !== 'object') return { porItem: {}, erro: `HTTP ${r.status}` };
    const interp = interpretar(r.corpo, itens.length);
    const porItem = {};
    interp.itens.forEach((x) => { porItem[x.indice] = x; });
    return { porItem, enviados: itens, cab }; // itens e cabeçalho servem à projeção do lado por fora
  } catch (e) {
    return { porItem: {}, erro: e.message };
  }
}

// ============================================================ compras do período (créditos)
/** Manda as compras à calculadora oficial como a venda do fornecedor (crédito de CBS/IBS). */
async function calcularCompras(m) {
  const compras = m.compras || [];
  const indices = compras.map((_, i) => i).filter((i) => !compras[i].fornecedorSimples && compraCalculavel(compras[i]));
  if (!indices.length) return { indices: [], porCompra: {}, enviadas: [] };
  const enviadas = comprasParaApi(indices.map((i) => compras[i]), m.cab);
  try {
    const r = await chamar(`${API.rg}/observabilidade/regime-geral`, { method: 'POST', body: JSON.stringify(payloadRG({ ...m.cab, tpDoc: '' }, enviadas)) });
    if (!r.ok || !r.corpo || typeof r.corpo !== 'object') return { indices, porCompra: {}, enviadas, erro: `HTTP ${r.status}` };
    const interp = interpretar(r.corpo, enviadas.length);
    const porCompra = {};
    interp.itens.forEach((x) => { porCompra[indices[x.indice]] = x; });
    return { indices, porCompra, enviadas };
  } catch (e) {
    return { indices, porCompra: {}, enviadas, erro: e.message };
  }
}

async function sugerirTratamentoCompra(i) {
  const c = cur().compras[i];
  if (!c) return;
  c.ncm = String(c.ncm).replace(/\D/g, '').slice(0, 8);
  const t = await tratamentosPara('produto', c.ncm, cur().cab.data).catch(() => null);
  if (t?.opcoes?.[0]?.cClassTrib) c.cClassTrib = t.opcoes[0].cClassTrib;
  salvar();
  renderCompras();
}

const msgCompras = (html) => { const el = document.getElementById('msg-compras'); if (el) el.innerHTML = html; };

function renderCompras() {
  const sec = document.getElementById('secao-compras');
  if (!sec) return;
  // No Simples, as compras só contam para quem recolhe CBS/IBS por fora do DAS (a partir de 2027).
  const sn = S.modo === 'sn';
  if (sn && ano() < 2027) { sec.classList.add('hidden'); sec.innerHTML = ''; return; }
  sec.classList.remove('hidden');
  const compras = cur().compras || [];
  const c = cur().cab;
  const ck = (i, k, rotulo, v, attrs = '', col = '') => `<div class="${col}"><label class="rotulo" for="cp-${i}-${k}">${rotulo}</label><input id="cp-${i}-${k}" data-compra="${i}" data-ck="${k}" value="${esc(v)}" class="campo" ${attrs}></div>`;
  const cartoes = compras.map((cp, i) => `
    <article class="rounded border border-slate-200 p-3">
      <div class="grid grid-cols-2 gap-2 md:grid-cols-6">
        ${ck(i, 'descricao', `${i + 1}. Produto comprado`, cp.descricao, 'maxlength="80" placeholder="Ex.: Farinha de trigo (fornecedor)"', 'col-span-2 md:col-span-3')}
        ${ck(i, 'ncm', 'NCM', cp.ncm, 'maxlength="10" inputmode="numeric" placeholder="8 dígitos"')}
        ${ck(i, 'cClassTrib', 'Tratamento', cp.cClassTrib, 'maxlength="6" inputmode="numeric" list="dl-cclasstrib-todos"')}
        ${ck(i, 'baseCalculo', 'Base CBS/IBS (R$)', cp.baseCalculo, 'inputmode="decimal" placeholder="0,00"')}
        ${sn ? '' : `${ck(i, 'hojeValorCompra', 'Valor da compra (R$)', cp.hojeValorCompra, 'inputmode="decimal" placeholder="= base"')}
        ${ck(i, 'hojeCredICMS', 'Crédito ICMS hoje (R$)', cp.hojeCredICMS, 'inputmode="decimal" placeholder="0,00"')}
        ${ck(i, 'hojeCredIPI', 'Crédito IPI hoje (R$)', cp.hojeCredIPI, 'inputmode="decimal" placeholder="0,00"')}
        ${ck(i, 'hojeCredPisCofins', 'Crédito PIS/Cofins hoje (R$)', cp.hojeCredPisCofins, 'inputmode="decimal" placeholder="Lucro Real: 9,25%" title="Só no Lucro Real. Em branco: estimativa de 9,25% sobre a compra sem o ICMS. Compra com alíquota zero ou monofásica: 0"')}`}
        <label class="${sn ? 'col-span-1' : 'col-span-2'} flex items-end gap-2 pb-2 text-xs text-slate-600"><input type="checkbox" data-compra="${i}" data-ck="fornecedorSimples" ${cp.fornecedorSimples ? 'checked' : ''}> Fornecedor do Simples</label>
        <div class="flex items-end justify-end pb-1"><button class="text-xs text-slate-500 underline hover:text-red-700" data-remover-compra="${i}">Remover</button></div>
      </div>
    </article>`).join('');
  sec.innerHTML = `
    <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
      <h2 data-ancora-ajuda class="font-semibold text-navy-800">Compras do período <span class="text-sm font-normal text-slate-500">(opcional, para os créditos)</span>${botaoAjuda('compras')}</h2>
      <span class="flex flex-wrap gap-2">
        <label class="btn-cobre cursor-pointer" title="NF-e de compra (entrada). Pode escolher vários arquivos">
          Importar XML de compras
          <input id="arq-compras" type="file" accept=".xml,text/xml,application/xml" multiple class="sr-only">
        </label>
        <button data-acao="add-compra" class="btn-sec">+ Adicionar compra</button>
        ${compras.length ? '<button data-acao="limpar-compras" class="btn-sec">Remover todas</button>' : ''}
      </span>
    </div>
    ${sn ? `<p class="ajuda mb-2">Só entram na conta de <b>recolher CBS e IBS por fora do DAS</b>: por fora, a empresa desconta o crédito de CBS e IBS das compras,
      calculado pela calculadora oficial. Dentro do DAS não há crédito. Use as compras do mesmo período das vendas.</p>` : `<p class="ajuda mb-2">Com as compras, o comparativo e a projeção descontam os créditos. Hoje: crédito de ICMS e, no Lucro Real, de PIS/Cofins (9,25%).
      Com a reforma: crédito amplo de CBS e IBS, calculado pela calculadora oficial. Use as compras do mesmo período das vendas.</p>
    <label class="mb-2 flex items-center gap-2 text-xs text-slate-600"><input id="cab-hojeIndustria" type="checkbox" ${c.hojeIndustria ? 'checked' : ''}> A empresa é indústria (aproveita o crédito de IPI hoje)</label>`}
    <p id="msg-compras" class="mb-2 space-y-0.5 text-sm"></p>
    <div class="space-y-2">${cartoes || '<p class="text-sm text-slate-500">Nenhuma compra informada.</p>'}</div>`;
}

let importandoCompras = false;
async function importarCompras(arquivos) {
  if (importandoCompras) return;
  importandoCompras = true;
  try {
    const lista = [...arquivos].filter((f) => /\.xml$/i.test(f.name) || f.type.includes('xml')).slice(0, LIMITES.arquivos);
    if (!lista.length) { msgCompras('<span class="text-red-700">Escolha arquivos .xml de NF-e de compra.</span>'); return; }
    const falhas = [];
    const dets = [];
    for (const f of lista) {
      const nome = esc(resumir(f.name, 60));
      if (f.size > LIMITES.bytesPorArquivo) { falhas.push(`${nome}: arquivo grande demais`); continue; }
      try {
        const nota = lerNFe(await f.text());
        for (const d of nota.itens) dets.push({ d, simples: nota.crt === '1' || nota.crt === '2' });
      } catch (e) { falhas.push(`${nome}: ${esc(e.message)}`); }
    }
    const espaco = LIMITE_COMPRAS - cur().compras.length;
    if (dets.length > espaco) falhas.push(`${dets.length - espaco} item(ns) além do limite de ${LIMITE_COMPRAS} compras`);
    const usar = dets.slice(0, Math.max(0, espaco)).filter(({ d }) => /^\d{8}$/.test(d.ncm));
    msgCompras(`Calculando a base de ${usar.length} compra(s) pela calculadora oficial…`);
    const a = ano();
    const novas = await emLotes(usar, 6, async ({ d, simples }) => {
      const cp = {
        ...compraVazia(), descricao: resumir(d.xProd, 80), ncm: d.ncm, fornecedorSimples: simples,
        hojeValorCompra: valorTela(receitaSimples(d)),
        hojeCredICMS: valorTela(simples ? d.vCredICMSSN : d.vICMS),
        hojeCredIPI: valorTela(d.vIPI),
      };
      if (/^\d{6}$/.test(d.cClassTrib)) cp.cClassTrib = d.cClassTrib;
      else {
        const t = await tratamentosPara('produto', d.ncm, cur().cab.data).catch(() => null);
        cp.cClassTrib = t?.opcoes?.[0]?.cClassTrib || '000001';
      }
      try { cp.baseCalculo = valorTela((await baseOficial(d, a)).base); } catch { cp.baseCalculo = valorTela(receitaSimples(d)); }
      return cp;
    });
    cur().compras.push(...novas);
    salvar();
    renderCompras();
    const simples = novas.filter((x) => x.fornecedorSimples).length;
    msgCompras(`<span class="text-emerald-800">Importei <b>${novas.length}</b> compra(s). Calcule de novo para ver os créditos.</span>
      ${simples ? `<span class="block text-amber-800">${simples} de fornecedor do Simples: ${S.modo === 'sn' ? 'o' : 'entra o crédito de ICMS permitido, mas o'} crédito de CBS/IBS (pago no DAS dele) fica fora da conta.</span>` : ''}
      ${dets.length > usar.length + Math.max(0, dets.length - espaco) ? '<span class="block text-amber-800">Itens sem NCM foram ignorados.</span>' : ''}
      ${falhas.length ? `<span class="block text-red-700">Não li: ${falhas.join('; ')}</span>` : ''}`);
  } finally {
    importandoCompras = false;
  }
}

function renderComparativo() {
  const el = document.getElementById('comparativo');
  if (el) el.innerHTML = comparativoHTML(comparativoAtual()) || '<p class="text-sm text-slate-500">Sem valor de venda para comparar.</p>';
  renderProjecao();
}

// ============================================================ projeção ano a ano
let projecao = null;      // { res, referencia, dados } da última projeção calculada
let projetando = false;
const projecaoValida = () => !!(projecao && projecao.res === resultado && referenciaValida(cur().cab.ibsReferencia) === projecao.referencia);
// Simples: precisa da alíquota efetiva, da partilha de PIS/Cofins e da de ICMS/ISS do DAS de hoje.
const faltaDasSN = (cmp) => cmp?.modo === 'sn' && (cmp.incompleto || !cmp.partilhaICMSISS || cmp.partilha + cmp.partilhaICMSISS > 100 || !cmp.dentroFora);
// Regime regular: sem o ICMS/ISS de hoje, a projeção compara o IBS cheio de 2033 com um "hoje" sem ICMS/ISS e
// mostra um aumento que não existe. Itens digitados precisam do percentual de hoje (os da nota já trazem o valor).
const faltaIcmsRG = (cmp) => !!cmp && cmp.modo !== 'sn' && cmp.semICMSISS;
const MSG_FALTA_ICMS = '<p class="text-sm text-slate-600">Para a projeção, informe em <b>Impostos de hoje</b> (seção 2) o <b>ICMS</b> dos produtos ou o <b>ISS</b> dos serviços. Sem eles, 2033 pareceria bem mais caro do que hoje, porque o IBS substitui esses dois impostos.</p>';
function linhasDaProjecao() {
  const cmp = comparativoAtual();
  if (!projecaoValida() || !(cmp?.venda > 0)) return null;
  if (cmp.modo === 'sn') return faltaDasSN(cmp) ? null : { cmp, sn: true, linhas: linhasProjecaoSN(projecao.dados, cmp) };
  return faltaIcmsRG(cmp) ? null : { cmp, linhas: linhasProjecao(projecao.dados, cmp) };
}
const htmlProjecao = (p, opcoes) => (p.sn ? projecaoSNHTML : projecaoHTML)(p.linhas, p.cmp, projecao.referencia, opcoes);
function renderProjecao() {
  const el = document.getElementById('projecao-corpo');
  if (!el || projetando) return;
  const p = linhasDaProjecao();
  if (p) { el.innerHTML = htmlProjecao(p); return; }
  const cmp = comparativoAtual();
  el.innerHTML = faltaDasSN(cmp)
    ? '<p class="text-sm text-slate-600">Para a projeção do Simples, informe na seção 2, em "DAS de hoje", a <b>alíquota efetiva</b>, a <b>parte de PIS + Cofins</b> e a <b>parte de ICMS ou ISS</b> no DAS.</p>'
    : faltaIcmsRG(cmp) ? MSG_FALTA_ICMS
    : projecao && projecao.res === resultado
      ? '<p class="text-sm text-amber-800">A referência do IBS mudou: clique em <b>Calcular projeção</b> para atualizar.</p>'
      : `<p class="text-sm text-slate-500">Clique em <b>Calcular projeção</b> para ver quanto esta venda pagaria em cada ano até 2033${S.modo === 'sn' ? ', dentro e fora do DAS' : ''}.</p>`;
}
async function rodarProjecao() {
  if (projetando || !resultado || resultado.modo !== S.modo) return;
  const el = document.getElementById('projecao-corpo');
  const ref = referenciaValida(cur().cab.ibsReferencia);
  if (!ref) { el.innerHTML = '<p class="text-sm text-red-700">Informe a alíquota de referência do IBS (entre 0 e 50%).</p>'; return; }
  const res = resultado;
  const entrada = res.modo === 'rg' ? res : resultadoForaSN(res);
  if (!entrada) return;
  if (faltaIcmsRG(comparativoAtual())) { el.innerHTML = MSG_FALTA_ICMS; return; }
  projetando = true;
  el.innerHTML = '<p class="text-sm text-slate-600">Calculando 2027 a 2033 na calculadora oficial…</p>';
  try {
    // Regime regular: a base de cada ano acompanha o ICMS/ISS de hoje que sai dela (vendas e compras).
    // No Simples, o lado "fora do DAS" usa a receita como base e não muda.
    const cmp = res.modo === 'rg' ? comparativoAtual() : null;
    const ajustes = cmp ? {
      hoje: new Map(cmp.itens.map((x) => [x.indice, x.hoje])),
      icmsCompras: (res.compras?.indices || []).map((i) => creditosHoje(cur().compras[i] || {}, cur().cab.hojeRegime, false).icms),
    } : {};
    const dados = await calcularProjecao(entrada, entrada.cab, ref, { chamar, payloadRG, interpretar, resumoItemRG, url: `${API.rg}/observabilidade/regime-geral`, ...ajustes });
    if (res === resultado) projecao = { res, referencia: ref, dados };
  } catch (e) {
    projetando = false;
    el.innerHTML = `<p class="text-sm text-red-700">Não foi possível calcular a projeção (${esc(e.message)}).</p>`;
    return;
  }
  projetando = false;
  renderProjecao();
}

// ============================================================ apresentação ao cliente
function abrirApresentacao() {
  if (!resultado || resultado.modo !== S.modo || !resultado.interp.validos) return;
  const box = $('#apresentacao');
  const p = linhasDaProjecao();
  box.innerHTML = htmlApresentacao(resultado, S.cliente, cache.csts[resultado.cab.data], comparativoAtual(),
    p ? htmlProjecao(p, { cliente: true }) : '', p && !p.sn ? p.linhas[p.linhas.length - 1].total : null);
  box.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  box.scrollTop = 0;
  $('#btn-imprimir')?.focus();
}
function fecharApresentacao() {
  $('#apresentacao').classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
}
function imprimir() {
  // O título vira o nome sugerido do PDF.
  const anterior = document.title;
  const cliente = (S.cliente.nome || 'cliente').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  document.title = `Conser-Reforma-Tributaria-${cliente}-${new Date().toISOString().slice(0, 10)}`;
  const restaurar = () => { document.title = anterior; window.removeEventListener('afterprint', restaurar); };
  window.addEventListener('afterprint', restaurar);
  window.print();
}

// ============================================================ exemplos
// Produtos típicos do comércio do Seridó. Combinações NCM × tratamento conferidas na calculadora oficial.
const EXEMPLOS = {
  rg: () => ({
    cliente: { nome: 'Mercadinho Bom Preço (exemplo)', cnpj: '', obs: 'Os alimentos da cesta básica ficam com CBS e IBS zerados. O sabão tem redução de 60%, e o vestido paga a alíquota cheia. Vale revisar a formação de preço dos itens sem redução.' },
    // ICMS de hoje ilustrativo (18% em todos os itens), para o comparativo e a projeção saírem completos.
    cab: { data: '2027-03-10', hora: '10:00', uf: 'RN', municipio: '2402006', tpDoc: '65', tpEnteGov: '', ...ALIQ_PADRAO, hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '' },
    itens: [
      { ...itemVazio(), descricao: 'Queijo de coalho, 2 kg', ncm: '04061090', cClassTrib: '200003', baseCalculo: '79,80', quantidade: '2', unidade: 'KG' },
      { ...itemVazio(), descricao: 'Carne de sol, 3 kg', ncm: '02102000', cClassTrib: '200003', baseCalculo: '149,70', quantidade: '3', unidade: 'KG' },
      { ...itemVazio(), descricao: 'Feijão carioca, 5 kg', ncm: '07133319', cClassTrib: '200003', baseCalculo: '44,50', quantidade: '5', unidade: 'KG' },
      { ...itemVazio(), descricao: 'Café torrado e moído, 1 kg', ncm: '09012100', cClassTrib: '200003', baseCalculo: '39,90', quantidade: '1', unidade: 'KG' },
      { ...itemVazio(), descricao: 'Sabão em barra, 5 unidades', ncm: '34011190', cClassTrib: '200035', baseCalculo: '12,50', quantidade: '5', unidade: 'UN' },
      { ...itemVazio(), descricao: 'Vestido de algodão bordado', ncm: '62044200', cClassTrib: '000001', baseCalculo: '189,00', quantidade: '1', unidade: 'UN' },
    ],
  }),
  // Confecção de bordados no Simples (Anexo I, 1ª faixa: 4%, com PIS + Cofins = 15,5% e ICMS = 34% do DAS).
  // A CBS no DAS (0,62%) é a parte de PIS + Cofins: 4% × 15,5%.
  sn: () => ({
    cliente: { nome: 'Bordados Seridó (exemplo)', cnpj: '', obs: 'A empresa segue no Simples. A CBS mostrada já faz parte do DAS e vira crédito para os lojistas do regime regular que compram de vocês.' },
    cab: { data: '2027-03-10', tpDoc: '55', CRT: '1', tpRegimeIBSCBS: '', tpEnteGov: '', cAtivSN: '01', pCBSSN: '0,62', pIBSSN: '0', hojeDAS: '4', hojePartilhaPC: '15,5', hojePartilhaICMSISS: '34' },
    itens: [
      { ...itemVazio(), descricao: 'Vestidos bordados (10 peças)', ncm: '62044200', baseCalculo: '1.890,00' },
      { ...itemVazio(), descricao: 'Jogos de cama bordados (6 jogos)', ncm: '63023100', baseCalculo: '780,00' },
      { ...itemVazio(), descricao: 'Panos de prato bordados (24 un.)', ncm: '63049900', baseCalculo: '240,00' },
    ],
  }),
};

// ============================================================ eventos
document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'busca-salvas') { renderSalvas(); return; }
  if (t.dataset.cli) { S.cliente[t.dataset.cli] = t.value; salvar(); return; }
  if (t.dataset.cab) {
    if (t.dataset.cab === 'data' && anoDaData === null) anoDaData = ano(); // ano antes da edição (para reajustar as bases)
    cur().cab[t.dataset.cab] = t.value; delete errosLocais[`cab:${t.dataset.cab}`];
    if (t.dataset.cab === 'pCBSSN') cur().cab.pCBSSNAuto = false;
    if (t.dataset.cab === 'hojeDAS' || t.dataset.cab === 'hojePartilhaPC') {
      preencherCbsDoDas();
      const aj = document.getElementById('ajuda-pCBSSN'); if (aj) aj.textContent = textoCbsDoDas(cur().cab);
      const falta = vazio(cur().cab.hojeDAS) || vazio(cur().cab.hojePartilhaPC);
      const box = document.getElementById('box-das');
      box?.classList.toggle('border-amber-300', falta); box?.classList.toggle('bg-amber-50', falta);
      box?.classList.toggle('border-slate-200', !falta); box?.classList.toggle('bg-slate-50', !falta);
    }
    salvar();
    if (SO_COMPARATIVO.test(t.dataset.cab)) renderComparativo();
    if (/^hoje(ICMS|ISS)$/.test(t.dataset.cab)) {
      const falta = vazio(cur().cab.hojeICMS) && vazio(cur().cab.hojeISS);
      const box = document.getElementById('box-hoje');
      box?.classList.toggle('border-amber-300', falta); box?.classList.toggle('bg-amber-50', falta);
      box?.classList.toggle('border-slate-200', !falta); box?.classList.toggle('bg-slate-50', !falta);
    }
    return;
  }
  if (t.dataset.busca !== undefined) {
    const i = Number(t.dataset.busca);
    cur().itens[i].descricao = t.value;
    salvar();
    clearTimeout(timerBusca);
    timerBusca = setTimeout(() => mostrarSugestoes(i, t.value), 180);
    return;
  }
  if (t.dataset.compra !== undefined && t.type !== 'checkbox') {
    const c = cur().compras[Number(t.dataset.compra)];
    if (c) { c[t.dataset.ck] = t.value; salvar(); if (/^hoje/.test(t.dataset.ck)) renderComparativo(); }
    return;
  }
  if (t.dataset.k !== undefined && t.type !== 'radio') {
    const it = cur().itens[Number(t.dataset.i)];
    // Valor de item da nota editado à mão: passa a ser o valor da venda, e a base sai dele (como nos digitados).
    if (t.dataset.k === 'baseCalculo' && it.origemBase && S.modo === 'rg') {
      it.origemBase = ''; it.valorVenda = '';
      document.getElementById(`origem-${t.dataset.i}`)?.remove();
      const rot = document.querySelector(`label[for="valor-${t.dataset.i}"]`);
      if (rot) rot.textContent = ROTULO_VALOR.venda;
    }
    it[t.dataset.k] = t.value;
    delete errosLocais[`${t.dataset.i}:${t.dataset.k}`];
    t.classList.remove('campo-erro');
    salvar();
    if (SO_COMPARATIVO.test(t.dataset.k)) renderComparativo();
  }
});

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.id === 'arq-xml') { importarXmls(t.files).finally(() => { t.value = ''; }); return; }
  if (t.id === 'arq-simulacao') { abrirArquivos(t.files).finally(() => { t.value = ''; }); return; }
  if (t.id === 'arq-compras') { importarCompras(t.files).finally(() => { t.value = ''; }); return; }
  if (t.id === 'cab-hojeIndustria') { cur().cab.hojeIndustria = t.checked; salvar(); renderComparativo(); return; }
  if (t.dataset.compra !== undefined && t.type === 'checkbox') { const c = cur().compras[Number(t.dataset.compra)]; if (c) { c[t.dataset.ck] = t.checked; salvar(); } return; }
  if (t.dataset.compra !== undefined && t.dataset.ck === 'ncm' && /^\d{8}$/.test(t.value.replace(/\D/g, ''))) { sugerirTratamentoCompra(Number(t.dataset.compra)); return; }
  if (t.dataset.ano !== undefined) {
    const antes = ano();
    const y = Number(t.value);
    cur().cab.data = y === Number(hoje.slice(0, 4)) ? hoje : `${y}-01-15`;
    reajustarBasesDaNota(antes);
    resultado = null; salvar(); renderTudo();
    return;
  }
  if (t.dataset.situacao !== undefined) {
    const [crt, reg] = t.value.split('|');
    cur().cab.CRT = crt; cur().cab.tpRegimeIBSCBS = reg;
    resultado = null; salvar();
    return;
  }
  if (t.dataset.trat !== undefined) {
    cur().itens[Number(t.dataset.trat)].cClassTrib = t.value;
    Object.keys(errosLocais).filter((x) => x.startsWith(`${t.dataset.trat}:`)).forEach((x) => delete errosLocais[x]);
    salvar(); renderItens();
    return;
  }
  if (t.dataset.redesenha !== undefined) { renderItens(); return; }
  if (t.dataset.cab === 'data' || (t.dataset.cab === 'tpDoc' && S.modo === 'sn')) {
    if (t.dataset.cab === 'data') { reajustarBasesDaNota(anoDaData); anoDaData = null; salvar(); }
    resultado = null; renderTudo(); return;
  }
  if (t.dataset.cab === 'uf') { cur().cab.municipio = ''; renderCabecalho(); return; }
  if (['aliqCbs', 'aliqIbsUf', 'aliqIbsMun', 'pCBSSN', 'pIBSSN', 'cAtivSN'].includes(t.dataset.cab)) renderItens(); // atualiza os "padrão" dos itens
});

// lembra quais "Mais opções" estão abertas
document.addEventListener('toggle', (ev) => {
  const id = ev.target.dataset?.lembrar;
  if (id) { if (ev.target.open) abertos.add(id); else abertos.delete(id); }
}, true);

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('button, [data-modo]');
  if (!t) return;
  if (t.dataset.modo) { if (S.modo !== t.dataset.modo) { S.modo = t.dataset.modo; errosLocais = {}; salvar(); renderTudo(); } return; }
  if (t.dataset.sug !== undefined) { escolherSugestao(Number(t.dataset.i), Number(t.dataset.sug)); return; }
  if (t.dataset.trocar !== undefined) {
    const i = Number(t.dataset.trocar);
    Object.assign(cur().itens[i], { ncm: '', nbs: '', cClassTrib: '000001', temIS: false });
    salvar();
    renderItens().then(() => { const el = document.getElementById(`busca-${i}`); el?.focus(); el?.select(); if (el?.value) mostrarSugestoes(i, el.value); });
    return;
  }
  if (t.dataset.remover !== undefined) {
    cur().itens.splice(Number(t.dataset.remover), 1);
    if (!cur().itens.length) cur().itens.push(itemVazio());
    resultado = null; errosLocais = {}; salvar(); renderTudo();
    return;
  }
  if (t.dataset.explicar) { explicar(t.dataset.explicar, t.nextElementSibling); return; }
  if (t.dataset.ajuda) { alternarAjuda(t); return; }
  if (t.dataset.acao === 'das-mes') { dasDoMes(); return; }
  if (t.dataset.acao === 'ir-hoje') { irParaCampo(t.dataset.campo); return; }
  if (t.dataset.acao === 'xml') { baixarXml(); return; }
  if (t.dataset.acao === 'planilha') { baixarPlanilha(); return; }
  if (t.dataset.acao === 'projecao') { rodarProjecao(); return; }
  if (t.dataset.acao === 'add-compra') { if (cur().compras.length < LIMITE_COMPRAS) { cur().compras.push(compraVazia()); salvar(); renderCompras(); } return; }
  if (t.dataset.removerCompra !== undefined) { cur().compras.splice(Number(t.dataset.removerCompra), 1); salvar(); renderCompras(); return; }
  if (t.dataset.acao === 'limpar-compras') { if (confirm('Remover todas as compras desta simulação?')) { cur().compras = []; salvar(); renderCompras(); } return; }
  if (t.dataset.simAbrir) { abrirSalva(t.dataset.simAbrir); return; }
  if (t.dataset.simArquivo) { baixarSalva(t.dataset.simArquivo); return; }
  if (t.dataset.simExcluir) { excluirSalva(t.dataset.simExcluir); return; }
  switch (t.id) {
    case 'btn-add': adicionarItem(); break;
    case 'btn-colar': $('#painel-colar').classList.toggle('hidden'); $('#txt-colar').focus(); break;
    case 'btn-colar-ok': adicionarColagem(); break;
    case 'btn-colar-cancelar': $('#painel-colar').classList.add('hidden'); break;
    case 'btn-exemplo-guia':
    case 'btn-exemplo': {
      if (!podeTrocar()) break;
      S.simId = ''; assinaturaSalva = null;
      const ex = EXEMPLOS[S.modo]();
      S[S.modo] = { cab: { ...estadoInicial()[S.modo].cab, ...ex.cab }, itens: ex.itens.map((x) => ({ ...itemVazio(), ...x })), compras: [] };
      S.cliente = { ...S.cliente, ...ex.cliente };
      resultado = null; errosLocais = {}; msgImport(''); salvar(); renderTudo();
      break;
    }
    case 'btn-limpar':
      if (!podeTrocar()) break;
      S.simId = ''; assinaturaSalva = null;
      S[S.modo] = estadoInicial()[S.modo];
      S.cliente = { ...estadoInicial().cliente, responsavel: S.cliente.responsavel };
      resultado = null; errosLocais = {}; msgImport(''); salvar(); renderTudo();
      break;
    case 'btn-calcular': calcular(); break;
    case 'btn-salvar': salvarSimulacao(); break;
    case 'btn-salvas': abrirSalvas(); break;
    case 'btn-fechar-salvas': fecharSalvas(); break;
    case 'btn-backup': baixarBackup(); break;
    case 'btn-validos': recalcularValidos(); break;
    case 'btn-apresentar': abrirApresentacao(); break;
    case 'btn-fechar-apresentacao': fecharApresentacao(); break;
    case 'btn-imprimir': imprimir(); break;
    default:
  }
});

async function adicionarItem() {
  cur().itens.push(itemVazio());
  salvar();
  await renderItens();
  document.getElementById(`busca-${cur().itens.length - 1}`)?.focus();
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !$('#apresentacao').classList.contains('hidden')) { fecharApresentacao(); return; }
  if (ev.key === 'Escape' && !$('#painel-salvas').classList.contains('hidden')) { fecharSalvas(); return; }
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key).toLowerCase() === 's') { ev.preventDefault(); salvarSimulacao(); return; }
  const t = ev.target;
  // Enter no valor: vai para o próximo item (ou cria um novo) — digitação contínua, sem mouse.
  if (ev.key === 'Enter' && t.dataset?.valor !== undefined) {
    ev.preventDefault();
    const i = Number(t.dataset.valor);
    if (i === cur().itens.length - 1) adicionarItem();
    else document.getElementById(`busca-${i + 1}`)?.focus();
    return;
  }
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); calcular(); return; }
  // teclado na lista de sugestões: setas, Enter e Esc
  const i = t.dataset?.busca ?? (t.classList?.contains('sug') ? t.dataset.i : undefined);
  if (i === undefined) return;
  const box = document.getElementById(`sug-${i}`);
  const itens = box ? [...box.querySelectorAll('.sug')] : [];
  if (ev.key === 'Escape') { esconderSugestoes(i); return; }
  if (!itens.length || box.classList.contains('hidden')) return;
  const pos = itens.indexOf(document.activeElement);
  if (ev.key === 'ArrowDown') { ev.preventDefault(); itens[Math.min(pos + 1, itens.length - 1)].focus(); }
  if (ev.key === 'ArrowUp') { ev.preventDefault(); if (pos <= 0) document.getElementById(`busca-${i}`)?.focus(); else itens[pos - 1].focus(); }
  if (ev.key === 'Enter' && t.dataset.busca !== undefined) { ev.preventDefault(); itens[0].click(); }
});

// clicar fora fecha as sugestões
document.addEventListener('focusin', (ev) => {
  document.querySelectorAll('[id^="sug-"]').forEach((box) => {
    if (!box.contains(ev.target) && ev.target.id !== `busca-${box.id.slice(4)}`) box.classList.add('hidden');
  });
});
document.addEventListener('mousedown', (ev) => {
  if (!ev.target.closest('[id^="sug-"], [data-busca]')) document.querySelectorAll('[id^="sug-"]').forEach((b) => b.classList.add('hidden'));
});

// arrastar XML para a área dos itens
const areaItens = () => $('#secao-itens');
document.addEventListener('dragover', (ev) => {
  if (ev.dataTransfer?.types?.includes('Files') && areaItens()?.contains(ev.target)) { ev.preventDefault(); areaItens().classList.add('ring-2', 'ring-copper-400'); }
});
document.addEventListener('dragleave', (ev) => { if (!areaItens()?.contains(ev.relatedTarget)) areaItens()?.classList.remove('ring-2', 'ring-copper-400'); });
document.addEventListener('drop', (ev) => {
  if (!areaItens()?.contains(ev.target)) return;
  ev.preventDefault();
  areaItens().classList.remove('ring-2', 'ring-copper-400');
  if (ev.dataTransfer?.files?.length) importarXmls(ev.dataTransfer.files);
});

// ============================================================ status das calculadoras
async function statusApis() {
  // Só aparece quando há problema: com as duas no ar, o topo fica limpo.
  const ping = async (nome, url) => {
    const ok = await fetch(url).then((x) => x.ok).catch(() => false);
    return ok ? '' : `<span class="selo bg-red-200 text-red-900" title="Ligue o Docker e rode docker compose up -d">Calculadora ${nome} fora do ar</span>`;
  };
  const [a, b] = await Promise.all([
    ping('Regime Regular', `${API.rg}/dados-abertos/ufs`),
    ping('Simples', `${API.sn}/simples-nacional/atividades?data=${hoje}`),
  ]);
  $('#status-apis').innerHTML = a + b;
}

$('#rodape-versao').textContent = `Simulador v${VERSAO} · calculadoras oficiais da Receita Federal: `
  + `Regime Regular ${CALCULADORAS.rg} · Simples Nacional ${CALCULADORAS.sn}.`;
renderTudo();
statusSimulacao();
statusApis();
