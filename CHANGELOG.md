# Histórico de versões

Todas as mudanças do Simulador da Reforma Tributária (edição Conser) ficam registradas aqui.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e os números seguem o
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As regras de quando subir cada número
estão no README, na seção "Versionamento".

Enquanto uma mudança não vira versão, ela fica em **Não lançado**. O comando
`node tools/versao.mjs patch|minor|major` move essa seção para a nova versão.

## [Não lançado]

### Adicionado
- Layout para computador: dados à esquerda e, à direita, um painel fixo com o botão Calcular e o resultado,
  sempre à vista enquanto os itens são editados.
- Aviso no painel quando os dados mudam depois do cálculo ("o resultado abaixo ainda é o anterior").
- Em telas com menos de 1024 px aparece só o aviso "Use no computador".
- Bateria da interface com o grupo `layout` (12 casos; 143 no total).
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
