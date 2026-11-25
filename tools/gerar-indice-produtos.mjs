// Gera web/assets/data/produtos.json: índice de busca de produtos (NCM) e serviços (NBS)
// a partir dos dados abertos da calculadora oficial que estiver rodando.
//
//   node tools/gerar-indice-produtos.mjs            (usa http://localhost:8000 e a data 2027-01-15)
//   BASE=http://localhost:8000 DATA=2027-01-15 node tools/gerar-indice-produtos.mjs
//
// Rode de novo sempre que atualizar a versão das calculadoras.
import { writeFile, mkdir } from 'node:fs/promises';

const BASE = process.env.BASE || 'http://localhost:8000';
const DATA = process.env.DATA || '2027-01-15';
const API = `${BASE}/rg/calculadora/dados-abertos`;
const SAIDA = new URL('../web/assets/data/produtos.json', import.meta.url);

const limpa = (s) => String(s || '')
  .replace(/<[^>]+>/g, '')     // tags (<i>, <sup>)
  .replace(/\*/g, '')          // marcas de nota da NCM
  .replace(/^[\s-]+/, '')      // "-- Outros"
  .replace(/\s+/g, ' ')
  .replace(/[.;:]\s*$/, '')
  .trim();

async function json(url) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (t >= 3) throw new Error(`${url}: ${e.message}`);
    }
  }
}

const ncms = await json(`${API}/ncm/vigentes?data=${DATA}`);
console.log(`${ncms.length} NCMs vigentes em ${DATA}`);

// A "posição" (4 dígitos) se repete em muitos NCMs: fica guardada uma vez só, em `posicoes`.
// Cada produto: [ncm, índice da posição, "subposição › item › subitem", 1 se tem Imposto Seletivo].
const produtos = new Array(ncms.length);
const posicoes = [];
const idxPosicao = new Map();
let feito = 0;
let proximo = 0;
async function trabalhador() {
  while (proximo < ncms.length) {
    const i = proximo++;
    const { ncm, descricao } = ncms[i];
    const d = await json(`${API}/ncm?ncm=${ncm}&data=${DATA}`);
    const pos = limpa(d.posicao || d.capitulo);
    if (!idxPosicao.has(pos)) { idxPosicao.set(pos, posicoes.length); posicoes.push(pos); }
    const partes = [d.subposicao, d.item, d.subitem || descricao].map(limpa).filter(Boolean);
    const resto = partes.filter((p, k) => p !== partes[k - 1] && p !== pos).join(' › ');
    produtos[i] = [ncm, idxPosicao.get(pos), resto, d.tributadoPeloImpostoSeletivo ? 1 : 0];
    if (++feito % 1000 === 0) console.log(`  ${feito}/${ncms.length}`);
  }
}
await Promise.all(Array.from({ length: 16 }, trabalhador));

const nbs = (await json(`${API}/nbs/lista?data=${DATA}`)).map((s) => [s.codigo, limpa(s.descricao)]);
console.log(`${nbs.length} NBS`);

await mkdir(new URL('.', SAIDA), { recursive: true });
const corpo = JSON.stringify({ geradoEm: new Date().toISOString(), data: DATA, posicoes, produtos, servicos: nbs });
await writeFile(SAIDA, corpo);
console.log(`gravado ${SAIDA.pathname} (${(corpo.length / 1024).toFixed(0)} KiB)`);
