# Wortbaum

Árvore de palavras em alemão. Escreve-se as palavras soltas, o app descobre a
classe, o artigo, o plural, a conjugação, a pronúncia e a tradução, e pendura
cada uma no galho certo. Palavras da mesma família se ligam sozinhas.

## Como abrir

Pelo atalho **Wortbaum** da Área de Trabalho. Ele roda
`pythonw servidor.py`, que sobe um servidor em `http://localhost:8765` (ou
reaproveita o que já está rodando) e abre o Chrome nele. Sem janela, sem
dependência: só Python com a biblioteca padrão.

Recriar o atalho em outro computador: alvo `pythonw.exe`, argumento o caminho
do `servidor.py`. Ou, no terminal: `python servidor.py`.

## Onde ficam as palavras

O `servidor.py` grava direto em
`cofrinho/Areas/Intercambio-Alemanha/Wortbaum/` (calculado a partir da posição
do script: `codigos/wortbaum` → dois níveis acima). Dentro da pasta:

```
palavras.json                        tudo, reescrito a cada mudança (gravação atômica)
copias/palavras-AAAA-MM-DD.json      o estado de cada dia
```

Por estar no vault, vai para o GitHub junto com ele e atravessa os dois
computadores.

API do servidor (só aceita `Host: localhost:8765` ou `127.0.0.1:8765`):

| Pedido | O que faz |
|---|---|
| `GET /api/estado` | `{app: "wortbaum", pasta, existe}`; é assim que o app sabe que está no servidor |
| `GET /api/palavras` | o `palavras.json`, ou 404 se ainda não existe |
| `PUT /api/palavras` | grava; recusa (400) o que não for JSON com lista `palavras` |

> **Por que existe o servidor (25/11/2026).** A primeira versão abria por
> duplo clique e só gravava em arquivo depois de clicar em "Guardar numa pasta
> do PC". Esse clique nunca foi dado, as palavras ficaram só no IndexedDB do
> Chrome e se perderam todas. Agora:
>
> - aberto pelo servidor, grava sempre no cofrinho, sem pedir nada;
> - aberto sem lugar de verdade para gravar (duplo clique sem pasta), o app
>   **recusa palavra nova** e diz para abrir pelo atalho. Nunca mais aceita
>   trabalho que só vai para o navegador.

O seletor de pasta (File System Access API, `js/pasta.js`) continua como
reserva para o duplo clique no `index.html`, em Chrome e Edge.

O **IndexedDB** do navegador (banco `wortbaum`) é só cache: segura o que for
feito se o servidor cair no meio (`sujo: true`). O botão do topo vira
"Reconectar ao cofrinho"; ao reconectar, junta com o arquivo sem apagar nada.

Regras que `js/cerebro.js` segue:

- ao abrir, o **arquivo manda**. Se não há nada pendente no navegador, o que
  está no `palavras.json` substitui o cache;
- se o `palavras.json` não é JSON válido, a pasta é solta e o arquivo **não é
  sobrescrito** — o app avisa e segue com o cache;
- o navegador pode pedir licença de novo para gravar (botão "Reconectar à
  pasta"). O Chrome oferece "permitir sempre", e aí para de pedir.

Firefox não tem essa API: lá o botão avisa, e o caminho é **Exportar**/**Importar**.

## De onde vem a classificação

| Arquivo | O que faz |
|---|---|
| `js/wiktionary.js` | Busca no [de.wiktionary.org](https://de.wiktionary.org) pela API (`origin=*`, sem chave, até 50 palavras por pedido) e lê o wikitexto da seção *Deutsch*: `Wortart`, `Genus`, `Nominativ Plural`, `Präteritum_ich`, `Partizip II`, `Hilfsverb`, `{{Lautschrift}}`, `{{Audio}}` e as traduções `{{Ü\|pt\|…}}` |
| `js/regras.js` | Lê o que foi digitado (`der Hund`, `Hund, der`, `sich freuen`, `Tisch, -e`) e dá um palpite quando o Wiktionary não responde. Palpite sai marcado com ponto laranja |
| `js/cerebro.js` | Guarda, cataloga, evita duplicata e calcula as conexões |
| `servidor.py` | Serve o app e grava o `palavras.json` no cofrinho |
| `js/pasta.js` | Lê e grava o `palavras.json`: pelo servidor, ou na pasta escolhida (reserva) |
| `js/banco.js` | Chave-valor no IndexedDB (cache e a referência da pasta) |
| `js/rede.js` | A visão em rede, no jeito do grafo do Obsidian: canvas + física do d3-force. Nós de grupo (Wortschatz → classe → der/die/das ou tipo de verbo; temas como anel vazado) fazem os aglomerados; as conexões entre palavras cruzam entre eles |
| `js/vendor/` | `d3-force` 3.0.0 e as três dependências dele (ISC), copiados do jsDelivr para a rede funcionar sem internet |
| `js/treino.js` | O jogo Treino (só lê as palavras) |
| `js/app.js` | Interface |

Truques que valem saber antes de mexer:

- Cada palavra é pedida em duas grafias, a digitada e com a inicial trocada.
  `haus` minúsculo existe no Wiktionary — é forma de *hausen* — então lema
  vale mais que forma flexionada, e `Haus` ganha.
- Forma flexionada (`ging`, `Katzen`) aponta para o lema por
  `{{Grundformverweis …|gehen}}`; uma segunda rodada busca o lema.
- Reflexivo só conta se o verbete marcar `refl.` no sentido [1]. Procurar
  "sich" no texto dá falso positivo (*gehen*: "sich schreitend fortbewegen").
- O artigo que a pessoa escreveu é conferido contra o dicionário; se errou,
  o relatório avisa ("é **der** Tisch, não die").

## Palavras negadas

Com internet, o que o Wiktionary não reconhece **não entra na árvore**. Vai
para `negadas` no `palavras.json`: lista à parte, fora da árvore, da rede, das
conexões e de toda contagem. Cada negada guarda até 3 sugestões ("não é
*Hund*?"), montadas em `Wiktionary.sugerir`:

1. variantes de grafia sem trema/ß (`Madchen` → *Mädchen*, `Strasse` →
   *Straße*) — a busca do Wiktionary não acha essas;
2. a busca aproximada do próprio Wiktionary (`srsearch=termo~`), que pega erro
   de digitação (`Schmetterlink` → *Schmetterling*);
3. cada candidato é lido de verdade (forma flexionada vira lema) e ordenado
   por distância de edição, depois pela caixa da inicial, depois pela
   relevância da busca.

A busca tem limite de pedidos (HTTP 429): `pedir()` espera o `Retry-After` e
tenta de novo, e `sugerir` espaça as buscas em 250 ms.

Sem internet continua como antes: palpite pelas regras, marcado como
pendente, e "Buscar no dicionário" depois. Se aí não achar, vira negada.

## Treino

Terceira aba, ao lado de Árvore e Rede (`js/treino.js`). Usa só as palavras
com tradução (as negadas ficam de fora). Rodada de 10 palavras (ou todas, se
houver menos), em quatro modos: alemão → português ou português → alemão,
fácil (4 opções, teclas 1 a 4) ou difícil (digitar).

- As opções erradas vêm de preferência da mesma classe.
- Na resposta digitada valem: maiúsculas, acento, pontuação e espaço extra
  ignorados; `ae/oe/ue/ss` no lugar de `ä/ö/ü/ß`; em português, qualquer um
  dos sentidos separados por vírgula ou ponto e vírgula; em alemão, com ou sem
  artigo (e com ou sem *sich*), mas artigo errado conta como erro e mostra o
  certo.
- **Não grava nada no `palavras.json`.** Só o último modo escolhido fica no
  `localStorage` (`wortbaum-treino-modo`).

## Teclado de ä ö ü ß

Os botões embaixo da caixa escrevem no **último campo de texto usado**
(caixa principal, busca, correção de negada, campos da ficha), na posição do
cursor, sem tirar o foco — o `mousedown` é cancelado de propósito. O teclado
do Treino usa `data-alvo` para escrever sempre no campo da resposta.

## Conexões

Calculadas na hora, nunca gravadas (só as desfeitas à mão ficam em
`desligadas`). Vêm de cinco fontes, na ordem de prioridade:

1. `{{Synonyme}}` → sinônimo
2. `{{Gegenwörter}}` → oposto (tracejado na rede)
3. `{{Herkunft}}` e `{{Wortbildungen}}` → família
4. `{{Oberbegriffe}}` / `{{Unterbegriffe}}` → categoria
5. uma palavra contida na outra (`Haus` em `Haustür`, `fahr` em `Fahrrad`) → mesma raiz

O Wiktionary às vezes liga por sentido secundário (*gehen* ~ *arbeiten*, pelo
sentido "funcionar"). O × na conexão desfaz.
