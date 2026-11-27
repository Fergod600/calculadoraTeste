// Página de licenças e avisos: mostra as versões em uso (geradas por tools/versao.mjs).
import { VERSAO, CALCULADORAS } from './versao.js';

const valores = { rg: CALCULADORAS.rg, sn: CALCULADORAS.sn, versao: VERSAO };
for (const el of document.querySelectorAll('[data-calc]')) el.textContent = valores[el.dataset.calc] ?? '—';
