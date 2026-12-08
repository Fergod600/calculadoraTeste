# Manual de uso

Como usar o Simulador da Reforma Tributária no dia a dia. Para instalar, veja o [README](../README.md).

## Ajuda na própria tela

Feita para quem está começando no escritório:
- **Passo a passo:** antes do primeiro cálculo, o painel da direita mostra "Como usar, em 4 passos" e o botão
  **Ver um exemplo pronto**, que preenche tudo para treinar.
- **"?" ao lado dos termos técnicos** (ICMS e ISS de hoje, PIS e Cofins, NCM, tratamento tributário, DAS, partilha,
  CBS do DAS, valor da venda, compras): abre uma explicação curta logo abaixo, com onde achar o dado. Clique de novo
  para fechar.
- **O que falta:** se o cálculo sair sem o ICMS ou o ISS de hoje (ou, no Simples, sem o DAS de hoje), o resultado
  avisa no topo, no lugar do "Pronto!", e o botão **Preencher agora** leva até o campo.
- **Mensagens:** dizem o que fazer ("clique em Calcular de novo"), sem termos de informática. O detalhe técnico fica
  em letra pequena, para quem dá suporte.

## Uma tela só

A tela é feita para **computador ou notebook**, com largura a partir de 1280 px. Os dados ficam na coluna da esquerda e o
**resultado fica num painel fixo à direita**, junto com o botão **Calcular**. Assim dá para mexer nos itens vendo o
resultado ao lado. Quando algo do cálculo muda depois de calcular, o painel avisa que o resultado é o anterior. Em telas
com menos de 1024 px, como celular ou janela estreita, aparece só o aviso "Use no computador".

1. **Cliente**: nome, CNPJ opcional e responsável. Ao importar uma nota, nome e CNPJ vêm do emitente.
2. **Empresa e venda**: Lucro Presumido/Real ou Simples, ano (2026 a 2028; no Simples, 2027 e 2028, porque a calculadora
   oficial do Simples só calcula a partir de 2027), cidade e para quem vende. No Simples:
   atividade, o **DAS de hoje** (alíquota efetiva e partes de PIS + Cofins e de ICMS/ISS, do extrato do PGDAS-D) e a CBS
   e o IBS dentro do DAS, que valem para todos os itens. Quem não sabe os percentuais abre **Não sabe os percentuais?
   Calcule pelo DAS do mês** e informa quatro valores da guia: receita do mês, total do DAS, PIS + Cofins e ICMS ou
   ISS. A **CBS dentro do DAS** é preenchida sozinha (alíquota efetiva × parte de PIS + Cofins), a menos que o contador
   digite outro valor. O IBS do DAS em branco vale 0. Em **Mais opções da
   operação** ficam a data exata, a venda para o governo, as alíquotas padrão (regular) e a situação no Simples
   (CRT 1, sublimite ou CBS/IBS por fora). No Simples, a partir de 2027, ficam ali também o estado, a cidade e as
   alíquotas de CBS e IBS usadas para comparar com recolher por fora do DAS.
3. **O que foi vendido**, de três jeitos:
   - **Importar XML da nota** (NF-e ou NFC-e; vários arquivos ou arrastar para a área). Itens, NCM, quantidade,
     cliente, regime (pelo CRT), UF/município e tipo de documento vêm da nota. No regime regular, a **base de cada
     item é calculada pela própria Receita** (`POST /base-calculo/cbs-ibs-mercadorias`: produto + frete + seguro/outras
     − desconto − ICMS − IPI; PIS/Cofins só antes de 2027). Se a nota já tiver o grupo IBS/CBS, o cClassTrib dela é
     mantido. O arquivo não sai do navegador.
   - **Colar da planilha**: linhas com código (NCM 8 ou NBS 9 dígitos) e valor, em qualquer ordem de colunas.
   - **Digitar**: nome ("queijo", "corte de cabelo") ou código, e escolher na lista. No regime regular, o valor
     digitado é o **valor da venda**, com o ICMS/ISS dentro. No cálculo, a calculadora oficial de base
     (`POST /base-calculo/base-calculo-unificada`) tira dele o ICMS/ISS de hoje (e, em 2026, o PIS/Cofins). Por isso,
     informe o ICMS ou o ISS em "Impostos de hoje". Item da nota mostra "Base da nota"; se o valor dele for editado,
     passa a valer como valor da venda. Mudar o ano ajusta a base dos itens da nota com os impostos da própria nota.

   Para cada item, o sistema sugere o **tratamento** conferindo na API oficial (`ncm-aplicavel` / `nbs-aplicavel`)
   se o código está na lista de cesta básica, higiene, saúde, educação etc. O tratamento é uma lista de escolha, com
   o código cClassTrib entre parênteses. Benefícios que dependem de uma condição (medicamento, profissão regulamentada,
   imóvel) ficam no fim da lista, no grupo "Só se a empresa se enquadrar", e só aparecem para códigos do ramo. **Imposto Seletivo** é pedido no próprio item: no regular, a alíquota a simular;
   no Simples, o valor já calculado. Em **Mais opções do item** ficam quantidade, unidade, código de tratamento
   manual e alíquotas diferentes do padrão.
4. **Calcular** (ou <kbd>Ctrl</kbd>+<kbd>Enter</kbd>) mostra a prévia do relatório e o botão **Apresentar ao
   cliente**, que gera o PDF A4. **Detalhes técnicos** traz a memória de cálculo, o grupo IBS/CBS, o JSON e o
   download do XML do grupo (regime regular, com todos os itens válidos). **Baixar planilha (Excel)** gera um `.csv`
   com cliente, data, versões, item a item e total. Ele usa ponto e vírgula e vírgula decimal, então abre direto no
   Excel em português. Descrições que parecem fórmula (`=`, `+`, `-`, `@`) viram texto.

## Hoje × com a reforma

Para Lucro Presumido e Lucro Real. Na seção 2, em "Impostos de hoje", ficam o regime de
PIS/Cofins (Presumido: 0,65% + 3%; Real: 1,65% + 7,6%) e o ICMS e o ISS de hoje em %. Depois do cálculo, o painel mostra
quanto a venda paga hoje (PIS, Cofins, IPI, ICMS, ISS) e quanto pagaria no ano simulado (CBS, IBS e Seletivo da
calculadora oficial, mais o ICMS e o ISS que continuam). Mostra também a diferença em reais e a carga sobre a venda.
O mesmo quadro vai para o relatório do cliente e para a planilha.
- **Transição** (EC 132/2023 e LC 214/2025):
  - **2026:** é teste (CBS 0,9% e IBS 0,1% compensados com PIS/Cofins), então a conta não muda.
  - **2027 e 2028:** PIS e Cofins acabam, o IPI é zerado (exceto Zona Franca de Manaus), entra o Seletivo, e ICMS e ISS continuam inteiros.
- **Impostos de hoje exatos:** ao importar a nota, cada item traz o PIS, a Cofins, o ICMS, o IPI e o ISS destacados e o
  valor da venda. Também dá para digitar os valores em "Mais opções do item". Sem isso, o valor é **estimado** pelas
  alíquotas da operação, sem o ICMS na base de PIS/Cofins (Tema 69). Itens com benefício hoje (cesta básica,
  monofásico, ST) só ficam certos com a nota ou digitados, e o painel avisa.
- **Sem créditos:** nenhum dos dois lados desconta créditos de compras.
- **Quando recalcular:** mudar o ICMS ou o ISS de hoje (e, em 2026, o PIS/Cofins) muda a base dos itens digitados,
  então o painel pede um novo cálculo. Os demais campos de hoje (IPI, valor da venda de item da nota, créditos das
  compras) só atualizam o comparativo.
- **Sem ICMS/ISS:** se faltar o ICMS de um produto ou o ISS de um serviço, o painel avisa e a projeção não é feita.
  Sem eles, 2033 pareceria bem mais caro do que hoje, porque o IBS substitui esses dois impostos.
- **Simples Nacional:** compara o **DAS**. Em "DAS de hoje" ficam a alíquota efetiva e a parte de PIS + Cofins no DAS
  (a soma da partilha da faixa), as duas do extrato do PGDAS-D.
  - **Hoje:** o DAS é a receita × a alíquota efetiva, separado em PIS + Cofins e os demais tributos.
  - **Em 2027 e 2028:** a parte de PIS + Cofins vira a CBS do DAS (`pCBSSN`), entra o IBS do DAS (`pIBSSN`), e os
    demais tributos (IRPJ, CSLL, CPP, ICMS, ISS, IPI) não mudam.
  - **2026:** não muda.
  - **Sem os dois percentuais,** o painel pede os dados.
  - **Dentro × fora do DAS** (a partir de 2027; LC 214/2025, art. 41). Os mesmos itens também vão para a calculadora do
    Regime Regular, com as alíquotas cheias de "Mais opções da operação" (estado e cidade da empresa). O quadro compara:
    - **Dentro do DAS:** o DAS sem PIS/Cofins mais a CBS e o IBS do DAS. O comprador aproveita esse mesmo valor de crédito.
    - **Por fora:** o mesmo DAS sem CBS e IBS, mais a CBS e o IBS do regime regular (com as reduções do produto), menos o
      crédito de CBS/IBS das compras. O comprador aproveita a CBS e o IBS cheios.
    - O quadro mostra o total a pagar e o **crédito para quem compra da empresa** nos dois casos: por fora costuma
      compensar para quem vende a outras empresas e tem compras com crédito.
    - Item que a calculadora do Regime Regular recusa fica fora dos dois lados desse quadro (avisado).
  - **Empresa que já recolhe por fora** (situação "Recolhe CBS/IBS por fora do Simples", CRT 3): o hoje × reforma usa o
    lado por fora. A calculadora do Simples põe a CBS do DAS como "pendente"; ela entra no lado "dentro" para comparar.
  - **Compras no Simples** (a partir de 2027): a seção "Compras do período" aparece só com o que importa para o crédito
    de CBS/IBS, que só vale por fora. Compra de fornecedor do Simples fica sem crédito na conta (avisado).

## Compras do período (créditos)

Para Lucro Presumido e Lucro Real. Na seção "Compras do período", logo abaixo dos
itens vendidos, você importa as NF-e de compra (**Importar XML de compras**) ou digita as compras. Com elas, o comparativo e a
projeção mostram o total **a pagar**: vendas menos créditos.
- **Hoje:**
  - **ICMS das compras:** o destacado na nota; do fornecedor do Simples, o `vCredICMSSN`.
  - **PIS/Cofins:** só no Lucro Real, 9,25% sobre a compra sem o ICMS. Pode ser informado por compra: alíquota zero ou monofásico dão 0.
  - **IPI:** só se a empresa for indústria.
- **Com a reforma:**
  - **CBS e IBS:** crédito amplo das compras, calculado pela calculadora oficial como a venda do fornecedor, com a mesma data e as mesmas alíquotas.
  - **ICMS:** o crédito continua enquanto o ICMS existir e encolhe com ele na projeção.
  - **Fornecedor do Simples:** o crédito de CBS/IBS que ele paga no DAS não vem na nota e fica fora da conta (avisado).
- **Base da compra:** como na venda, sai da Receita (`/base-calculo`), e o tratamento é sugerido pela lista oficial.
- **Exemplos:** `exemplos/nfe-exemplo-compra-fornecedor-regular.xml` e `exemplos/nfe-exemplo-compra-fornecedor-simples.xml`.

## Projeção 2026 a 2033

Para Lucro Presumido e Lucro Real. No painel, **Calcular projeção** manda à calculadora oficial
a mesma venda para cada ano de 2027 a 2033, e a calculadora aplica as reduções de cada item.
- **Alíquotas usadas:**
  - **CBS e Seletivo:** iguais em todos os anos.
  - **IBS em 2027 e 2028:** o da operação.
  - **IBS de 2029 a 2032:** 10%, 20%, 30% e 40% da **alíquota de referência do IBS**.
  - **IBS em 2033:** a referência inteira. A referência é uma estimativa e o padrão é 17,7%: o IVA de cerca de 26,5% menos a CBS de 8,8%.
- **Impostos de hoje** (vêm do comparativo):
  - **PIS, Cofins e IPI:** só até 2026.
  - **ICMS e ISS:** inteiros até 2028, depois 90%, 80%, 70% e 60%, e acabam em 2033.
- **Base de cada ano:** o ICMS/ISS que sai da base encolhe junto com ele. A base cresce de 2029 a 2032 e, em 2033,
  volta ao valor da venda. O mesmo vale para as compras, pelo ICMS de cada uma.
- **Precisa do ICMS/ISS de hoje:** sem ele, a projeção pede o dado em vez de calcular.
- **O que aparece:** um quadro com uma linha por ano (barra, total e diferença para hoje) e, recolhido em "Ver por
  tributo", o detalhe de PIS/Cofins, ICMS/ISS, CBS e IBS. No relatório do cliente, o detalhe sai aberto. A projeção
  também entra na planilha.
- **Recalcular:** mudar a referência do IBS pede uma nova projeção. Um novo cálculo descarta a projeção anterior.
- **Simples: dentro × fora do DAS, ano a ano.** Em "DAS de hoje", além da alíquota efetiva e da parte de PIS + Cofins,
  informe a **parte de ICMS ou ISS no DAS** (Anexo I, faixa 1: 34%). **Calcular projeção** manda os itens à calculadora
  do Regime Regular para cada ano de 2027 a 2033 (lado por fora), com as compras.
  - **Dentro do DAS:** a alíquota efetiva é a de hoje. A parte de PIS/Cofins vira CBS (a do DAS) e a de ICMS/ISS vira
    IBS no ritmo da transição: 90% a 60% continuam ICMS/ISS de 2029 a 2032, e em 2033 é tudo IBS. O total fica
    praticamente igual ao de hoje.
  - **Por fora:** o DAS sem CBS e IBS (com o ICMS/ISS que ainda existir), mais a CBS e o IBS do regime regular de cada
    ano, menos o crédito de CBS/IBS das compras.
  - **O que aparece:** duas barras por ano (azul dentro, cobre por fora) e uma tabela com o total a pagar e o crédito
    para quem compra da empresa nos dois caminhos. Entra no relatório do cliente e na planilha (com a decomposição).
  - A faixa do Simples e a partilha ficam iguais às de hoje em todos os anos.

Com o comparativo e a projeção, o relatório do cliente pode ocupar 2 páginas A4. No regime regular, ele abre com três
números: quanto a venda paga **hoje**, **no ano simulado** e **em 2033** (com a projeção). Mostra o regime escolhido
(Lucro Presumido ou Lucro Real).

## Simulações salvas

**Salvar** (ou <kbd>Ctrl</kbd>+<kbd>S</kbd>), no topo, guarda a simulação da tela neste
computador. Ela fica no navegador (localStorage), sem servidor. O topo mostra se a simulação é nova, quando foi
salva ou se tem **alterações não salvas**. **Simulações salvas** abre a lista com busca por cliente ou CNPJ e o
último cálculo de cada uma. Na lista dá para **Abrir**, baixar o **Arquivo** (`.json`) e **Excluir**. Também há
**Abrir arquivo**, para trazer a simulação de outro computador ou de um colega, e **Baixar todas (backup)**.
Ao trocar de simulação com alterações não salvas, a tela pede confirmação. Uma simulação aberta precisa ser
calculada de novo, porque o resultado sai sempre da calculadora atual. O limite é de 300 simulações por navegador.
Como limpar os dados do navegador apaga as simulações, baixe o backup de vez em quando.

## Atalhos

<kbd>Enter</kbd> no valor vai para o próximo item (ou cria um novo). Os valores aceitam o formato
brasileiro (`1.890,00`, `R$ 25`).

## Limites conhecidos

- No Simples, a calculadora oficial 1.0.2 só calcula mercadorias (NF-e/NFC-e), então a busca mostra só produtos.
- No regime regular, havendo serviço, o tipo de documento não é enviado, para produtos e serviços serem
  calculados juntos.
- Bares e restaurantes (regime específico) não têm atalho, porque o resultado sairia como tributação normal.
- A importação lê NF-e/NFC-e. NFS-e não tem layout único e ainda não é lida.

## Exemplos

Notas fictícias para demonstrar a importação: `exemplos/nfe-exemplo-distribuidora-regime-regular.xml` e
`exemplos/nfce-exemplo-bordados-simples.xml`.


Exemplos prontos (botão "Ver um exemplo pronto") e os PDFs gerados a partir deles estão em `exemplos/`.
As alíquotas efetivas do exemplo do Simples são ilustrativas.

## Como os erros são tratados

A interface usa os endpoints de **observabilidade** das duas APIs. Eles não rejeitam a operação inteira
quando um item tem erro: respondem HTTP 200 com o `estadoItem` de cada item.

| estadoItem | Na tela | Entra no total? |
|---|---|---|
| `CALCULADO` | verde | sim |
| `CALCULO_SIMULADO` (alíquotas informadas, a partir de 2027) | azul + aviso `x-warning-dados-simulados` | sim |
| `NAO_CALCULADO` (só no Simples; não é erro) | cinza + motivo | só a receita bruta |
| `INCONSISTENCIA_ENTRADA` | vermelho + código, detalhe e campo destacado | não |
| `NAO_IMPLEMENTADO` / `FALHA_TECNICA` | âmbar/vermelho | não |

Quando algum item fica de fora, a tela mostra **"Total parcial: X de N itens"**. O botão
**Recalcular só os itens válidos** reenvia apenas os itens aprovados. No regime regular, quando todos
os itens são válidos, a interface também chama o endpoint clássico `POST /regime-geral` e libera o botão
**Baixar XML do grupo (NF-e)**.

Antes de enviar, a interface só valida o **formato** dos campos (NCM com 8 dígitos, NBS com 9, decimais
13v2 etc.). As regras de negócio e todos os valores vêm das APIs oficiais. CST e cClassTrib, atividades
do Simples e municípios vêm dos dados abertos das próprias APIs.
