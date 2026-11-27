# Componentes de terceiros

O Simulador da Reforma Tributária é um produto independente. **Não é um produto oficial da
Receita Federal**, nem é endossado por ela. Os valores de CBS, IBS e Imposto Seletivo vêm das
calculadoras oficiais publicadas pela Receita, que rodam sem alteração dentro dos contêineres
`api-rg` e `api-sn`, montados a partir do código-fonte das versões fixadas em `docker-compose.yml`.

| Componente | Onde é usado | Licença |
|---|---|---|
| [calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular) | contêiner `api-rg` e banco de regras | MIT, © 2026 Receita Federal do Brasil |
| [calculadora-rtc-simples-nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional) | contêiner `api-sn` | MIT, © 2026 Receita Federal do Brasil |
| [Tailwind CSS](https://tailwindcss.com) 3.4.16 | CSS gerado em `web/assets/css/site.css` | MIT, © Tailwind Labs, Inc. |
| [Archivo](https://fonts.google.com/specimen/Archivo) | fonte da tela, servida pelo Google Fonts | SIL Open Font License 1.1 |
| [nginx](https://nginx.org), [Node.js](https://nodejs.org), [Eclipse Temurin](https://adoptium.net) | imagens Docker oficiais, sem alteração | as licenças de cada projeto |
| [puppeteer-core](https://pptr.dev) | só na bateria de testes, não vai para o site | Apache 2.0 |

A tela mostra os mesmos créditos em `web/licencas.html`, com link no rodapé.

## Licença das calculadoras da Receita Federal

As duas calculadoras usam o mesmo texto:

```
MIT License

Copyright (c) 2026 Receita Federal do Brasil

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
