// Ajuda "O que é isso?" dos termos da tela, em linguagem de quem está começando na contabilidade.
// Cada rótulo com termo técnico ganha um botão "?" que abre a explicação logo abaixo (sem sair da tela).

export const GLOSSARIO = {
  ano: 'O ano em que a venda acontece. 2026 é o ano de teste da reforma (a conta não muda). Em 2027 a CBS passa a valer de verdade e o PIS e a Cofins acabam.',
  tpDoc: 'Venda para outra empresa sai com nota fiscal NF-e. Venda para o consumidor final (pessoa física, balcão) sai com cupom NFC-e.',
  icmsHoje: 'O percentual de ICMS que a empresa paga hoje nas vendas destes produtos (ex.: 18). Está na nota fiscal de venda, na alíquota do ICMS. Se o produto não paga ICMS na venda (isento ou com substituição tributária), digite 0. Se a empresa só vende serviços, deixe em branco e preencha o ISS.',
  issHoje: 'O percentual de ISS que a prefeitura cobra sobre o serviço, de 2% a 5%. Está na nota fiscal de serviço. Se a empresa só vende mercadorias, deixe em branco.',
  pisCofinsHoje: 'Como a empresa paga PIS e Cofins hoje. Lucro Presumido: 0,65% + 3% sobre a venda. Lucro Real: 1,65% + 7,6%, com créditos das compras. Está na ficha do cliente no escritório.',
  atividadeSN: 'O que a empresa faz no Simples: revenda de mercadorias, indústria, serviços… Define o anexo do Simples. É a mesma atividade informada no PGDAS-D.',
  hojeDAS: 'Quanto do faturamento vai para o DAS, em %. Está no extrato do PGDAS-D como "alíquota efetiva". Também dá para calcular: valor do DAS do mês ÷ receita do mês × 100. Ou use "Calcular pelo DAS do mês" logo abaixo.',
  partilhaPC: 'Quanto do DAS é PIS + Cofins, em %. No extrato do PGDAS-D, some o PIS e a Cofins, divida pelo total do DAS e multiplique por 100. Ou use "Calcular pelo DAS do mês" logo abaixo.',
  partilhaICMS: 'Quanto do DAS é ICMS (comércio e indústria) ou ISS (serviços), em %. No extrato do PGDAS-D, divida o ICMS ou o ISS pelo total do DAS e multiplique por 100. Ou use "Calcular pelo DAS do mês" logo abaixo.',
  pCBSSN: 'A CBS que passa a ir dentro do DAS em 2027, no lugar do PIS e da Cofins. É a parte de PIS + Cofins do DAS: alíquota efetiva × parte de PIS + Cofins. O sistema preenche sozinho quando você informa o DAS de hoje.',
  pIBSSN: 'O IBS dentro do DAS em 2027 e 2028. Na dúvida, deixe 0.',
  referencia: 'Estimativa do IBS cheio em 2033 (estado + município). A alíquota oficial ainda será fixada; 17,7% é a estimativa usada (cerca de 26,5% no total, menos a CBS de 8,8%).',
  produto: 'Digite o nome como o cliente fala ("arroz", "corte de cabelo") e escolha na lista. O sistema acha o código oficial (NCM para mercadoria, NBS para serviço). Quem já sabe o código pode digitá-lo.',
  ncm: 'NCM é o código de 8 dígitos que identifica a mercadoria na nota fiscal; NBS é o código de 9 dígitos do serviço. O sistema usa o código para achar as regras da reforma de cada item.',
  valorVenda: 'O valor cobrado do cliente por este item, como está na nota (com o ICMS ou o ISS dentro). O sistema tira o ICMS/ISS para chegar à base da CBS e do IBS.',
  baseNota: 'Item importado da nota: este valor já é a base da CBS e do IBS, calculada pela Receita (produto + frete − desconto − ICMS − IPI). Se mudar o valor, ele passa a valer como valor da venda.',
  receita: 'O valor vendido deste item (receita), como está na nota.',
  tratamento: 'A regra da reforma para este item: alíquota cheia, redução (ex.: 60%) ou alíquota zero (como a cesta básica). O sistema já escolhe pela lista oficial da Receita. Só troque se tiver certeza; as opções do fim da lista exigem uma condição da empresa.',
  compras: 'As compras da empresa no mesmo período das vendas (mercadorias, insumos, serviços). O imposto pago nelas vira crédito, que é descontado do imposto das vendas.',
};

/** Botão "?" para pôr dentro de um rótulo (não ativa o campo ao clicar). */
export const botaoAjuda = (chave) => (GLOSSARIO[chave]
  ? `<button type="button" class="ajuda-btn" data-ajuda="${chave}" aria-expanded="false" aria-label="O que é isso?" title="O que é isso?">?</button>`
  : '');

/** Abre ou fecha a explicação logo abaixo do rótulo do botão. */
export function alternarAjuda(botao) {
  const ancora = botao.closest('label, p, summary, [data-ancora-ajuda]') || botao;
  const prox = ancora.nextElementSibling;
  if (prox && prox.hasAttribute('data-ajuda-texto')) {
    prox.remove();
    botao.setAttribute('aria-expanded', 'false');
    return;
  }
  const p = document.createElement('p');
  p.setAttribute('data-ajuda-texto', botao.dataset.ajuda);
  p.className = 'ajuda-texto';
  p.textContent = GLOSSARIO[botao.dataset.ajuda] || '';
  ancora.insertAdjacentElement('afterend', p);
  botao.setAttribute('aria-expanded', 'true');
}
