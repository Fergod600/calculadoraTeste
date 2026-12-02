#!/usr/bin/env node
// Acompanha as versões das calculadoras oficiais da Receita Federal e prepara a atualização.
//
//   node tools/verificar-atualizacoes.mjs              só verifica: GitHub da Receita, banco de regras e
//                                                      versão em execução; lembra das alíquotas
//   node tools/verificar-atualizacoes.mjs --aplicar    aplica as versões novas numa branch própria:
//                                                      compose + Dockerfile, rebuild, índice de produtos,
//                                                      comparação de contrato e de valores, as duas
//                                                      baterias e um relatório em atualizacoes/
//   opções de --aplicar:
//     --rg=1.8.0 --sn=1.0.3   força uma versão (para testar ou voltar atrás)
//     --sem-testes            não roda as baterias (só para ensaio; nunca lance assim)
//   node tools/verificar-atualizacoes.mjs --ensaio     refaz o caminho todo SEM trocar versão: testa o
//                                                      script e se o build é reproduzível (esperado: 0 diferenças)
//
// Precisa do docker compose rodando (http://localhost:8000, ou BASE=...). Nada é commitado:
// o script termina dizendo o que revisar e como lançar a versão.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Os módulos do front (web/assets/js) são ES modules sem "type" no package.json (o Tailwind usa CommonJS):
// o Node avisa a cada import. O aviso não muda nada, então fica de fora da saída.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.code !== 'MODULE_TYPELESS_PACKAGE_JSON') console.warn(w); });

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const arq = (p) => join(RAIZ, p);
const ler = (p) => readFileSync(arq(p), 'utf8').replace(/\r\n/g, '\n');
const gravar = (p, s) => writeFileSync(arq(p), s);
const BASE = process.env.BASE || 'http://localhost:8000';
const REPOS = { rg: 'calculadora-rtc-regime-regular', sn: 'calculadora-rtc-simples-nacional' };
const NOMES = { rg: 'Regime Regular', sn: 'Simples Nacional' };
const args = process.argv.slice(2);
const APLICAR = args.includes('--aplicar');
const SEM_TESTES = args.includes('--sem-testes');
const ENSAIO = args.includes('--ensaio');
const FORCADA = Object.fromEntries(args.map((a) => a.match(/^--(rg|sn)=(\d+\.\d+\.\d+)$/)).filter(Boolean).map((m) => [m[1], m[2]]));

const falhar = (msg) => { console.error(`\n✗ ${msg}`); process.exit(1); };
const titulo = (t) => console.log(`\n=== ${t}`);
const SEMVER = /^\d+\.\d+\.\d+$/;
const comparar = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

// ------------------------------------------------------------------ docker
const DOCKER = (() => {
  const win = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe';
  try { execFileSync('docker', ['--version'], { stdio: 'ignore' }); return 'docker'; } catch { return existsSync(win) ? win : 'docker'; }
})();
const compose = (lista, opcoes = {}) => execFileSync(DOCKER, ['compose', ...lista], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, ...opcoes });
/** GET de dentro da rede do compose (as APIs não ficam expostas ao público; o gateway alcança). */
function interno(url) {
  const js = `fetch(${JSON.stringify(url)}).then(async r => { if (!r.ok) throw new Error('HTTP ' + r.status); process.stdout.write(await r.text()); }).catch(e => { console.error(e.message); process.exit(1); })`;
  return JSON.parse(compose(['exec', '-T', 'gateway', 'node', '-e', js]));
}

// ------------------------------------------------------------------ versões
function refsDoCompose() {
  const c = ler('docker-compose.yml');
  const bloco = (s) => c.split(/\n(?=  [\w-]+:\n)/).find((b) => b.startsWith(`  ${s}:`)) || '';
  return { rg: bloco('api-rg').match(/REF:\s*"?([\w.-]+)"?/)?.[1], sn: bloco('api-sn').match(/REF:\s*"?([\w.-]+)"?/)?.[1] };
}

async function ultimaTag(repo) {
  const r = await fetch(`https://api.github.com/repos/ReceitaFederal/${repo}/tags?per_page=100`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'verificador-calculadora-rtc' },
  });
  if (!r.ok) throw new Error(`GitHub respondeu HTTP ${r.status} para ${repo}`);
  const tags = (await r.json()).map((t) => t.name).filter((n) => SEMVER.test(n)).sort(comparar);
  return tags[tags.length - 1];
}

function emExecucao() {
  try {
    const rg = interno('http://api-rg:8080/api/versao/status');
    const sn = interno('http://api-sn:8082/api/versao');
    return {
      rg: { app: rg.versaoAplicacaoLocal, db: rg.versaoDbLocal, dataDb: rg.dataDbLocal, dbRemoto: rg.versaoDbRemota, dataDbRemoto: rg.dataDbRemota },
      sn: { app: sn.versaoApp, db: sn.versaoDb, dataDb: sn.dataVersaoDb, descricaoDb: sn.descricaoVersaoDb },
    };
  } catch (e) {
    return null;
  }
}

// ------------------------------------------------------------------ alíquotas
function lembrarAliquotas() {
  const app = ler('web/assets/js/app.js');
  const m = app.match(/ALIQ_PADRAO = \{ aliqCbs: '([^']+)', aliqIbsUf: '([^']+)', aliqIbsMun: '([^']+)' \}/);
  titulo('ATENÇÃO: alíquotas (a calculadora não avisa quando elas mudam)');
  console.log(`  Padrão da tela hoje: CBS ${m?.[1] ?? '?'}% · IBS estadual ${m?.[2] ?? '?'}% · IBS municipal ${m?.[3] ?? '?'}%  (web/assets/js/app.js, ALIQ_PADRAO)`);
  console.log('  - De 2027 em diante a calculadora usa as alíquotas que a tela manda: confira se ainda valem.');
  console.log('  - Alíquotas de referência dependem de resolução do Senado; as do IBS também de cada estado e município.');
  console.log('  - No Simples, os percentuais de CBS/IBS (pCBSSN/pIBSSN) são digitados pelo contador.');
  console.log('  Detalhes e onde trocar: docs/DESENVOLVIMENTO.md, seção "Atenção às alíquotas".');
}

// ------------------------------------------------------------------ verificar
async function verificar() {
  const atual = refsDoCompose();
  titulo('Versões das calculadoras');
  const novas = {};
  for (const k of ['rg', 'sn']) {
    let ultima;
    try { ultima = await ultimaTag(REPOS[k]); } catch (e) { console.log(`  ${NOMES[k]}: não consegui consultar o GitHub (${e.message})`); continue; }
    const nova = ultima && comparar(ultima, atual[k]) > 0;
    if (nova) novas[k] = ultima;
    console.log(`  ${NOMES[k].padEnd(17)} em uso ${atual[k].padEnd(8)} última da Receita ${ultima}${nova ? '   ← VERSÃO NOVA' : '   ✓ em dia'}`);
    if (nova) {
      console.log(`    o que mudou: https://github.com/ReceitaFederal/${REPOS[k]}/compare/${atual[k]}...${ultima}`);
      const j = await javaDoPom(REPOS[k], ultima).catch(() => '?');
      const ja = javaAtual()[k];
      console.log(`    Java exigido: ${j}${j !== ja ? ` (hoje ${ja}; o --aplicar troca sozinho)` : ''}`);
    }
  }
  const ex = emExecucao();
  titulo('Calculadoras em execução');
  if (!ex) console.log('  não consegui ler (o docker compose está rodando?)');
  else {
    for (const k of ['rg', 'sn']) {
      const ok = ex[k].app === atual[k];
      console.log(`  ${NOMES[k].padEnd(17)} app ${ex[k].app} · banco ${ex[k].db} (${ex[k].dataDb})${ok ? '' : `   ✗ o compose pede ${atual[k]}: rode docker compose up -d --build`}`);
    }
    if (ex.sn.descricaoDb) console.log(`  Banco de regras: ${ex.sn.descricaoDb}`);
    if (ex.rg.dbRemoto && ex.rg.dbRemoto !== ex.rg.db) {
      console.log(`  ← A Receita já tem um banco de regras mais novo (${ex.rg.dbRemoto}, ${ex.rg.dataDbRemoto}). Ele chega aqui junto com a próxima versão.`);
    }
  }
  lembrarAliquotas();
  return { atual, novas };
}

// ------------------------------------------------------------------ fotografia (antes/depois)
async function carregarFront() {
  const url = (p) => pathToFileURL(arq(p)).href;
  const map = await import(url('web/assets/js/mapeamento.js'));
  const cen = await import(`${url('tools/cenarios-referencia.mjs')}?t=${Date.now()}`);
  return { ...map, ...cen };
}

async function post(caminho, corpo) {
  for (let t = 1; ; t++) {
    const r = await fetch(BASE + caminho, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    if ((r.status === 429 || r.status === 503) && t < 4) { await new Promise((ok) => setTimeout(ok, 800 * t)); continue; }
    return { status: r.status, corpo: await r.json().catch(() => null) };
  }
}

async function valores(f) {
  const linhas = [];
  for (const [cenario, cab, itens] of f.CENARIOS_RG) {
    const r = await post('/rg/calculadora/observabilidade/regime-geral', f.payloadRG(cab, itens));
    const it = f.interpretar(r.corpo, itens.length).itens;
    itens.forEach((x, i) => {
      const s = f.resumoItemRG(it[i].tribCalc) || {};
      linhas.push({ cenario, item: x.nome, estado: it[i].estado, erros: it[i].erros.map((e) => e.code).join(' '), base: s.vBC, cbs: s.vCBS, ibs: s.vIBS, is: s.vIS });
    });
  }
  for (const [cenario, cab, itens] of f.CENARIOS_SN) {
    const r = await post('/sn/calculadora/observabilidade/simples-nacional', f.payloadSN(cab, itens));
    const it = f.interpretar(r.corpo, itens.length).itens;
    itens.forEach((x, i) => {
      const s = f.resumoItemSN(it[i].tribCalc) || {};
      linhas.push({ cenario, item: x.nome, estado: it[i].estado, erros: it[i].erros.map((e) => e.code).join(' '), base: s.vBC, cbs: s.vCBSSN, ibs: s.vIBSSN, is: undefined });
    });
  }
  return linhas;
}

function contrato(doc) {
  const rotas = [];
  for (const [p, ops] of Object.entries(doc.paths || {})) for (const m of Object.keys(ops)) rotas.push(`${m.toUpperCase()} ${p}`);
  const esquemas = {};
  for (const [n, s] of Object.entries(doc.components?.schemas || {})) {
    esquemas[n] = { props: Object.keys(s.properties || {}), req: s.required || [] };
  }
  return { rotas: rotas.sort(), esquemas };
}

function indice() {
  try { const j = JSON.parse(ler('web/assets/data/produtos.json')); return { produtos: j.produtos?.length ?? 0, servicos: j.servicos?.length ?? 0 }; } catch { return null; }
}

async function fotografar(f) {
  return {
    versoes: emExecucao(),
    contrato: { rg: contrato(interno('http://api-rg:8080/api/api-docs')), sn: contrato(interno('http://api-sn:8082/api/api-docs')) },
    valores: await valores(f),
  };
}

// ------------------------------------------------------------------ comparações
const menos = (a, b) => a.filter((x) => !b.includes(x));
function difContrato(a, b) {
  const linhas = [];
  const add = menos(b.rotas, a.rotas);
  const rem = menos(a.rotas, b.rotas);
  if (add.length) linhas.push(`- Rotas novas: ${add.map((r) => `\`${r}\``).join(', ')} (o gateway bloqueia rotas novas até serem liberadas em ROTAS_LIBERADAS)`);
  if (rem.length) linhas.push(`- **Rotas removidas:** ${rem.map((r) => `\`${r}\``).join(', ')}`);
  const nomesA = Object.keys(a.esquemas);
  const nomesB = Object.keys(b.esquemas);
  if (menos(nomesB, nomesA).length) linhas.push(`- Esquemas novos: ${menos(nomesB, nomesA).join(', ')}`);
  if (menos(nomesA, nomesB).length) linhas.push(`- **Esquemas removidos:** ${menos(nomesA, nomesB).join(', ')}`);
  for (const n of nomesA.filter((x) => nomesB.includes(x))) {
    const x = a.esquemas[n];
    const y = b.esquemas[n];
    const partes = [];
    if (menos(y.props, x.props).length) partes.push(`campos novos ${menos(y.props, x.props).join(', ')}`);
    if (menos(x.props, y.props).length) partes.push(`**campos removidos ${menos(x.props, y.props).join(', ')}**`);
    if (menos(y.req, x.req).length) partes.push(`**passaram a ser obrigatórios ${menos(y.req, x.req).join(', ')}**`);
    if (menos(x.req, y.req).length) partes.push(`deixaram de ser obrigatórios ${menos(x.req, y.req).join(', ')}`);
    if (partes.length) linhas.push(`- \`${n}\`: ${partes.join('; ')}`);
  }
  return linhas;
}

const fmt = (v) => (v === undefined || v === null || v === '' ? '—' : String(v));
function difValores(antes, depois) {
  let mudou = 0;
  const linhas = depois.map((d, i) => {
    const a = antes[i] || {};
    const campos = ['estado', 'erros', 'base', 'cbs', 'ibs', 'is'];
    const diferente = campos.some((c) => fmt(a[c]) !== fmt(d[c]));
    if (diferente) mudou++;
    const cel = (c) => (fmt(a[c]) === fmt(d[c]) ? fmt(d[c]) : `**${fmt(a[c])} → ${fmt(d[c])}**`);
    const estado = d.erros ? `${cel('estado')} (${d.erros})` : cel('estado');
    return `| ${diferente ? '⚠' : '='} | ${d.cenario} | ${d.item} | ${estado} | ${cel('base')} | ${cel('cbs')} | ${cel('ibs')} | ${cel('is')} |`;
  });
  return { mudou, tabela: ['| | Cenário | Item | Estado | Base | CBS | IBS | IS |', '|---|---|---|---|---|---|---|---|', ...linhas].join('\n') };
}

// ------------------------------------------------------------------ aplicar
function git(lista) { return execFileSync('git', lista, { cwd: RAIZ, encoding: 'utf8' }).trim(); }

/** Java exigido pela versão (a Receita já trocou o 21 pelo 25 entre a 1.6.1 e a 1.7.2). */
async function javaDoPom(repo, ref) {
  const r = await fetch(`https://raw.githubusercontent.com/ReceitaFederal/${repo}/${ref}/pom.xml`, { headers: { 'User-Agent': 'verificador-calculadora-rtc' } });
  if (!r.ok) throw new Error(`não consegui ler o pom.xml de ${repo} ${ref} (HTTP ${r.status})`);
  const v = (await r.text()).match(/<java\.version>\s*(\d+)\s*<\/java\.version>/)?.[1];
  if (!v) throw new Error(`o pom.xml de ${repo} ${ref} não declara <java.version>`);
  return v;
}

function javaAtual() {
  const c = ler('docker-compose.yml');
  const bloco = (s) => c.split(/\n(?=  [\w-]+:\n)/).find((b) => b.startsWith(`  ${s}:`)) || '';
  return { rg: bloco('api-rg').match(/JAVA:\s*"(\d+)"/)?.[1], sn: bloco('api-sn').match(/JAVA:\s*"(\d+)"/)?.[1] };
}

async function trocarVersoes(alvo) {
  const java = javaAtual();
  for (const k of Object.keys(alvo)) java[k] = await javaDoPom(REPOS[k], alvo[k]);
  const servico = (c, nome, fn) => c.split(/\n(?=  [\w-]+:\n)/).map((b) => (b.startsWith(`  ${nome}:`) ? fn(b) : b)).join('\n');
  let c = ler('docker-compose.yml');
  for (const [k, nome] of [['rg', 'api-rg'], ['sn', 'api-sn']]) {
    c = servico(c, nome, (b) => {
      if (alvo[k]) {
        b = b.replace(/REF: "[^"]+"/, `REF: "${alvo[k]}"`).replace(/(image: [^:\n]+:)[\w.-]+/, `$1${alvo[k]}`);
        b = b.replace(/JAVA: "\d+"/, `JAVA: "${java[k]}"`);
      }
      // O banco de regras das duas imagens vem das migrações do Regime Regular: usa o Java dele.
      return b.replace(/JAVA_DB: "\d+"/, `JAVA_DB: "${java.rg}"`);
    });
  }
  gravar('docker-compose.yml', c);
  // ...e acompanha a versão dele.
  if (alvo.rg) gravar('docker/api.Dockerfile', ler('docker/api.Dockerfile').replace(/ARG DB_REF=[\w.-]+/, `ARG DB_REF=${alvo.rg}`));
  return java;
}

async function esperarApis(ramo) {
  const fim = Date.now() + 6 * 60 * 1000;
  let ok = [false, false];
  while (Date.now() < fim) {
    ok = await Promise.all([
      fetch(`${BASE}/rg/calculadora/dados-abertos/ufs`).then((r) => r.ok).catch(() => false),
      fetch(`${BASE}/sn/calculadora/simples-nacional/atividades?data=2027-01-15`).then((r) => r.ok).catch(() => false),
    ]);
    if (ok.every(Boolean)) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const fora = [['rg', 'api-rg'], ['sn', 'api-sn']].filter((_, i) => !ok[i]);
  const causas = fora.map(([k, servico]) => {
    let log = '';
    try { log = compose(['logs', '--tail', '400', servico]); } catch { /* sem log */ }
    const erro = log.split('\n').find((l) => /SQLITE_ERROR|no such (table|column)|Caused by|Exception:/.test(l))?.replace(/^\S+\s+\|\s*/, '').slice(0, 300) || 'sem erro claro no log';
    const banco = /SQLITE|no such (table|column)/i.test(log)
      ? '\n    Parece incompatibilidade com o banco de regras: as duas calculadoras usam o banco do Regime Regular (DB_REF).'
        + '\n    Se só o Regime Regular mudou, espere a Receita lançar o Simples compatível e atualize os dois juntos.'
      : '';
    return `  ${NOMES[k]} não respondeu. Primeiro erro no log:\n    ${erro}${banco}`;
  });
  falhar(`as calculadoras não responderam em 6 minutos depois do rebuild:\n${causas.join('\n')}\n`
    + `  Logs completos: docker compose logs ${fora.map(([, s]) => s).join(' ')}\n`
    + `  Para desistir: git switch -f main && git branch -D ${ramo} && docker compose up -d --build api-rg api-sn`);
}

function bateria(script) {
  const r = spawnSync(process.execPath, [script], { cwd: arq('tests'), encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  const saida = `${r.stdout || ''}${r.stderr || ''}`;
  const total = saida.match(/Total: .*/g)?.pop() || 'sem resumo';
  const falhas = saida.split('\n').filter((l) => /^\s*✗/.test(l)).slice(0, 30);
  return { ok: r.status === 0, total, falhas };
}

async function aplicar(atual, novas) {
  // --ensaio: refaz o caminho todo com as versões atuais (testa o script e se o build é reproduzível).
  const alvo = ENSAIO ? { ...atual } : { ...novas, ...FORCADA };
  if (!ENSAIO) for (const k of Object.keys(alvo)) if (alvo[k] === atual[k]) delete alvo[k];
  if (!Object.keys(alvo).length) { console.log('\nNada para aplicar: as duas calculadoras já estão na última versão.'); return; }
  for (const k of Object.keys(alvo)) if (comparar(alvo[k], atual[k]) < 0) console.log(`  aviso: ${NOMES[k]} vai VOLTAR de ${atual[k]} para ${alvo[k]}`);
  if (git(['status', '--porcelain'])) falhar('há mudanças não commitadas; commite ou descarte antes de aplicar uma atualização');
  if (!emExecucao()) falhar(`o docker compose precisa estar rodando (${BASE})`);

  const f = await carregarFront();
  titulo('1/6 Fotografando a versão atual (contrato da API e valores de referência)');
  const antes = await fotografar(f);
  const indiceAntes = indice();

  const ramo = ENSAIO ? `atualiza/ensaio-${Date.now()}` : `atualiza/${Object.entries(alvo).map(([k, v]) => `${k}-${v}`).join('-')}`;
  titulo(`2/6 Branch ${ramo}: trocando versões no compose e no Dockerfile`);
  const javaAntes = javaAtual();
  git(['switch', '-c', ramo]);
  const javaDepois = await trocarVersoes(alvo);
  for (const k of ['rg', 'sn']) if (javaAntes[k] !== javaDepois[k]) console.log(`  ${NOMES[k]}: Java ${javaAntes[k]} → ${javaDepois[k]} (exigido pelo pom.xml da versão)`);
  execFileSync(process.execPath, [arq('tools/versao.mjs'), 'sincronizar'], { stdio: 'inherit' });

  titulo('3/6 Reconstruindo as calculadoras (pode levar vários minutos)');
  const b = spawnSync(DOCKER, ['compose', 'up', '-d', '--build', 'api-rg', 'api-sn'], { cwd: RAIZ, stdio: 'inherit' });
  if (b.status !== 0) falhar(`o build falhou. A branch ${ramo} ficou com as trocas; para desistir: git switch main && git branch -D ${ramo}`);
  await esperarApis(ramo);

  titulo('4/6 Regerando o índice de produtos');
  execFileSync(process.execPath, [arq('tools/gerar-indice-produtos.mjs')], { cwd: RAIZ, stdio: 'inherit', env: { ...process.env, BASE } });
  const indiceDepois = indice();

  titulo('5/6 Fotografando a versão nova e comparando');
  const depois = await fotografar(f);
  const contratoRG = difContrato(antes.contrato.rg, depois.contrato.rg);
  const contratoSN = difContrato(antes.contrato.sn, depois.contrato.sn);
  const vals = difValores(antes.valores, depois.valores);

  titulo('6/6 Baterias de testes');
  const testes = SEM_TESTES ? null : { simulacoes: bateria('simulacoes.mjs'), interface: bateria('interface.mjs') };
  if (testes) for (const [n, t] of Object.entries(testes)) console.log(`  ${t.ok ? '✓' : '✗'} ${n}: ${t.total}`);

  // ---------------- relatório
  const hoje = new Date().toLocaleDateString('sv-SE');
  const nomeRel = `atualizacoes/${hoje}-${ramo.replace('atualiza/', '')}.md`;
  const v = (x, k) => (x?.[k] ? `app ${x[k].app} · banco ${x[k].db} (${x[k].dataDb})` : '?');
  const links = Object.keys(alvo).map((k) => `- ${NOMES[k]}: [${atual[k]} → ${alvo[k]}](https://github.com/ReceitaFederal/${REPOS[k]}/compare/${atual[k]}...${alvo[k]})`);
  const tudoOk = testes ? testes.simulacoes.ok && testes.interface.ok : false;
  const rel = `# ${ENSAIO ? 'Ensaio (sem troca de versão)' : 'Atualização das calculadoras'}: ${Object.entries(alvo).map(([k, x]) => `${NOMES[k]} ${atual[k]} → ${x}`).join(' · ')}

Gerado por \`tools/verificar-atualizacoes.mjs\` em ${hoje}, na branch \`${ramo}\`.

## Resumo

- Testes: ${testes ? (tudoOk ? '**todos passaram**' : '**HÁ FALHAS** (veja abaixo)') : 'não rodados (--sem-testes)'}
- Valores de referência que mudaram: **${vals.mudou} de ${depois.valores.length}**
- Contrato da API: ${contratoRG.length + contratoSN.length ? `**${contratoRG.length + contratoSN.length} diferença(s)**` : 'sem mudanças'}

## Versões

| | Antes | Depois |
|---|---|---|
| Regime Regular | ${v(antes.versoes, 'rg')} · Java ${javaAntes.rg} | ${v(depois.versoes, 'rg')} · Java ${javaDepois.rg} |
| Simples Nacional | ${v(antes.versoes, 'sn')} · Java ${javaAntes.sn} | ${v(depois.versoes, 'sn')} · Java ${javaDepois.sn} |

Banco de regras agora: ${depois.versoes?.sn?.descricaoDb || '?'}

O que mudou no código da Receita:
${links.join('\n')}

## Valores de referência (alíquotas nominais fixas; diferença = regra da calculadora)

Cenários em \`tools/cenarios-referencia.mjs\`. ⚠ marca as linhas que mudaram.

${vals.tabela}

## Contrato da API

**Regime Regular**
${contratoRG.join('\n') || '- sem mudanças'}

**Simples Nacional**
${contratoSN.join('\n') || '- sem mudanças'}

## Índice de produtos

${indiceAntes && indiceDepois ? `NCMs: ${indiceAntes.produtos} → ${indiceDepois.produtos} · NBS: ${indiceAntes.servicos} → ${indiceDepois.servicos}` : 'não consegui comparar'}

## Testes

${testes ? Object.entries(testes).map(([n, t]) => `- ${t.ok ? '✓' : '✗'} \`${n}.mjs\`: ${t.total}${t.falhas.length ? `\n\n\`\`\`\n${t.falhas.join('\n')}\n\`\`\`` : ''}`).join('\n') : '- não rodados'}

## Antes de lançar

- [ ] Ler o "o que mudou" da Receita (links acima) e as linhas ⚠ da tabela de valores
- [ ] Contrato: campo novo obrigatório ou rota removida exige ajuste em \`web/assets/js/mapeamento.js\` / \`gateway/server.mjs\`
- [ ] **Alíquotas:** conferir se o padrão da tela (ALIQ_PADRAO) e as explicações ainda valem (docs/DESENVOLVIMENTO.md, "Atenção às alíquotas")
- [ ] Revisar a anotação em **Não lançado** do CHANGELOG (escrever o que muda para o contador)
- [ ] \`node tools/versao.mjs minor\` → commit → tag → push
`;
  mkdirSync(arq('atualizacoes'), { recursive: true });
  gravar(nomeRel, rel);

  // ---------------- CHANGELOG
  if (!ENSAIO) {
    const log = ler('CHANGELOG.md');
    const nota = `### Alterado\n${Object.entries(alvo).map(([k, x]) => `- Calculadora oficial do ${NOMES[k]} atualizada de ${atual[k]} para ${x}.`).join('\n')}\n`
      + `- Valores de referência que mudaram: ${vals.mudou} de ${depois.valores.length} (relatório: \`${nomeRel}\`). Descreva aqui o que muda para o contador.\n`;
    gravar('CHANGELOG.md', log.replace(/^## \[Não lançado\]\n/m, `## [Não lançado]\n\n${nota}`));
  }

  titulo('Pronto');
  console.log(`  Relatório: ${nomeRel}`);
  console.log(`  Valores que mudaram: ${vals.mudou} de ${depois.valores.length} · diferenças de contrato: ${contratoRG.length + contratoSN.length}`);
  console.log(`  Testes: ${testes ? (tudoOk ? 'todos passaram' : 'HÁ FALHAS') : 'não rodados'}`);
  console.log('  Próximos passos: revisar o relatório e o CHANGELOG, conferir as alíquotas e então');
  console.log(`    node tools/versao.mjs minor  →  git add -A && git commit  →  git switch main && git merge ${ramo}  →  tag e push`);
  console.log(`  Para desistir: git switch -f main && git branch -D ${ramo} && docker compose up -d --build api-rg api-sn`);
  lembrarAliquotas();
  if (testes && !tudoOk) process.exitCode = 1;
}

// ------------------------------------------------------------------
const { atual, novas } = await verificar();
if (APLICAR || ENSAIO) await aplicar(atual, novas);
else if (Object.keys(novas).length) console.log('\nPara aplicar: node tools/verificar-atualizacoes.mjs --aplicar');
