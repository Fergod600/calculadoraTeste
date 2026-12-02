# Simulador da Reforma Tributária (CBS/IBS)

Uma tela web para contadores simularem a **CBS, o IBS e o Imposto Seletivo** de uma venda, usando as
**calculadoras oficiais da Receita Federal** por trás. O contador informa (ou importa da nota) o que foi
vendido, e o simulador devolve o imposto item a item, compara com os impostos de hoje, projeta a transição até
2033 e gera um relatório em PDF para apresentar ao cliente.

> [!IMPORTANT]
> Projeto independente, **não oficial da Receita Federal**. O resultado é uma estimativa: não é apuração, não é
> guia de pagamento e não substitui a análise do contador.

**Versão atual:** 0.9.2 (em desenvolvimento) · **Calculadoras oficiais:** Regime Regular 1.7.3 e Simples
Nacional 1.0.2 · Histórico em [CHANGELOG.md](CHANGELOG.md)

## O que ele faz

- **Lucro Presumido e Lucro Real** (2026 a 2028) e **Simples Nacional** (2027 e 2028), com os valores calculados
  pelas calculadoras oficiais, centavo a centavo.
- **Três jeitos de informar a venda:** importar o XML da NF-e/NFC-e, colar linhas de uma planilha ou buscar o
  produto pelo nome ("queijo", "corte de cabelo") ou pelo código NCM/NBS.
- **Tratamento sugerido por item** (cesta básica, saúde, educação…), conferido na lista oficial da Receita.
- **Hoje × com a reforma:** quanto a venda paga hoje (PIS, Cofins, IPI, ICMS, ISS) e quanto pagaria com CBS e IBS,
  com o **crédito das compras** do período.
- **Projeção de 2026 a 2033**, ano a ano, acompanhando a transição.
- **Simples Nacional: dentro × fora do DAS**, com o crédito que o comprador aproveita em cada caminho.
- **Relatório do cliente em PDF (A4)**, planilha para o Excel e XML do grupo IBS/CBS da NF-e.
- **Simulações salvas no próprio navegador.** Nenhum dado de cliente vai para servidor: as notas importadas
  também não saem do navegador.

O passo a passo de cada tela está no [Manual de uso](docs/MANUAL.md).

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

O simulador **não calcula tributo por conta própria**. Todo valor de CBS, IBS e Seletivo vem das calculadoras da
Receita, e a tela só soma e compara valores já devolvidos por elas. Os endpoints de observabilidade permitem que um
item com erro não derrube a operação inteira: ele aparece marcado, e o total vira parcial.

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
- O Swagger das calculadoras fica fechado. Para usá-lo em desenvolvimento, ponha `GW_DOCUMENTACAO: "1"` no
  `environment` do `gateway` e acesse `http://localhost:8000/rg/swagger-ui.html`.

### Experimentar sem dados reais

Na tela, o botão **Ver um exemplo pronto** carrega uma simulação completa. A pasta [`exemplos/`](exemplos) traz
notas fiscais **fictícias** para testar a importação e dois relatórios em PDF gerados com os exemplos prontos.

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
logo, cores azul-marinho e cobre, fonte Archivo e endereço no rodapé. A versão 1.0.0 fica reservada para quando o produto estiver pronto para o uso diário.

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
