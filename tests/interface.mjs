// Bateria da interface (navegador de verdade) + segurança HTTP.
//
//   node tests/interface.mjs                  (com o docker compose rodando)
//   GRUPOS=unidades,requisicoes VERBOSO=1 node tests/interface.mjs
//   NAVEGADOR="C:/caminho/chrome.exe" node tests/interface.mjs
//
// Grupos:
//   unidades     funções puras do front (formato, XML, planilha, busca, escape)
//   requisicoes  o JSON que a tela manda para as calculadoras, cenário por cenário
//   respostas    o que a tela mostra = o que a calculadora devolveu (centavo a centavo, cenários aleatórios)
//   ataques      XSS, localStorage corrompido, valores inválidos, XML malicioso, colagem gigante,
//                cliques repetidos, calculadora fora do ar, limite de pedidos
//   http         cabeçalhos de segurança, rotas fechadas, métodos, limites do gateway, limite de pedidos
//   layout       desktop: duas colunas, painel fixo, aviso de resultado desatualizado, aviso em tela estreita
//   foradas      Simples dentro × fora do DAS · projecaosn  projeção do Simples
//   comparativo  hoje × reforma: contas (presumido, real, serviço, 2026, nota), painel, relatório, planilha, XML, Simples
//   projecao     ano a ano 2026-2033: IBS por ano, ICMS/ISS caindo, pedidos à calculadora, quadro, relatório
//   compras      créditos das compras: contas, XML de compra (regular e Simples), comparativo, Real, projeção
//   usabilidade  quem está começando: passo a passo, rótulos, "?" dos termos, ICMS esquecido, DAS do mês, mensagens
//   salvas       simulações salvas (salvar, status, lista, busca, abrir, excluir, arquivo), planilha CSV, dados corrompidos
import puppeteer from 'puppeteer-core';
import { existsSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://localhost:8000';
const VERBOSO = process.env.VERBOSO === '1';
const GRUPOS = (process.env.GRUPOS || 'unidades,requisicoes,respostas,ataques,http,acesso,layout,salvas,comparativo,projecao,compras,foradas,projecaosn,usabilidade').split(',');
const SEMENTE = Number(process.env.SEMENTE || 20261125);
const NAVEGADOR = process.env.NAVEGADOR || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].find((c) => existsSync(c));
if (!NAVEGADOR) { console.error('Navegador não encontrado. Informe NAVEGADOR=caminho/do/chrome-ou-edge'); process.exit(2); }

// ------------------------------------------------------------------ registro
const resultados = [];
function registrar(grupo, nome, ok, detalhe = '') {
  resultados.push({ grupo, nome, ok: !!ok, detalhe });
  if (VERBOSO || !ok) console.log(`${ok ? '  ✓' : '  ✗'} [${grupo}] ${nome}${ok ? '' : `\n      ${String(detalhe).slice(0, 600)}`}`);
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let rnd = SEMENTE >>> 0;
const aleatorio = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 2 ** 32; };
const escolher = (l) => l[Math.floor(aleatorio() * l.length)];

// ------------------------------------------------------------------ navegador
// O Edge deste Windows reabre o navegador em outro processo e o msedge.exe chamado sai na hora (código 0).
// O puppeteer.launch acompanha esse primeiro processo, acha que o navegador não abriu e deixa um Edge órfão.
// Por isso a bateria abre o navegador ela mesma, numa porta e num perfil próprios, e conecta pela porta:
// funciona com o navegador reabrindo ou não, e o nav.close() do fim fecha o navegador de verdade.
async function abrirNavegador() {
  const perfil = mkdtempSync(join(tmpdir(), 'bateria-interface-'));
  const porta = 9400 + Math.floor(Math.random() * 400);
  const args = puppeteer.defaultArgs({ headless: true }).filter((a) => a !== 'about:blank');
  spawn(NAVEGADOR, [...args, `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  const url = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${url}/json/version`)).ok) return { nav: await puppeteer.connect({ browserURL: url, defaultViewport: null }), perfil }; } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`o navegador não respondeu na porta ${porta} (${NAVEGADOR})`);
}
const { nav, perfil: perfilNavegador } = await abrirNavegador();
let pagina;
let errosJs = [];
let pedidos = [];   // POSTs para as calculadoras: { url, corpo }
let respostas = {}; // url → corpo JSON da última resposta de observabilidade
let interceptar = null; // (req) => 'abortar' | {status, body} | undefined
let dialogos = [];  // mensagens de confirm()/alert() que a tela abriu

async function novaPagina() {
  if (pagina) await pagina.close();
  pagina = await nav.newPage();
  await pagina.setViewport({ width: 1200, height: 900 });
  errosJs = []; pedidos = []; respostas = {};
  pagina.on('pageerror', (e) => errosJs.push(e.message));
  // confirm() de "perder alterações não salvas": a bateria sempre aceita (senão o clique trava)
  pagina.on('dialog', (d) => { dialogos.push(d.message()); d.accept().catch(() => {}); });
  pagina.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|status of 4\d\d|status of 5\d\d/.test(m.text())) errosJs.push(m.text()); });
  await pagina.setRequestInterception(true);
  pagina.on('request', (req) => {
    if (req.method() === 'POST' && /\/(rg|sn)\//.test(req.url())) pedidos.push({ url: req.url(), corpo: JSON.parse(req.postData() || 'null') });
    const acao = interceptar?.(req);
    if (acao === 'abortar') return req.abort('failed');
    if (acao && typeof acao === 'object') return req.respond(acao);
    return req.continue();
  });
  pagina.on('response', async (r) => {
    if (/observabilidade\/(regime-geral|simples-nacional)$/.test(r.url()) && r.request().method() === 'POST') {
      try { respostas[new URL(r.url()).pathname] = await r.json(); } catch { /* não-JSON */ }
    }
  });
  return pagina;
}

/** Abre a tela com um estado pronto no localStorage (como se o usuário tivesse preenchido). */
async function abrirCom(estado) {
  await novaPagina();
  await pagina.goto(`${BASE}/`, { waitUntil: 'load' });
  await pagina.evaluate((e) => { localStorage.clear(); if (e !== undefined) localStorage.setItem('conser-simulador-rtc', typeof e === 'string' ? e : JSON.stringify(e)); }, estado);
  await pagina.reload({ waitUntil: 'load' });
  await esperarTela();
}
const esperarTela = () => pagina.waitForFunction(() => document.querySelectorAll('#itens article').length > 0, { timeout: 30000 }).then(() => espera(300));
const texto = (sel) => pagina.$eval(sel, (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
async function calcularNaTela() {
  const antes = pedidos.length;
  await pagina.click('#btn-calcular');
  await pagina.waitForFunction(() => !document.querySelector('#btn-calcular').disabled && !/Calculando/.test(document.querySelector('#msg-acao').innerText), { timeout: 60000 });
  await espera(400);
  return pedidos.slice(antes);
}
const obs = (lista) => lista.filter((p) => /observabilidade\/(regime-geral|simples-nacional)$/.test(p.url));

// ------------------------------------------------------------------ cenários
const ALIQ = { aliqCbs: '8.8', aliqIbsUf: '0.05', aliqIbsMun: '0.05' };
const item = (x) => ({ descricao: '', ncm: '', nbs: '', cClassTrib: '000001', baseCalculo: '', quantidade: '', unidade: '', temIS: false, aliqIS: '', aliqISAdRem: '', valorIS: '', aliqCbs: '', aliqIbsUf: '', aliqIbsMun: '', cAtivSN: '', pCBSSN: '', pIBSSN: '', origemBase: '', ...x });
const estadoRG = (itens, cab = {}, cliente = {}) => ({
  modo: 'rg', cliente: { nome: 'Cliente Teste', cnpj: '', responsavel: '', obs: '', ...cliente },
  rg: { cab: { data: '2027-03-10', hora: '10:00', uf: 'RN', municipio: '2402006', tpDoc: '55', tpEnteGov: '', ...ALIQ, ...cab }, itens: itens.map(item) },
  sn: { cab: { data: '2027-03-10', tpDoc: '55', CRT: '1', tpRegimeIBSCBS: '', tpEnteGov: '', cAtivSN: '', pCBSSN: '', pIBSSN: '' }, itens: [item({})] },
});
const estadoSN = (itens, cab = {}, cliente = {}) => ({
  modo: 'sn', cliente: { nome: 'Cliente Teste', cnpj: '', responsavel: '', obs: '', ...cliente },
  rg: estadoRG([{}]).rg,
  sn: { cab: { data: '2027-03-10', tpDoc: '55', CRT: '1', tpRegimeIBSCBS: '', tpEnteGov: '', cAtivSN: '01', pCBSSN: '0,62', pIBSSN: '0', ...cab }, itens: itens.map(item) },
});

// Combinações conferidas na calculadora oficial (código × tratamento × redução)
const POOL_RG = [
  { ncm: '04061090', cClassTrib: '200003' }, { ncm: '10063021', cClassTrib: '200003' }, { ncm: '07020000', cClassTrib: '200014' },
  { ncm: '34011190', cClassTrib: '200035' }, { ncm: '48181000', cClassTrib: '200035' }, { ncm: '62044200', cClassTrib: '000001' },
  { ncm: '84713012', cClassTrib: '000001' }, { nbs: '123012100', cClassTrib: '200029' }, { nbs: '122012000', cClassTrib: '200028' },
  { nbs: '126021000', cClassTrib: '000001' }, { nbs: '113022100', cClassTrib: '200052' },
];
const POOL_SN = [{ ncm: '62044200' }, { ncm: '63023100' }, { ncm: '63049900' }, { ncm: '04061090', cClassTrib: '200003' }, { ncm: '84713012' }];
const valorAleatorio = () => {
  const reais = escolher([1, 9, 10, 99, 100, 189, 950, 1234, 25000, 999999]);
  const cent = escolher([0, 1, 5, 25, 50, 99]);
  const v = reais + cent / 100;
  // formatos que uma pessoa digitaria
  return escolher([
    v.toFixed(2).replace('.', ','),
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
    `R$ ${v.toFixed(2).replace('.', ',')}`,
    v.toFixed(2),
  ]);
};

// ================================================================== 1. unidades
async function grupoUnidades() {
  const G = 'unidades';
  await abrirCom(undefined);
  const r = await pagina.evaluate(async () => {
    const f = await import('/assets/js/formato.js');
    const im = await import('/assets/js/importar.js');
    const bu = await import('/assets/js/busca.js');
    const rel = await import('/assets/js/relatorio.js');
    const saida = {};
    saida.valorBR = Object.fromEntries(['R$ 1.500,00', '1500,5', '10.50', '1.500', '1.234.567,89', '  79,80 ', '', 'abc', '-5', '1e5', '1,2,3', '0,00', '12.5', '100'].map((v) => [v, f.valorBR(v)]));
    const nfe = (corpo, extra = '') => `<?xml version="1.0"?>${extra}<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe><ide><mod>55</mod><nNF>9</nNF></ide><emit><xNome>EMPRESA</xNome><CNPJ>00000000000191</CNPJ><enderEmit><cMun>2402006</cMun><UF>RN</UF></enderEmit><CRT>3</CRT></emit>${corpo}</infNFe></NFe>`;
    const det = (x = '') => `<det><prod><xProd>ARROZ</xProd><NCM>10063021</NCM><qCom>2</qCom><uCom>UN</uCom><vProd>100.00</vProd><vDesc>5.00</vDesc>${x}</prod><imposto><ICMS><ICMS00><vICMS>18.00</vICMS></ICMS00></ICMS><IPI><IPITrib><vIPI>3.00</vIPI></IPITrib></IPI><IBSCBS><CST>200</CST><cClassTrib>200003</cClassTrib></IBSCBS></imposto></det>`;
    const tenta = (t) => { try { return { ok: true, v: im.lerNFe(t) }; } catch (e) { return { ok: false, erro: e.message }; } };
    saida.xmlValido = tenta(nfe(det()));
    saida.xmlPrefixo = tenta(`<nfe:nfeProc xmlns:nfe="http://www.portalfiscal.inf.br/nfe"><nfe:NFe><nfe:infNFe><nfe:emit><nfe:CRT>1</nfe:CRT></nfe:emit><nfe:det><nfe:prod><nfe:NCM>62044200</nfe:NCM><nfe:vProd>10.00</nfe:vProd></nfe:prod></nfe:det></nfe:infNFe></nfe:NFe></nfe:nfeProc>`);
    saida.xmlBomba = tenta(`<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><NFe><infNFe><det><prod><xProd>&c;</xProd></prod></det></infNFe></NFe>`);
    saida.xmlXXE = tenta(nfe(det(), '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>'));
    saida.xmlQuebrado = tenta('<NFe><infNFe><det>');
    saida.xmlNaoNfe = tenta('<?xml version="1.0"?><CompNfse><Nfse/></CompNfse>');
    saida.xmlVazio = tenta('   ');
    saida.xmlSemItens = tenta(nfe(''));
    saida.xmlValoresLixo = tenta(nfe('<det><prod><NCM>10063021</NCM><vProd>-50</vProd><vDesc>abc</vDesc><vFrete>1e9</vFrete></prod></det>'));
    saida.xmlMuitosItens = tenta(nfe(det().repeat(1001)));
    saida.xmlHtml = tenta(nfe('<det><prod><xProd>&lt;img src=x onerror=alert(1)&gt;</xProd><NCM>10063021</NCM><vProd>1.00</vProd></prod></det>'));
    saida.colagem = im.lerColagem('Descrição\tNCM\tQtd\tValor\nQueijo\t0406.10.90\t3\t79,80\nServiço;123012100;R$ 300,00\n10063021\t1.234,56\tArroz tipo 1\nsem código\t\t10,00\n84713012\t2\t3\n');
    saida.colagemGigante = (() => { const x = im.lerColagem('Arroz\t10063021\t10,00\n'.repeat(5000)); return { itens: x.itens.length, cortadas: x.cortadas }; })();
    const b = async (q, o) => { const x = await bu.buscar(q, 3, o); return [...x.atalhos.map((a) => a.codigo), ...x.resultados.map((y) => y.codigo)]; };
    saida.busca = {
      queijo: await b('queijo coalho'), codigo: await b('0406.10.90'), cabelo: await b('corte de cabelo'),
      cabeloSN: await b('corte de cabelo', { soProdutos: true }), vazio: await b(''), lixo: await b('zzqqxxkk'),
      injecao: await b('<script>alert(1)</script>'), regex: await b('.*+?()[]{}|\\'),
    };
    const t = await bu.tratamentosPara('produto', '04061090', '2027-03-10');
    saida.tratQueijo = { opcoes: t.opcoes.map((o) => o.cClassTrib), condicionais: t.condicionais.map((o) => o.cClassTrib) };
    const t2 = await bu.tratamentosPara('servico', '113022100', '2027-03-10');
    saida.tratContab = { opcoes: t2.opcoes.map((o) => o.cClassTrib), condicionais: t2.condicionais.map((o) => o.cClassTrib) };
    saida.esc = rel.esc('<img src=x onerror="a()">&\'');
    return saida;
  });
  const v = r.valorBR;
  registrar(G, 'valorBR: formatos brasileiros', v['R$ 1.500,00'] === '1500.00' && v['1500,5'] === '1500.5' && v['10.50'] === '10.50' && v['1.500'] === '1500' && v['1.234.567,89'] === '1234567.89' && v['  79,80 '] === '79.80' && v['12.5'] === '12.5' && v['100'] === '100', JSON.stringify(v));
  const RE = /^\d{1,13}(\.\d{1,2})?$/;
  registrar(G, 'valorBR: lixo não vira número válido', ['abc', '-5', '1e5', '1,2,3', ''].every((k) => !RE.test(v[k])), JSON.stringify(v));
  const x = r.xmlValido.v;
  registrar(G, 'XML: lê emitente, itens e impostos', r.xmlValido.ok && x.crt === '3' && x.mod === '55' && x.itens[0].ncm === '10063021' && x.itens[0].vProd === 100 && x.itens[0].vDesc === 5 && x.itens[0].vICMS === 18 && x.itens[0].vIPI === 3 && x.itens[0].cClassTrib === '200003', JSON.stringify(r.xmlValido).slice(0, 300));
  registrar(G, 'XML: aceita prefixo de namespace (nfe:NFe)', r.xmlPrefixo.ok && r.xmlPrefixo.v.itens[0].ncm === '62044200' && r.xmlPrefixo.v.crt === '1', JSON.stringify(r.xmlPrefixo).slice(0, 200));
  registrar(G, 'XML: recusa bomba de entidades', !r.xmlBomba.ok && /DOCTYPE/.test(r.xmlBomba.erro), JSON.stringify(r.xmlBomba));
  registrar(G, 'XML: recusa XXE', !r.xmlXXE.ok && /DOCTYPE/.test(r.xmlXXE.erro), JSON.stringify(r.xmlXXE));
  registrar(G, 'XML: quebrado / não-NF-e / vazio / sem itens dão mensagem', !r.xmlQuebrado.ok && !r.xmlNaoNfe.ok && /NFS-e/.test(r.xmlNaoNfe.erro) && !r.xmlVazio.ok && !r.xmlSemItens.ok, [r.xmlQuebrado.erro, r.xmlNaoNfe.erro, r.xmlVazio.erro, r.xmlSemItens.erro].join(' | '));
  const lixo = r.xmlValoresLixo.v?.itens?.[0];
  registrar(G, 'XML: valores negativos ou inválidos viram 0 (o 1e9 também)', r.xmlValoresLixo.ok && lixo.vProd === 0 && lixo.vDesc === 0 && lixo.vFrete === 0, JSON.stringify(lixo));
  registrar(G, 'XML: mais de 1000 itens é recusado', !r.xmlMuitosItens.ok && /limite/.test(r.xmlMuitosItens.erro), JSON.stringify(r.xmlMuitosItens).slice(0, 200));
  registrar(G, 'XML: HTML no nome do produto chega como texto (não como tag)', r.xmlHtml.ok && r.xmlHtml.v.itens[0].xProd === '<img src=x onerror=alert(1)>', JSON.stringify(r.xmlHtml.v?.itens?.[0]));
  const c = r.colagem;
  registrar(G, 'colagem: colunas em qualquer ordem, cabeçalho e linhas sem código ignorados',
    c.itens.length === 4 && c.itens[0].codigo === '04061090' && c.itens[0].valor === '79,80' && c.itens[1].codigo === '123012100' && c.itens[1].tipo === 'servico' && c.itens[1].valor === 'R$ 300,00'
      && c.itens[2].descricao === 'Arroz tipo 1' && c.itens[2].valor === '1.234,56'
      && c.itens[3].codigo === '84713012' && c.itens[3].valor === '3' // "quantidade 2, valor 3": vale o último número
      && c.ignoradas.length === 2, JSON.stringify(c));
  registrar(G, 'colagem: limite de 1000 linhas', r.colagemGigante.itens === 1000 && r.colagemGigante.cortadas === 4000, JSON.stringify(r.colagemGigante));
  const bs = r.busca;
  registrar(G, 'busca: nome, código, atalho de serviço, só produtos no Simples', bs.queijo[0] === '04061090' && bs.codigo[0] === '04061090' && bs.cabelo[0] === '126021000' && !bs.cabeloSN.includes('126021000') && bs.vazio.length === 0, JSON.stringify(bs));
  registrar(G, 'busca: texto malicioso não quebra (regex, script)', Array.isArray(bs.injecao) && Array.isArray(bs.regex) && bs.lixo.length === 0, JSON.stringify(bs));
  registrar(G, 'tratamento: queijo = cesta básica + normal; condicionais só do ramo', r.tratQueijo.opcoes.join() === '200003,000001' && !r.tratQueijo.condicionais.includes('200009'), JSON.stringify(r.tratQueijo));
  registrar(G, 'tratamento: contabilidade = normal + profissão regulamentada (condicional)', r.tratContab.opcoes.join() === '000001' && r.tratContab.condicionais.includes('200052'), JSON.stringify(r.tratContab));
  registrar(G, 'escape de HTML', r.esc === '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;', r.esc);
  const versao = readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();
  const rodape = await texto('#rodape-versao');
  const mod = await pagina.evaluate(async () => { const v = await import('/assets/js/versao.js'); return { VERSAO: v.VERSAO, ...v.CALCULADORAS }; });
  registrar(G, 'versão: rodapé mostra a versão do produto e das calculadoras', rodape.includes('v' + versao) && rodape.includes(mod.rg) && rodape.includes(mod.sn) && mod.VERSAO === versao, rodape);
  let coerente = '';
  try { execFileSync(process.execPath, [fileURLToPath(new URL('../tools/versao.mjs', import.meta.url))], { stdio: 'pipe' }); } catch (e) { coerente = String(e.stderr || e.message); }
  registrar(G, 'versão: VERSION, CHANGELOG, compose e derivados coerentes', !coerente, coerente);
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 2. requisições
async function grupoRequisicoes() {
  const G = 'requisicoes';
  // a) exemplo do regime regular
  await abrirCom(undefined);
  await pagina.click('#btn-exemplo'); await esperarTela(); await espera(1500);
  const antesEx = pedidos.length;
  let ps = obs(await calcularNaTela());
  const basesEx = pedidos.slice(antesEx).filter((p) => /base-calculo-unificada$/.test(p.url)).map((p) => p.corpo);
  let c = ps[0]?.corpo;
  const its = c?.itens || [];
  registrar(G, 'RG: um pedido de observabilidade, 6 itens numerados 1..6', ps.length === 1 && its.length === 6 && its.map((x) => x.numero).join() === '1,2,3,4,5,6', JSON.stringify(c).slice(0, 300));
  registrar(G, 'RG: cabeçalho (data, UF, município, NFC-e)', c?.dhFatoGerador === '2027-03-10T10:00:00-03:00' && c.uf === 'RN' && c.municipio === 2402006 && c.tpDoc === 65, JSON.stringify({ dh: c?.dhFatoGerador, uf: c?.uf, m: c?.municipio, t: c?.tpDoc }));
  registrar(G, 'RG: CST sai do cClassTrib e as alíquotas padrão vão em todo item', its.every((x) => x.cst === x.cClassTrib.slice(0, 3) && x.aliquotasNominais?.cbs === 8.8 && x.aliquotasNominais.ibsEstadual === 0.05 && x.aliquotasNominais.ibsMunicipal === 0.05), JSON.stringify(its.map((x) => [x.cst, x.cClassTrib, x.aliquotasNominais])));
  // Exemplo com ICMS de 18%: "79,80" vai como 79.8 à calculadora de base, e a base sem o ICMS (65,44) ao cálculo.
  registrar(G, 'RG: valores "79,80" chegam como número 79.8 e a base sai sem o ICMS de 18%',
    basesEx.some((b) => b.vProd === 79.8 && b.vICMS === 14.36) && its[0]?.baseCalculo === 65.44 && its[5]?.baseCalculo === 154.98, JSON.stringify([basesEx[0], its.map((x) => x.baseCalculo)]));
  registrar(G, 'RG: descrição e campos internos da tela não vão para a calculadora', its.every((x) => !('descricao' in x) && !('temIS' in x) && !('origemBase' in x) && !('aliqCbs' in x)), Object.keys(its[0] || {}).join(','));
  registrar(G, 'RG: com todos válidos, chama também o endpoint clássico (para o XML)', pedidos.some((p) => /\/rg\/calculadora\/regime-geral$/.test(p.url)), pedidos.map((p) => p.url).join(' '));

  // b) alíquota diferente num item, serviço junto, Seletivo
  await abrirCom(estadoRG([
    { descricao: 'Notebook', ncm: '84713012', baseCalculo: '1.000,00', aliqCbs: '10' },
    { descricao: 'Consulta', nbs: '123012100', cClassTrib: '200029', baseCalculo: '300' },
    { descricao: 'Cerveja', ncm: '22030000', baseCalculo: '90,00', temIS: true, aliqIS: '10' },
  ]));
  ps = obs(await calcularNaTela()); c = ps[0]?.corpo;
  const [n, s, b] = c?.itens || [];
  registrar(G, 'RG: alíquota do item sobrepõe a padrão só naquele item', n?.aliquotasNominais?.cbs === 10 && s?.aliquotasNominais?.cbs === 8.8, JSON.stringify([n?.aliquotasNominais, s?.aliquotasNominais]));
  registrar(G, 'RG: com serviço (NBS), o tipo de documento não é enviado', c && !('tpDoc' in c) && s?.nbs === '123012100' && !('ncm' in s), JSON.stringify({ tpDoc: c?.tpDoc, s }));
  registrar(G, 'RG: Seletivo vai com base = valor do item e alíquota ad valorem', b?.impostoSeletivo?.cst === '000' && b.impostoSeletivo.cClassTrib === '000001' && b.impostoSeletivo.baseCalculo === 90 && b.aliquotasNominais?.impostoSeletivo?.adValorem === 10, JSON.stringify(b));

  // c) 2026: sem alíquotas nominais
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }], { data: '2026-11-25' }));
  ps = obs(await calcularNaTela()); c = ps[0]?.corpo;
  registrar(G, 'RG 2026: não envia alíquotas nominais (a API proíbe antes de 2027)', c?.itens?.[0] && !('aliquotasNominais' in c.itens[0]), JSON.stringify(c?.itens?.[0]));

  // d) Simples
  await abrirCom(undefined);
  await pagina.click('[data-modo="sn"]'); await esperarTela(); await espera(800);
  await pagina.click('#btn-exemplo'); await esperarTela(); await espera(1200);
  ps = obs(await calcularNaTela()); c = ps[0]?.corpo;
  const i0 = c?.itens?.[0];
  registrar(G, 'SN: tudo como texto; atividade e alíquotas do cabeçalho em cada item', c?.tpDoc === '55' && c.CRT === '1' && c.data === '2027-03-10' && i0?.cAtivSN === '01' && i0.pCBSSN === '0.62' && i0.pIBSSN === '0' && i0.baseCalculo === '1890.00' && i0.valorImpostoSeletivo === '0.00', JSON.stringify(c).slice(0, 400));
  registrar(G, 'SN: não chama o endpoint clássico', !pedidos.some((p) => /\/rg\/calculadora\/regime-geral$/.test(p.url)), pedidos.map((p) => p.url).join(' '));

  // e) item com erro de validação não gera pedido
  await abrirCom(estadoRG([{ descricao: 'sem código', baseCalculo: '10' }]));
  ps = obs(await calcularNaTela());
  registrar(G, 'item sem código escolhido: nenhum pedido sai', ps.length === 0 && /corrigir/.test(await texto('#msg-acao')), await texto('#msg-acao'));
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 3. respostas (tela = calculadora)
// A API publica "1005.00"; a tela mostra "R$ 1.005,00".
const centavosApi = (v) => Math.round(Number(v) * 100);
const centavosTela = (v) => Math.round(Number(String(v).replace(/[R$\s.]/g, '').replace(',', '.')) * 100);
async function tabelaTela() {
  // só a tabela do resultado (a primeira); o comparativo hoje × reforma tem a sua própria
  return pagina.$eval('#resultado .relatorio table', (t) => [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.split('\n')[0].trim())).filter((l) => l.length));
}
async function grupoRespostas() {
  const G = 'respostas';
  const N_RG = Number(process.env.N_RG || 20);
  const N_SN = Number(process.env.N_SN || 12);
  for (let k = 0; k < N_RG; k++) {
    const n = 1 + Math.floor(aleatorio() * 6);
    const itens = Array.from({ length: n }, () => ({ ...escolher(POOL_RG), baseCalculo: valorAleatorio() }));
    const cab = escolher([{}, { aliqCbs: '9.25', aliqIbsUf: '0.1', aliqIbsMun: '0.08' }, { data: '2026-11-25' }]);
    await abrirCom(estadoRG(itens, cab));
    await calcularNaTela();
    const api = respostas['/rg/calculadora/observabilidade/regime-geral'];
    const linhas = await tabelaTela();
    const corpo = linhas.slice(0, -1);
    const total = linhas[linhas.length - 1];
    let ok = !!api && corpo.length === n;
    const difs = [];
    (api?.objetos || []).forEach((o, i) => {
      const g = o.tribCalc?.IBSCBS?.gIBSCBS;
      const l = corpo[i] || [];
      const esperado = [g?.vBC, g?.gCBS?.vCBS, g?.vIBS].map(centavosApi);
      const tela = [l[1], l[2], l[3]].map(centavosTela);
      if (esperado.join() !== tela.join()) { ok = false; difs.push(`item ${i + 1}: api ${esperado} tela ${tela}`); }
      const carga = (esperado[0] ? ((esperado[1] + esperado[2]) / esperado[0]) * 100 : 0);
      const cargaTela = Number(String(l[l.length - 1]).replace('%', '').replace(',', '.'));
      if (esperado[0] && Math.abs(carga - cargaTela) > 0.005) { ok = false; difs.push(`carga item ${i + 1}: ${carga.toFixed(4)} tela ${cargaTela}`); }
    });
    const t = api?.total?.tribCalc?.IBSCBSTot;
    const totApi = [t?.vBCIBSCBS, t?.gCBS?.vCBS, t?.gIBS?.vIBS].map(centavosApi);
    const totTela = [total?.[1], total?.[2], total?.[3]].map(centavosTela);
    if (totApi.join() !== totTela.join()) { ok = false; difs.push(`total api ${totApi} tela ${totTela}`); }
    registrar(G, `RG aleatório #${k + 1} (${n} itens${cab.data ? ', 2026' : cab.aliqCbs ? ', alíquotas próprias' : ''})`, ok, difs.join(' | ') || JSON.stringify(api).slice(0, 300));
  }
  for (let k = 0; k < N_SN; k++) {
    const n = 1 + Math.floor(aleatorio() * 4);
    const itens = Array.from({ length: n }, () => ({ ...escolher(POOL_SN), baseCalculo: valorAleatorio() }));
    const cab = { pCBSSN: escolher(['0,62', '2.75', '0,8125', '3']), pIBSSN: escolher(['0', '1,25', '0.33']) };
    await abrirCom(estadoSN(itens, cab));
    await calcularNaTela();
    const api = respostas['/sn/calculadora/observabilidade/simples-nacional'];
    const linhas = await tabelaTela();
    const corpo = linhas.slice(0, -1);
    const total = linhas[linhas.length - 1];
    let ok = !!api && corpo.length === n;
    const difs = [];
    (api?.objetos || []).forEach((o, i) => {
      const esperado = [o.tribCalc?.vRBSNitem, o.tribCalc?.vCBSSN, o.tribCalc?.vIBSSN].map(centavosApi);
      const tela = [corpo[i]?.[1], corpo[i]?.[2], corpo[i]?.[3]].map(centavosTela);
      if (esperado.join() !== tela.join()) { ok = false; difs.push(`item ${i + 1}: api ${esperado} tela ${tela}`); }
    });
    const totApi = [api?.total?.vRBSNtot, api?.total?.vCBSSNtot, api?.total?.vIBSSNtot].map(centavosApi);
    const totTela = [total?.[1], total?.[2], total?.[3]].map(centavosTela);
    if (totApi.join() !== totTela.join()) { ok = false; difs.push(`total api ${totApi} tela ${totTela}`); }
    registrar(G, `SN aleatório #${k + 1} (${n} itens, CBS ${cab.pCBSSN}%, IBS ${cab.pIBSSN}%)`, ok, difs.join(' | ') || JSON.stringify(api).slice(0, 300));
  }
  // parcial: um item com tratamento errado
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }, { ncm: '62044200', cClassTrib: '200003', baseCalculo: '50' }, { ncm: '04061090', cClassTrib: '200003', baseCalculo: '30' }]));
  await calcularNaTela();
  const banner = await texto('#resultado');
  const erroItem = await texto('#item-1 ul');
  registrar(G, 'parcial: "2 de 3", total só dos válidos e erro em linguagem simples no item', /2 de 3 itens/.test(banner) && /Total R\$ 130,00/.test(banner) && /não vale para este produto/.test(erroItem) && /REG-011/.test(erroItem), `${banner.slice(0, 200)} || ${erroItem}`);
  await pagina.click('#btn-validos'); await espera(2500);
  registrar(G, 'parcial: "Calcular sem os itens com problema" refaz só com os válidos', /Resultado só com os itens válidos/.test(await texto('#resultado')) && obs(pedidos).at(-1)?.corpo?.itens?.length === 2, JSON.stringify(obs(pedidos).at(-1)?.corpo?.itens?.map((x) => x.ncm)));
  await pagina.click('#btn-apresentar'); await espera(800);
  const rel = await texto('#apresentacao');
  registrar(G, 'relatório: cliente, totais e aviso legal', /Cliente Teste/.test(rel) && /Total R\$ 130,00/.test(rel) && /não substitui a análise/.test(rel), rel.slice(0, 200));
  registrar(G, 'relatório: é simulação, não é guia nem produto oficial da Receita', /não é apuração, declaração nem guia de pagamento/.test(rel) && /não oficial da Receita Federal/.test(rel) && !/referência estimada/.test(rel), '');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 4. ataques
const XSS = '<img src=x onerror="window.__xss=1">';
async function semXss() {
  return pagina.evaluate(() => ({ executou: !!window.__xss, tags: document.querySelectorAll('img[src="x"], img[onerror]').length }));
}
async function grupoAtaques() {
  const G = 'ataques';
  // XSS em todos os campos de texto, no resultado e no relatório
  await abrirCom(estadoRG([{ descricao: XSS, ncm: '84713012', baseCalculo: '100', cClassTrib: '000001' }], {}, { nome: XSS, cnpj: XSS, responsavel: XSS, obs: XSS }));
  await calcularNaTela();
  await pagina.click('#btn-apresentar'); await espera(800);
  let x = await semXss();
  registrar(G, 'XSS: cliente, CNPJ, responsável, recado e descrição aparecem como texto', !x.executou && x.tags === 0 && (await texto('#apresentacao')).includes('<img src=x'), JSON.stringify(x));
  // XSS via XML importado e nome de arquivo
  await abrirCom(undefined);
  const xml = `<NFe><infNFe><emit><xNome>${XSS.replace(/</g, '&lt;')}</xNome><CRT>3</CRT></emit><ide><nNF>&lt;b&gt;1&lt;/b&gt;</nNF></ide><det><prod><xProd>&lt;img src=x onerror=window.__xss=1&gt;</xProd><NCM>84713012</NCM><vProd>10.00</vProd></prod></det></infNFe></NFe>`;
  await pagina.evaluate(async (conteudo, nomeArq) => {
    const dt = new DataTransfer();
    dt.items.add(new File([conteudo], nomeArq, { type: 'text/xml' }));
    const inp = document.querySelector('#arq-xml'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, xml, `<img src=x onerror=window.__xss=1>.xml`);
  await espera(4000);
  x = await semXss();
  registrar(G, 'XSS: emitente, número, produto e nome do arquivo de XML', !x.executou && x.tags === 0 && /Importei/.test(await texto('#msg-import')), `${JSON.stringify(x)} ${await texto('#msg-import')}`);

  // localStorage corrompido ou adulterado
  const lixos = [
    ['JSON quebrado', '{"modo":'],
    ['null', 'null'],
    ['array', '[]'],
    ['tipos errados', '{"modo":5,"rg":"x","sn":[1,2],"cliente":7}'],
    ['itens nulos e estranhos', JSON.stringify({ modo: 'rg', rg: { cab: { data: '2027-03-10' }, itens: [null, 1, 'x', { ncm: { a: 1 }, baseCalculo: ['1'] }] }, sn: {} })],
    ['modo com HTML', JSON.stringify({ modo: XSS, rg: { itens: [] }, sn: {} })],
    ['texto gigante', JSON.stringify({ modo: 'rg', cliente: { nome: 'x'.repeat(2_000_000) }, rg: { itens: [{ descricao: 'y'.repeat(500_000) }] }, sn: {} })],
    ['__proto__', '{"__proto__":{"poluido":1},"modo":"rg","rg":{"cab":{"__proto__":{"x":1}},"itens":[{"__proto__":{"ncm":"84713012"}}]},"sn":{}}'],
    ['2000 itens', JSON.stringify({ modo: 'rg', rg: { itens: Array(2000).fill({ ncm: '84713012', baseCalculo: '1' }) }, sn: {} })],
  ];
  for (const [nome, valor] of lixos) {
    await abrirCom(valor);
    const n = await pagina.$$eval('#itens article', (a) => a.length);
    const nome1 = await pagina.$eval('#cli-nome', (e) => e.value.length).catch(() => -1);
    const poluido = await pagina.evaluate(() => ({}).poluido !== undefined);
    x = await semXss();
    registrar(G, `localStorage ${nome}: a tela abre normalmente`, n >= 1 && n <= 1000 && nome1 >= 0 && nome1 <= 120 && !poluido && !x.executou && !errosJs.length, `itens=${n} nome=${nome1} poluido=${poluido} erros=${errosJs.join(' | ')}`);
  }

  // valores inválidos: nenhum pedido sai e a mensagem explica
  for (const v of ['-5', 'abc', '1e5', '12345678901234', '1,2,3', '', '   ', '0,001']) {
    await abrirCom(estadoRG([{ descricao: 'Notebook', ncm: '84713012', baseCalculo: v }]));
    const ps = obs(await calcularNaTela());
    registrar(G, `valor "${v}": barrado na tela, sem chamar a calculadora`, ps.length === 0 && /valor/i.test(await texto('#item-0 ul')), `${ps.length} pedidos | ${await texto('#item-0 ul')}`);
  }
  for (const [campo, v] of [['aliqCbs', '-1'], ['aliqCbs', '8,8,8'], ['aliqCbs', '1000'], ['aliqIbsUf', 'x']]) {
    await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '10' }], { [campo]: v }));
    const ps = obs(await calcularNaTela());
    registrar(G, `alíquota padrão ${campo}="${v}": barrada`, ps.length === 0, `${ps.length} pedidos | ${await texto('#msg-acao')}`);
  }
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '10' }], { pCBSSN: '' }));
  registrar(G, 'Simples sem alíquota efetiva: barrado', obs(await calcularNaTela()).length === 0, await texto('#cabecalho'));
  await abrirCom(estadoSN([{ nbs: '126021000', baseCalculo: '10' }]));
  registrar(G, 'Simples com serviço: barrado com explicação', obs(await calcularNaTela()).length === 0 && /não calcula serviços/.test(await texto('#item-0 ul')), await texto('#item-0 ul'));
  await abrirCom(estadoRG([{ ncm: '22030000', baseCalculo: '10', temIS: true }]));
  registrar(G, 'Seletivo sem alíquota: barrado com explicação', obs(await calcularNaTela()).length === 0 && /Seletivo/.test(await texto('#item-0 ul')), await texto('#item-0 ul'));
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '10', cClassTrib: '12ab' }]));
  registrar(G, 'código de tratamento manual inválido: barrado', obs(await calcularNaTela()).length === 0 && /6 dígitos/.test(await texto('#item-0 ul')), await texto('#item-0 ul'));

  // XML malicioso / errado pela tela
  await abrirCom(undefined);
  const importar = (arquivos) => pagina.evaluate(async (lista) => {
    const dt = new DataTransfer();
    for (const [nome, conteudo, repetir] of lista) dt.items.add(new File([repetir ? conteudo.repeat(repetir) : conteudo], nome, { type: 'text/xml' }));
    const inp = document.querySelector('#arq-xml'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, arquivos);
  const t0 = Date.now();
  await importar([['bomba.xml', '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;"><!ENTITY h "&g;&g;&g;&g;&g;&g;&g;&g;&g;&g;"><!ENTITY i "&h;&h;&h;&h;&h;&h;&h;&h;&h;&h;">]><NFe><infNFe><det><prod><xProd>&i;</xProd></prod></det></infNFe></NFe>'],
    ['grande.xml', '<!-- ' + 'x'.repeat(1024) + ' -->', 6000], ['planilha.xml', 'não sou xml'], ['foto.png', 'PNG']]);
  await pagina.waitForFunction(() => /Nenhuma nota|Importei/.test(document.querySelector('#msg-import').innerText), { timeout: 20000 }).catch(() => null);
  const msg = await texto('#msg-import');
  registrar(G, 'XML: bomba de entidades, arquivo de 6 MB e lixo são recusados rápido, com motivo', Date.now() - t0 < 15000 && /DOCTYPE/.test(msg) && /grande demais/.test(msg) && /não é um XML válido/.test(msg) && (await pagina.$$eval('#itens article', (a) => a.length)) === 1, `${Date.now() - t0} ms | ${msg}`);

  // colagem gigante
  await abrirCom(undefined);
  await pagina.click('#btn-colar');
  await pagina.$eval('#txt-colar', (e) => { e.value = 'Arroz\t10063021\t10,00\n'.repeat(1500); });
  const t1 = Date.now();
  await pagina.click('#btn-colar-ok');
  await pagina.waitForFunction(() => /Adicionei/.test(document.querySelector('#msg-import').innerText), { timeout: 120000 }).catch(() => null);
  const nCol = await pagina.$$eval('#itens article', (a) => a.length);
  registrar(G, 'colagem de 1500 linhas: entram 1000, com aviso, sem travar', nCol === 1000 && /limite de 1000/.test(await texto('#msg-import')), `${nCol} itens em ${Date.now() - t1} ms | ${await texto('#msg-import')}`);

  // Ctrl+Enter repetido: um cálculo só
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }]));
  const antes = pedidos.length;
  await pagina.focus('#cli-nome');
  for (let k = 0; k < 6; k++) { await pagina.keyboard.down('Control'); await pagina.keyboard.press('Enter'); await pagina.keyboard.up('Control'); }
  await espera(3000);
  registrar(G, 'Ctrl+Enter 6 vezes seguidas: um cálculo só', obs(pedidos.slice(antes)).length === 1, `${obs(pedidos.slice(antes)).length} pedidos`);

  // calculadora fora do ar
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) ? 'abortar' : undefined);
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }]));
  await calcularNaTela();
  registrar(G, 'calculadora fora do ar: mensagem clara e botão volta a funcionar', /Não foi possível falar com a calculadora/.test(await texto('#msg-acao')) && !(await pagina.$eval('#btn-calcular', (b) => b.disabled)), await texto('#msg-acao'));
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) ? { status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' } : undefined);
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }]));
  await calcularNaTela();
  registrar(G, 'resposta HTML 502 (nginx): mensagem, sem quebrar', /502/.test(await texto('#msg-acao')) && !errosJs.length, `${await texto('#msg-acao')} | ${errosJs.join(' | ')}`);
  // limite de pedidos: 429 duas vezes e depois responde
  let vezes = 0;
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) && vezes++ < 2 ? { status: 429, contentType: 'application/json', body: '{}' } : undefined);
  await abrirCom(estadoRG([{ ncm: '84713012', baseCalculo: '100' }], { hojeICMS: '18' }));
  await calcularNaTela();
  registrar(G, '429 (limite de pedidos): a tela espera e tenta de novo sozinha', /Pronto!/.test(await texto('#resultado')), `${vezes} tentativas | ${await texto('#msg-acao')}`);
  // índice de produtos não carrega e depois volta
  let falhar = true;
  interceptar = (req) => (falhar && /produtos\.json/.test(req.url()) ? 'abortar' : undefined);
  await abrirCom(undefined);
  await pagina.type('#busca-0', 'queijo'); await espera(1500);
  const m1 = await texto('#sug-0');
  falhar = false;
  await pagina.type('#busca-0', ' coalho'); await espera(2000);
  const m2 = await texto('#sug-0');
  registrar(G, 'lista de produtos falha e depois volta: avisa e se recupera sem recarregar', /Não consegui carregar/.test(m1) && /0406\.10\.90/.test(m2), `${m1} || ${m2.slice(0, 80)}`);
  // base oficial indisponível na importação: usa o valor da nota e avisa
  interceptar = (req) => (/base-calculo/.test(req.url()) ? 'abortar' : undefined);
  await abrirCom(undefined);
  await importar([['nota.xml', '<NFe><infNFe><emit><CRT>3</CRT></emit><det><prod><xProd>NOTE</xProd><NCM>84713012</NCM><vProd>100.00</vProd></prod><imposto><ICMS><ICMS00><vICMS>18.00</vICMS></ICMS00></ICMS></imposto></det></infNFe></NFe>']]);
  await pagina.waitForFunction(() => /Importei/.test(document.querySelector('#msg-import').innerText), { timeout: 20000 }).catch(() => null);
  registrar(G, 'base oficial fora do ar na importação: o item fica como valor da venda (a base sai no cálculo)',
    /Valor da venda/.test(await texto('#item-0')) && !/Base calculada pela Receita/.test(await texto('#item-0')) && (await pagina.$eval('#valor-0', (e) => e.value)) === '100,00', await texto('#item-0'));
  interceptar = null;
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 5. HTTP
async function grupoHttp() {
  const G = 'http';
  const r = await fetch(`${BASE}/`);
  const h = (k) => r.headers.get(k) || '';
  registrar(G, 'CSP só permite scripts do próprio site', /script-src 'self'/.test(h('content-security-policy')) && !/unsafe-inline/.test(h('content-security-policy').split(';').find((p) => p.includes('script-src')) || ''), h('content-security-policy'));
  registrar(G, 'nosniff, DENY de iframe, no-referrer', h('x-content-type-options') === 'nosniff' && h('x-frame-options') === 'DENY' && h('referrer-policy') === 'no-referrer', [h('x-content-type-options'), h('x-frame-options'), h('referrer-policy')].join(' | '));
  registrar(G, 'servidor não revela versão', !/\d/.test(h('server')), h('server'));
  const cacheJs = (await fetch(`${BASE}/assets/js/app.js`)).headers.get('cache-control') || '';
  registrar(G, 'versão nova chega sem cache velho (Cache-Control: no-cache)', h('cache-control') === 'no-cache' && cacheJs === 'no-cache', [h('cache-control'), cacheJs].join(' | '));
  const st = async (p, o) => (await fetch(BASE + p, o)).status;
  for (const p of ['/rg/api-docs', '/rg/swagger-ui.html', '/rg/swagger-ui/index.html', '/sn/api-docs', '/rg/v3/api-docs', '/rg/actuator', '/rg/calculadora/dados-abertos/../../api-docs',
    '/rg/calculadora/dados-abertos/%2e%2e/%2e%2e/api-docs', '/.env', '/.git/config', '/rg/calculadora/pedagio',
    '/package.json', '/package-lock.json', '/tailwind.config.js', '/src/tailwind.css', '/node_modules/tailwindcss/package.json']) {
    registrar(G, `fechado: ${p}`, [400, 404].includes(await st(p)), String(await st(p)));
  }
  // TRACE: o fetch do Node não envia; o nginx recusa (405) pela mesma regra dos outros métodos.
  for (const m of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    const s = await st('/rg/calculadora/regime-geral', { method: m });
    registrar(G, `método ${m} recusado`, s === 405, String(s));
  }
  registrar(G, 'GET numa rota de cálculo: 404', (await st('/rg/calculadora/observabilidade/regime-geral')) === 404, '');
  registrar(G, 'rotas usadas pela tela continuam abertas', (await st('/rg/calculadora/dados-abertos/ufs')) === 200 && (await st('/sn/calculadora/simples-nacional/atividades?data=2027-01-15')) === 200 && (await st('/assets/data/produtos.json')) === 200 && (await st('/licencas.html')) === 200, '');
  const OBS = `${BASE}/rg/calculadora/observabilidade/regime-geral`;
  const post = (corpo) => fetch(OBS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo });
  const amp = await post(JSON.stringify({ itens: Array(900000).fill(null) }));
  const ampTxt = await amp.text();
  registrar(G, 'amplificação (900 mil itens vazios): 413 GW-007 pequeno', amp.status === 413 && ampTxt.length < 1000 && /GW-007/.test(ampTxt), `${amp.status} ${ampTxt.length} bytes`);
  const grande = await post('{"itens":[' + '"x",'.repeat(2_000_000) + '"x"]}');
  registrar(G, 'corpo de 8 MB: recusado com 413', grande.status === 413, String(grande.status));
  const fundo = await post('{"itens":[{"ncm":"84713012","a":' + '['.repeat(100000) + ']'.repeat(100000) + '}]}');
  registrar(G, 'JSON aninhado 100 mil níveis: 4xx, gateway de pé', fundo.status >= 400 && fundo.status < 500 && (await st('/rg/calculadora/dados-abertos/ufs')) === 200, String(fundo.status));
  // limite de pedidos por IP (por último: deixa o IP "quente" por um instante)
  const rajada = await Promise.all(Array.from({ length: 700 }, () => post('{"itens":[null]}').then((x) => x.status).catch(() => 0)));
  const n429 = rajada.filter((s) => s === 429).length;
  await espera(8000);
  const depois = await post(JSON.stringify({ id: 'x', versao: '1.0.0', dhFatoGerador: '2027-01-15T10:00:00-03:00', municipio: 2402006, uf: 'RN', itens: [{ numero: 1, ncm: '84713012', cst: '000', cClassTrib: '000001', baseCalculo: 10, aliquotasNominais: { cbs: 8.8, ibsEstadual: 0.05, ibsMunicipal: 0.05 } }] }));
  registrar(G, 'rajada de 700 cálculos: excesso recebe 429 e o serviço segue normal depois', n429 > 0 && rajada.every((s) => [200, 429].includes(s)) && depois.status === 200, `429=${n429} outros=${[...new Set(rajada)].join(',')} depois=${depois.status}`);
}

// ================================================================== 6. layout desktop
async function grupoLayout() {
  const G = 'layout';
  const visivel = (sel) => pagina.$eval(sel, (e) => getComputedStyle(e).display !== 'none').catch(() => false);
  const semRolagemLateral = () => pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const lista = [item({ ncm: '84713012', baseCalculo: '1000' }), ...Array.from({ length: 9 }, (_, i) => item({ ncm: '34011190', baseCalculo: String(10 + i) }))];
  await abrirCom(estadoRG(lista, {}, { nome: 'Cliente teste' }));
  await pagina.setViewport({ width: 1280, height: 800 });
  await espera(300);
  registrar(G, '1280 px: duas colunas, sem aviso de celular e sem rolagem lateral',
    (await visivel('main')) && !(await visivel('#aviso-desktop')) && (await semRolagemLateral()), '');
  registrar(G, 'antes de calcular: painel explica o que fazer',
    (await visivel('#resultado-vazio')) && !(await visivel('#resultado')) && !(await visivel('#aviso-desatualizado')), '');
  await calcularNaTela();
  const r = await pagina.evaluate(() => {
    const painel = document.querySelector('#painel-resultado');
    const tabela = document.querySelector('#resultado .overflow-x-auto');
    return {
      dentro: painel.contains(document.querySelector('#resultado')) && painel.contains(document.querySelector('#btn-calcular')),
      sticky: getComputedStyle(painel).position === 'sticky',
      tabelaCabe: tabela ? tabela.scrollWidth <= tabela.clientWidth : false,
    };
  });
  registrar(G, 'resultado e botão Calcular no painel fixo da direita', r.dentro && r.sticky && (await visivel('#resultado')) && !(await visivel('#resultado-vazio')), JSON.stringify(r));
  registrar(G, '1280 px: tabela do resultado cabe no painel', r.tabelaCabe, JSON.stringify(r));
  // rola até os últimos itens, como o contador faria numa lista longa
  await pagina.evaluate(() => { const a = [...document.querySelectorAll('#itens article')].pop(); window.scrollTo(0, a.getBoundingClientRect().top + window.scrollY - 300); });
  await espera(300);
  const topo = await pagina.$eval('#painel-resultado', (e) => e.getBoundingClientRect().top);
  registrar(G, 'painel continua à vista ao rolar a lista de itens', topo >= 0 && topo < 100, String(topo));
  await pagina.evaluate(() => window.scrollTo(0, 0));
  registrar(G, 'logo depois de calcular, sem aviso de resultado desatualizado', !(await visivel('#aviso-desatualizado')), '');
  await pagina.click('#cli-obs');
  await pagina.type('#cli-obs', 'recado');
  await espera(200);
  registrar(G, 'recado ao cliente não deixa o resultado desatualizado', !(await visivel('#aviso-desatualizado')), '');
  const v = await pagina.$('[data-valor]');
  await v.click({ clickCount: 3 });
  await v.type('2000');
  await espera(200);
  registrar(G, 'mudou um valor depois de calcular: aviso de resultado desatualizado', await visivel('#aviso-desatualizado'), '');
  await calcularNaTela();
  registrar(G, 'calcular de novo tira o aviso', !(await visivel('#aviso-desatualizado')), '');
  await pagina.setViewport({ width: 1920, height: 1080 });
  await espera(300);
  registrar(G, '1920 px: sem rolagem lateral', await semRolagemLateral(), '');
  await pagina.setViewport({ width: 800, height: 900 });
  await espera(300);
  registrar(G, 'tela estreita (800 px): só o aviso "use no computador"', (await visivel('#aviso-desktop')) && !(await visivel('main')), '');
  await pagina.setViewport({ width: 1200, height: 900 });
  await espera(300);
  const rod = await texto('footer');
  registrar(G, 'rodapé: estimativa, produto não oficial e link de licenças', /não substituem a análise do contador/.test(rod) && /não oficial da Receita Federal/.test(rod)
    && (await pagina.$eval('#link-licencas', (e) => e.getAttribute('href'))) === 'licencas.html', rod);
  await pagina.click('#link-licencas');
  await pagina.waitForFunction(() => /\d/.test(document.querySelector('[data-calc="versao"]')?.textContent || ''), { timeout: 10000 }).catch(() => {});
  const lic = await texto('body');
  registrar(G, 'página de licenças: texto MIT da Receita e versões em uso', /Copyright \(c\) 2026 Receita Federal do Brasil/.test(lic) && /Permission is hereby granted/.test(lic)
    && /versão \d+\.\d+\.\d+/.test(lic) && /Simulador v\d+\.\d+\.\d+/.test(lic) && /Não é um produto oficial/.test(lic), lic.slice(0, 200));
  await pagina.goBack({ waitUntil: 'load' });
  await pagina.waitForSelector('#itens article');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 7. simulações salvas e planilha
async function grupoSalvas() {
  const G = 'salvas';
  const CHAVE_SALVAS = 'conser-simulador-rtc-salvas';
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000', descricao: 'Notebook' }), item({ ncm: '22030000', baseCalculo: '90', temIS: true, aliqIS: '10', descricao: '=HIPERLINK("x")' })], {}, { nome: 'Padaria <b>Pão</b>', cnpj: '12.345.678/0001-90' }));
  const status = () => texto('#sim-atual');

  // ---- funções puras do módulo
  const u = await pagina.evaluate(async () => {
    const m = await import('/assets/js/simulacoes.js');
    const norm = (e) => (e && typeof e === 'object' && !Array.isArray(e) ? { modo: e.modo === 'sn' ? 'sn' : 'rg', cliente: { nome: String(e.cliente?.nome ?? '').slice(0, 120) }, rg: { cab: {}, itens: [] }, sn: { cab: {}, itens: [] } } : null);
    const tenta = (t) => { try { return { ok: true, v: m.lerArquivo(t, norm) }; } catch (e) { return { ok: false, erro: e.message }; } };
    const bom = JSON.stringify({ formato: m.FORMATO, simulacoes: [{ id: 'x-<script>', salvoEm: 'lixo', estado: { cliente: { nome: 'A' }, extra: 1 }, campoEstranho: 'y' }, 'lixo', null] });
    const guardaDemais = (() => { try { m.gravarLista(Array(m.LIMITES_SALVAS.simulacoes + 1).fill({})); return 'gravou'; } catch (e) { return e.message; } })();
    return {
      vazio: tenta(''), lixo: tenta('não é json'), outroFormato: tenta('{"formato":"outro","simulacoes":[]}'),
      grande: tenta('x'.repeat(m.LIMITES_SALVAS.bytesArquivo + 1)),
      bom: tenta(bom), guardaDemais, slug: m.slug('Padaria São José & Cia <b>'),
    };
  });
  registrar(G, 'arquivo: vazio, lixo, outro formato e grande demais são recusados com mensagem',
    !u.vazio.ok && !u.lixo.ok && !u.outroFormato.ok && !u.grande.ok && /não é uma simulação/.test(u.lixo.erro), JSON.stringify([u.vazio, u.lixo, u.outroFormato, u.grande].map((x) => x.erro)));
  const r0 = u.bom.v?.registros?.[0];
  registrar(G, 'arquivo: só campos conhecidos passam; id e data inválidos são refeitos; itens com defeito ignorados',
    u.bom.ok && u.bom.v.registros.length === 1 && u.bom.v.ignorados === 2 && /^s-/.test(r0.id) && !('campoEstranho' in r0) && !Number.isNaN(Date.parse(r0.salvoEm)), JSON.stringify(u.bom));
  registrar(G, 'limite de simulações salvas com mensagem clara', /limite é de 300/.test(u.guardaDemais), u.guardaDemais);
  registrar(G, 'nome de arquivo sem acento nem símbolo', u.slug === 'padaria-sao-jose-cia-b', u.slug);

  // ---- salvar, alterar, listar
  registrar(G, 'simulação nova aparece como "ainda não salva"', /ainda não salva/.test(await status()), await status());
  await calcularNaTela();
  await pagina.keyboard.down('Control'); await pagina.keyboard.press('s'); await pagina.keyboard.up('Control');
  await espera(300);
  const salvasLS = await pagina.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), CHAVE_SALVAS);
  registrar(G, 'Ctrl+S salva neste navegador, com o resumo do cálculo',
    salvasLS.length === 1 && salvasLS[0].estado.cliente.nome === 'Padaria <b>Pão</b>' && salvasLS[0].resumo?.calculados === 2 && salvasLS[0].resumo.cbs > 0, JSON.stringify(salvasLS[0]?.resumo));
  await espera(2700);
  registrar(G, 'status mostra quando foi salva', /Salva em/.test(await status()), await status());
  const v = await pagina.$('[data-valor]');
  await v.click({ clickCount: 3 });
  await v.type('1500');
  await espera(200);
  registrar(G, 'mudança depois de salvar: "alterações não salvas"', /Alterações não salvas/.test(await status()), await status());
  await pagina.click('#btn-salvas');
  await espera(300);
  const lista = await pagina.$eval('#lista-salvas', (e) => ({ html: e.innerHTML, txt: e.innerText }));
  registrar(G, 'lista mostra cliente, regime e último cálculo; nome com HTML é escapado',
    /Padaria <b>Pão<\/b>/.test(lista.txt) && !/<b>Pão<\/b>/.test(lista.html) && /Regular/.test(lista.txt) && /CBS\+IBS sobre/.test(lista.txt), lista.txt.slice(0, 200));
  await pagina.type('#busca-salvas', 'zzz');
  registrar(G, 'busca sem resultado avisa', /Nenhuma simulação encontrada/.test(await texto('#lista-salvas')), '');
  await pagina.click('#busca-salvas', { clickCount: 3 });
  await pagina.type('#busca-salvas', '12345678');
  registrar(G, 'busca pelo CNPJ (só números) encontra', /Padaria/.test(await texto('#lista-salvas')), '');
  await pagina.keyboard.press('Escape');
  registrar(G, 'Esc fecha a lista', await pagina.$eval('#painel-salvas', (e) => e.classList.contains('hidden')), '');

  // ---- começar do zero e reabrir (com confirmação de perda)
  await pagina.click('#btn-limpar');
  await espera(400);
  registrar(G, 'começar do zero vira simulação nova', /ainda não salva/.test(await status()) && (await pagina.$$('#itens article')).length === 1, await status());
  await pagina.click('#btn-salvas');
  await espera(200);
  await pagina.click('[data-sim-abrir]');
  await espera(800);
  const reaberta = await pagina.evaluate(() => ({ itens: document.querySelectorAll('#itens article').length, nome: document.querySelector('#cli-nome').value, valor: document.querySelector('[data-valor]').value }));
  registrar(G, 'abrir traz a simulação como foi salva (sem a alteração não salva)', reaberta.itens === 2 && reaberta.nome === 'Padaria <b>Pão</b>' && /1\.?000/.test(reaberta.valor) && /Salva em/.test(await status()), JSON.stringify(reaberta));
  registrar(G, 'ao abrir, o resultado antigo não aparece (precisa calcular)', !(await pagina.$eval('#resultado', (e) => getComputedStyle(e).display !== 'none')), '');

  // ---- planilha (CSV)
  await calcularNaTela();
  const csv = await pagina.evaluate(async () => {
    const m = await import('/assets/js/simulacoes.js');
    // usa o mesmo resultado da tela: chama a função pelo botão e captura o Blob
    let conteudo = '';
    let bom = false;
    const original = URL.createObjectURL;
    URL.createObjectURL = (b) => { b.arrayBuffer().then((buf) => { const u8 = new Uint8Array(buf); bom = u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf; conteudo = new TextDecoder().decode(buf); }); return 'blob:teste'; };
    document.querySelector('[data-acao="planilha"]').click();
    await new Promise((r) => setTimeout(r, 300));
    URL.createObjectURL = original;
    return { conteudo, bom, formato: m.FORMATO };
  });
  const linhasCsv = csv.conteudo.split('\r\n');
  registrar(G, 'planilha: BOM, ponto e vírgula, vírgula decimal, coluna do Seletivo e total',
    csv.bom && linhasCsv.some((l) => l.startsWith('Notebook;84713012;000001;')) && /Seletivo \(R\$\)/.test(csv.conteudo) && linhasCsv.some((l) => /^Total;/.test(l)) && /;\d+,\d{2};/.test(csv.conteudo), linhasCsv.slice(9, 14).join(' | '));
  registrar(G, 'planilha: descrição que parece fórmula vira texto (não executa no Excel)', linhasCsv.some((l) => l.startsWith('"\'=HIPERLINK(""x"")";')), linhasCsv.find((l) => /HIPERLINK/.test(l)));

  // ---- excluir e importar o arquivo de volta
  const arquivo = await pagina.evaluate((k) => {
    const lista = JSON.parse(localStorage.getItem(k));
    return JSON.stringify({ formato: 'conser-simulador-rtc', versaoFormato: 1, simulacoes: lista });
  }, CHAVE_SALVAS);
  await pagina.click('#btn-salvas');
  await espera(200);
  await pagina.click('[data-sim-excluir]');
  await espera(300);
  registrar(G, 'excluir remove da lista e a tela vira simulação nova', /Nenhuma simulação salva/.test(await texto('#lista-salvas')) && /ainda não salva/.test(await status()), await status());
  const caminho = join(tmpdir(), `simulacao-teste-${Date.now()}.json`);
  writeFileSync(caminho, arquivo);
  await (await pagina.$('#arq-simulacao')).uploadFile(caminho);
  await espera(1000);
  rmSync(caminho, { force: true });
  registrar(G, 'abrir arquivo com uma simulação: importa e abre na tela', /Salva em/.test(await status()) && (await pagina.$$('#itens article')).length === 2, await status());
  const lixo = join(tmpdir(), `lixo-${Date.now()}.json`);
  writeFileSync(lixo, '{"formato":"conser-simulador-rtc","simulacoes":[{"estado":"<img src=x onerror=window.__xss=1>"}]}');
  await pagina.click('#btn-salvas');
  await (await pagina.$('#arq-simulacao')).uploadFile(lixo);
  await espera(800);
  rmSync(lixo, { force: true });
  registrar(G, 'arquivo sem simulação válida: mensagem e nada muda', /nenhuma simulação válida/.test(await texto('#msg-salvas')) && !(await pagina.evaluate(() => window.__xss)), await texto('#msg-salvas'));

  // ---- armazenamento corrompido
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '10' })]));
  await pagina.evaluate((k) => localStorage.setItem(k, '{"não é lista"'), CHAVE_SALVAS);
  await pagina.reload({ waitUntil: 'load' });
  await esperarTela();
  await pagina.click('#btn-salvas');
  registrar(G, 'lista corrompida no navegador: a tela abre e a lista fica vazia', /Nenhuma simulação salva/.test(await texto('#lista-salvas')), '');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 8. comparativo hoje × reforma
async function grupoComparativo() {
  const G = 'comparativo';
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000' })]));

  // ---- conta pura (compararRG) com respostas montadas à mão
  const u = await pagina.evaluate(async () => {
    const { compararRG } = await import('/assets/js/comparativo.js');
    const trib = (bc, cbs, ibs, is) => ({ IBSCBS: { vBC: bc, gCBS: { vCBS: cbs }, gIBSUF: {}, vIBS: ibs }, ...(is ? { IS: { vIS: is } } : {}) });
    const res = (itens, data = '2027-03-10') => ({
      cab: { data },
      indices: itens.map((_, i) => i),
      itensEnviados: itens.map((x) => x.it),
      interp: { itens: itens.map((x, i) => ({ indice: i, estado: x.t ? 'CALCULO_SIMULADO' : 'INCONSISTENCIA_ENTRADA', tribCalc: x.t || null })) },
    });
    const prod = { it: { ncm: '84713012', baseCalculo: '1000' }, t: trib('1000.00', '88.00', '1.00') };
    const serv = { it: { nbs: '113022100', baseCalculo: '500' }, t: trib('500.00', '44.00', '0.50') };
    const ruim = { it: { ncm: '02013000', baseCalculo: '300' }, t: null };
    const nota = { it: { ncm: '22030000', baseCalculo: '81.18', valorVenda: '90,00', hojePIS: '0,00', hojeCofins: '0,00', hojeICMS: '16,20', hojeIPI: '0,00' }, t: trib('81.18', '7.14', '0.08', '7.38') };
    return {
      presumido: compararRG(res([prod]), null, { hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '' }),
      real: compararRG(res([prod]), null, { hojeRegime: 'real', hojeICMS: '18', hojeISS: '' }),
      servico: compararRG(res([serv]), null, { hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '5' }),
      teste2026: compararRG(res([prod], '2026-12-10'), null, { hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '' }),
      foraDaConta: compararRG(res([prod, ruim]), null, { hojeRegime: 'presumido', hojeICMS: '', hojeISS: '' }),
      daNota: compararRG(res([nota]), null, { hojeRegime: 'real', hojeICMS: '18', hojeISS: '' }),
      lixo: compararRG(res([prod]), null, { hojeRegime: '<script>', hojeICMS: 'abc', hojeISS: '150' }),
    };
  });
  const p = u.presumido;
  registrar(G, 'Lucro Presumido: ICMS 18% e PIS/Cofins 0,65% + 3% sem o ICMS na base',
    p.hoje.icms === 18000 && p.hoje.pis === 533 && p.hoje.cofins === 2460 && p.totalHoje === 20993 && p.estimados === 1, JSON.stringify(p.hoje));
  registrar(G, '2027: PIS/Cofins saem, CBS/IBS entram, ICMS continua; diferença = total novo − total de hoje',
    p.noAno.pis === 0 && p.noAno.cbs === 8800 && p.noAno.ibs === 100 && p.noAno.icms === 18000 && p.totalAno === 26900 && p.diferenca === 26900 - 20993, JSON.stringify({ noAno: p.noAno, dif: p.diferenca }));
  registrar(G, 'Lucro Real: PIS 1,65% e Cofins 7,6%', u.real.hoje.pis === 1353 && u.real.hoje.cofins === 6232, JSON.stringify(u.real.hoje));
  registrar(G, 'serviço: ISS no lugar do ICMS', u.servico.hoje.iss === 2500 && u.servico.hoje.icms === 0 && u.servico.hoje.pis === 325, JSON.stringify(u.servico.hoje));
  registrar(G, '2026: ano de teste, a conta não muda (diferença zero)', u.teste2026.teste && u.teste2026.diferenca === 0 && u.teste2026.totalAno === u.teste2026.totalHoje, JSON.stringify({ dif: u.teste2026.diferenca }));
  registrar(G, 'item com erro fica fora dos dois lados', u.foraDaConta.venda === 100000 && u.foraDaConta.itens.length === 1, JSON.stringify({ venda: u.foraDaConta.venda }));
  const n = u.daNota;
  registrar(G, 'impostos da nota são usados como estão (monofásico com PIS/Cofins zero) e a venda é a da nota',
    n.exatos === 1 && n.estimados === 0 && n.hoje.pis + n.hoje.cofins === 0 && n.hoje.icms === 1620 && n.venda === 9000 && n.base === 8118 && n.noAno.is === 738, JSON.stringify({ hoje: n.hoje, venda: n.venda, base: n.base }));
  registrar(G, 'alíquotas inválidas (texto, acima de 100%, regime desconhecido) viram zero',
    u.lixo.hoje.icms === 0 && u.lixo.hoje.pis === 0 && u.lixo.semPisCofins === 1, JSON.stringify(u.lixo.hoje));

  // ---- na tela
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000', descricao: 'Notebook' })], { hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '' }));
  const antesBase = pedidos.length;
  await calcularNaTela();
  const c1 = await texto('#comparativo');
  // Item digitado: R$ 1.000 com ICMS de 18% → base de CBS/IBS R$ 820 (a calculadora oficial de base tira o ICMS).
  const pedBase = pedidos.slice(antesBase).find((p) => /base-calculo-unificada$/.test(p.url));
  const pedCalc = obs(pedidos.slice(antesBase))[0];
  registrar(G, 'item digitado: a base de CBS/IBS sai sem o ICMS de hoje (R$ 1.000 com 18% → R$ 820)',
    pedBase?.corpo.vProd === 1000 && pedBase?.corpo.vICMS === 180 && Number(pedCalc?.corpo.itens?.[0]?.baseCalculo) === 820,
    JSON.stringify([pedBase?.corpo, pedCalc?.corpo.itens?.[0]?.baseCalculo]));
  registrar(G, 'painel mostra o comparativo com a diferença em reais', /Hoje × com a reforma \(2027\)/i.test(c1) && /R\$ 43,05 a mais/.test(c1) && /R\$ 209,93/.test(c1), c1.slice(0, 260));
  await pagina.click('#cab-hojeICMS', { clickCount: 3 });
  await pagina.type('#cab-hojeICMS', '12');
  await espera(300);
  const c2 = await texto('#comparativo');
  registrar(G, 'mudar o ICMS de hoje atualiza o comparativo e pede novo cálculo (a base muda)',
    /R\$ 120,00/.test(c2) && (await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none')), c2.slice(0, 200));
  await calcularNaTela();
  const c3 = await texto('#comparativo');
  registrar(G, 'recalculado com ICMS de 12%: base R$ 880, de R$ 152,12 para R$ 198,32', /de R\$ 152,12 para R\$ 198,32/.test(c3), c3.slice(0, 200));
  await pagina.click('#btn-apresentar');
  await espera(400);
  const ap = await texto('#apresentacao');
  registrar(G, 'relatório do cliente traz o comparativo, sem as orientações para o contador',
    /Hoje × com a reforma/i.test(ap) && !/Mais opções do item/.test(ap) && !/escolha o regime/.test(ap), ap.slice(0, 120));
  registrar(G, 'relatório com comparativo avisa que os impostos de hoje podem ser estimados', /impostos de hoje vêm da nota fiscal ou são estimados/.test(ap), '');
  registrar(G, 'relatório mostra o regime de hoje escolhido (Lucro Presumido), não um rótulo genérico',
    /Lucro Presumido \(regime regular\)/.test(ap) && !/Presumido ou Real/.test(ap), (ap.match(/Regime[^\n]*\n?[^\n]*/i) || [''])[0]);
  await pagina.click('#btn-fechar-apresentacao');
  const csv = await pagina.evaluate(async () => {
    let conteudo = '';
    const original = URL.createObjectURL;
    const clique = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {}; // não navega para o blob falso
    URL.createObjectURL = (b) => { b.text().then((t) => { conteudo = t; }); return 'blob:teste'; };
    document.querySelector('[data-acao="planilha"]').click();
    await new Promise((r) => setTimeout(r, 300));
    URL.createObjectURL = original;
    HTMLAnchorElement.prototype.click = clique;
    return conteudo;
  });
  registrar(G, 'planilha traz o bloco hoje × reforma', /Hoje × com a reforma \(2027\)/.test(csv) && /^Diferença;;/m.test(csv), csv.split('\r\n').slice(-12).join(' | '));

  // ---- nota fiscal: impostos de hoje vêm do XML
  await abrirCom(undefined);
  await (await pagina.$('#arq-xml')).uploadFile(new URL('../exemplos/nfe-exemplo-distribuidora-regime-regular.xml', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'));
  await pagina.waitForFunction(() => /Importei/.test(document.querySelector('#msg-import').innerText), { timeout: 60000 });
  const itensNota = await pagina.evaluate(() => JSON.parse(localStorage.getItem('conser-simulador-rtc')).rg.itens.map((i) => [i.hojeICMS, i.hojeIPI, i.valorVenda]));
  registrar(G, 'importar XML preenche ICMS, IPI e valor da venda de cada item', itensNota.some((x) => x[1] === '150,00') && itensNota.every((x) => x[0] && x[2]), JSON.stringify(itensNota));

  // ---- estados antigos e Simples
  const antigo = estadoRG([item({ ncm: '84713012', baseCalculo: '10' })]);
  delete antigo.rg.cab.hojeRegime;
  await abrirCom(antigo);
  registrar(G, 'simulação salva antes do comparativo abre com Lucro Presumido como padrão', (await pagina.$eval('#cab-hojeRegime', (e) => e.value)) === 'presumido', '');
  // ---- Simples: DAS de hoje × DAS com CBS/IBS
  const sn = await pagina.evaluate(async () => {
    const { compararSN } = await import('/assets/js/comparativo.js');
    const interp = { itens: [{ indice: 0, estado: 'CALCULADO', tribCalc: { vRBSNitem: '1000.00', vCBSSN: '6.20', vIBSSN: '0.00' } }] };
    const res = (data, tpRegimeIBSCBS = '') => ({ cab: { data, tpRegimeIBSCBS }, interp });
    const cab = { hojeDAS: '7,3', hojePartilhaPC: '15,5' };
    return {
      a2027: compararSN(res('2027-03-10'), cab),
      a2026: compararSN(res('2026-12-10'), cab),
      incompleto: compararSN(res('2027-03-10'), { hojeDAS: '7,3', hojePartilhaPC: '' }),
      porFora: compararSN(res('2027-03-10', '2'), cab),
    };
  });
  const s27 = sn.a2027;
  registrar(G, 'Simples 2027: a parte de PIS/Cofins do DAS vira CBS; o resto do DAS não muda',
    s27.hoje.pc === 1132 && s27.hoje.demais === 6168 && s27.noAno.pc === 0 && s27.noAno.demais === 6168 && s27.noAno.cbs === 620 && s27.diferenca === 620 - 1132, JSON.stringify({ hoje: s27.hoje, noAno: s27.noAno }));
  registrar(G, 'Simples 2026: o DAS não muda', sn.a2026.teste && sn.a2026.diferenca === 0, String(sn.a2026.diferenca));
  registrar(G, 'Simples sem a alíquota do DAS ou sem a partilha: comparativo incompleto; por fora sem o cálculo do Regime Regular: avisa', sn.incompleto.incompleto && sn.porFora.porFora && sn.porFora.semCalculoFora, '');
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100', descricao: 'Vestido' }]));
  await calcularNaTela();
  registrar(G, 'Simples sem os dados do DAS: o painel pede a alíquota efetiva e a partilha', /informe na seção 2/.test(await texto('#comparativo')), await texto('#comparativo'));
  await pagina.type('#cab-hojeDAS', '7,3');
  await pagina.type('#cab-hojePartilhaPC', '15,5');
  await espera(300);
  const csn = await texto('#comparativo');
  registrar(G, 'Simples com os dados do DAS: quadro do DAS de hoje × com a reforma', /Total do DAS/.test(csn) && /R\$ 7,30/.test(csn) && /R\$ 1,13/.test(csn), csn.slice(0, 240));
  await pagina.click('#btn-apresentar');
  await espera(300);
  const apsn = await texto('#apresentacao');
  registrar(G, 'Simples: o relatório do cliente traz o quadro do DAS, sem a dica para o contador', /Total do DAS/.test(apsn) && !/vale avaliar/.test(apsn), '');
  await pagina.click('#btn-fechar-apresentacao');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 9. projeção ano a ano
async function grupoProjecao() {
  const G = 'projecao';
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000' })]));
  const u = await pagina.evaluate(async () => {
    const m = await import('/assets/js/projecao.js');
    const cab = { aliqIbsUf: '0.05', aliqIbsMun: '0.05' };
    const cmp = { totalHoje: 20000, venda: 100000, hoje: { pis: 300, cofins: 1400, ipi: 0, icms: 18000, iss: 300 },
      itens: [{ indice: 0, hoje: { icms: 18000, iss: 0 } }, { indice: 1, hoje: { icms: 0, iss: 300 } }] };
    const anos = {};
    for (const a of [2027, 2028, 2029, 2030, 2031, 2032, 2033]) {
      anos[a] = { itens: [{ indice: 0, ok: true, cbs: 8800, ibs: a === 2033 ? 17700 : 100, is: 0 }, { indice: 1, ok: a !== 2030, cbs: 100, ibs: 0, is: 0 }] };
    }
    return {
      ibs2027: m.ibsDoAno(2027, cab, 17.7), ibs2029: m.ibsDoAno(2029, cab, 17.7), ibs2033: m.ibsDoAno(2033, { aliqIbsUf: '0.08', aliqIbsMun: '0.02' }, 20),
      linhas: m.linhasProjecao({ anos }, cmp),
      ref: [m.referenciaValida('17,7'), m.referenciaValida('0'), m.referenciaValida('80'), m.referenciaValida('abc')],
      base: [
        m.baseNoAno('820.00', 2027, 2028, { icms: 18000 }), m.baseNoAno('820.00', 2027, 2029, { icms: 18000 }),
        m.baseNoAno('820.00', 2027, 2033, { icms: 18000 }), m.baseNoAno('79.01', 2026, 2027, { icms: 1800, pis: 53, cofins: 246 }),
        m.baseNoAno('95.00', 2027, 2031, { iss: 500 }), m.baseNoAno('500.00', 2027, 2030, null),
      ],
    };
  });
  registrar(G, 'base do ano: o ICMS/ISS que volta para a base (10% em 2029, tudo em 2033) e o PIS/Cofins só fora em 2026',
    u.base.join() === '820.00,838.00,1000.00,82.00,96.50,500.00', u.base.join());
  registrar(G, 'IBS por ano: 2027-2028 o da operação; 2029 10% da referência; 2033 inteira, na proporção estado/município',
    u.ibs2027.uf === '0.05' && u.ibs2029.uf === '0.885' && u.ibs2029.mun === '0.885' && u.ibs2033.uf === '16' && u.ibs2033.mun === '4', JSON.stringify([u.ibs2027, u.ibs2029, u.ibs2033]));
  const l = Object.fromEntries(u.linhas.map((x) => [x.ano, x]));
  registrar(G, '2026 igual a hoje; 2027 sem PIS/Cofins, com ICMS/ISS inteiros e CBS/IBS',
    l[2026].total === 20000 && l[2026].dif === 0 && l[2027].pisCofinsIpi === 0 && l[2027].icmsIss === 18300 && l[2027].total === 18300 + 8900 + 100, JSON.stringify([l[2026], l[2027]]));
  registrar(G, 'ICMS/ISS caem para 90% (2029) e somem em 2033', l[2029].icmsIss === 16200 + 270 && l[2033].icmsIss === 0 && l[2033].total === 8800 + 17700 + 100, JSON.stringify([l[2029].icmsIss, l[2033].total]));
  registrar(G, 'item recusado num ano fica fora daquele ano', l[2030].foraDaConta === 1 && l[2030].icmsIss === 14400, JSON.stringify(l[2030]));
  registrar(G, 'referência do IBS: aceita vírgula, recusa zero, acima de 50% e texto', u.ref[0] === 17.7 && u.ref.slice(1).every((x) => x === null), JSON.stringify(u.ref));

  // ---- na tela
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000' }), item({ ncm: '34011190', baseCalculo: '100', cClassTrib: '200035' })], { hojeRegime: 'presumido', hojeICMS: '18' }));
  await calcularNaTela();
  registrar(G, 'antes de pedir, o painel explica a projeção', /Clique em Calcular projeção/.test(await texto('#projecao-corpo')), '');
  const antes = pedidos.length;
  await pagina.click('[data-acao="projecao"]');
  await pagina.waitForFunction(() => /ano a ano até 2033/i.test(document.querySelector('#projecao-corpo').innerText), { timeout: 60000 });
  const reqs = obs(pedidos.slice(antes));
  const anosPedidos = reqs.map((r) => r.corpo.dhFatoGerador.slice(0, 4)).sort();
  const req2033 = reqs.find((r) => r.corpo.dhFatoGerador.startsWith('2033'));
  const ibs2033 = req2033?.corpo.itens.map((x) => x.aliquotasNominais.ibsEstadual + x.aliquotasNominais.ibsMunicipal);
  registrar(G, 'pede 2027 a 2033 à calculadora oficial, com o IBS de referência em 2033',
    anosPedidos.join() === '2027,2028,2029,2030,2031,2032,2033' && ibs2033?.every((v) => Math.abs(v - 17.7) < 1e-9) && req2033.corpo.itens[0].aliquotasNominais.cbs === 8.8, JSON.stringify({ anosPedidos, ibs2033 }));
  // Notebook R$ 1.000 com ICMS 18%: base 820 em 2027-2028, 838 em 2029 (o ICMS cai 10%) e 1.000 em 2033.
  const basePorAno = Object.fromEntries(reqs.map((r) => [r.corpo.dhFatoGerador.slice(0, 4), r.corpo.itens[0].baseCalculo]));
  registrar(G, 'a base de cada ano acompanha o ICMS que sai dela', basePorAno[2027] === 820 && basePorAno[2028] === 820 && basePorAno[2029] === 838 && basePorAno[2032] === 892 && basePorAno[2033] === 1000, JSON.stringify(basePorAno));
  const proj = await texto('#projecao-corpo');
  // 2033: notebook 1000 × (8,8% + 17,7%) = 265,00; sabonete 100 × 40% × 26,5% = 10,60 → 275,60
  registrar(G, 'quadro com os 8 anos e o total de 2033 calculado pela calculadora', /2026 \(teste\)/.test(proj) && /R\$ 275,60/.test(proj), proj.slice(0, 260));
  const svgs = await pagina.$$eval('#projecao-corpo svg', (s) => s.length);
  registrar(G, 'barras em SVG (sem style inline, que a CSP bloquearia)', svgs === 8 && !(await pagina.$eval('#projecao-corpo', (e) => e.innerHTML.includes('style='))), String(svgs));
  await pagina.click('#cab-ibsReferencia', { clickCount: 3 });
  await pagina.type('#cab-ibsReferencia', '20');
  await espera(200);
  registrar(G, 'mudar a referência pede nova projeção, sem marcar o resultado como desatualizado',
    /referência do IBS mudou/.test(await texto('#projecao-corpo')) && !(await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none')), '');
  await pagina.click('#cab-ibsReferencia', { clickCount: 3 });
  await pagina.type('#cab-ibsReferencia', '17.7');
  await espera(200);
  await pagina.click('#btn-apresentar');
  await espera(300);
  const ap = await texto('#apresentacao');
  registrar(G, 'relatório do cliente traz a projeção, sem a nota interna', /ano a ano até 2033/i.test(ap) && !/Calcular projeção/.test(ap), '');
  await pagina.click('#btn-fechar-apresentacao');
  await calcularNaTela();
  registrar(G, 'novo cálculo descarta a projeção anterior', /Clique em Calcular projeção/.test(await texto('#projecao-corpo')), '');

  // Sem o ICMS/ISS de hoje, 2033 pareceria muito mais caro: a projeção pede o dado em vez de calcular.
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000' })], { hojeRegime: 'presumido', hojeICMS: '', hojeISS: '' }));
  await calcularNaTela();
  const antesSem = pedidos.length;
  await pagina.click('[data-acao="projecao"]');
  await espera(300);
  registrar(G, 'sem ICMS/ISS de hoje, a projeção pede o dado e não chama a calculadora',
    /informe em Impostos de hoje/i.test(await texto('#projecao-corpo')) && obs(pedidos.slice(antesSem)).length === 0, await texto('#projecao-corpo'));
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 10. compras e créditos
async function grupoCompras() {
  const G = 'compras';
  const EX = (n) => fileURLToPath(new URL(`../exemplos/${n}`, import.meta.url));
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '1000' })]));

  // ---- contas puras
  const u = await pagina.evaluate(async () => {
    const m = await import('/assets/js/compras.js');
    const { compararRG } = await import('/assets/js/comparativo.js');
    const c = { ...m.compraVazia(), ncm: '84713012', baseCalculo: '1000', hojeValorCompra: '1200', hojeCredICMS: '200', hojeCredIPI: '50' };
    const trib = (bc, cbs, ibs) => ({ IBSCBS: { vBC: bc, gCBS: { vCBS: cbs }, vIBS: ibs } });
    const res = (data) => ({ cab: { data }, indices: [0], itensEnviados: [{ ncm: '84713012', baseCalculo: '2000' }], interp: { itens: [{ indice: 0, estado: 'CALCULO_SIMULADO', tribCalc: trib('2000.00', '176.00', '2.00') }] } });
    const tela = [c, { ...c, fornecedorSimples: true, hojeCredICMS: '1' }, { ...c, ncm: '' }];
    const calc = { porCompra: { 0: { tribCalc: trib('1000.00', '88.00', '1.00') } } };
    const cab = { hojeRegime: 'presumido', hojeICMS: '18', hojeISS: '' };
    return {
      presumido: m.creditosHoje(c, 'presumido', false),
      real: m.creditosHoje(c, 'real', true),
      realInformado: m.creditosHoje({ ...c, hojeCredPisCofins: '0' }, 'real', false),
      lixo: m.normalizarCompras([null, 'x', { descricao: '<b>'.repeat(100), extra: 1, fornecedorSimples: 'sim' }]),
      cmp: compararRG(res('2027-03-10'), null, cab, { tela, industria: false, calc }),
      cmp2026: compararRG(res('2026-12-10'), null, cab, { tela, industria: false, calc }),
    };
  });
  registrar(G, 'créditos de hoje: Presumido só ICMS; Real 9,25% sobre a compra sem ICMS; IPI só da indústria; valor informado prevalece',
    u.presumido.icms === 20000 && u.presumido.pisCofins === 0 && u.presumido.ipi === 0 && u.real.pisCofins === 9250 && u.real.ipi === 5000 && u.realInformado.pisCofins === 0, JSON.stringify([u.presumido, u.real, u.realInformado]));
  registrar(G, 'compras do armazenamento: lixo descartado, só campos conhecidos, texto limitado',
    u.lixo.length === 1 && !('extra' in u.lixo[0]) && u.lixo[0].descricao.length === 120 && u.lixo[0].fornecedorSimples === false, JSON.stringify(u.lixo[0]).slice(0, 120));
  const cr = u.cmp.creditos;
  registrar(G, 'reforma: crédito de CBS/IBS da calculadora; fornecedor do Simples só com ICMS; compra recusada fora dos dois lados',
    cr.usadas === 2 && cr.simples === 1 && cr.fora === 1 && cr.hoje.icms === 20100 && cr.noAno.cbs === 8800 && cr.noAno.ibs === 100 && cr.noAno.icms === 20100, JSON.stringify(cr));
  registrar(G, 'total a pagar = vendas − créditos, nos dois lados',
    u.cmp.totalHoje === u.cmp.debHoje - 20100 && u.cmp.totalAno === u.cmp.debAno - (20100 + 8800 + 100), JSON.stringify({ th: u.cmp.totalHoje, ta: u.cmp.totalAno }));
  registrar(G, '2026: créditos iguais aos de hoje (ano de teste)', u.cmp2026.diferenca === 0 && u.cmp2026.creditos.noAno.cbs === 0, String(u.cmp2026.diferenca));

  // ---- na tela: nota de venda + notas de compra
  await abrirCom(undefined);
  await (await pagina.$('#arq-xml')).uploadFile(EX('nfe-exemplo-distribuidora-regime-regular.xml'));
  await pagina.waitForFunction(() => /Importei/.test(document.querySelector('#msg-import').innerText), { timeout: 60000 });
  await pagina.type('[data-i="1"][data-k="aliqIS"]', '10');
  await (await pagina.$('#arq-compras')).uploadFile(EX('nfe-exemplo-compra-fornecedor-regular.xml'), EX('nfe-exemplo-compra-fornecedor-simples.xml'));
  await pagina.waitForFunction(() => /Importei/.test(document.querySelector('#msg-compras')?.innerText || ''), { timeout: 60000 });
  const compras = await pagina.evaluate(() => JSON.parse(localStorage.getItem('conser-simulador-rtc')).rg.compras);
  const nb = compras.find((x) => x.ncm === '84713012');
  registrar(G, 'XML de compra: base pela calculadora, ICMS e IPI da nota, tratamento sugerido e fornecedor do Simples marcado',
    compras.length === 4 && nb?.baseCalculo === '1.694,00' && nb.hojeCredICMS === '396,00' && nb.hojeCredIPI === '110,00' && compras.find((x) => x.ncm === '10063021')?.cClassTrib === '200003'
      && compras.filter((x) => x.fornecedorSimples).length === 1 && compras.find((x) => x.fornecedorSimples).hojeCredICMS === '0,50', JSON.stringify(compras.map((x) => [x.ncm, x.baseCalculo, x.hojeCredICMS, x.fornecedorSimples])));
  const antes = pedidos.length;
  await calcularNaTela();
  const reqCompras = obs(pedidos.slice(antes)).find((r) => r.corpo.itens.length === 3 && !('tpDoc' in r.corpo));
  registrar(G, 'as 3 compras de fornecedor do regime regular vão à calculadora (sem tipo de documento)', !!reqCompras, JSON.stringify(obs(pedidos.slice(antes)).map((r) => r.corpo.itens.length)));
  const c1 = await texto('#comparativo');
  registrar(G, 'comparativo com créditos (Presumido): ICMS R$ 410,00, CBS R$ 149,50 e total a pagar',
    /Crédito de ICMS das compras.*−R\$ 410,00/.test(c1) && /−R\$ 149,50/.test(c1) && /Total a pagar R\$ 327,95 R\$ 240,18/.test(c1) && !/Crédito de PIS\/Cofins/.test(c1), c1.slice(0, 300));
  await pagina.select('#cab-hojeRegime', 'real');
  await espera(200);
  registrar(G, 'Lucro Real: entra o crédito de PIS/Cofins das compras (9,25%)', /Crédito de PIS\/Cofins das compras.*−R\$ 176,21/.test(await texto('#comparativo')), '');
  await pagina.type('#cp-0-hojeCredPisCofins', '0');
  await espera(200);
  registrar(G, 'crédito de PIS/Cofins informado na compra (arroz, alíquota zero) muda o total sem novo cálculo',
    /−R\$ 171,66/.test(await texto('#comparativo')) && !(await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none')), '');
  const antesProj = pedidos.length;
  await pagina.click('[data-acao="projecao"]');
  await pagina.waitForFunction(() => /ano a ano até 2033/i.test(document.querySelector('#projecao-corpo').innerText), { timeout: 90000 });
  // Compras (pedidos sem tipo de documento): a base volta a ter o ICMS da compra em 2033.
  const compraAno = (a) => obs(pedidos.slice(antesProj)).find((p) => !('tpDoc' in p.corpo) && p.corpo.dhFatoGerador.startsWith(a))?.corpo.itens.reduce((t, x) => t + x.baseCalculo, 0);
  // ICMS das compras enviadas: R$ 409,50 (a de fornecedor do Simples não vai à calculadora). 2029: 10% dele.
  registrar(G, 'projeção: a base das compras cresce quando o ICMS sai (2029 +10%, 2033 + todo o ICMS das compras)',
    Math.round((compraAno('2033') - compraAno('2027')) * 100) === 40950 && Math.round((compraAno('2029') - compraAno('2027')) * 100) === 4095, JSON.stringify([compraAno('2027'), compraAno('2029'), compraAno('2033')]));
  // O detalhe por tributo fica recolhido na tela: lê o texto mesmo fechado.
  const pj = await pagina.$eval('#projecao-corpo', (e) => e.textContent.replace(/\s+/g, ' '));
  registrar(G, 'projeção desconta os créditos em cada ano', /Créditos/.test(pj) && /−R\$ 561,20/.test(pj), pj.slice(pj.indexOf('Ver por tributo'), pj.indexOf('Ver por tributo') + 900));
  await pagina.click('[data-remover-compra="0"]');
  await espera(200);
  registrar(G, 'mudar as compras deixa o resultado desatualizado', await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none'), '');
  await pagina.click('button[data-modo="sn"]');
  await espera(400);
  registrar(G, 'no Simples a seção de compras fica só com os campos da reforma', !(await pagina.$eval('#secao-compras', (e) => e.classList.contains('hidden'))) && !(await pagina.$('#cab-hojeIndustria')) && !(await pagina.$('[data-ck="hojeCredICMS"]')), '');
  await pagina.click('button[data-modo="rg"]');
  await espera(400);
  await pagina.click('#btn-exemplo');
  await espera(500);
  registrar(G, 'exemplo pronto continua funcionando (compras zeradas)', /Nenhuma compra informada/.test(await texto('#secao-compras')), '');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 11. Simples: dentro × fora do DAS
async function grupoForaDAS() {
  const G = 'foradas';
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100' }]));
  // ---- contas, com respostas montadas (centavos exatos)
  const u = await pagina.evaluate(async () => {
    const { compararSN } = await import('/assets/js/comparativo.js');
    const sn = (receita, cbs, ibs, pendCbs = '0.00') => ({ estado: 'CALCULADO', tribCalc: { vRBSNitem: receita, vCBSSN: cbs, vIBSSN: ibs, vCBSPendSusp: pendCbs, vIBSPendSusp: '0.00' } });
    const rg = (cbs, ibs) => ({ estado: 'CALCULADO', tribCalc: { IBSCBS: { gIBSCBS: { vBC: '0', gCBS: { vCBS: cbs }, gIBSUF: { vIBSUF: '0' }, vIBS: ibs } } } });
    const cab = { hojeDAS: '7,3', hojePartilhaPC: '15,5' };
    const al = { aliqCbs: '8.8', aliqIbsUf: '0.05', aliqIbsMun: '0.05' };
    const base = (tp, itens, fora) => ({ cab: { data: '2027-03-10', tpRegimeIBSCBS: tp, ...al }, interp: { itens: itens.map((x, i) => ({ indice: i, ...x })) }, fora });
    const compras = { tela: [{ fornecedorSimples: false }, { fornecedorSimples: true }, { fornecedorSimples: false }], calc: { porCompra: { 0: rg('30.00', '0.50'), 2: { estado: 'INCONSISTENCIA_ENTRADA' } } } };
    const dentro = compararSN(base('', [sn('1000.00', '6.20', '0.00')], { porItem: { 0: rg('88.00', '1.00') } }), cab, compras);
    const semCompras = compararSN(base('', [sn('1000.00', '6.20', '0.00')], { porItem: { 0: rg('88.00', '1.00') } }), cab, null);
    // CRT 3: a calculadora do Simples põe a CBS do DAS em "pendente"
    const porFora = compararSN(base('2', [sn('1000.00', '0.00', '0.00', '6.20')], { porItem: { 0: rg('88.00', '1.00') } }), cab, compras);
    const recusado = compararSN(base('', [sn('1000.00', '6.20', '0.00'), sn('500.00', '3.10', '0.00')], { porItem: { 0: rg('88.00', '1.00'), 1: { estado: 'INCONSISTENCIA_ENTRADA' } } }), cab, null);
    const falhou = compararSN(base('2', [sn('1000.00', '0.00', '0.00', '6.20')], { porItem: {}, erro: 'HTTP 502' }), cab, null);
    const a2026 = compararSN({ ...base('', [sn('1000.00', '6.20', '0.00')], null), cab: { data: '2026-12-10', tpRegimeIBSCBS: '' } }, cab, null);
    return { dentro, semCompras, porFora, recusado, falhou, a2026 };
  });
  const d = u.dentro.dentroFora;
  registrar(G, 'dentro do DAS: DAS sem PIS/Cofins + CBS/IBS do DAS; o comprador aproveita o mesmo valor de crédito',
    d && d.dentro.demais === 6168 && d.dentro.cbs === 620 && d.dentro.total === 6788 && d.dentro.creditoCliente === 620, JSON.stringify(d?.dentro));
  registrar(G, 'por fora: DAS sem CBS/IBS + CBS/IBS cheias − créditos das compras (só de fornecedor do regime regular)',
    d && d.fora.demais === 6168 && d.fora.cbs === 8800 && d.fora.ibs === 100 && d.fora.creditos.total === 3050 && d.fora.total === 6168 + 8900 - 3050 && d.diferenca === d.fora.total - d.dentro.total,
    JSON.stringify(d?.fora));
  registrar(G, 'por fora: o comprador aproveita a CBS e o IBS cheios', d?.fora.creditoCliente === 8900, String(d?.fora.creditoCliente));
  registrar(G, 'compras: fornecedor do Simples e compra recusada ficam fora da conta, e são contadas',
    d?.fora.creditos.usadas === 1 && d.fora.creditos.simples === 1 && d.fora.creditos.fora === 1, JSON.stringify(d?.fora.creditos));
  registrar(G, 'sem compras: por fora sem créditos, e a conta avisa', u.semCompras.dentroFora.semCompras && u.semCompras.dentroFora.fora.total === 6168 + 8900, JSON.stringify(u.semCompras.dentroFora.fora));
  const pf = u.porFora;
  registrar(G, 'empresa que já recolhe por fora: hoje × reforma usa o lado por fora, e o "dentro" soma a CBS pendente do DAS',
    pf.porFora && pf.noAno.cbs === 8800 && pf.noAno.creditos === 3050 && pf.totalAno === 6168 + 8900 - 3050 && pf.dentroFora.dentro.cbs === 620, JSON.stringify(pf.noAno));
  const rc = u.recusado.dentroFora;
  registrar(G, 'item recusado pela calculadora do Regime Regular fica fora da comparação dentro × fora (nos dois lados)',
    rc.semFora === 1 && rc.receita === 100000 && rc.dentro.cbs === 620 && u.recusado.venda === 150000, JSON.stringify({ semFora: rc.semFora, receita: rc.receita, venda: u.recusado.venda }));
  registrar(G, 'falha na calculadora do Regime Regular: empresa por fora fica sem comparativo, com o motivo',
    u.falhou.semCalculoFora && u.falhou.foraErro === 'HTTP 502' && !u.falhou.dentroFora, JSON.stringify({ s: u.falhou.semCalculoFora, e: u.falhou.foraErro }));
  registrar(G, '2026: sem dentro × fora (a opção vale de 2027 em diante)', u.a2026.teste && !u.a2026.dentroFora, '');

  // ---- na tela, com as calculadoras de verdade
  const itens = [{ ncm: '62044200', baseCalculo: '1.890,00', descricao: 'Vestidos' }, { ncm: '04061090', cClassTrib: '200003', baseCalculo: '300', descricao: 'Queijo' }, { ncm: '34011190', baseCalculo: '200', descricao: 'Sabão' }];
  await abrirCom(estadoSN(itens, { hojeDAS: '7,3', hojePartilhaPC: '15,5' }));
  const ps = obs(await calcularNaTela());
  const rgp = ps.find((p) => /regime-geral$/.test(p.url))?.corpo;
  registrar(G, 'Simples 2027: os mesmos itens vão à calculadora do Regime Regular, com CST, alíquotas cheias e cidade',
    rgp && rgp.itens.length === 3 && rgp.itens.every((x) => x.cst === x.cClassTrib.slice(0, 3) && x.aliquotasNominais?.cbs === 8.8 && x.aliquotasNominais.ibsEstadual === 0.05)
      && rgp.uf === 'RN' && rgp.municipio === 2402006 && rgp.tpDoc === 55 && rgp.itens[0].baseCalculo === 1890,
    JSON.stringify(rgp).slice(0, 400));
  const api = respostas['/rg/calculadora/observabilidade/regime-geral'];
  const cbsApi = (api?.objetos || []).reduce((a, o) => a + Math.round(Number(o.tribCalc?.IBSCBS?.gIBSCBS?.gCBS?.vCBS ?? 0) * 100), 0);
  const df = await texto('.dentro-fora');
  const reaisTxt = (c) => `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  registrar(G, 'quadro dentro × fora: CBS por fora igual à soma da calculadora do Regime Regular, centavo a centavo',
    /DENTRO × FORA DO DAS \(2027\)/i.test(df) && cbsApi > 0 && df.includes(reaisTxt(cbsApi)), `${reaisTxt(cbsApi)} | ${df.slice(0, 300)}`);
  registrar(G, 'quadro mostra o crédito para quem compra e avisa que faltam as compras', /Crédito para quem compra da empresa/.test(df) && /Sem compras informadas/.test(df), '');
  // compras no Simples: só os campos da reforma
  const sec = await texto('#secao-compras');
  registrar(G, 'Simples 2027: seção de compras aparece, sem os campos de crédito de hoje', /por fora do DAS/.test(sec)
    && !(await pagina.$('#cab-hojeIndustria')), sec.slice(0, 160));
  await (await pagina.$('#arq-compras')).uploadFile('exemplos/nfe-exemplo-compra-fornecedor-regular.xml');
  await pagina.waitForFunction(() => /Importei/.test(document.querySelector('#msg-compras')?.innerText || ''), { timeout: 60000 });
  registrar(G, 'importar compra deixa o resultado desatualizado', await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none'), '');
  const ps2 = obs(await calcularNaTela());
  const df2 = await texto('.dentro-fora');
  registrar(G, 'com as compras: crédito de CBS/IBS só no lado por fora', ps2.filter((p) => /regime-geral$/.test(p.url)).length === 2 && /Crédito de CBS\/IBS das compras só por fora — −R\$ \d/.test(df2) && !/Sem compras informadas/.test(df2), df2.slice(0, 400));
  // empresa que já recolhe por fora
  await pagina.click('summary[class*="cursor-pointer"]').catch(() => {});
  await pagina.evaluate(() => { const s = document.querySelector('#cab-situacao'); s.value = '3|2'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await espera(200);
  const ps3 = obs(await calcularNaTela());
  const snp = ps3.find((p) => /simples-nacional$/.test(p.url))?.corpo;
  const cmp = await texto('#comparativo');
  registrar(G, 'situação "recolhe por fora" (CRT 3): hoje × reforma com a CBS e o IBS por fora e o total a pagar',
    snp?.CRT === '3' && snp.tpRegimeIBSCBS === '2' && /CBS \(por fora, regime regular\)/.test(cmp) && /Total a pagar/.test(cmp) && /DENTRO × FORA/i.test(cmp), cmp.slice(0, 300));
  await pagina.click('#btn-apresentar');
  await espera(400);
  const ap = await texto('#apresentacao');
  registrar(G, 'relatório do cliente traz o dentro × fora, sem os avisos para o contador', /DENTRO × FORA DO DAS/i.test(ap) && /Crédito para quem compra/.test(ap) && !/Informe as compras/.test(ap), '');
  await pagina.click('#btn-fechar-apresentacao');
  const csv = await pagina.evaluate(async () => {
    let conteudo = '';
    const original = URL.createObjectURL;
    const clique = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {}; // não navega para o blob falso
    URL.createObjectURL = (b) => { b.text().then((t) => { conteudo = t; }); return 'blob:teste'; };
    document.querySelector('[data-acao="planilha"]').click();
    await new Promise((r) => setTimeout(r, 300));
    URL.createObjectURL = original;
    HTMLAnchorElement.prototype.click = clique;
    return conteudo;
  });
  registrar(G, 'planilha traz o dentro × fora', /Dentro × fora do DAS \(2027\)/.test(csv) && /^Crédito para quem compra da empresa;/m.test(csv) && /^CBS \(por fora\);/m.test(csv), csv.split('\r\n').slice(-14).join(' | '));
  // calculadora do Regime Regular fora do ar
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) ? 'abortar' : undefined);
  await calcularNaTela();
  interceptar = null;
  const cmpErro = await texto('#comparativo');
  registrar(G, 'Regime Regular fora do ar: o Simples calcula e o comparativo explica que faltou o lado por fora', /Não foi possível calcular a CBS e o IBS por fora/.test(cmpErro) && /Pronto!/.test(await texto('#resultado')), cmpErro.slice(0, 200));
  // 2026: a calculadora do Simples só calcula de 2027 em diante (recusa qualquer documento em 2026)
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100' }], { data: '2026-12-10', hojeDAS: '7,3', hojePartilhaPC: '15,5' }));
  const anosSN = await pagina.$$eval('#cab-ano option', (o) => o.map((x) => x.value));
  const ps4 = obs(await calcularNaTela());
  registrar(G, 'Simples em 2026: a tela avisa que o Simples calcula a partir de 2027 e não chama as calculadoras; seção de compras oculta',
    !ps4.length && /a partir de 2027/.test(await texto('#cabecalho')) && (await pagina.$eval('#secao-compras', (e) => e.classList.contains('hidden'))), JSON.stringify(ps4.map((p) => p.url)));
  registrar(G, 'Simples: o ano da venda oferece 2027 e 2028 (2026 só aparece se vier de uma simulação antiga)', JSON.stringify(anosSN) === '["2026","2027","2028"]' || JSON.stringify(anosSN) === '["2027","2028"]', JSON.stringify(anosSN));
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100' }], { municipio: '', aliqCbs: 'x' }));
  const ps5 = obs(await calcularNaTela());
  registrar(G, 'cidade ou alíquota "por fora" inválida: a tela pede para corrigir antes de calcular', !ps5.length && (await pagina.$('#cab-municipio.campo-erro, #cab-aliqCbs.campo-erro')) !== null, '');
  await pagina.click('button[data-modo="rg"]'); await espera(300);
  registrar(G, 'Lucro Presumido/Real continua com 2026 no ano da venda', (await pagina.$$eval('#cab-ano option', (o) => o.map((x) => x.value))).includes('2026'), '');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ================================================================== 12. projeção do Simples (dentro × fora do DAS)
async function grupoProjecaoSN() {
  const G = 'projecaosn';
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100' }]));
  const u = await pagina.evaluate(async () => {
    const { linhasProjecaoSN, resultadoForaSN } = await import('/assets/js/projecao.js');
    const cmp = { efetiva: 7.3, partilha: 15.5, partilhaICMSISS: 34, itens: [{ indice: 0, receita: 100000, cbs: 620, ibs: 0, reg: { cbs: 8800, ibs: 100 } }, { indice: 1, receita: 50000, cbs: 310, ibs: 0, reg: null }] };
    const anos = {};
    for (const a of [2027, 2028, 2029, 2030, 2031, 2032, 2033]) {
      const ibs = { 2027: 100, 2028: 100, 2029: 1770, 2030: 3540, 2031: 5310, 2032: 7080, 2033: 17700 }[a];
      anos[a] = { creditos: { cbs: 3000, ibs: 50 }, itens: [{ indice: 0, ok: a !== 2031, cbs: 8800, ibs }] };
    }
    const linhas = linhasProjecaoSN({ anos }, cmp);
    const sn = { interp: { itens: [{ indice: 0, tribCalc: {} }, { indice: 1, tribCalc: null }] }, compras: { enviadas: [] },
      fora: { enviados: [{ ncm: 'a' }, { ncm: 'b' }], cab: { data: '2027-03-10' }, porItem: { 0: { tribCalc: { x: 1 } }, 1: { tribCalc: { x: 2 } } } } };
    const entrada = resultadoForaSN(sn);
    return { linhas, entrada: { itens: entrada.interp.itens.map((x) => !!x.tribCalc), cab: entrada.cab.data, n: entrada.itensEnviados.length }, semFora: resultadoForaSN({ ...sn, fora: { erro: 'x' } }) };
  });
  const L = Object.fromEntries(u.linhas.map((l) => [l.ano, l]));
  // DAS de R$ 1.000 a 7,3% = 7300; PIS/Cofins 15,5% = 1132; ICMS/ISS 34% = 2482; resto 3686
  registrar(G, '2026: igual ao DAS de hoje, sem o lado por fora', L[2026].teste && L[2026].dentro.total === 7300 && L[2026].fora === null, JSON.stringify(L[2026]));
  registrar(G, 'dentro do DAS: o total fica igual ao DAS com a CBS do DAS (o ICMS/ISS vira IBS aos poucos)',
    [2027, 2029, 2030, 2032, 2033].every((a) => L[a].dentro.total === 6788) && L[2030].dentro.ibs === 2482 - Math.round(2482 * 0.8) && L[2033].dentro.ibs === 2482 && L[2033].dentro.das === 3686,
    JSON.stringify([L[2027].dentro, L[2030].dentro, L[2033].dentro]));
  registrar(G, 'por fora: DAS restante + CBS/IBS do regime regular do ano − créditos das compras',
    L[2027].fora.total === 3686 + 2482 + 8800 + 100 - 3050 && L[2030].fora.total === 3686 + Math.round(2482 * 0.8) + 8800 + 3540 - 3050 && L[2033].fora.total === 3686 + 8800 + 17700 - 3050,
    JSON.stringify([L[2027].fora, L[2030].fora, L[2033].fora]));
  registrar(G, 'crédito ao comprador: CBS + IBS de cada caminho', L[2033].dentro.credComprador === 620 + 2482 && L[2033].fora.credComprador === 8800 + 17700, '');
  registrar(G, 'item que o Regime Regular recusou na comparação fica fora; recusado num ano, fica fora daquele ano',
    L[2027].receita === 100000 && L[2031].foraDaConta === 1 && L[2031].receita === 0, JSON.stringify({ r27: L[2027].receita, f31: L[2031].foraDaConta }));
  registrar(G, 'entrada da projeção: só itens aceitos pelas duas calculadoras; sem o cálculo por fora, não projeta',
    JSON.stringify(u.entrada.itens) === '[true,false]' && u.entrada.n === 2 && u.entrada.cab === '2027-03-10' && u.semFora === null, JSON.stringify(u.entrada));

  // ---- na tela
  const cab = { hojeDAS: '7,3', hojePartilhaPC: '15,5' };
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '1.890,00' }, { ncm: '63023100', baseCalculo: '780' }], cab));
  await calcularNaTela();
  registrar(G, 'sem a partilha de ICMS/ISS do DAS: o painel pede o dado', /parte de ICMS ou ISS/.test(await texto('#projecao-corpo')), await texto('#projecao-corpo'));
  await pagina.type('#cab-hojePartilhaICMSISS', '34');
  await espera(300);
  registrar(G, 'a partilha de ICMS/ISS não deixa o resultado desatualizado', !(await pagina.$eval('#aviso-desatualizado', (e) => getComputedStyle(e).display !== 'none')), '');
  const antes = pedidos.length;
  await pagina.click('[data-acao="projecao"]');
  await pagina.waitForFunction(() => /ano a ano até 2033/i.test(document.querySelector('#projecao-corpo').innerText) || /Não foi possível/.test(document.querySelector('#projecao-corpo').innerText), { timeout: 90000 });
  const reqs = obs(pedidos.slice(antes));
  const anosPedidos = reqs.map((p) => p.corpo?.dhFatoGerador?.slice(0, 4)).sort();
  const r33 = reqs.find((p) => p.corpo?.dhFatoGerador?.startsWith('2033'));
  const ibs33 = r33?.corpo.itens.map((x) => Math.round((x.aliquotasNominais.ibsEstadual + x.aliquotasNominais.ibsMunicipal) * 10000) / 10000);
  registrar(G, 'pede 2027 a 2033 à calculadora do Regime Regular, com a CBS cheia e o IBS de referência em 2033',
    reqs.length === 7 && reqs.every((p) => /regime-geral$/.test(p.url)) && JSON.stringify(anosPedidos) === '["2027","2028","2029","2030","2031","2032","2033"]'
      && ibs33?.every((x) => x === 17.7) && r33.corpo.itens.every((x) => x.aliquotasNominais.cbs === 8.8), JSON.stringify({ anosPedidos, ibs33 }));
  const pj = await texto('#projecao-corpo');
  registrar(G, 'quadro: dentro e por fora em cada ano, com o crédito ao comprador', /DENTRO × FORA DO DAS/i.test(pj) && /CRÉDITO AO COMPRADOR/i.test(pj) && /2033/.test(pj), pj.slice(0, 300));
  const svgs = await pagina.$$eval('#projecao-corpo svg', (s) => s.length);
  registrar(G, 'barras em SVG, sem style inline', svgs === 8 && !(await pagina.$eval('#projecao-corpo', (e) => e.innerHTML.includes('style='))), String(svgs));
  await pagina.click('#btn-apresentar');
  await espera(400);
  const ap = await texto('#apresentacao');
  registrar(G, 'relatório do cliente traz a projeção, sem o aviso para o contador', /ANO A ANO ATÉ 2033: DENTRO × FORA DO DAS/i.test(ap) && !/Clique em "Calcular projeção"/.test(ap) && /referência estimada/.test(ap), '');
  await pagina.click('#btn-fechar-apresentacao');
  const csv = await pagina.evaluate(async () => {
    let conteudo = '';
    const original = URL.createObjectURL;
    const clique = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {}; // não navega para o blob falso
    URL.createObjectURL = (b) => { b.text().then((t) => { conteudo = t; }); return 'blob:teste'; };
    document.querySelector('[data-acao="planilha"]').click();
    await new Promise((r) => setTimeout(r, 300));
    URL.createObjectURL = original;
    HTMLAnchorElement.prototype.click = clique;
    return conteudo;
  });
  registrar(G, 'planilha traz a projeção dentro × fora, ano a ano', /Projeção ano a ano: dentro × fora do DAS/.test(csv) && /^2033;/m.test(csv) && /^2026;/m.test(csv), csv.split('\r\n').slice(-10).join(' | '));
  await pagina.click('#cab-ibsReferencia', { clickCount: 3 });
  await pagina.type('#cab-ibsReferencia', '20');
  await espera(300);
  registrar(G, 'mudar a referência do IBS pede um novo cálculo da projeção', /referência do IBS mudou/.test(await texto('#projecao-corpo')), '');
  // Regime Regular fora do ar no cálculo: sem o lado por fora, a projeção do Simples explica e não aparece
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) ? 'abortar' : undefined);
  await calcularNaTela();
  interceptar = null;
  registrar(G, 'sem o cálculo por fora, a projeção do Simples explica o motivo', /precisa do cálculo por fora do DAS/.test(await texto('#resultado')) && !(await pagina.$('[data-acao="projecao"]')), '');
  registrar(G, 'sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ------------------------------------------------------------------ acesso
// Porta com senha (a mesma por onde entra o túnel da demonstração pela internet: tools/demo.mjs).
async function grupoAcesso() {
  const G = 'acesso';
  const BASE_SENHA = process.env.BASE_SENHA || 'http://localhost:8001';
  const arqSenha = fileURLToPath(new URL('../docker/acesso/senha.txt', import.meta.url));
  const senha = existsSync(arqSenha) ? (readFileSync(arqSenha, 'utf8').match(/^senha: (.+)$/m) || [])[1] : '';
  const basic = (u, s) => ({ Authorization: `Basic ${Buffer.from(`${u}:${s}`).toString('base64')}` });
  const OBS = '/rg/calculadora/observabilidade/regime-geral';

  const sem = await fetch(`${BASE_SENHA}/`);
  registrar(G, 'sem senha: pede login (401)', sem.status === 401 && /Basic/.test(sem.headers.get('www-authenticate') || ''), `${sem.status} ${sem.headers.get('www-authenticate')}`);
  registrar(G, 'tela de login não revela a versão do servidor', !/\d/.test(sem.headers.get('server') || ''), sem.headers.get('server'));
  const errada = await fetch(`${BASE_SENHA}/`, { headers: basic('conser', 'senha-errada-123') });
  registrar(G, 'senha errada: 401', errada.status === 401, String(errada.status));
  const outro = await fetch(`${BASE_SENHA}/`, { headers: basic('admin', senha || 'x') });
  registrar(G, 'usuário errado com a senha certa: 401', outro.status === 401, String(outro.status));
  const calc = await fetch(BASE_SENHA + OBS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"itens":[]}' });
  registrar(G, 'sem senha não chega à calculadora (POST 401)', calc.status === 401, String(calc.status));
  registrar(G, 'sem senha não lê dados abertos (401)', (await fetch(`${BASE_SENHA}/rg/calculadora/dados-abertos/ufs`)).status === 401, '');
  registrar(G, 'sem senha não baixa o índice de produtos (401)', (await fetch(`${BASE_SENHA}/assets/data/produtos.json`)).status === 401, '');

  const local = await fetch(`${BASE}/`);
  registrar(G, 'uso local (porta 8000) continua sem senha', local.status === 200 && !local.headers.get('www-authenticate'), String(local.status));
  registrar(G, 'a senha não é servida pelo site', (await fetch(`${BASE}/docker/acesso/senha.txt`)).status === 404 && (await fetch(`${BASE_SENHA}/docker/acesso/senha.txt`, { headers: basic('conser', senha || 'x') })).status === 404, '');
  let ignorada = false;
  try { ignorada = execFileSync('git', ['check-ignore', 'docker/acesso/senha.txt', 'docker/acesso/.htpasswd'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' }).trim().split('\n').length === 2; } catch { /* não ignorada */ }
  registrar(G, 'a senha e o .htpasswd ficam fora do git', ignorada, '');

  if (!senha) {
    console.log('  · [acesso] sem docker/acesso/senha.txt: casos com a senha certa pulados (rode "node tools/demo.mjs senha")');
    return;
  }
  const H = basic('conser', senha);
  const ok = await fetch(`${BASE_SENHA}/`, { headers: H });
  registrar(G, 'senha certa: abre a tela (200)', ok.status === 200 && /<html/i.test(await ok.text()), String(ok.status));
  const cab = ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'cache-control'];
  const dif = cab.filter((k) => (ok.headers.get(k) || '') !== (local.headers.get(k) || '') || !ok.headers.get(k));
  registrar(G, 'com senha: mesmos cabeçalhos de segurança da porta 8000', !dif.length, dif.join(', '));
  for (const p of ['/.env', '/package.json', '/src/tailwind.css', '/rg/api-docs', '/rg/swagger-ui.html']) {
    const s = (await fetch(BASE_SENHA + p, { headers: H })).status;
    registrar(G, `com senha, continua fechado: ${p}`, [400, 404].includes(s), String(s));
  }
  registrar(G, 'com senha: dados abertos e índice de produtos abrem', (await fetch(`${BASE_SENHA}/rg/calculadora/dados-abertos/ufs`, { headers: H })).status === 200 && (await fetch(`${BASE_SENHA}/assets/data/produtos.json`, { headers: H })).status === 200, '');
  const del = (await fetch(BASE_SENHA + OBS, { method: 'DELETE', headers: H })).status;
  registrar(G, 'com senha: método DELETE recusado (405)', del === 405, String(del));

  // No navegador, como o sócio vai usar: login, exemplo pronto, cálculo na calculadora oficial
  await novaPagina();
  await pagina.authenticate({ username: 'conser', password: senha });
  await pagina.goto(`${BASE_SENHA}/`, { waitUntil: 'load' });
  await pagina.evaluate(() => localStorage.clear());
  await pagina.reload({ waitUntil: 'load' });
  await esperarTela();
  await pagina.click('#btn-exemplo'); await esperarTela(); await espera(1500);
  const ps = obs(await calcularNaTela());
  const api = respostas[new URL(ps[0]?.url || `${BASE_SENHA}/x`).pathname];
  registrar(G, 'no navegador, com senha: o exemplo pronto vai à calculadora e volta calculado',
    ps.length === 1 && ps[0].url.startsWith(BASE_SENHA) && (api?.objetos || []).length === ps[0].corpo.itens.length && (api.objetos || []).every((o) => /CALCULO_SIMULADO|CALCULADO/.test(o.estadoItem || '')),
    JSON.stringify((api?.objetos || []).map((o) => o.estadoItem)));
  registrar(G, 'no navegador, com senha: sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));
}

// ------------------------------------------------------------------ usabilidade (quem está começando)
async function grupoUsabilidade() {
  const G = 'usabilidade';
  const visivel = (sel) => pagina.$eval(sel, (e) => !!(e.offsetWidth || e.offsetHeight)).catch(() => false);
  // Campo sem nome visível é campo que o iniciante não sabe preencher.
  const semRotulo = () => pagina.evaluate(() => [...document.querySelectorAll('main input, main select, main textarea')]
    .filter((e) => e.type !== 'file' && e.type !== 'hidden' && (e.offsetWidth || e.offsetHeight))
    .filter((e) => !(e.id && document.querySelector(`label[for="${e.id}"]`)) && !e.closest('label') && !e.getAttribute('aria-label'))
    .map((e) => e.id || e.name || e.outerHTML.slice(0, 60)));

  // ---- primeira vez: a tela diz por onde começar
  await abrirCom(undefined);
  const guia = await texto('#resultado-vazio');
  registrar(G, 'tela vazia mostra "Como usar, em 4 passos", com o exemplo pronto à mão',
    /Como usar, em 4 passos/.test(guia) && /Importar XML da nota/.test(guia) && /Apresentar ao cliente/.test(guia) && (await visivel('#btn-exemplo-guia')), guia.slice(0, 200));
  await pagina.click('#btn-exemplo-guia');
  await esperarTela(); await espera(800);
  const nomeEx = await pagina.$eval('#cli-nome', (e) => e.value).catch(() => '');
  registrar(G, '"Ver um exemplo pronto" do passo a passo preenche a simulação', (await pagina.$$('#itens article')).length === 6 && /Mercadinho/.test(nomeEx), nomeEx);
  await calcularNaTela();
  registrar(G, 'exemplo pronto calcula sem nenhum aviso pendente ("Pronto!")', /Pronto!/.test(await texto('#resultado')) && !/falta/i.test((await texto('#resultado')).slice(0, 120)), (await texto('#resultado')).slice(0, 160));
  registrar(G, 'depois de calcular, o passo a passo dá lugar ao resultado', !(await visivel('#resultado-vazio')), '');

  // ---- todo campo tem nome, nos dois regimes
  await abrirCom(estadoRG([item({ ncm: '04061090', cClassTrib: '200003', baseCalculo: '100', descricao: 'Queijo' })], { hojeRegime: 'presumido', hojeICMS: '18' }));
  await pagina.click('[data-acao="add-compra"]').catch(() => null);
  await espera(300);
  const faltaRG = await semRotulo();
  registrar(G, 'regime regular: todo campo da tela tem rótulo', faltaRG.length === 0, faltaRG.join(', '));
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '100', descricao: 'Vestido' }]));
  await pagina.evaluate(() => { const d = document.querySelector('[data-lembrar="das-mes"]'); if (d) d.open = true; });
  const faltaSN = await semRotulo();
  registrar(G, 'Simples: todo campo da tela tem rótulo (inclusive o "Calcular pelo DAS do mês")', faltaSN.length === 0, faltaSN.join(', '));

  // ---- "?" explica os termos sem tirar o usuário do lugar
  await abrirCom(estadoRG([item({ ncm: '04061090', cClassTrib: '200003', baseCalculo: '100', descricao: 'Queijo' })]));
  const termos = await pagina.$$eval('[data-ajuda]', (bs) => bs.map((b) => b.dataset.ajuda));
  const esperados = ['ano', 'tpDoc', 'icmsHoje', 'issHoje', 'pisCofinsHoje', 'produto', 'ncm', 'valorVenda', 'tratamento'];
  registrar(G, 'termos técnicos do regime regular têm o botão "?"', esperados.every((k) => termos.includes(k)), JSON.stringify(termos));
  await pagina.click('[data-ajuda="icmsHoje"]');
  await espera(150);
  const aberta = await pagina.$eval('[data-ajuda-texto="icmsHoje"]', (e) => e.innerText).catch(() => '');
  const foco = await pagina.evaluate(() => document.activeElement?.id || '');
  registrar(G, '"?" do ICMS abre a explicação (com o "digite 0") e não joga o cursor no campo',
    /nota fiscal/.test(aberta) && /digite 0/.test(aberta) && foco !== 'cab-hojeICMS' && (await pagina.$eval('[data-ajuda="icmsHoje"]', (b) => b.getAttribute('aria-expanded'))) === 'true', `${aberta.slice(0, 80)} | foco ${foco}`);
  await pagina.click('[data-ajuda="icmsHoje"]');
  await espera(150);
  registrar(G, 'clicar de novo fecha a explicação', !(await pagina.$('[data-ajuda-texto="icmsHoje"]')), '');
  await pagina.click('[data-ajuda="tratamento"]');
  await espera(150);
  registrar(G, '"?" do tratamento explica em palavras simples', /cesta básica/.test(await pagina.$eval('[data-ajuda-texto="tratamento"]', (e) => e.innerText).catch(() => '')), '');

  // ---- iniciante esquece o ICMS: o resultado diz o que falta e leva até o campo
  await abrirCom(estadoRG([item({})], { hojeRegime: 'presumido', hojeICMS: '', hojeISS: '' }));
  await pagina.type('#busca-0', 'arroz');
  await pagina.waitForSelector('#sug-0 [data-sug]', { visible: true, timeout: 15000 });
  await pagina.click('#sug-0 [data-sug="0"]');
  await espera(800);
  await pagina.type('#valor-0', '100');
  await calcularNaTela();
  const r1 = await texto('#resultado');
  registrar(G, 'calculou sem ICMS: o resultado avisa no topo ("falta o ICMS de hoje"), sem "Pronto!"',
    /Calculado, mas falta o ICMS de hoje/.test(r1) && !/Pronto!/.test(r1), r1.slice(0, 200));
  await pagina.click('[data-acao="ir-hoje"]');
  await espera(600);
  registrar(G, '"Preencher agora" leva o cursor ao ICMS de hoje', (await pagina.evaluate(() => document.activeElement?.id)) === 'cab-hojeICMS', await pagina.evaluate(() => document.activeElement?.id || ''));
  await pagina.keyboard.type('0');
  await espera(300);
  registrar(G, 'informar o ICMS pede novo cálculo', await visivel('#aviso-desatualizado'), '');
  await calcularNaTela();
  registrar(G, 'com o ICMS informado (0), sai o "Pronto!"', /Pronto!/.test(await texto('#resultado')), (await texto('#resultado')).slice(0, 120));
  registrar(G, 'fluxo do iniciante sem erros de JavaScript', !errosJs.length, errosJs.join(' | '));

  // ---- Simples: os percentuais saem do DAS do mês, e a CBS do DAS sai sozinha
  await abrirCom(estadoSN([{ ncm: '62044200', baseCalculo: '1.000,00', descricao: 'Vestidos' }], { pCBSSN: '', pIBSSN: '', hojeDAS: '', hojePartilhaPC: '', hojePartilhaICMSISS: '' }));
  const antesDas = await texto('#resultado-vazio');
  await pagina.evaluate(() => { document.querySelector('[data-lembrar="das-mes"]').open = true; });
  await pagina.type('#das-receita', '50.000,00');
  await pagina.type('#das-total', '2.000,00');
  await pagina.type('#das-pc', '310,00');
  await pagina.type('#das-icms', '680,00');
  await pagina.click('[data-acao="das-mes"]');
  await espera(800);
  const v = await pagina.evaluate(() => ['hojeDAS', 'hojePartilhaPC', 'hojePartilhaICMSISS', 'pCBSSN'].map((k) => document.getElementById(`cab-${k}`).value));
  registrar(G, 'DAS do mês (R$ 2.000 de R$ 50.000; PIS+Cofins R$ 310; ICMS R$ 680) vira 4%, 15,5%, 34% e CBS do DAS 0,62%',
    v.join('|') === '4|15,5|34|0,62' && /Calculada: 4% × 15,5% = 0,62%/.test(await texto('#ajuda-pCBSSN')), `${v.join('|')} ${antesDas.length}`);
  const ps = obs(await calcularNaTela());
  registrar(G, 'IBS do DAS em branco vale 0: o Simples calcula sem pedir mais nada',
    ps.length >= 1 && /Pronto!/.test(await texto('#resultado')), (await texto('#msg-acao')) + ' ' + (await texto('#cabecalho')).slice(0, 120));
  await pagina.click('#cab-pCBSSN', { clickCount: 3 });
  await pagina.type('#cab-pCBSSN', '0,5');
  await pagina.click('#cab-hojeDAS', { clickCount: 3 });
  await pagina.type('#cab-hojeDAS', '6');
  await espera(200);
  registrar(G, 'CBS do DAS digitada pelo contador não é trocada pelo cálculo automático', (await pagina.$eval('#cab-pCBSSN', (e) => e.value)) === '0,5', await pagina.$eval('#cab-pCBSSN', (e) => e.value));
  await pagina.evaluate(() => { document.querySelector('[data-lembrar="das-mes"]').open = true; document.getElementById('das-receita').value = '100'; document.getElementById('das-total').value = '500'; document.getElementById('das-pc').value = '10'; });
  await pagina.click('[data-acao="das-mes"]');
  await espera(200);
  registrar(G, 'DAS do mês impossível (maior que a receita): explica e não preenche', /não pode ser maior que a receita/.test(await texto('#msg-das-mes')) && (await pagina.$eval('#cab-hojeDAS', (e) => e.value)) === '6', await texto('#msg-das-mes'));

  // ---- mensagens sem jargão de informática
  interceptar = (req) => (/observabilidade\/regime-geral$/.test(req.url()) ? 'abortar' : undefined);
  await abrirCom(estadoRG([item({ ncm: '84713012', baseCalculo: '100' })], { hojeICMS: '18' }));
  await calcularNaTela();
  const m = await pagina.$eval('#msg-acao span', (e) => e.innerText).catch(() => '');
  registrar(G, 'calculadora fora do ar: diz o que fazer, sem "HTTP" nem "serviços" na mensagem principal',
    /clique em Calcular de novo/.test(m) && !/HTTP|serviços|Docker/i.test(m), m);
  interceptar = null;
}

// ------------------------------------------------------------------ execução
const inicio = Date.now();
const mapa = { unidades: grupoUnidades, requisicoes: grupoRequisicoes, respostas: grupoRespostas, ataques: grupoAtaques, http: grupoHttp, acesso: grupoAcesso, layout: grupoLayout, salvas: grupoSalvas, comparativo: grupoComparativo, projecao: grupoProjecao, compras: grupoCompras, foradas: grupoForaDAS, projecaosn: grupoProjecaoSN, usabilidade: grupoUsabilidade };
for (const g of GRUPOS) {
  if (!mapa[g]) continue;
  try { await mapa[g](); } catch (e) { registrar(g, 'execução do grupo', false, e.stack); }
}
await nav.close();
// o perfil temporário fica preso por alguns instantes depois de fechar o navegador
for (let i = 0; i < 10; i++) {
  try { rmSync(perfilNavegador, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}

console.log('');
for (const g of GRUPOS) {
  const rs = resultados.filter((r) => r.grupo === g);
  if (!rs.length) continue;
  const f = rs.filter((r) => !r.ok).length;
  console.log(`${f ? '✗' : '✓'} ${g.padEnd(12)} ${rs.length - f} ok, ${f} falha(s)`);
}
const falhas = resultados.filter((r) => !r.ok).length;
console.log(`\nTotal: ${resultados.length} casos, ${falhas} falha(s), ${((Date.now() - inicio) / 1000).toFixed(1)} s (semente ${SEMENTE})`);
process.exit(falhas ? 1 : 0);
