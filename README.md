# WMS Expedição

Separação, conferência e embarque de pedidos com leitor de código de barras, do pedido recebido ao romaneio fechado.

![Quadro da expedição](docs/inicio.png)

A loja, as pessoas, as transportadoras e os canais de venda são fictícios. Nenhuma integração é real: o “canal” que entrega pedidos é um simulador local.

## O que faz

- **Quadro** com as seis etapas do pedido e, no topo, as docas com o tempo até o corte de cada transportadora.
- **Onda de coleta** com até 6 pedidos, sugerida pelo corte e pelas ruas em comum, com rota em serpentina desenhada na planta.
- **Conferência por bipe**: valida EAN-13, aceita multiplicador (`12*789...`), separa item errado de item a mais e divide o pedido em volumes.
- **Faltas** decididas pelo supervisor: enviar parcial ou repor a prateleira e devolver à fila.
- **Etiqueta** por volume com Code 128, pronta para imprimir.
- **Romaneio** por transportadora, carregado volume a volume. Não fecha com pedido pela metade no caminhão.
- **Galpão** por rua, módulo e nível, com contagem e troca de endereço.
- **Painel de TV** com cortes, etapas e quem está em cada frente.

| Coleta | Conferência |
| --- | --- |
| ![Coleta com rota](docs/coleta.png) | ![Conferência por bipe](docs/conferencia.png) |
| **Romaneio** | **TV do galpão** |
| ![Romaneio com volumes](docs/romaneio.png) | ![Painel de TV](docs/tv.png) |

## Como rodar

Precisa de Node 22.18 ou mais novo e pnpm.

```bash
pnpm install
pnpm build
pnpm start   # http://localhost:3000
```

Para desenvolver, `pnpm dev` sobe a API na 3000 e a interface na 5173. O banco é o arquivo `app.db` (ou o caminho em `DB_PATH`) e nasce com dados de exemplo relativos à hora em que foi criado.

O leitor é um teclado que termina em Enter, então serve um leitor USB em modo teclado. Sem um à mão, o botão **Simular** envia o próximo código esperado. A pessoa em serviço se troca no canto da tela; Gilda Moura é a supervisora.

## Demo no navegador

```bash
pnpm build:demo
```

Gera `dist-demo/`, uma página estática em que a mesma API roda dentro do navegador, sobre SQLite em WebAssembly. Recarregar volta aos dados de exemplo.

## Decisões técnicas

**Uma porta só para mudar de status.** `src/core/fluxo.ts` tem a tabela de transições e a função `avaliar`, pura, que recebe a situação do pedido, a ação e a pessoa. “Quem separou não confere” vale para todos que puseram item na caixa, inclusive em onda anterior devolvida pela metade, e o supervisor não é exceção.

**Duas pessoas no mesmo pedido.** Cada pedido tem uma `versao`, e a mudança de status só grava se ela ainda for a que a pessoa viu na tela. A segunda recebe 409 com o nome de quem chegou antes. A onda é tudo ou nada: se um dos pedidos já foi pego, nenhum entra. Na coleta, a tela manda também o pendente que mostrava, e o toque duplo não baixa a parada duas vezes.

**Bipe com chave.** Cada leitura leva um identificador criado no aparelho. Se a rede cai depois de o servidor gravar, o reenvio devolve o resultado guardado sem contar de novo. Os bipes são processados em fila no aparelho, porque o leitor é mais rápido que a resposta. A fila fica na memória: fechar a página com bipes por enviar os perde.

**Serpentina, não rota ótima.** A ordem sobe uma rua e desce a seguinte, contando só as ruas com parada. É previsível para quem empurra o carrinho, mas com poucas paradas espalhadas pode andar mais que a melhor rota. Os metros na tela são estimados com medidas fixas de rua e módulo.

**Code 128 à mão.** `src/core/code128.ts` alterna entre os conjuntos B e C para encurtar o código e devolve só as barras, que viram SVG. Os testes decodificam as barras de volta e conferem verificador, larguras e zona de silêncio. A etiqueta impressa não foi testada com leitor físico. O código do volume vem de um número que nunca se repete: refazer a conferência invalida a etiqueta antiga.

O que não há: login (a troca de operador é por confiança), mais de um endereço por produto e calendário de feriados no corte.

## Estrutura

```
src/core/      regras puras: fluxo, onda, endereços, conferência, corte, romaneio, códigos
src/server/    API em Hono, tabelas, semente e serviços sobre SQLite
src/web/       interface em React; telas em src/web/telas
src/demo/      SQLite no navegador para a demo
tests/         regras e API
```

## Testes

```bash
pnpm check     # tipos, testes e build
CHROMIUM=/caminho/do/chromium pnpm captura   # refaz as imagens de docs/
```

As regras são testadas sem banco. A API é testada com SQLite em memória, incluindo disputa entre operadores, reenvio de bipe e fechamento de romaneio incompleto. A captura falha se houver erro no console ou rolagem lateral, no computador ou no celular.

## Licença

MIT
