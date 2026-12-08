<p align="center">
  <img src="web/assets/img/logo-conser.jpg" alt="Conser Contabilidade" width="96">
</p>

<h1 align="center">Simulador da Reforma Tributária</h1>

<p align="center">
  CBS, IBS e Imposto Seletivo de uma venda em minutos, calculados pelas calculadoras oficiais da Receita Federal.<br>
  <a href="docs/MANUAL.md"><strong>Manual de uso</strong></a>
  ·
  <a href="exemplos/">Exemplos em PDF</a>
  ·
  <a href="CHANGELOG.md">Versões</a>
  ·
  <a href="docs/DESENVOLVIMENTO.md">Guia de desenvolvimento</a>
</p>

> [!IMPORTANT]
> Projeto independente, **não oficial da Receita Federal**. O resultado é uma estimativa: não é apuração, não é
> guia de pagamento e não substitui a análise do contador.

**Versão atual:** 0.12.0 (em desenvolvimento) · Histórico em [CHANGELOG.md](CHANGELOG.md)

**Atualizado com** (verificado em 02/12/2026):

- calculadora do **Regime Regular 1.7.3** e do **Simples Nacional 1.0.2**, as últimas publicadas pela Receita;
- banco de regras da Receita **V0074**, de 26/11/2026;
- Reforma Tributária do Consumo: EC 132/2023 e LC 214/2025.

<p align="center">
  <img src="docs/img/tela.png" alt="Tela do simulador com a venda de um mercadinho calculada: itens à esquerda e resultado à direita" width="900">
</p>

## Para quem é

- **Escritórios de contabilidade** que querem mostrar ao cliente, numa conversa, quanto a reforma muda os tributos
  sobre as vendas dele, com um relatório em PDF para entregar.
- **Quem está começando no escritório:** passo a passo na tela, "?" ao lado de cada termo técnico e avisos do que
  falta preencher. A tela foi feita para que um estagiário consiga usar sozinho, com
  importação da nota, busca do produto pelo nome e tratamento tributário sugerido.

**Não é** emissor de nota fiscal, sistema de apuração ou de escrituração, e não substitui o PGDAS-D nem o SPED.

## O que ele faz

O contador informa o que foi vendido, de três jeitos:
- importa o XML da NF-e/NFC-e;
- cola linhas de uma planilha;
- busca o produto pelo nome ("queijo") ou pelo código.

O simulador devolve o tributo de cada item, compara com os impostos de hoje, projeta a transição até 2033 e
monta o relatório do cliente.

| Recurso | Lucro Presumido e Lucro Real | Simples Nacional |
|---|---|---|
| Anos simulados | 2026 a 2028 | 2027 e 2028 |
| Produtos (NCM) | sim | sim |
| Serviços (NBS) | sim, pela busca ou pela planilha | não: a calculadora do Simples só calcula mercadorias |
| Importar XML da NF-e/NFC-e | sim, com a base calculada pela Receita | sim |
| Tratamento sugerido por item (cesta básica, saúde…) | sim | sim |
| Imposto Seletivo | sim, pela alíquota | sim, pelo valor já calculado |
| Hoje × com a reforma | PIS, Cofins, IPI, ICMS e ISS | o DAS |
| Créditos das compras | sim, hoje e com a reforma | só no caminho "por fora do DAS" |
| Dentro × fora do DAS | não se aplica | sim, com o crédito que o comprador aproveita |
| Projeção ano a ano até 2033 | sim | sim, dentro e fora do DAS |
| Relatório em PDF, planilha do Excel e simulações salvas | sim | sim |
| XML do grupo IBS/CBS da NF-e | sim, com todos os itens válidos | não |

Nenhum dado de cliente vai para servidor: as simulações e as notas importadas ficam no próprio navegador. O passo a
passo de cada tela está no [Manual de uso](docs/MANUAL.md).

### O relatório do cliente

<p align="center">
  <img src="docs/img/relatorio.png" alt="Primeira página do relatório do cliente: uma empresa do Simples, com o DAS de hoje e com a reforma e a comparação dentro × fora do DAS" width="520">
</p>

Os PDFs completos de um mercadinho no Lucro Presumido e de uma confecção no Simples estão em [`exemplos/`](exemplos).

## De onde vem cada número

| Número | Origem | Tipo |
|---|---|---|
| CBS, IBS, Imposto Seletivo, reduções e base de cálculo | Calculadoras oficiais da Receita | **Oficial** |
| Base de cálculo de um item importado da nota | Rota oficial da Receita para a base da NF-e | **Oficial** |
| Base de cálculo de um item digitado (valor da venda sem o ICMS/ISS de hoje) | Rota oficial da Receita para a base unificada | **Oficial** |
| Base de cada ano na projeção (o ICMS/ISS que volta à base) | Soma sobre a base oficial, no ritmo da transição | **Calculado** |
| Tratamento sugerido (cClassTrib) | Lista oficial da Receita; o contador confirma | **Oficial** |
| Créditos de CBS e IBS das compras | Calculadora oficial, como se fosse a venda do fornecedor | **Oficial** |
| Impostos de hoje com nota (PIS, Cofins, ICMS, ISS, IPI) | O XML da nota | **Da nota** |
| Impostos de hoje sem nota | Regime de PIS/Cofins e ICMS/ISS % informados na tela | **Estimado** |
| DAS de hoje e a CBS/IBS dentro do DAS | Alíquota efetiva e partilhas do extrato do PGDAS-D, digitadas pelo contador | **Informado** |
| Crédito de PIS/Cofins das compras no Lucro Real | 9,25% sobre a compra sem o ICMS, ou o valor informado | **Estimado** |
| Alíquotas de 2027 em diante | Padrão da tela: CBS 8,8% e IBS 0,05% + 0,05%, ainda não oficiais | **Informado** |
| IBS de 2029 a 2033 na projeção | Referência de 17,7%, uma estimativa; a oficial ainda será fixada | **Estimado** |

A tela nunca calcula tributo por conta própria: ela só soma e compara valores que as calculadoras devolveram.

## Limitações conhecidas

- **Impostos de hoje estimados** não tratam substituição tributária, DIFAL, produtos monofásicos, ISS fixo nem
  benefícios fiscais. Esses itens só ficam exatos com a nota importada ou com os valores digitados no item.
- **Nota de serviço (NFS-e) não é importada:** os serviços entram pela busca ou pela planilha.
- **Simples Nacional:** só mercadorias, só 2027 e 2028. A projeção mantém a faixa e a partilha do DAS de hoje
  em todos os anos.
- **Compra de fornecedor do Simples** não gera crédito de CBS/IBS na conta, porque a nota não informa o valor
  pago no DAS dele. A tela avisa.
- **Item recusado pela calculadora** fica fora do total, que passa a ser parcial. A tela marca o item e explica o
  motivo.
- **Simulações ficam só neste navegador.** Limpar os dados do navegador apaga as simulações; faça a cópia de
  segurança em "Simulações salvas".
- **Só computador:** a tela pede pelo menos 1024 px de largura.

## Como funciona

```
navegador ──► nginx (web/) ──► gateway de validação ──► api-rg  (calculadora oficial do Regime Regular)
                                                    └──► api-sn  (calculadora oficial do Simples Nacional)
```

| Peça | O que é |
|---|---|
| `api-rg` | [calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular), compilada da fonte oficial |
| `api-sn` | [calculadora-rtc-simples-nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional), compilada da fonte oficial |
| `gateway` | Node puro, sem dependências. Barra entradas que gerariam documento fiscal rejeitado e impõe limites |
| `web` | nginx servindo a tela (HTML, Tailwind e JavaScript puro, sem framework) |

Os endpoints de observabilidade das calculadoras permitem que um item com erro não derrube a operação inteira: ele
aparece marcado, e o total vira parcial.

## Começando

### Requisitos

- [Docker](https://docs.docker.com/get-docker/) com Docker Compose (no Windows, o Docker Desktop com WSL2);
- cerca de 3 GB de memória livre para as duas calculadoras;
- um navegador de computador. A tela pede pelo menos 1024 px de largura; o ideal é 1280 px ou mais.

No Windows, se o WSL2 ainda não estiver instalado, rode num PowerShell **como administrador**
`wsl --install --no-distribution`, reinicie o computador e abra o Docker Desktop uma vez para aceitar os termos.

### Subir

```powershell
git clone https://github.com/Fergod600/calculadoraTeste.git
cd calculadoraTeste
docker compose up -d --build
```

O primeiro build demora alguns minutos: ele baixa o Maven, gera o banco de regras da Receita (SQLite, com cerca
de 75 migrações) e compila as duas calculadoras. Depois, abra **http://localhost:8000**.

| Para | Comando |
|---|---|
| Ver os logs | `docker compose logs -f api-rg api-sn` |
| Parar | `docker compose down` |
| Atualizar depois de um `git pull` | `docker compose up -d --build` |

- Por segurança, o site só abre no próprio computador (`127.0.0.1:8000`). Para abrir na rede local, troque a
  porta do serviço `web` no `docker-compose.yml` por `"8000:80"`.
- Para publicar em outro endereço, troque também `APP_CORS_ALLOWED_ORIGINS` no `docker-compose.yml`.
- Para alguém usar **do computador dele**, com senha, por um link provisório: `node tools/demo.mjs ligar`.
  Veja [Demonstração pela internet](docs/DESENVOLVIMENTO.md#demonstração-pela-internet).
- O Swagger das calculadoras fica fechado. Para usá-lo em desenvolvimento, ponha `GW_DOCUMENTACAO: "1"` no
  `environment` do `gateway` e acesse `http://localhost:8000/rg/swagger-ui.html`.

### Experimentar sem dados reais

Na tela, o botão **Ver um exemplo pronto** carrega uma simulação completa. A pasta [`exemplos/`](exemplos) traz
notas fiscais **fictícias** para testar a importação, inclusive notas de compra, e os dois relatórios em PDF.

## Segurança

- O site é publicado só em `127.0.0.1`, com CSP, cabeçalhos de segurança e limite de requisições no nginx.
- O gateway só deixa passar as rotas que a tela usa, com limites de tamanho, de itens e de tempo.
- As calculadoras e o gateway rodam sem root, e as calculadoras só são alcançáveis pela rede interna do Docker.
- Na tela, todo texto vindo de fora (digitado, XML, arquivo, navegador) é escapado, e XML com DOCTYPE/ENTITY é
  recusado antes de ser lido.

Os detalhes e a bateria de testes de ataque estão no [Guia de desenvolvimento](docs/DESENVOLVIMENTO.md#segurança).

## Testes

Duas baterias rodam contra o sistema no ar:

```powershell
node tests/simulacoes.mjs                              # contas: 734 casos, centavo a centavo
npm install --prefix tests; node tests/interface.mjs   # tela e segurança, num navegador de verdade
```

A primeira compara cada valor com um oráculo próprio em decimal exato. A segunda abre a tela no Edge ou no Chrome
e confere layout, contas exibidas, importação, relatório e ataques (XSS, XML malicioso, rajadas). Mais detalhes no
[Guia de desenvolvimento](docs/DESENVOLVIMENTO.md#testes).

## Documentação

| Documento | Para quem |
|---|---|
| [Manual de uso](docs/MANUAL.md) | quem usa a tela: cada seção, comparativo, compras, projeção, simulações salvas, erros |
| [Guia de desenvolvimento](docs/DESENVOLVIMENTO.md) | quem mexe no código: estrutura, gateway, testes, versionamento, atualização das calculadoras e alíquotas |
| [CHANGELOG.md](CHANGELOG.md) | o que mudou em cada versão |
| [TERCEIROS.md](TERCEIROS.md) | licenças dos componentes de terceiros |
| [CLAUDE.md](CLAUDE.md) | regras fixas para quem trabalha no projeto com o Claude (idioma, versionamento, testes, alíquotas) |

## Estado do projeto

Em desenvolvimento (versões 0.x). A interface atual é a **edição Conser Contabilidade**, com a marca do escritório:
logo, cores azul-marinho e cobre, fonte Archivo e endereço no rodapé. A versão 1.0.0 fica reservada para quando o
produto estiver pronto para o uso diário.

As calculadoras da Receita ganham versão nova com frequência. O script `tools/verificar-atualizacoes.mjs` acompanha
essas versões e prepara a troca, mas **nenhum script detecta mudança de alíquota**: veja
[Atenção às alíquotas](docs/DESENVOLVIMENTO.md#atenção-às-alíquotas).

## Licenças e avisos

- As calculadoras da Receita Federal são licenciadas sob MIT (© 2026 Receita Federal do Brasil), e essa licença
  pede que o aviso de copyright acompanhe as cópias. Ele está em [TERCEIROS.md](TERCEIROS.md), com os demais
  componentes, e na página de licenças (`licencas.html`), ligada pelo rodapé da tela.
- O rodapé da tela, o relatório do cliente e a página de licenças avisam que o resultado é uma estimativa.
- Este repositório ainda não tem licença própria definida para o seu código.
- As notas fiscais em `exemplos/` são fictícias e não têm validade fiscal.
