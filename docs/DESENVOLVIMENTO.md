# Guia de desenvolvimento

Para quem vai mexer no código, rodar os testes, lançar versões ou atualizar as calculadoras da Receita.
Para instalar e usar, veja o [README](../README.md) e o [Manual de uso](MANUAL.md).

## Estrutura

```
docker-compose.yml     as quatro peças: api-rg, api-sn, gateway e web
docker/                Dockerfile das calculadoras oficiais e nginx.conf
gateway/server.mjs     gateway de validação (Node puro, sem dependências)
web/                   a tela (HTML + Tailwind + JavaScript puro, sem framework)
tests/                 bateria das contas (simulacoes.mjs) e da interface (interface.mjs)
tools/                 versão, índice de produtos e atualização das calculadoras
exemplos/              notas fictícias e PDFs gerados a partir delas
atualizacoes/          relatórios de cada troca de versão das calculadoras
```

Código do front, em `web/assets/js/`:

| Arquivo | O que faz |
|---|---|
| `app.js` | tela, eventos, dados abertos, recálculo e XML |
| `mapeamento.js` | monta os pedidos às duas calculadoras, valida o formato e interpreta `estadoItem` e `erros` (também usado pelos testes) |
| `busca.js` | busca de produtos e serviços pelo nome e sugestão do tratamento |
| `importar.js` | leitura de XML de NF-e/NFC-e e de linhas coladas de planilha |
| `comparativo.js` | impostos de hoje × com a reforma |
| `compras.js` | créditos das compras do período |
| `projecao.js` | projeção ano a ano de 2026 a 2033 |
| `relatorio.js` | prévia e PDF do relatório do cliente |
| `simulacoes.js` | simulações salvas no navegador e planilha do resultado |
| `formato.js` | leitura e formatação de valores no formato brasileiro |
| `licencas.js` | página de licenças e avisos |
| `versao.js` | gerado por `tools/versao.mjs`; não edite à mão |

Nenhum desses arquivos calcula tributo: os valores vêm sempre das calculadoras oficiais. As únicas contas locais
são somas e comparações de valores já devolvidos, em centavos inteiros.

## Editar o front

```powershell
cd web
npm install
npm run css:watch
```

O nginx monta a pasta `web/` direto no container, então basta recarregar a página.

## Índice de busca de produtos

`web/assets/data/produtos.json` (cerca de 10,5 mil NCMs e 920 NBS) é gerado dos dados abertos da própria
calculadora. Rode de novo ao trocar a versão das calculadoras:

```powershell
node tools/gerar-indice-produtos.mjs
```

Os atalhos de produtos e serviços comuns (com palavras do dia a dia) ficam em `web/assets/js/busca.js`.

## Gateway de validação (`gateway/server.mjs`)

Fica entre o nginx e as APIs (`navegador → nginx → gateway → api-rg / api-sn`). Pelo nginx, a calculadora do
Regime Regular responde em `http://localhost:8000/rg/` e a do Simples em `http://localhost:8000/sn/`. Não tem dependências
(Node puro) e não calcula tributo nenhum. Ele barra entradas que as APIs oficiais aceitam, mas que gerariam
documento fiscal rejeitado na autorização, e impõe limites que as APIs não têm:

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

As duas baterias rodam contra o sistema no ar (`docker compose up -d`) e são executadas a partir da raiz do
repositório. Rode as duas depois de qualquer mudança no front, no gateway ou no nginx.

### Bateria das contas

```powershell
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

As suítes oficiais da Receita (1.314 + 376 testes) também passam nas versões usadas aqui. Elas rodam num
container `maven:3.9-eclipse-temurin-25`, com o banco gerado copiado para `calculadora/db`.

### Bateria da interface e de segurança

```powershell
npm install --prefix tests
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
| `acesso` | porta com senha (`127.0.0.1:8001`, a do link de demonstração): sem senha, senha ou usuário errados → 401 em tudo (tela, cálculo, dados abertos, índice); porta 8000 continua sem senha; senha fora do site e do git. Com `docker/acesso/senha.txt`: senha certa abre, mesmos cabeçalhos de segurança, rotas fechadas continuam fechadas, DELETE recusado e, no navegador, o exemplo pronto calcula. `BASE_SENHA=https://….trycloudflare.com` roda o grupo pelo link público |
| `layout` | desktop em 1280 e 1920 px: duas colunas sem rolagem lateral, painel fixo com Calcular e resultado, tabela cabendo no painel, aviso de resultado desatualizado (e o recado ao cliente sem disparar o aviso), aviso "use no computador" em 800 px, rodapé com o aviso de estimativa e a página de licenças (texto MIT da Receita e versões) |
| `comparativo` | contas do hoje × reforma (Presumido, Real, serviço com ISS, 2026 sem mudança, item fora da conta, impostos da nota, valores inválidos), painel, atualização sem novo cálculo, relatório sem orientações internas, planilha, XML preenchendo os impostos, estado antigo; Simples: DAS de hoje × com CBS/IBS, 2026, dados faltando, por fora, relatório |
| `projecao` | IBS de cada ano e a divisão entre estado e município, 2026 igual a hoje, ICMS/ISS caindo até sumir em 2033, item recusado num ano, referência inválida, os 7 pedidos à calculadora com o IBS de 2033, total de 2033, barras em SVG (CSP), referência alterada, relatório, novo cálculo |
| `compras` | créditos de hoje (Presumido, Real, indústria, valor informado), compras corrompidas, crédito de CBS/IBS só de fornecedor do regime regular, compra recusada, total a pagar, 2026; XML de compra regular e do Simples, pedido à calculadora, comparativo, Lucro Real, crédito informado, projeção, resultado desatualizado, Simples, exemplo |
| `foradas` | Simples dentro × fora do DAS: contas em centavos (DAS sem CBS/IBS, CBS/IBS cheias, créditos das compras, crédito para o comprador), CBS pendente do CRT 3, item recusado pelo Regime Regular, falha da calculadora, 2026; na tela: pedido ao Regime Regular (CST, alíquotas, cidade), CBS por fora igual à da calculadora, compras com crédito, situação "por fora", relatório, planilha, Regime Regular fora do ar, Simples só a partir de 2027 e cidade/alíquota por fora inválidas |
| `usabilidade` | quem está começando: passo a passo na tela vazia e exemplo pronto, todo campo com rótulo (regular e Simples), botões "?" dos termos (abrem, fecham, não roubam o cursor), ICMS esquecido avisado no topo do resultado com "Preencher agora", DAS do mês virando percentuais e CBS do DAS automática (e respeitada quando digitada), IBS do DAS em branco = 0, mensagem de calculadora fora do ar sem jargão |
| `projecaosn` | projeção do Simples: DAS dentro constante com o ICMS/ISS virando IBS, por fora com CBS/IBS do ano e créditos, crédito ao comprador, item recusado, entrada da projeção; na tela: pede a partilha de ICMS/ISS, 7 pedidos ao Regime Regular com o IBS de referência em 2033, barras em SVG, relatório, planilha, referência alterada, sem o cálculo por fora |
| `salvas` | salvar (Ctrl+S) com o resumo do cálculo, status nova/salva/alterada, lista com busca por nome e CNPJ e nome com HTML escapado, começar do zero e reabrir sem a alteração não salva, planilha CSV (BOM, separadores, coluna do Seletivo, fórmula neutralizada), excluir, importar arquivo, arquivo inválido ou malicioso, lista corrompida no navegador, limite de 300 |

Variáveis: `GRUPOS=ataques,http`, `SEMENTE=7`, `VERBOSO=1`, `N_RG=50 N_SN=30` (quantidade de cenários aleatórios).

## Segurança

- **nginx**: CSP (só scripts do próprio site), `nosniff`, sem iframe, `no-referrer`, versão oculta; só GET,
  HEAD e POST; arquivos ocultos e arquivos de build (`src/`, `node_modules/`, `package*.json`, `tailwind.config.js`) bloqueados; limite de 60 cálculos/s por IP (rajada de 400) com resposta 429;
  até 100 conexões por IP; tempo-limite para cabeçalho e corpo; site publicado só em `127.0.0.1`. As regras
  ficam em `docker/site.conf`, que vale para as duas portas: a local (80, sem senha) e a da demonstração (8080,
  com usuário e senha).
- **Gateway**: só as rotas que a tela usa ficam abertas (o resto responde 404); limites de corpo (5 MiB) e de
  itens (10.000); tempo-limite de 60 s para a calculadora; não cai se a calculadora cair no meio de uma resposta;
  roda sem root, com sistema de arquivos só leitura, sem capacidades extras e com teto de 512 MB.
- **Calculadoras**: rodam sem root (usuário `calculadora`) e só são alcançáveis pela rede interna do Docker.
- **Tela**: todo texto vindo de fora (digitado, XML, nome de arquivo, localStorage, respostas) é escapado;
  o localStorage é validado campo a campo; XML com DOCTYPE/ENTITY é recusado antes de ser lido; limites de
  5 MB por arquivo, 100 arquivos e 1.000 itens por importação, e 1.000 linhas por colagem; um cálculo e uma
  importação por vez; 429/503 são repetidos com espera. Nenhum dado de cliente é guardado em servidor.

## Demonstração pela internet

Para alguém usar o simulador **do computador dele** enquanto o sistema roda nesta máquina:

```powershell
node tools/demo.mjs ligar      # sobe o sistema e o link, confere que o link pede senha e que a senha abre
node tools/demo.mjs desligar   # derruba só o link; http://localhost:8000 continua no ar
node tools/demo.mjs senha      # senha nova (a antiga deixa de valer na hora)
```

- O link é provisório, da Cloudflare (`https://….trycloudflare.com`), sem conta e sem custo. Ele **muda toda vez
  que você liga**. Mande o link novo sempre que religar.
- Ao ligar, o script grava em `docker/acesso/mensagem.txt` a mensagem pronta para enviar, com link, usuário
  (`conser`) e senha. A senha fica em `docker/acesso/senha.txt`. A pasta `docker/acesso/` fica fora do git e
  o script nunca mostra a senha na tela.
- Como funciona:
  - o serviço `tunel` do compose (imagem `cloudflare/cloudflared`, perfil `demo`) leva o link até a porta 8080
    do nginx;
  - essa porta é o mesmo site com `auth_basic`;
  - sem o perfil `demo`, o `docker compose up -d` não sobe o túnel.
- Enquanto o link estiver em uso, este computador tem de ficar **ligado, na tomada e sem suspender**, com o
  Docker Desktop aberto.
- O tráfego passa pela Cloudflare, com HTTPS. Serve para **demonstração**, não para o uso do dia a dia. O uso
  real pede servidor próprio, domínio e login por pessoa.
- Os cálculos de quem entra pelo link contam no mesmo limite de pedidos do nginx, porque todos chegam pelo
  túnel. Para uma ou duas pessoas, sobra folga.

## Observações de build

- Os repositórios da Receita não trazem o `.jar` do Maven Wrapper, então o build usa a imagem
  `maven:3.9-eclipse-temurin-25` e o comando `mvn` em vez do `./mvnw`.
- A API do Simples valida CORS mesmo em requisições da mesma origem. Por isso o nginx repassa
  `Host $http_host` e o compose define `APP_CORS_ALLOWED_ORIGINS=http://localhost:8000`. Se publicar
  em outro domínio, troque esse valor.

## Versionamento

A versão do simulador fica no arquivo `VERSION` e aparece no rodapé da tela e no relatório do cliente.
Assim dá para saber qual versão gerou cada PDF. O histórico fica em [`CHANGELOG.md`](../CHANGELOG.md), e cada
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
4. No README, atualize à mão a linha **Versão atual** e, se as calculadoras mudaram, o bloco **Atualizado com**
   (versões, banco de regras e a data da verificação, que `node tools/verificar-atualizacoes.mjs` mostra).
   O script de versão não mexe no README.
5. Faça o commit `Versão X.Y.Z`, crie a tag `vX.Y.Z` e envie ao GitHub com `git push origin main vX.Y.Z`.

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
