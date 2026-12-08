# Histórico de versões

Todas as mudanças do Simulador da Reforma Tributária (edição Conser) ficam registradas aqui.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e os números seguem o
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As regras de quando subir cada número
estão no [Guia de desenvolvimento](docs/DESENVOLVIMENTO.md#versionamento), na seção "Versionamento".

Enquanto uma mudança não vira versão, ela fica em **Não lançado**. O comando
`node tools/versao.mjs patch|minor|major` move essa seção para a nova versão.

## [Não lançado]

## [0.12.0] - 2026-12-08

### Adicionado
- **Ajuda para quem está começando:**
  - antes do primeiro cálculo, o painel mostra "Como usar, em 4 passos", com o botão do exemplo pronto;
  - um "?" ao lado de cada termo técnico (ICMS e ISS de hoje, PIS e Cofins, NCM, tratamento tributário, DAS,
    partilha, CBS do DAS, valor da venda, compras) explica o termo e onde achar o dado.
- **Simples: "Calcule pelo DAS do mês":** com a receita do mês, o total do DAS, o PIS + Cofins e o ICMS ou ISS da
  guia, a tela preenche a alíquota efetiva e as partes do DAS.
- **Simples: a CBS dentro do DAS é preenchida sozinha** (alíquota efetiva × parte de PIS + Cofins). O valor digitado
  pelo contador é respeitado.
- Bateria da interface: grupo `usabilidade`, com 20 casos.

### Alterado
- **O resultado diz o que falta:** calculado sem o ICMS ou o ISS de hoje (ou sem o DAS de hoje, no Simples), o topo
  do resultado avisa no lugar do "Pronto!", e o botão "Preencher agora" leva até o campo.
- **Simples:** o DAS de hoje vem primeiro, em destaque enquanto falta; o IBS do DAS em branco vale 0.
- **Mensagens de erro da calculadora** dizem o que fazer, sem termos de informática.

## [0.11.0] - 2026-12-08

### Corrigido
- **Base da CBS/IBS dos itens digitados (regime regular):** o valor digitado ia inteiro como base, com o ICMS/ISS
  dentro, e a CBS/IBS saía maior que a real. Agora ele é o valor da venda, e a calculadora oficial de base tira o
  ICMS/ISS de hoje (e, em 2026, o PIS/Cofins), como já acontecia com os itens importados da nota. Exemplo: R$ 1.000
  com ICMS de 18% têm base de R$ 820.
- **Projeção:** a base de cada ano acompanha o ICMS/ISS que sai dela (cresce de 2029 a 2032 e volta ao valor cheio em
  2033). Antes era a mesma base em todos os anos. Vale também para as compras.
- **Projeção sem ICMS/ISS de hoje:** não é mais calculada. Sem esses impostos, 2033 aparecia muito mais caro que hoje.
  O painel pede o dado.
- **Mudar o ano** depois de importar a nota ajusta a base dos itens da nota para o novo ano.
- **Item da nota com o valor editado à mão** passa a valer como valor da venda, e a base sai dele no cálculo.
- **Nota sem a base da Receita na hora da importação:** o item é tratado como digitado, e a base sai no cálculo.
- **Relatório:** mostra o regime escolhido (Lucro Presumido ou Lucro Real) em vez de "Presumido ou Real".
- **Exemplos prontos:** o do regime regular traz o ICMS de hoje (18%), e o do Simples traz o DAS de hoje (4%, com a
  partilha da 1ª faixa do Anexo I). Assim, o comparativo e a projeção saem completos.

### Alterado
- **Tela mais limpa:**
  - o tratamento tributário virou uma lista de escolha;
  - o selo do item só aparece quando há problema;
  - o status das calculadoras só aparece quando uma delas está fora do ar;
  - o campo de valor diz "Valor da venda (R$)" ou "Base da nota (R$)".
- **Impostos de hoje:** o ICMS e o ISS vêm primeiro e o quadro fica em destaque enquanto estão em branco.
- **Projeção:** um quadro só, com a barra, o total e a diferença de cada ano. O detalhe por tributo fica recolhido na
  tela e aberto no relatório.
- **Relatório do cliente:**
  - abre com três números (hoje, no ano simulado e em 2033);
  - mostra o valor da venda e a base da CBS/IBS;
  - avisa quando os impostos de hoje não incluem ICMS e ISS.
- Bateria da interface: casos novos para a base sem ICMS, a base ano a ano, o bloqueio da projeção e o regime no
  relatório.

## [0.10.0] - 2026-12-08

### Adicionado
- **Demonstração pela internet:** outra pessoa pode usar o simulador do computador dela, por um link
  provisório com usuário e senha, enquanto o sistema roda nesta máquina.
  - `node tools/demo.mjs ligar` sobe o link, confere que ele pede senha e grava a mensagem pronta para enviar.
  - `desligar` derruba só o link; `senha` troca a senha.
  - O link muda a cada vez que liga.
  - A senha fica fora do repositório.
- Bateria da interface: grupo `acesso`, com 21 casos. Cobre a porta com senha, as recusas sem senha, os mesmos
  cabeçalhos de segurança e o exemplo pronto calculado pelo navegador, que também pode rodar pelo link público.

### Alterado
- As regras de segurança do nginx passaram para `docker/site.conf`, que vale para o uso local e para o link com
  senha.

## [0.9.3] - 2026-12-02

### Alterado
- README reorganizado a partir dos READMEs de projetos grandes de contabilidade e tributos (ERPNext, Firefly III,
  sped-nfe, nfelib, PolicyEngine, entre outros):
  - topo com a marca, uma frase do que o simulador faz e os links principais;
  - imagens da tela e do relatório do cliente (`docs/img/`);
  - bloco "Atualizado com", com as versões das calculadoras, o banco de regras da Receita e a data da verificação;
  - quadro do que cada regime cobre;
  - as seções "Para quem é", "De onde vem cada número" (oficial, da nota, informado ou estimado) e
    "Limitações conhecidas".

## [0.9.2] - 2026-12-02

### Alterado
- README reescrito para o repositório público: o que o simulador faz, como funciona, como subir e onde está cada
  documento. O manual de uso foi para `docs/MANUAL.md` e o guia de desenvolvimento (estrutura, gateway, testes,
  versionamento, atualização das calculadoras e alíquotas) para `docs/DESENVOLVIMENTO.md`, sem perder conteúdo.
- PDFs de `exemplos/` refeitos com a versão atual: o do Simples traz o dentro × fora do DAS e a projeção, e o do
  Lucro Presumido, o comparativo e a projeção. Os anteriores eram da versão 0.1.

## [0.9.1] - 2026-12-02

### Corrigido
- PDF do relatório do cliente: o aviso e o endereço da Conser no rodapé ficam sempre juntos. No Simples com projeção,
  a última linha do rodapé caía sozinha numa 3ª página. No papel, as barras e a tabela da projeção ficaram mais
  baixas, e o exemplo do Simples voltou a caber em 2 páginas.

## [0.9.0] - 2026-11-27

### Adicionado
- **Projeção do Simples 2026 a 2033: dentro × fora do DAS.** Ano a ano, compara:
  - dentro do DAS, com a parte de ICMS/ISS virando IBS no ritmo da transição;
  - recolhendo CBS e IBS por fora, com a calculadora oficial do Regime Regular a cada ano e o crédito das compras.

  Mostra também o crédito para quem compra da empresa nos dois caminhos. Aparece no painel, no relatório do cliente
  e na planilha.
- Campo "ICMS ou ISS: parte do DAS (%)" em "DAS de hoje", usado na projeção.
- Grupo `projecaosn` na bateria da interface (16 casos).

### Corrigido
- No Simples, o "Ano da venda" oferecia 2026, mas a calculadora oficial do Simples só calcula a partir de 2027 e
  recusava 2026 com "tipo de documento não suportado". Agora o Simples oferece 2027 e 2028. Uma simulação antiga em
  2026 mostra o aviso antes de chamar a calculadora.
- No Simples, cidade ou alíquota "por fora" inválida é apontada na tela antes de calcular.

## [0.8.0] - 2026-11-27

### Adicionado
- **Simples: dentro × fora do DAS** (a partir de 2027). Novo quadro no painel, no relatório do cliente e na planilha.
  Compara o que a empresa paga e o crédito que dá a quem compra dela:
  - dentro do DAS, com a CBS e o IBS do DAS;
  - recolhendo CBS e IBS por fora, pelo regime regular, com os itens calculados pela calculadora oficial do
    Regime Regular e o crédito de CBS/IBS das compras descontado.
- **Compras do período no Simples** (a partir de 2027), só com os campos do crédito de CBS/IBS.
- Estado, cidade e alíquotas "por fora do DAS" em "Mais opções da operação" do Simples.
- Grupo `foradas` na bateria da interface (21 casos).

### Alterado
- Empresa do Simples que já recolhe CBS/IBS por fora (CRT 3) agora tem comparativo: hoje × CBS/IBS por fora,
  com os créditos das compras. Antes, o painel só dizia que esse caso não era coberto.
- O comparativo do Simples soma os itens calculados, e não mais os totais da resposta. Os valores são os mesmos.

## [0.7.1] - 2026-11-27

### Adicionado
- Página **Licenças e avisos** (`licencas.html`, link no rodapé): aviso sobre os resultados, produto independente
  e não oficial da Receita Federal, versões das calculadoras em uso e o texto da licença MIT da Receita.
- `TERCEIROS.md` com os componentes de terceiros e suas licenças.

### Alterado
- Aviso legal mais claro no rodapé da tela e no relatório do cliente: é simulação, não é apuração, declaração nem
  guia de pagamento. Com comparativo, avisa que os impostos de hoje podem ser estimados; com projeção, que a
  referência de 2029 em diante é estimada.

### Segurança
- O site deixou de servir arquivos de build que estavam acessíveis pela pasta montada no nginx (`package.json`,
  `package-lock.json`, `tailwind.config.js`, `src/` e `node_modules/`). Não havia dado sigiloso neles, mas
  revelavam as dependências e as versões usadas.

## [0.7.0] - 2026-11-27

### Alterado
- Calculadora oficial do Regime Regular atualizada de 1.7.2 para 1.7.3.
- Banco de regras V0074, usado também pelo Simples: a Receita adiou de 01/12 para 07/12/2026 a troca de vigência do
  indicador de operação do IBS/CBS e da classificação de NBS por indicador. Só afeta serviços em operações de 1º a
  6 de dezembro de 2026. Nenhum dos 12 valores de referência mudou e o contrato da API é o mesmo
  (relatório: `atualizacoes/2026-11-27-rg-1.7.3.md`).

## [0.6.0] - 2026-11-27

### Adicionado
- **Compras do período (créditos)** no Lucro Presumido e no Lucro Real: importar NF-e de compra ou digitar.
  - O comparativo e a projeção passam a mostrar o total a pagar, vendas menos créditos.
  - Créditos de hoje: ICMS das compras (no fornecedor do Simples, o `vCredICMSSN`), PIS/Cofins de 9,25% no Lucro Real
    (com valor por compra para alíquota zero ou monofásico) e IPI para a indústria.
  - Créditos com a reforma: CBS e IBS das compras pela calculadora oficial. O crédito de ICMS continua enquanto o ICMS existir.
  - Compra de fornecedor do Simples fica sem crédito de CBS/IBS na conta, e o painel avisa.
- A leitura de NF-e passa a trazer o `vCredICMSSN`.
- Duas notas fictícias de compra em `exemplos/`.
- Grupo `compras` na bateria da interface (15 casos; 214 no total).

## [0.5.0] - 2026-11-26

### Adicionado
- **Projeção 2026 a 2033** (Lucro Presumido e Lucro Real): cada ano de 2027 a 2033 é calculado pela calculadora
  oficial. O IBS cresce de 10% a 40% da alíquota de referência entre 2029 e 2032 e fica inteiro em 2033, enquanto
  o ICMS e o ISS caem para 90% a 60% e acabam em 2033. O quadro tem barras por ano, a linha de "hoje" e uma
  tabela com a diferença. Vai para o painel, o relatório do cliente e a planilha.
- Campo "IBS de referência" no painel (estimativa, padrão 17,7%).
- Grupo `projecao` na bateria da interface (13 casos; 199 no total).

## [0.4.0] - 2026-11-26

### Adicionado
- Comparativo hoje × com a reforma também no **Simples Nacional**: o DAS de hoje (alíquota efetiva e parte de PIS +
  Cofins, do extrato do PGDAS-D) contra o DAS com CBS e IBS. A parte de PIS + Cofins vira CBS e os demais tributos
  ficam iguais até 2028. O quadro vai para o painel, o relatório do cliente e a planilha. Para quem recolhe
  CBS/IBS por fora do Simples, o painel avisa que o comparativo ainda não cobre esse caso.
- Grupo `comparativo` com os casos do Simples (21 casos; 186 no total).

## [0.3.0] - 2026-11-26

### Adicionado
- **Hoje × com a reforma** (Lucro Presumido e Lucro Real): o painel compara os impostos de hoje (PIS, Cofins,
  IPI, ICMS, ISS) com os do ano simulado (CBS, IBS e Seletivo da calculadora oficial, mais o ICMS e o ISS que
  continuam). Mostra a diferença em reais e a carga sobre a venda, e a regra da transição de 2026 a 2028.
  O quadro também vai para o relatório do cliente e para a planilha.
- "Impostos de hoje" na operação (regime de PIS/Cofins, ICMS % e ISS %) e em "Mais opções do item" (valores em R$
  e valor da venda).
- A importação de NF-e/NFC-e traz o PIS, a Cofins, o ICMS, o IPI e o ISS destacados e o valor da venda de cada
  item. Assim o comparativo fica exato.
- Grupo `comparativo` na bateria da interface (16 casos; 181 no total).

### Alterado
- O relatório do cliente pode ocupar 2 páginas quando traz o comparativo.

### Corrigido
- "Ver um exemplo pronto" mantém os campos do cabeçalho que o exemplo não define.

## [0.2.0] - 2026-11-26

### Adicionado
- Layout para computador: dados à esquerda e, à direita, um painel fixo com o botão Calcular e o resultado,
  sempre à vista enquanto os itens são editados.
- Aviso no painel quando os dados mudam depois do cálculo ("o resultado abaixo ainda é o anterior").
- Em telas com menos de 1024 px aparece só o aviso "Use no computador".
- Simulações salvas neste computador: **Salvar** (Ctrl+S), status da simulação no topo (nova, salva ou com
  alterações não salvas) e a lista **Simulações salvas**, com busca por cliente ou CNPJ e último cálculo de cada uma.
  Na lista dá para abrir, baixar o arquivo e excluir. Há confirmação antes de perder alterações.
- Arquivo de simulação (`.json`): baixar uma ou todas (backup) e abrir o arquivo em outro computador.
- **Baixar planilha (Excel)** no resultado: `.csv` com cliente, versões, item a item e total, pronto para o Excel em português.
- Bateria da interface com os grupos `layout` (12 casos) e `salvas` (22 casos); 165 no total.
- `tools/verificar-atualizacoes.mjs`: avisa quando a Receita lança versão nova das calculadoras ou do banco
  de regras e, com `--aplicar`, prepara a troca numa branch. A troca inclui rebuild, índice de produtos,
  comparação do contrato da API e dos valores de operações típicas, as duas baterias e um relatório em `atualizacoes/`.
- Seção "Atenção às alíquotas" no README e lembrete das alíquotas em toda verificação de atualização.

### Alterado
- O Java de cada calculadora passa a vir do `pom.xml` da versão da Receita, em vez de ficar fixo no 25.

## [0.1.0] - 2026-11-25

Primeira versão de desenvolvimento, usada para demonstrar o simulador à Conser Contabilidade.

Calculadoras oficiais: Regime Regular 1.7.2 e Simples Nacional 1.0.2.

### Adicionado
- Tela única para o contador: cliente, regime (Regular ou Simples), operação, itens e resultado.
- Busca de produto e serviço pelo nome ou pelo código (NCM/NBS), com sugestão do tratamento
  tributário (cClassTrib) conferida na própria calculadora oficial.
- Imposto Seletivo no próprio item (bebidas, cigarros e outros produtos sujeitos).
- Importação de XML de NF-e/NFC-e, com a base de cálculo apurada pela calculadora oficial.
- Colagem de itens direto de planilha (Excel ou Google Planilhas).
- Cálculo que não para por causa de um item com problema: o item é apontado e o restante é calculado.
- Apresentação ao cliente em tela cheia e relatório A4 de uma página para salvar em PDF.
- Geração do XML do grupo IBS/CBS pela calculadora oficial.
- Atalhos de teclado e exemplo pronto para demonstração.
- Versão do simulador e das calculadoras no rodapé da tela e no relatório do cliente.

### Segurança
- Gateway que só deixa passar as rotas usadas pela tela, com limite de itens (GW-007) e de tempo (GW-008).
- CSP, limite de requisições e cabeçalhos de segurança no nginx.
- Containers sem root e site acessível só na própria máquina.
- Duas baterias de testes: cálculos (734 casos) e interface/segurança (131 casos).
