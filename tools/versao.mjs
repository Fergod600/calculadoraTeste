#!/usr/bin/env node
// Versionamento do simulador. Fonte única:
//   - VERSION            → versão do produto (ex.: 1.2.0)
//   - docker-compose.yml → versões das calculadoras oficiais (REF de api-rg e api-sn)
// Arquivos derivados (nunca editar à mão): web/assets/js/versao.js e "version" de web/package.json.
//
// Uso:
//   node tools/versao.mjs                       confere se tudo está coerente (sai com erro se não estiver)
//   node tools/versao.mjs sincronizar           regrava os derivados (ex.: depois de trocar a REF das calculadoras)
//   node tools/versao.mjs patch|minor|major     nova versão: sobe o número, fecha o "Não lançado" do CHANGELOG
//   node tools/versao.mjs 1.4.0                 nova versão com número explícito (sempre maior que a atual)
// Commit, tag e push ficam fora do script (veja docs/DESENVOLVIMENTO.md, seção Versionamento).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const arq = (p) => join(RAIZ, p);
const ler = (p) => readFileSync(arq(p), 'utf8');
const gravar = (p, s) => writeFileSync(arq(p), s);
const falhar = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const comparar = (a, b) => {
  const x = a.match(SEMVER).slice(1).map(Number);
  const y = b.match(SEMVER).slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

function versaoAtual() {
  const v = ler('VERSION').trim();
  if (!SEMVER.test(v)) falhar(`VERSION inválido: "${v}" (esperado X.Y.Z)`);
  return v;
}

function calculadoras() {
  const compose = ler('docker-compose.yml');
  const ref = (servico) => {
    const bloco = compose.split(/\n(?=  [\w-]+:\n)/).find((b) => b.startsWith(`  ${servico}:`)) || '';
    const m = bloco.match(/REF:\s*"?([\w.-]+)"?/);
    if (!m) falhar(`não achei REF do serviço ${servico} no docker-compose.yml`);
    const img = bloco.match(/image:\s*\S+:([\w.-]+)/);
    if (img && img[1] !== m[1]) falhar(`docker-compose.yml: ${servico} tem REF ${m[1]} mas a imagem está marcada ${img[1]}; deixe as duas iguais`);
    return m[1];
  };
  const rg = ref('api-rg');
  // O banco de regras das duas imagens vem das migrações do Regime Regular: precisa ser da mesma versão.
  const db = ler('docker/api.Dockerfile').match(/ARG DB_REF=([\w.-]+)/)?.[1];
  if (db !== rg) falhar(`docker/api.Dockerfile: DB_REF=${db} mas o Regime Regular está em ${rg}; deixe os dois iguais`);
  return { rg, sn: ref('api-sn') };
}

const conteudoVersaoJs = (v, c) =>
  `// Gerado por tools/versao.mjs. Não edite à mão: rode \`node tools/versao.mjs sincronizar\`.\n` +
  `export const VERSAO = '${v}';\n` +
  `export const CALCULADORAS = { rg: '${c.rg}', sn: '${c.sn}' };\n`;

function derivados(v, c) {
  const pkg = JSON.parse(ler('web/package.json'));
  return {
    'web/assets/js/versao.js': conteudoVersaoJs(v, c),
    'web/package.json': JSON.stringify({ ...pkg, version: v }, null, 2) + '\n',
  };
}

function conferir() {
  const v = versaoAtual();
  const c = calculadoras();
  const problemas = [];
  for (const [p, esperado] of Object.entries(derivados(v, c))) {
    if (ler(p).replace(/\r\n/g, '\n') !== esperado) problemas.push(`${p} desatualizado (rode: node tools/versao.mjs sincronizar)`);
  }
  if (!new RegExp(`^## \\[${v.replace(/\./g, '\\.')}\\] - \\d{4}-\\d{2}-\\d{2}$`, 'm').test(ler('CHANGELOG.md'))) {
    problemas.push(`CHANGELOG.md não tem a seção "## [${v}] - AAAA-MM-DD"`);
  }
  if (!/^## \[Não lançado\]$/m.test(ler('CHANGELOG.md'))) problemas.push('CHANGELOG.md não tem a seção "## [Não lançado]"');
  if (problemas.length) falhar(problemas.join('\n✗ '));
  console.log(`✓ versão ${v} coerente (calculadoras: Regime Regular ${c.rg} · Simples Nacional ${c.sn})`);
}

function sincronizar(v = versaoAtual()) {
  const c = calculadoras();
  for (const [p, s] of Object.entries(derivados(v, c))) gravar(p, s);
  return c;
}

function lancar(pedido) {
  const atual = versaoAtual();
  const [ma, mi, pa] = atual.split('.').map(Number);
  const nova = { major: `${ma + 1}.0.0`, minor: `${ma}.${mi + 1}.0`, patch: `${ma}.${mi}.${pa + 1}` }[pedido] || pedido;
  if (!SEMVER.test(nova)) falhar(`versão pedida inválida: "${pedido}" (use patch, minor, major ou X.Y.Z)`);
  if (comparar(nova, atual) <= 0) falhar(`a nova versão (${nova}) precisa ser maior que a atual (${atual})`);

  const log = ler('CHANGELOG.md').replace(/\r\n/g, '\n');
  const m = log.match(/^## \[Não lançado\]\n([\s\S]*?)(?=^## \[)/m);
  if (!m) falhar('CHANGELOG.md sem a seção "## [Não lançado]" seguida de uma versão anterior');
  const notas = m[1].trim();
  if (!notas) falhar('a seção "Não lançado" do CHANGELOG.md está vazia: descreva as mudanças antes de lançar');

  const c = calculadoras();
  const hoje = new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso local
  const antes = ler('web/assets/js/versao.js').match(/CALCULADORAS = \{ rg: '([^']+)', sn: '([^']+)' \}/);
  const linhaCalc = antes && (antes[1] !== c.rg || antes[2] !== c.sn)
    ? `\n\nCalculadoras oficiais: Regime Regular ${c.rg} · Simples Nacional ${c.sn}.` : '';
  const secao = `## [Não lançado]\n\n## [${nova}] - ${hoje}${linhaCalc}\n\n${notas}\n\n`;
  gravar('CHANGELOG.md', log.replace(m[0], secao));
  gravar('VERSION', `${nova}\n`);
  sincronizar(nova);

  console.log(`✓ ${atual} → ${nova}`);
  console.log('Próximos passos:');
  console.log('  node tests/simulacoes.mjs && node tests/interface.mjs');
  console.log(`  git add -A && git commit -m "Versão ${nova}"`);
  console.log(`  git tag -a v${nova} -m "Versão ${nova}" && git push origin main v${nova}`);
}

const cmd = process.argv[2];
if (!cmd) conferir();
else if (cmd === 'sincronizar') { const c = sincronizar(); console.log(`✓ derivados regravados (versão ${versaoAtual()}, calculadoras ${c.rg} / ${c.sn})`); }
else lancar(cmd);
