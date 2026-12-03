# Wortbaum

Árvore de vocabulário em alemão. As palavras são consultadas na API do
[Wiktionary alemão](https://de.wiktionary.org) para obter classe, artigo,
plural, conjugação, pronúncia e tradução, e ligadas por família, sinônimo e
oposto numa rede. Há um modo de treino de tradução, por múltipla escolha ou
digitando.

![Modo de treino](docs/treino.png)
![Rede de palavras](docs/rede.png)

HTML, CSS e JavaScript sem framework, d3-force na rede e um servidor em
Python (só biblioteca padrão). Para abrir: `python servidor.py` e
`http://localhost:8765`. Detalhes em [LEIA-ME.md](LEIA-ME.md).
