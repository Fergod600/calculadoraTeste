# calculadoraTeste

Interface web para as duas calculadoras oficiais da Reforma Tributária do Consumo (Receita Federal):

| Serviço | Repositório | Versão | Endereço via proxy |
|---|---|---|---|
| `api-rg` | [calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular) | 1.7.3 | `http://localhost:8000/rg/` |
| `api-sn` | [calculadora-rtc-simples-nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional) | 1.0.2 | `http://localhost:8000/sn/` |
| `web` | esta pasta (`web/`), servida por nginx | — | `http://localhost:8000/` |

## Edição Conser Contabilidade

O front (`web/`) está personalizado para a Conser: logo, cores azul-marinho e cobre, fonte Archivo e endereço no rodapé.

### Como usar (uma tela só)

A tela é feita para **computador ou notebook**, com largura a partir de 1280 px. Os dados ficam na coluna da esquerda e o
**resultado fica num painel fixo à direita**, junto com o botão **Calcular**. Assim dá para mexer nos itens vendo o
resultado ao lado. Quando algo do cálculo muda depois de calcular, o painel avisa que o resultado é o anterior. Em telas
com menos de 1024 px, como celular ou janela estreita, aparece só o aviso "Use no computador".

1. **Cliente**: nome, CNPJ opcional e responsável. Ao importar uma nota, nome e CNPJ vêm do emitente.
2. **Empresa e venda**: Lucro Presumido/Real ou Simples, ano (2026 a 2028; no Simples, 2027 e 2028, porque a calculadora
   oficial do Simples só calcula a partir de 2027), cidade e para quem vende. No Simples:
   atividade e alíquotas efetivas de CBS e IBS do PGDAS-D, que valem para todos os itens. Em **Mais opções da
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
   - **Digitar**: nome ("queijo", "corte de cabelo") ou código, e escolher na lista.

   Para cada item, o sistema sugere o **tratamento** conferindo na API oficial (`ncm-aplicavel` / `nbs-aplicavel`)
   se o código está na lista de cesta básica, higiene, saúde, educação etc. O código cClassTrib aparece ao lado.
   Benefícios que dependem de uma condição (medicamento, profissão regulamentada, imóvel) ficam recolhidos e só
   aparecem para códigos do ramo. **Imposto Seletivo** é pedido no próprio item: no regular, a alíquota a simular;
   no Simples, o valor já calculado. Em **Mais opções do item** ficam quantidade, unidade, código de tratamento
   manual e alíquotas diferentes do padrão.
4. **Calcular** (ou <kbd>Ctrl</kbd>+<kbd>Enter</kbd>) mostra a prévia do relatório e o botão **Apresentar ao
   cliente**, que gera o PDF A4. **Detalhes técnicos** traz a memória de cálculo, o grupo IBS/CBS, o JSON e o
   download do XML do grupo (regime regular, com todos os itens válidos). **Baixar planilha (Excel)** gera um `.csv`
   com cliente, data, versões, item a item e total. Ele usa ponto e vírgula e vírgula decimal, então abre direto no
   Excel em português. Descrições que parecem fórmula (`=`, `+`, `-`, `@`) viram texto.

**Hoje × com a reforma** (Lucro Presumido e Lucro Real). Na seção 2, em "Impostos de hoje", ficam o regime de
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
- **Sem recalcular:** mudar os impostos de hoje atualiza o comparativo, porque eles não alteram o cálculo da Receita.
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

**Compras do período (créditos)** (Lucro Presumido e Lucro Real). Na seção "Compras do período", logo abaixo dos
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

**Projeção 2026 a 2033** (Lucro Presumido e Lucro Real). No painel, **Calcular projeção** manda à calculadora oficial
a mesma venda para cada ano de 2027 a 2033, e a calculadora aplica as reduções de cada item.
- **Alíquotas usadas:**
  - **CBS e Seletivo:** iguais em todos os anos.
  - **IBS em 2027 e 2028:** o da operação.
  - **IBS de 2029 a 2032:** 10%, 20%, 30% e 40% da **alíquota de referência do IBS**.
  - **IBS em 2033:** a referência inteira. A referência é uma estimativa e o padrão é 17,7%: o IVA de cerca de 26,5% menos a CBS de 8,8%.
- **Impostos de hoje** (vêm do comparativo):
  - **PIS, Cofins e IPI:** só até 2026.
  - **ICMS e ISS:** inteiros até 2028, depois 90%, 80%, 70% e 60%, e acabam em 2033.
- **O que aparece:** barras por ano com a linha de "hoje" e uma tabela com o total e a diferença. A projeção entra no relatório do cliente e na planilha.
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

Com o comparativo e a projeção, o relatório do cliente pode ocupar 2 páginas A4.

**Simulações salvas.** **Salvar** (ou <kbd>Ctrl</kbd>+<kbd>S</kbd>), no topo, guarda a simulação da tela neste
computador. Ela fica no navegador (localStorage), sem servidor. O topo mostra se a simulação é nova, quando foi
salva ou se tem **alterações não salvas**. **Simulações salvas** abre a lista com busca por cliente ou CNPJ e o
último cálculo de cada uma. Na lista dá para **Abrir**, baixar o **Arquivo** (`.json`) e **Excluir**. Também há
**Abrir arquivo**, para trazer a simulação de outro computador ou de um colega, e **Baixar todas (backup)**.
Ao trocar de simulação com alterações não salvas, a tela pede confirmação. Uma simulação aberta precisa ser
calculada de novo, porque o resultado sai sempre da calculadora atual. O limite é de 300 simulações por navegador.
Como limpar os dados do navegador apaga as simulações, baixe o backup de vez em quando.

Atalhos: <kbd>Enter</kbd> no valor vai para o próximo item (ou cria um novo). Os valores aceitam o formato
brasileiro (`1.890,00`, `R$ 25`).

Limites conhecidos:
- No Simples, a calculadora oficial 1.0.2 só calcula mercadorias (NF-e/NFC-e), então a busca mostra só produtos.
- No regime regular, havendo serviço, o tipo de documento não é enviado, para produtos e serviços serem
  calculados juntos.
- Bares e restaurantes (regime específico) não têm atalho, porque o resultado sairia como tributação normal.
- A importação lê NF-e/NFC-e. NFS-e não tem layout único e ainda não é lida.

Notas fictícias para demonstrar a importação: `exemplos/nfe-exemplo-distribuidora-regime-regular.xml` e
`exemplos/nfce-exemplo-bordados-simples.xml`.

### Índice de busca de produtos

`web/assets/data/produtos.json` (cerca de 10,5 mil NCMs e 920 NBS) é gerado dos dados abertos da própria
calculadora. Rode de novo ao trocar a versão das calculadoras:

```powershell
node tools/gerar-indice-produtos.mjs
```

Os atalhos de produtos e serviços comuns (com palavras do dia a dia) ficam em `web/assets/js/busca.js`.

Código do front: `app.js` (tela e cálculo), `busca.js` (busca e tratamentos), `importar.js` (XML e planilha),
`relatorio.js` (prévia e PDF) e `mapeamento.js` (contrato das APIs, também usado pelos testes).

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

## Pré-requisitos (Windows)

1. Docker Desktop (já instalado).
2. WSL2. Em um PowerShell **como administrador**, rode `wsl --install --no-distribution` e
   **reinicie o computador**.
3. Abra o Docker Desktop uma vez e aceite os termos.

## Subir

```powershell
cd C:\Projetos\calculadoraTeste
docker compose up -d --build
```

O primeiro build demora (baixa o Maven, gera o banco SQLite com cerca de 50 migrações e compila as duas
APIs). Depois disso, abra `http://localhost:8000`.

- O site só abre nesta máquina (`127.0.0.1:8000`). Para abrir na rede, troque a porta no `docker-compose.yml`
  por `"8000:80"`.
- O Swagger fica fechado ao público. Para usá-lo em desenvolvimento, ponha `GW_DOCUMENTACAO: "1"` no
  `environment` do `gateway` e acesse `http://localhost:8000/rg/swagger-ui.html`.
- Logs: `docker compose logs -f api-rg api-sn`
- Parar: `docker compose down`

## Gateway de validação (`gateway/server.mjs`)

Fica entre o nginx e as APIs (`navegador → nginx → gateway → api-rg / api-sn`). Não tem dependências
(Node puro) e não calcula tributo nenhum. Ele barra três entradas que as APIs oficiais aceitam, mas que
gerariam documento fiscal rejeitado na autorização:

| Código | Problema | Comportamento das APIs oficiais (1.7.3 / 1.0.2) |
|---|---|---|
| `GW-001` | número de item duplicado | calculava os dois; o XML saía com `nItem` repetido e passava na validação do grupo |
| `GW-002` / `GW-003` | NCM fora de 8 dígitos / NBS fora de 9 | aceitava NCM de 7 dígitos (ex.: `8471301`) |
| `GW-004` | item sem NCM nem NBS | calculava mesmo com tpDoc 55 |
| `GW-005` / `GW-006` | número de item inválido / corpo acima de 5 MiB | — |
| `GW-007` | mais de 10.000 itens na operação | sem limite: 4,5 MB de itens vazios viravam 219 MB de resposta |
| `GW-008` | calculadora oficial não respondeu em 60 s | o pedido ficava pendurado |

Nos endpoints de observabilidade, só o item com problema vira `INCONSISTENCIA_ENTRADA`. Os outros itens
seguem para a API oficial, os ponteiros dos erros oficiais voltam para o índice original e os totais
continuam somando só os itens calculados. No endpoint clássico `POST /regime-geral`, a operação inteira
é recusada com 422. A descrição dos códigos `GW-*` sai pelo mesmo endpoint `.../erros?codigo=` das APIs.

## Testes

```powershell
cd C:\Projetos\calculadoraTeste
node tests/simulacoes.mjs
```

São 734 casos contra o back end rodando. Os valores esperados vêm de um oráculo próprio em decimal exato
(BigInt), que segue o ADR003 das calculadoras (HALF_EVEN, base com 2 casas, alíquota efetiva com 4 casas,
somas sobre valores publicados). O resultado tem que bater centavo a centavo. Os casos cobrem:
- 600 operações aleatórias;
- empates de arredondamento;
- limites (13 dígitos e alíquotas com 34 casas);
- cerca de 70 entradas inválidas ou maliciosas;
- regimes do Simples;
- clássico → XML → XSD;
- 60 requisições simultâneas, operações com até 8.000 itens, CORS e path traversal.

Variáveis de ambiente: `SEMENTE=7` muda a geração aleatória, `GRUPOS=rg,sn,gateway,infra` filtra os
grupos e `VERBOSO=1` lista todos os casos.

Para rodar as suítes oficiais da Receita (1.314 + 376 testes), veja o histórico do projeto: elas rodam
num container `maven:3.9-eclipse-temurin-25` com o banco gerado copiado para `calculadora/db`.

### Bateria da interface e de segurança

```powershell
cd C:\Projetos\calculadoraTeste\tests
npm install
cd ..
node tests/interface.mjs
```

São 263 casos que abrem a tela num navegador de verdade (Edge ou Chrome instalado; outro caminho:
`NAVEGADOR=...`):

| Grupo | O que confere |
|---|---|
| `unidades` | valores em formato brasileiro, leitura de XML (com e sem prefixo de namespace, bomba de entidades, XXE, lixo, limites), colagem de planilha, busca, tratamentos sugeridos, escape de HTML, versão no rodapé e coerência do `tools/versao.mjs` |
| `requisicoes` | o JSON que a tela manda: numeração, CST, alíquotas padrão e do item, serviço sem tipo de documento, Seletivo, 2026 sem alíquotas, Simples em texto, descrição nunca enviada |
| `respostas` | 32 cenários aleatórios: cada valor da tela (base, CBS, IBS, carga, totais) é igual ao devolvido pela calculadora, centavo a centavo; total parcial, recálculo e relatório |
| `ataques` | XSS em todos os campos, no XML e no nome do arquivo; localStorage corrompido ou adulterado (9 variações); valores e alíquotas inválidos; XML malicioso; colagem de 1.500 linhas; Ctrl+Enter repetido; calculadora fora do ar, 502 em HTML, 429 e lista de produtos fora do ar |
| `http` | cabeçalhos de segurança e de cache, rotas fechadas (Swagger, api-docs, actuator, traversal, arquivos ocultos, arquivos de build como `package.json`, `src/` e `node_modules/`), página de licenças aberta, métodos recusados, amplificação, corpo de 8 MB, JSON aninhado, rajada de 700 cálculos (429) |
| `layout` | desktop em 1280 e 1920 px: duas colunas sem rolagem lateral, painel fixo com Calcular e resultado, tabela cabendo no painel, aviso de resultado desatualizado (e o recado ao cliente sem disparar o aviso), aviso "use no computador" em 800 px, rodapé com o aviso de estimativa e a página de licenças (texto MIT da Receita e versões) |
| `comparativo` | contas do hoje × reforma (Presumido, Real, serviço com ISS, 2026 sem mudança, item fora da conta, impostos da nota, valores inválidos), painel, atualização sem novo cálculo, relatório sem orientações internas, planilha, XML preenchendo os impostos, estado antigo; Simples: DAS de hoje × com CBS/IBS, 2026, dados faltando, por fora, relatório |
| `projecao` | IBS de cada ano e a divisão entre estado e município, 2026 igual a hoje, ICMS/ISS caindo até sumir em 2033, item recusado num ano, referência inválida, os 7 pedidos à calculadora com o IBS de 2033, total de 2033, barras em SVG (CSP), referência alterada, relatório, novo cálculo |
| `compras` | créditos de hoje (Presumido, Real, indústria, valor informado), compras corrompidas, crédito de CBS/IBS só de fornecedor do regime regular, compra recusada, total a pagar, 2026; XML de compra regular e do Simples, pedido à calculadora, comparativo, Lucro Real, crédito informado, projeção, resultado desatualizado, Simples, exemplo |
| `foradas` | Simples dentro × fora do DAS: contas em centavos (DAS sem CBS/IBS, CBS/IBS cheias, créditos das compras, crédito para o comprador), CBS pendente do CRT 3, item recusado pelo Regime Regular, falha da calculadora, 2026; na tela: pedido ao Regime Regular (CST, alíquotas, cidade), CBS por fora igual à da calculadora, compras com crédito, situação "por fora", relatório, planilha, Regime Regular fora do ar, Simples só a partir de 2027 e cidade/alíquota por fora inválidas |
| `projecaosn` | projeção do Simples: DAS dentro constante com o ICMS/ISS virando IBS, por fora com CBS/IBS do ano e créditos, crédito ao comprador, item recusado, entrada da projeção; na tela: pede a partilha de ICMS/ISS, 7 pedidos ao Regime Regular com o IBS de referência em 2033, barras em SVG, relatório, planilha, referência alterada, sem o cálculo por fora |
| `salvas` | salvar (Ctrl+S) com o resumo do cálculo, status nova/salva/alterada, lista com busca por nome e CNPJ e nome com HTML escapado, começar do zero e reabrir sem a alteração não salva, planilha CSV (BOM, separadores, coluna do Seletivo, fórmula neutralizada), excluir, importar arquivo, arquivo inválido ou malicioso, lista corrompida no navegador, limite de 300 |

Variáveis: `GRUPOS=ataques,http`, `SEMENTE=7`, `VERBOSO=1`, `N_RG=50 N_SN=30` (quantidade de cenários aleatórios).
Rode as duas baterias depois de qualquer mudança no front, no gateway ou no nginx.

## Segurança

- **nginx**: CSP (só scripts do próprio site), `nosniff`, sem iframe, `no-referrer`, versão oculta; só GET,
  HEAD e POST; arquivos ocultos e arquivos de build (`src/`, `node_modules/`, `package*.json`, `tailwind.config.js`) bloqueados; limite de 60 cálculos/s por IP (rajada de 400) com resposta 429;
  até 100 conexões por IP; tempo-limite para cabeçalho e corpo; site publicado só em `127.0.0.1`.
- **Gateway**: só as rotas que a tela usa ficam abertas (o resto responde 404); limites de corpo (5 MiB) e de
  itens (10.000); tempo-limite de 60 s para a calculadora; não cai se a calculadora cair no meio de uma resposta;
  roda sem root, com sistema de arquivos só leitura, sem capacidades extras e com teto de 512 MB.
- **Calculadoras**: rodam sem root (usuário `calculadora`) e só são alcançáveis pela rede interna do Docker.
- **Tela**: todo texto vindo de fora (digitado, XML, nome de arquivo, localStorage, respostas) é escapado;
  o localStorage é validado campo a campo; XML com DOCTYPE/ENTITY é recusado antes de ser lido; limites de
  5 MB por arquivo, 100 arquivos e 1.000 itens por importação, e 1.000 linhas por colagem; um cálculo e uma
  importação por vez; 429/503 são repetidos com espera. Nenhum dado de cliente é guardado em servidor.

## Licenças e avisos

O simulador é um produto independente, **não oficial da Receita Federal**. As calculadoras da Receita são MIT
(© 2026 Receita Federal do Brasil), e essa licença pede que o aviso de copyright acompanhe as cópias: ele está em
[TERCEIROS.md](TERCEIROS.md), com os demais componentes, e na página `licencas.html`, ligada pelo rodapé da tela.
O rodapé da tela, o relatório do cliente e essa página avisam que o resultado é uma estimativa, não é apuração
nem guia de pagamento e não substitui a análise do contador.

## Observações de build

- Os repositórios da Receita não trazem o `.jar` do Maven Wrapper, então o build usa a imagem
  `maven:3.9-eclipse-temurin-25` e o comando `mvn` em vez do `./mvnw`.
- A API do Simples valida CORS mesmo em requisições da mesma origem. Por isso o nginx repassa
  `Host $http_host` e o compose define `APP_CORS_ALLOWED_ORIGINS=http://localhost:8000`. Se publicar
  em outro domínio, troque esse valor.

## Versionamento

A versão do simulador fica no arquivo `VERSION` e aparece no rodapé da tela e no relatório do cliente.
Assim dá para saber qual versão gerou cada PDF. O histórico fica em [`CHANGELOG.md`](CHANGELOG.md), e cada
versão lançada vira uma tag `vX.Y.Z` no GitHub.

**Fase atual: desenvolvimento (0.x).** Enquanto o produto não estiver pronto e entregue, a versão começa com 0
(0.1.0, 0.2.0, …), e mudanças que quebram o uso sobem só o **Y**. A **1.0.0** fica reservada para a
primeira versão pronta para o escritório usar no dia a dia. Ela é lançada com `node tools/versao.mjs major`.

**Qual número subir a partir da 1.0.0** (X.Y.Z):

| Sobe | Quando | Exemplos |
|---|---|---|
| **X** (major) | O escritório precisa fazer algo diferente para continuar usando, ou algo deixa de existir | dados salvos no navegador deixam de valer, a forma de instalar muda, uma função é retirada |
| **Y** (minor) | Algo novo, ou os valores calculados podem mudar | nova função na tela, nova versão das calculadoras da Receita |
| **Z** (patch) | Correção que não muda o jeito de usar | bug corrigido, texto, ajuste visual, índice de produtos atualizado |

**Como lançar uma versão:**

1. Durante o trabalho, cada mudança é anotada no `CHANGELOG.md`, em **Não lançado**, nas seções
   `Adicionado`, `Alterado`, `Corrigido`, `Removido` ou `Segurança`.
2. Com tudo pronto, rode `node tools/versao.mjs patch` (ou `minor`/`major`). O script sobe o
   `VERSION`, fecha o **Não lançado** com a data de hoje e regrava `web/assets/js/versao.js` e `web/package.json`.
   Ele recusa lançar com o **Não lançado** vazio.
3. Rode as duas baterias (`node tests/simulacoes.mjs` e `node tests/interface.mjs`). Elas precisam passar sem falhas.
4. Faça o commit `Versão X.Y.Z`, crie a tag `vX.Y.Z` e envie ao GitHub com `git push origin main vX.Y.Z`.

Rodar `node tools/versao.mjs` sem argumento só confere se tudo está coerente. A bateria da interface também faz essa conferência.

O nginx envia `Cache-Control: no-cache`. Assim, depois de atualizar, os navegadores do escritório
recebem os arquivos novos na próxima recarga, sem precisar limpar o cache.

## Atualizar as calculadoras

A Receita lança versão nova mais ou menos todo mês. O script `tools/verificar-atualizacoes.mjs` acompanha isso:

```powershell
node tools/verificar-atualizacoes.mjs
```

Sem argumento, ele só **verifica**:
- a última versão de cada calculadora no GitHub da Receita, com o link do que mudou;
- a versão e o banco de regras que estão rodando no Docker, avisando se o banco da Receita já é mais novo;
- e sempre mostra o lembrete das alíquotas.

Para rodar toda semana sem lembrar, crie uma tarefa no Agendador de Tarefas do Windows com esse comando.

Quando houver versão nova:

```powershell
node tools/verificar-atualizacoes.mjs --aplicar
```

O script recusa começar se houver mudanças não commitadas. Depois:

1. **Antes:** registra o contrato da API (as rotas e os campos) e os valores dos cenários de referência
   (`tools/cenarios-referencia.mjs`: queijo de coalho, cerveja com Seletivo, contabilidade, Simples…).
2. **Troca:** cria a branch `atualiza/rg-X.Y.Z` e troca a `REF`, a tag da imagem e o `JAVA` no compose. O Java
   vem do `pom.xml` da versão nova: a Receita trocou o Java 21 pelo 25 entre a 1.6.1 e a 1.7.2. Quando é o
   Regime Regular, troca também o `DB_REF` do Dockerfile (o banco das duas imagens vem dele). Por fim, sincroniza a versão.
3. **Rebuild:** reconstrói as calculadoras e regera o índice de produtos.
4. **Depois:** registra tudo de novo e compara com o "antes".
5. **Testes:** roda as duas baterias.
6. **Relatório:** escreve `atualizacoes/AAAA-MM-DD-rg-X.Y.Z.md` com as versões, o link do que mudou, a tabela de valores
   (⚠ nas linhas que mudaram), as diferenças de contrato, o resultado dos testes e o checklist. Também anota a troca
   em **Não lançado** no CHANGELOG.

Nada é commitado nem lançado sozinho. Revise o relatório, escreva no CHANGELOG o que muda para o contador e
**confira as alíquotas**. Depois lance uma versão **minor**, porque os valores podem mudar.

Outras opções:
- `--rg=1.6.1` / `--sn=1.0.2` força uma versão, para testar ou voltar atrás;
- `--sem-testes` serve só para ensaio.

Para desistir de uma atualização: `git switch -f main`, `git branch -D atualiza/...` e
`docker compose up -d --build api-rg api-sn`.

## Atenção às alíquotas

**Nenhum script detecta mudança de alíquota.** A calculadora da Receita aplica as alíquotas que recebe, e muitas
delas dependem de lei, de resolução do Senado ou de cada estado e município, não do código da Receita. Por isso,
a cada atualização (e sempre que sair notícia sobre o tema), confira:

| O quê | Onde fica no simulador | Por que muda |
|---|---|---|
| Alíquotas padrão da tela: CBS 8,8%, IBS estadual 0,05% e IBS municipal 0,05% | `ALIQ_PADRAO` em `web/assets/js/app.js` (e as mesmas em `tests/` e `tools/cenarios-referencia.mjs`) | A alíquota de referência da CBS é fixada pelo Senado. O IBS cresce na transição (2029 a 2032) e cada estado e município pode fixar a sua |
| Alíquotas por item | "Mais opções" de cada item na tela | Regimes específicos e reduções |
| Percentuais do Simples (pCBSSN/pIBSSN) e, no comparativo e na projeção, a alíquota efetiva do DAS de hoje e as partilhas de PIS + Cofins e de ICMS/ISS | Digitados pelo contador na tela | Dependem do anexo, da faixa e da partilha do Simples |
| Alíquotas do Simples "por fora do DAS" (padrão igual a `ALIQ_PADRAO`) | "Mais opções da operação" no Simples (`sn.cab` em `estadoInicial`, `web/assets/js/app.js`) | As mesmas do regime regular: referência da CBS e IBS do estado e do município |
| Alíquota de referência do IBS na projeção (padrão 17,7%, estimativa) e o ritmo da transição (IBS 10% a 40% de 2029 a 2032; ICMS/ISS 90% a 60%) | `IBS_REFERENCIA_PADRAO`, `PARTE_IBS` e `RESTA_ICMS_ISS` em `web/assets/js/projecao.js`; a referência também no painel | O Senado fixa a referência; a transição está na EC 132/2023 e na LC 214/2025 |
| PIS/Cofins de hoje do comparativo (Presumido 0,65% + 3%; Real 1,65% + 7,6%; crédito das compras no Real 9,25%) e ICMS/ISS digitados | `REGIMES_HOJE` em `web/assets/js/comparativo.js`; ICMS e ISS em "Impostos de hoje" | Mudança de lei antes de 2027, ou alíquota de ICMS/ISS do estado e do município |
| 2026 (fase de teste: CBS 0,9% e IBS 0,1%) | Definidos pela própria calculadora | Previstos na LC 214/2025 |

Se trocar o padrão da tela, anote em **Não lançado** e lance uma versão. O relatório do cliente mostra as
alíquotas usadas, então PDFs antigos continuam corretos para a data em que foram gerados.

## Editar o front

```powershell
cd web
npm install
npm run css:watch
```

- `web/assets/js/mapeamento.js`: monta os payloads, valida o formato e interpreta `estadoItem` e `erros`.
- `web/assets/js/app.js`: tela, eventos, dados abertos, recálculo e XML.

O nginx monta a pasta `web/` direto no container, então basta recarregar a página.
