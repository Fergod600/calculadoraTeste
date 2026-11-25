// Formatação e conversão de valores digitados (sem dependências, testável isoladamente).

/**
 * Valor digitado do jeito brasileiro para o formato da API.
 * "R$ 1.500,00" → "1500.00" · "1500,5" → "1500.5" · "10.50" → "10.50" · "1.500" → "1500".
 * Com vírgula, os pontos são milhar. Sem vírgula, ponto seguido de 3 dígitos também é milhar.
 * Não valida: quem chama confere o resultado com a expressão do contrato.
 */
export function valorBR(v) {
  let s = String(v ?? '').replace(/R\$|\s/gi, '');
  if (!s) return '';
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return s;
}

export const valorTela = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const resumir = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Texto seguro vindo de fora (localStorage, XML): sempre string, com tamanho máximo. */
export const texto = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
