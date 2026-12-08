# CLAUDE.md: regras fixas do projeto

Vale para qualquer janela ou sessão do Claude que abrir este projeto. Os detalhes técnicos ficam em
[docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md); aqui ficam só as regras que não mudam de uma tarefa para outra.

## Idioma

Responder **sempre em português do Brasil**, inclusive nos commits, no CHANGELOG e nos textos da tela.

## O que é o projeto

Simulador web da Reforma Tributária (CBS, IBS e Imposto Seletivo) sobre as calculadoras oficiais da Receita
Federal, rodando em Docker em http://localhost:8000. O produto vai ser vendido para escritórios de contabilidade,
começando pela Conser Contabilidade (Caicó/RN).

- **Uma edição só**, com a marca da Conser. Não criar modos, variações ou "versão simples/avançada".
- **Só desktop.** A tela pede pelo menos 1024 px; abaixo disso mostra o aviso "use no computador".
- **O front não calcula tributo.** Todo valor de CBS, IBS e Seletivo vem das calculadoras oficiais. A tela só soma,
  compara e estima os impostos de hoje.
- **Público-alvo da tela:** um estagiário de contabilidade tem de conseguir usar sozinho. Textos simples, sem
  jargão técnico.

## Antes de começar qualquer tarefa

1. Rode `git status`. Alterações que você não fez são de outra janela ou do usuário: **não as inclua no seu
   commit nem na sua versão sem perguntar**, e nunca as desfaça.
2. Confira se o Docker está ligado (`docker info`). O Docker Desktop costuma estar fechado entre uma sessão e
   outra. Ligue-o e rode `docker compose up -d` antes de testar.
3. Pedido ambíguo, com mais de um jeito razoável de fazer, que apaga algo ou que publica algo: pergunte antes.

## Versionamento (o Claude cuida, quando for necessário)

- Versões **0.x** até o usuário dizer que o produto está pronto; só aí vem a 1.0.0 (`versao.mjs major`).
- **MINOR** para função nova ou troca de versão de calculadora. **PATCH** para correção, texto, visual ou documentação.
- Toda mudança no produto ganha uma linha em **"Não lançado"** no CHANGELOG, escrita para o contador entender.
- Para lançar:
  1. As duas baterias passam sem falhas.
  2. `node tools/versao.mjs patch|minor`.
  3. Atualize **à mão** a linha "Versão atual" do README e, se as calculadoras mudaram, o bloco "Atualizado com"
     (versões, banco de regras e data da verificação). O script não faz isso.
  4. Commit `Versão X.Y.Z: resumo`, tag anotada `vX.Y.Z`, `git push origin main vX.Y.Z`.
  5. `gh release create vX.Y.Z --prerelease` com a seção da versão no CHANGELOG.

## Testes

Depois de qualquer mudança no front, no gateway ou no nginx, rode as duas baterias com o sistema no ar:

```powershell
node tests/simulacoes.mjs      # contas, centavo a centavo
node tests/interface.mjs       # tela e segurança num navegador de verdade (GRUPOS=... roda só alguns grupos)
```

Funcionalidade nova ganha casos novos na bateria da interface.

## Alíquotas: lembrar sempre

Nenhum script detecta mudança de alíquota. **Em toda atualização de calculadora e em todo lançamento, lembre o
usuário de revisar as alíquotas.** Elas são:

- os padrões `ALIQ_PADRAO`: CBS 8,8% e IBS 0,05% + 0,05%;
- a referência do IBS na projeção, 17,7%, que é estimada;
- os percentuais do Simples digitados pelo contador.

A tabela completa está em
[docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md#atenção-às-alíquotas).

## Calculadoras da Receita

- Verificar e aplicar versões novas com `node tools/verificar-atualizacoes.mjs` (e `--aplicar`). Ele trabalha
  numa branch própria e não faz commit.
- Atualize o Regime Regular e o Simples **juntos**: os dois usam o mesmo banco de regras.
- A calculadora do Simples só calcula **de 2027 em diante**.

## Armadilhas conhecidas

- A CSP do site bloqueia `style=""` inline: use classes do Tailwind ou atributos de SVG.
- Classe nova do Tailwind só aparece depois de recompilar o CSS:
  `cd web; npx tailwindcss -i src/tailwind.css -o assets/css/site.css --minify`.
- Ao inserir texto com `String.replace`, `$$` vira `$`: use `split/join` ou uma função de substituição.
- **Não use `puppeteer.launch` com o Edge desta máquina.** O `msedge.exe` reabre o navegador em outro processo e
  sai na hora; o launch acusa falha e deixa um Edge órfão a cada tentativa. Abra o navegador como faz
  `abrirNavegador()` em `tests/interface.mjs` (porta e perfil próprios, `puppeteer.connect`) e feche com `nav.close()`.
- **Link de demonstração** (`node tools/demo.mjs ligar`): o endereço muda a cada vez que liga. A senha fica em
  `docker/acesso/`, fora do git: nunca a mostre no chat nem a commite. Regra nova de segurança do nginx vai em
  `docker/site.conf`, que vale para a porta local e para a porta com senha.
- Nada de dado real de cliente no repositório: as notas em `exemplos/` são fictícias.
- Não commitar segredos nem `.env`.
