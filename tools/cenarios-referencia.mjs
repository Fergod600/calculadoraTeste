// Operações típicas dos clientes da Conser, usadas para comparar os valores entre versões das
// calculadoras oficiais (tools/verificar-atualizacoes.mjs). As alíquotas nominais ficam fixas
// de propósito: assim, qualquer diferença de valor vem da regra da calculadora, não da alíquota.
// Pode acrescentar itens à vontade; cada um vira uma linha da tabela "antes × depois".

const ALIQ = { aliqCbs: '8.8', aliqIbsUf: '0.05', aliqIbsMun: '0.05' };
const item = (nome, x) => ({ nome, cst: (x.cClassTrib || '000001').slice(0, 3), cClassTrib: '000001', ...ALIQ, ...x });
const cerveja = { ncm: '22030000', baseCalculo: '90', usaIS: true, isCst: '000', isCClassTrib: '000001', isBase: '90', isAdValorem: '10' };

/** Regime Regular: [nome do cenário, cabeçalho, itens]. */
export const CENARIOS_RG = [
  ['RG 2027 (alíquotas de teste fixas)', { data: '2027-03-10', hora: '10:00', uf: 'RN', municipio: '2402006', tpDoc: '' }, [
    item('Queijo de coalho (cesta básica)', { ncm: '04061090', cClassTrib: '200003', baseCalculo: '79.80' }),
    item('Arroz (cesta básica)', { ncm: '10063021', cClassTrib: '200003', baseCalculo: '120.00' }),
    item('Carne de sol', { ncm: '02102000', baseCalculo: '250.00' }),
    item('Sabonete', { ncm: '34011190', baseCalculo: '35.90' }),
    item('Notebook', { ncm: '84713012', baseCalculo: '2330.00' }),
    item('Cerveja (com Imposto Seletivo 10%)', cerveja),
    item('Serviço de contabilidade', { nbs: '113022100', baseCalculo: '1500.00' }),
    item('Consulta médica', { nbs: '123012100', baseCalculo: '300.00' }),
  ]],
  ['RG 2026 (fase de teste: 0,9% e 0,1%)', { data: '2026-12-10', hora: '10:00', uf: 'RN', municipio: '2402006', tpDoc: '55' }, [
    item('Notebook', { ncm: '84713012', baseCalculo: '2330.00' }),
    item('Queijo de coalho (cesta básica)', { ncm: '04061090', cClassTrib: '200003', baseCalculo: '79.80' }),
  ]],
];

/** Simples Nacional: [nome do cenário, cabeçalho, itens]. */
export const CENARIOS_SN = [
  ['Simples 2027', { data: '2027-03-10', tpDoc: '55', CRT: '1' }, [
    { nome: 'Vestido (anexo I)', cAtivSN: '01', cClassTrib: '000001', ncm: '62044200', baseCalculo: '189.90', pCBSSN: '0.62', pIBSSN: '0' },
    { nome: 'Toalha bordada', cAtivSN: '01', cClassTrib: '000001', ncm: '63023100', baseCalculo: '75.00', pCBSSN: '0.62', pIBSSN: '0' },
  ]],
];
