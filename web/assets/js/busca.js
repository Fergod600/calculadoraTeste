// Busca de produtos/serviços pelo nome e sugestão do tratamento tributário.
// O índice (assets/data/produtos.json) é gerado dos dados abertos da calculadora
// por tools/gerar-indice-produtos.mjs. A validade de cada tratamento para o código
// escolhido é sempre conferida na API oficial (ncm-aplicavel / nbs-aplicavel).
import { API, chamar } from './mapeamento.js';

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palavras = (s) => norm(s).split(/[^a-z0-9]+/).filter((p) => p.length > 1 && !VAZIAS.has(p));

// Atalhos para produtos comuns no comércio do Seridó (códigos conferidos na API).
export const ATALHOS = [
  { nome: 'Queijo de coalho', tipo: 'produto', codigo: '04061090', chaves: 'queijo coalho' },
  { nome: 'Carne de sol / charque', tipo: 'produto', codigo: '02102000', chaves: 'carne sol charque sertao' },
  { nome: 'Arroz branco', tipo: 'produto', codigo: '10063021', chaves: 'arroz' },
  { nome: 'Feijão', tipo: 'produto', codigo: '07133319', chaves: 'feijao carioca' },
  { nome: 'Café torrado e moído', tipo: 'produto', codigo: '09012100', chaves: 'cafe po' },
  { nome: 'Farinha de mandioca', tipo: 'produto', codigo: '11062000', chaves: 'farinha mandioca' },
  { nome: 'Leite longa vida', tipo: 'produto', codigo: '04012010', chaves: 'leite caixa uht' },
  { nome: 'Sabonete', tipo: 'produto', codigo: '34011190', chaves: 'sabonete sabao' },
  { nome: 'Papel higiênico', tipo: 'produto', codigo: '48181000', chaves: 'papel higienico' },
  { nome: 'Creme dental', tipo: 'produto', codigo: '33061000', chaves: 'creme dental pasta dente' },
  { nome: 'Vestido de algodão', tipo: 'produto', codigo: '62044200', chaves: 'vestido roupa bordado' },
  // Serviços comuns, com as palavras que as pessoas usam (a NBS usa linguagem técnica).
  { nome: 'Serviços de contabilidade', tipo: 'servico', codigo: '113022100', chaves: 'contabilidade contador escritorio contabil' },
  { nome: 'Corte de cabelo / salão / barbearia', tipo: 'servico', codigo: '126021000', chaves: 'corte cabelo salao barbearia barbeiro cabeleireiro beleza' },
  { nome: 'Oficina mecânica (conserto de carro ou moto)', tipo: 'servico', codigo: '120013110', chaves: 'oficina mecanica conserto carro moto veiculo reparo manutencao' },
  { nome: 'Consulta médica / clínica', tipo: 'servico', codigo: '123012100', chaves: 'consulta medica medico clinica' },
  { nome: 'Dentista', tipo: 'servico', codigo: '123012300', chaves: 'dentista odontologia consulta' },
  { nome: 'Exames de laboratório', tipo: 'servico', codigo: '123019300', chaves: 'exame laboratorio analises clinicas' },
  { nome: 'Escola: ensino fundamental', tipo: 'servico', codigo: '122012000', chaves: 'escola mensalidade colegio ensino fundamental' },
  { nome: 'Escola: ensino médio', tipo: 'servico', codigo: '122013000', chaves: 'escola mensalidade colegio ensino medio' },
  { nome: 'Hotel / pousada', tipo: 'servico', codigo: '103031100', chaves: 'hotel pousada hospedagem diaria' },
  { nome: 'Frete / transporte de carga', tipo: 'servico', codigo: '105011210', chaves: 'frete transporte carga caminhao entrega' },
  { nome: 'Aluguel de imóvel residencial', tipo: 'servico', codigo: '110021000', chaves: 'aluguel casa imovel residencial locacao' },
  { nome: 'Aluguel de imóvel comercial', tipo: 'servico', codigo: '110022000', chaves: 'aluguel ponto sala imovel comercial locacao' },
  { nome: 'Serviços de advocacia', tipo: 'servico', codigo: '113012000', chaves: 'advogado advocacia juridico' },
  { nome: 'Instalação elétrica / eletricista', tipo: 'servico', codigo: '101061900', chaves: 'eletricista instalacao eletrica' },
  { nome: 'Fotografia de eventos', tipo: 'servico', codigo: '114081300', chaves: 'fotografo fotografia evento casamento festa' },
];

// Palavras que não ajudam a achar nada ("corte DE cabelo").
const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no', 'para', 'por', 'com', 'um', 'uma', 'e', 'o', 'a', 'os', 'as']);

let indice = null;
let carregando = null;

export function carregarIndice() {
  if (indice) return Promise.resolve(indice);
  if (!carregando) {
    carregando = fetch('assets/data/produtos.json')
      .then((r) => r.json())
      .then((j) => {
        const lista = [];
        for (const [codigo, pos, resto, is] of j.produtos) {
          const posicao = j.posicoes[pos] || '';
          lista.push({ tipo: 'produto', codigo, posicao, resto, is: !!is, pResto: palavras(resto), pPos: palavras(posicao) });
        }
        for (const [codigo, desc] of j.servicos) lista.push({ tipo: 'servico', codigo, posicao: '', resto: desc, is: false, pResto: palavras(desc), pPos: [] });
        indice = lista;
        return lista;
      })
      // Falhou (rede, servidor): esquece a tentativa para a próxima busca tentar de novo.
      .catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

export const formatarCodigo = (tipo, c) => (tipo === 'produto' && /^\d{8}$/.test(c) ? `${c.slice(0, 4)}.${c.slice(4, 6)}.${c.slice(6)}` : c);

/** Texto curto para mostrar o produto: a posição resumida + o detalhe. */
export function rotuloIndice(r) {
  if (r.tipo === 'servico') return r.resto;
  const pos = r.posicao.split(/[;,(]/)[0].trim();
  return r.resto ? `${pos} › ${r.resto}` : pos;
}

const casa = (lista, q) => lista.some((p) => p.startsWith(q));

/**
 * Procura pelo nome (cada palavra casa com o início de uma palavra da descrição) ou pelo código.
 * Retorna { atalhos, resultados }.
 */
export async function buscar(texto, limite = 8, { soProdutos = false } = {}) {
  const q = palavras(texto);
  const digitos = String(texto || '').replace(/\D/g, '');
  // Atalho aparece se a maioria das palavras digitadas casar ("conserto do meu carro" ainda acha a oficina).
  const aceita = (tipo) => !soProdutos || tipo === 'produto';
  const atalhos = q.length ? ATALHOS
    .filter((a) => aceita(a.tipo))
    .map((a) => { const pa = palavras(`${a.nome} ${a.chaves}`); return [q.filter((p) => casa(pa, p)).length, a]; })
    .filter(([n]) => n > 0 && n >= Math.ceil(q.length / 2))
    .sort((x, y) => y[0] - x[0])
    .slice(0, 4)
    .map(([, a]) => a) : [];
  if (!q.length && digitos.length < 4) return { atalhos: [], resultados: [] };
  const idx = (await carregarIndice()).filter((r) => aceita(r.tipo));

  // Só dígitos: busca pelo código (NCM tem 8, NBS tem 9).
  if (/^\d[\d.\s-]*$/.test(String(texto).trim()) && digitos.length >= 4) {
    return { atalhos: [], resultados: idx.filter((r) => r.codigo.startsWith(digitos)).slice(0, limite) };
  }

  const pontuados = [];
  for (const r of idx) {
    let nota = 0;
    let todas = true;
    for (const p of q) {
      if (casa(r.pResto, p)) nota += 3;
      else if (casa(r.pPos, p)) nota += 2;
      else todas = false;
    }
    if (!nota) continue;
    if (todas) nota += 10;
    // Descrições mais curtas tendem a ser o produto "em si", não um derivado.
    nota -= (r.pResto.length + r.pPos.length) / 40;
    // "Outros" genérico perde para um item com nome próprio.
    if (/^outr[oa]s$/i.test(r.resto.split(' › ').pop())) nota -= 0.5;
    // Em empate, produto vem antes de serviço ("cerveja" → a bebida, não o bar).
    if (r.tipo === 'servico') nota -= 0.3;
    pontuados.push([nota, r]);
  }
  pontuados.sort((a, b) => b[0] - a[0]);
  return { atalhos, resultados: pontuados.slice(0, limite).map(([, r]) => r) };
}

export async function acharPorCodigo(tipo, codigo) {
  const idx = await carregarIndice();
  return idx.find((r) => r.tipo === tipo && r.codigo === codigo) || null;
}

// ---------------------------------------------------------------- tratamento tributário
// Opções em linguagem simples. A API confirma quais valem para o código escolhido.
const NORMAL = { cClassTrib: '000001', rotulo: 'Tributação normal', detalhe: 'alíquota cheia' };

const CANDIDATOS_PRODUTO = [
  { cClassTrib: '200003', rotulo: 'Cesta básica', detalhe: 'alíquota zero' },
  { cClassTrib: '200014', rotulo: 'Hortifrúti e ovos', detalhe: 'alíquota zero' },
  { cClassTrib: '200013', rotulo: 'Absorventes higiênicos', detalhe: 'alíquota zero' },
  { cClassTrib: '200009', rotulo: 'Medicamento da lista de alíquota zero', detalhe: 'alíquota zero' },
  { cClassTrib: '200004', rotulo: 'Dispositivo médico da lista de alíquota zero', detalhe: 'alíquota zero' },
  { cClassTrib: '200007', rotulo: 'Item de acessibilidade para pessoa com deficiência', detalhe: 'alíquota zero' },
  { cClassTrib: '200034', rotulo: 'Alimento com redução', detalhe: 'redução de 60%' },
  { cClassTrib: '200035', rotulo: 'Higiene pessoal e limpeza', detalhe: 'redução de 60%' },
  { cClassTrib: '200032', rotulo: 'Medicamento', detalhe: 'redução de 60%' },
  { cClassTrib: '200030', rotulo: 'Dispositivo médico', detalhe: 'redução de 60%' },
  { cClassTrib: '200031', rotulo: 'Item de acessibilidade para pessoa com deficiência', detalhe: 'redução de 60%' },
  { cClassTrib: '200033', rotulo: 'Nutrição enteral ou parenteral', detalhe: 'redução de 60%' },
  { cClassTrib: '200036', rotulo: 'Produto agropecuário, pesqueiro ou extrativista in natura', detalhe: 'redução de 60%' },
  { cClassTrib: '200038', rotulo: 'Insumo agropecuário (só se for vendido para a produção rural)', detalhe: 'redução de 60%' },
];

const CANDIDATOS_SERVICO = [
  { cClassTrib: '200028', rotulo: 'Educação', detalhe: 'redução de 60%' },
  { cClassTrib: '200029', rotulo: 'Saúde', detalhe: 'redução de 60%' },
  { cClassTrib: '200041', rotulo: 'Educação esportiva', detalhe: 'redução de 60%' },
  { cClassTrib: '200039', rotulo: 'Produção artística ou cultural', detalhe: 'redução de 60%' },
  { cClassTrib: '200052', rotulo: 'Profissão regulamentada (contador, advogado, engenheiro…)', detalhe: 'redução de 30%' },
  { cClassTrib: '200048', rotulo: 'Hotelaria e parques', detalhe: 'redução de 40%' },
  { cClassTrib: '200049', rotulo: 'Transporte coletivo de passageiros', detalhe: 'redução de 40%' },
  { cClassTrib: '200051', rotulo: 'Agência de turismo', detalhe: 'redução de 40%' },
  { cClassTrib: '200027', rotulo: 'Locação de imóvel', detalhe: 'redução de 70%' },
  { cClassTrib: '200046', rotulo: 'Operação com imóvel', detalhe: 'redução de 50%' },
];

const cacheTrat = new Map();

/** Rótulo amigável de um cClassTrib (quando é uma das opções conhecidas). */
export function rotuloTratamento(cClassTrib) {
  const t = [NORMAL, ...CANDIDATOS_PRODUTO, ...CANDIDATOS_SERVICO].find((x) => x.cClassTrib === cClassTrib);
  return t ? `${t.rotulo} (${t.detalhe})` : null;
}

// Códigos "de controle", sem nenhum benefício. Um tratamento que a API aceita para eles não depende
// de lista de NCM/NBS, e sim de uma condição (ex.: medicamento registrado na Anvisa, profissão regulamentada).
const CONTROLE = { produto: '84713012', servico: '101011100' };

function aplicaveis(tipo, codigo, data) {
  const k = `${tipo}|${codigo}|${data}`;
  if (cacheTrat.has(k)) return cacheTrat.get(k);
  const produto = tipo === 'produto';
  const candidatos = produto ? CANDIDATOS_PRODUTO : CANDIDATOS_SERVICO;
  const p = Promise.all(candidatos.map(async (c) => {
    const q = new URLSearchParams({ cClassTrib: c.cClassTrib, [produto ? 'ncm' : 'nbs']: codigo, dataOcorrenciaFatoGerador: data });
    const r = await chamar(`${API.rg}/dados-abertos/classificacoes-tributarias/${produto ? 'ncm' : 'nbs'}-aplicavel?${q}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.corpo?.valido ? c : null;
  })).then((v) => v.filter(Boolean));
  cacheTrat.set(k, p);
  p.catch(() => cacheTrat.delete(k));
  return p;
}

/**
 * Tratamentos para o código na data, conferidos na API oficial.
 * - opcoes: benefícios que dependem da lista oficial de NCM/NBS (o código está na lista) + "Tributação normal" por último;
 * - condicionais: benefícios que a API aceita para qualquer código, porque dependem de uma condição
 *   que só o contador confirma. Ficam escondidos por padrão.
 */
// Benefícios condicionais só aparecem para códigos do ramo a que se referem (prefixo do NCM/NBS).
// Sem isso, "medicamento" apareceria como opção para queijo, por exemplo.
const RAMO_CONDICIONAL = {
  200013: ['9619'],                                              // absorventes
  200009: ['30'], 200032: ['30'],                                // medicamentos
  200036: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14'], // agro in natura
  200052: ['113', '114'],                                        // profissões intelectuais (jurídico, contábil, engenharia…)
  200048: ['10303'],                                             // hotelaria
  200049: ['10401'],                                             // transporte coletivo de passageiros
  200051: ['11805'],                                             // agências de turismo
  200027: ['110'], 200046: ['110'],                              // imóveis
};

export async function tratamentosPara(tipo, codigo, data) {
  const [doItem, doControle] = await Promise.all([aplicaveis(tipo, codigo, data), aplicaveis(tipo, CONTROLE[tipo], data)]);
  const condicionaisSet = new Set(doControle.map((c) => c.cClassTrib));
  const doRamo = (c) => (RAMO_CONDICIONAL[c.cClassTrib] || []).some((p) => codigo.startsWith(p));
  return {
    opcoes: [...doItem.filter((c) => !condicionaisSet.has(c.cClassTrib)), NORMAL],
    condicionais: doItem.filter((c) => condicionaisSet.has(c.cClassTrib) && doRamo(c)),
  };
}
