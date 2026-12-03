// Busca no Wiktionary alemão (de.wiktionary.org) e lê o wikitexto da seção
// "Deutsch": classe, gênero, plural, conjugação, pronúncia, tradução em
// português e as palavras ligadas (família, sinônimos, opostos).
// A API aceita até 50 títulos por pedido e responde com CORS aberto (origin=*).

const Wiktionary = (() => {
  const API = 'https://de.wiktionary.org/w/api.php';

  const WORTART_CLASSE = {
    Substantiv: 'substantivo', Eigenname: 'substantivo', Toponym: 'substantivo', Vorname: 'substantivo', Nachname: 'substantivo',
    Verb: 'verbo', Hilfsverb: 'verbo', Modalverb: 'verbo',
    Adjektiv: 'adjetivo',
    Adverb: 'adverbio', Lokaladverb: 'adverbio', Temporaladverb: 'adverbio', Modaladverb: 'adverbio', Kausaladverb: 'adverbio', Pronominaladverb: 'adverbio', Interrogativadverb: 'adverbio', Konjunktionaladverb: 'adverbio',
    Präposition: 'preposicao', Postposition: 'preposicao', Zirkumposition: 'preposicao',
    Konjunktion: 'conjuncao', Subjunktion: 'conjuncao',
    Pronomen: 'pronome', Personalpronomen: 'pronome', Possessivpronomen: 'pronome', Demonstrativpronomen: 'pronome', Indefinitpronomen: 'pronome', Interrogativpronomen: 'pronome', Reflexivpronomen: 'pronome', Relativpronomen: 'pronome', Reziprokpronomen: 'pronome',
    Artikel: 'artigo', 'bestimmter Artikel': 'artigo', 'unbestimmter Artikel': 'artigo',
    Numerale: 'numeral', Kardinalzahl: 'numeral', Ordinalzahl: 'numeral',
    Interjektion: 'interjeicao', Grußformel: 'interjeicao', Antwortpartikel: 'interjeicao', Onomatopoetikum: 'interjeicao',
    Partikel: 'particula', Gradpartikel: 'particula', Fokuspartikel: 'particula', Modalpartikel: 'particula', Negationspartikel: 'particula', Vergleichspartikel: 'particula',
    Redewendung: 'expressao', Wortverbindung: 'expressao', Sprichwort: 'expressao', Phraseologismus: 'expressao', Redensart: 'expressao',
  };
  const MODAIS = ['dürfen', 'können', 'mögen', 'müssen', 'sollen', 'wollen', 'möchten'];

  // Um pedido à API. Se o Wiktionary pedir calma (429), espera e tenta de novo.
  async function pedir(params) {
    for (let tentativa = 1; ; tentativa++) {
      const resp = await fetch(API + '?' + params);
      if (resp.ok) return resp.json();
      if (resp.status !== 429 || tentativa >= 4) throw new Error('Wiktionary respondeu ' + resp.status);
      const espera = Number(resp.headers.get('Retry-After')) || tentativa * 2;
      await new Promise(r => setTimeout(r, espera * 1000));
    }
  }

  // Pede os títulos em lotes de 50, seguindo a continuação quando a resposta vem cortada.
  async function buscarPaginas(titulos) {
    const paginas = new Map();
    const unicos = [...new Set(titulos)];
    for (let i = 0; i < unicos.length; i += 50) {
      const lote = unicos.slice(i, i + 50);
      let continuar = {};
      do {
        const params = new URLSearchParams({
          action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
          format: 'json', formatversion: '2', origin: '*', titles: lote.join('|'), ...continuar,
        });
        const json = await pedir(params);
        const volta = new Map((json.query?.normalized || []).map(n => [n.to, n.from]));
        for (const pg of json.query?.pages || []) {
          if (pg.missing || !pg.revisions) continue;
          const texto = pg.revisions[0].slots.main.content;
          paginas.set(pg.title, texto);
          if (volta.has(pg.title)) paginas.set(volta.get(pg.title), texto);
        }
        continuar = json.continue || null;
      } while (continuar);
    }
    return paginas;
  }

  function secaoAlema(texto) {
    const inicio = texto.search(/^==\s*[^=].*\(\{\{Sprache\|Deutsch\}\}\)\s*==\s*$/m);
    if (inicio < 0) return null;
    const resto = texto.slice(inicio);
    const fim = resto.slice(2).search(/^==\s*[^=]/m);
    return fim < 0 ? resto : resto.slice(0, fim + 2);
  }

  function subsecoes(secao) {
    return secao.split(/^(?====\s*[^=])/m).slice(1).map(corpo => {
      const cabecalho = corpo.split('\n')[0];
      const wortarten = [...cabecalho.matchAll(/\{\{Wortart\|([^|}]+)/g)].map(m => m[1].trim());
      return { cabecalho, wortarten, corpo };
    });
  }

  // Tira a marcação de wiki e deixa texto corrido.
  function limpar(t) {
    return t
      .replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
      .replace(/\{\{K\|([^}]*)\}\}/g, (_, k) => '(' + k.split('|').filter(x => !x.includes('=')).join(', ') + ') ')
      .replace(/\{\{Ü\|[^|]+\|([^}|]+)[^}]*\}\}/g, '$1')
      .replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
      .replace(/'{2,}/g, '').replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
  }

  // Bloco de um cabeçalho de seção ({{Bedeutungen}}, {{Synonyme}}...) até o próximo.
  function bloco(corpo, nome) {
    const i = corpo.indexOf('{{' + nome + '}}');
    if (i < 0) return '';
    const resto = corpo.slice(i + nome.length + 4);
    const fim = resto.search(/\n\s*\n|\n\{\{[^}]+\}\}\s*\n|\n=/);
    return fim < 0 ? resto : resto.slice(0, fim);
  }

  function links(texto, limite) {
    const vistos = new Set();
    for (const m of texto.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
      const alvo = m[1].trim();
      if (alvo.includes(':')) continue;
      vistos.add(alvo);
      if (vistos.size >= limite) break;
    }
    return [...vistos];
  }

  function campo(corpo, nome) {
    const m = corpo.match(new RegExp('\\|' + nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^\\n|]*)'));
    const v = m ? m[1].trim() : '';
    return v && v !== '—' && v !== '-' ? v : null;
  }

  function traducoes(corpo, lingua) {
    const saida = [];
    for (const linha of corpo.matchAll(new RegExp('^\\*\\{\\{' + lingua + '\\}\\}:(.*)$', 'gm'))) {
      for (const m of linha[1].matchAll(new RegExp('\\{\\{Ü\\|' + lingua + '\\|([^}|]+)', 'g'))) {
        const t = m[1].trim();
        if (!saida.includes(t)) saida.push(t);
      }
      if (saida.length >= 4) break;
    }
    return saida.slice(0, 4);
  }

  // Lê uma página. Devolve null se não tem seção em alemão;
  // { forma: 'gehen' } se é só uma forma flexionada; ou a ficha completa.
  function ler(titulo, texto) {
    const secao = secaoAlema(texto);
    if (!secao) return null;
    const partes = subsecoes(secao);
    const lemaParte = partes.find(p => p.wortarten.some(w => WORTART_CLASSE[w]));
    if (!lemaParte) {
      const ref = secao.match(/\{\{Grundformverweis(?: \w+)?\|([^}|]+)/);
      return ref ? { forma: ref[1].trim() } : null;
    }

    const { cabecalho, wortarten, corpo } = lemaParte;
    const wortart = wortarten.find(w => WORTART_CLASSE[w]);
    const classe = WORTART_CLASSE[wortart];
    const outras = [...new Set(partes
      .flatMap(p => p.wortarten.map(w => WORTART_CLASSE[w]))
      .filter(c => c && c !== classe))];

    const ficha = {
      lemma: titulo, classe, wortart, outrasClasses: outras,
      fonte: 'wiktionary', confirmado: true,
    };

    if (classe === 'substantivo') {
      let g = campo(corpo, 'Genus') || campo(corpo, 'Genus 1');
      if (!g) {
        const h = cabecalho.match(/\{\{([mfn])\}\}/);
        g = h ? h[1] : null;
      }
      if (/\{\{Pl\.\}\}|Plural/.test(cabecalho) && !g) g = 'pl';
      ficha.genero = g;
      ficha.generoCerto = !!g;
      ficha.plural = campo(corpo, 'Nominativ Plural') || campo(corpo, 'Nominativ Plural 1');
    }
    if (classe === 'verbo') {
      const ich = campo(corpo, 'Präsens_ich') || '';
      const praet = campo(corpo, 'Präteritum_ich') || '';
      const separado = ich.includes(' ') ? ich.split(' ').pop() : null;
      ficha.verbo = {
        presente: campo(corpo, 'Präsens_er, sie, es'),
        preterito: praet || null,
        participio: campo(corpo, 'Partizip II'),
        auxiliar: campo(corpo, 'Hilfsverb'),
        trennbar: /trennbar/.test(cabecalho) && !/untrennbar/.test(cabecalho) || !!separado,
        prefixo: separado,
        irregular: MODAIS.includes(titulo) || /unreg|unregelmäßig/.test(cabecalho) || (!!praet && !/te$/.test(praet.split(' ')[0])),
        // Só conta quando o próprio verbete marca o sentido principal como reflexivo.
        reflexivo: /refl\./.test(cabecalho) || /^:\s*\[1\]\s*\{\{K\|[^}]*refl\./m.test(bloco(corpo, 'Bedeutungen')),
        modal: wortart === 'Modalverb' || MODAIS.includes(titulo),
      };
    }
    if (classe === 'adjetivo') {
      ficha.adjetivo = {
        comparativo: campo(corpo, 'Komparativ'),
        superlativo: campo(corpo, 'Superlativ'),
      };
    }

    const ipa = corpo.match(/\{\{IPA\}\}[^\n]*?\{\{Lautschrift\|([^}]+)\}\}/);
    ficha.ipa = ipa ? ipa[1] : null;
    const audio = corpo.match(/\{\{Audio\|([^}|]+\.(?:ogg|mp3|wav|flac))/i);
    ficha.audio = audio ? audio[1].trim() : null;

    const pt = traducoes(corpo, 'pt');
    if (pt.length) ficha.traducao = pt.join(', ');
    else {
      const en = traducoes(corpo, 'en');
      if (en.length) ficha.traducao = en.join(', ') + ' (en)';
    }

    const primeiro = bloco(corpo, 'Bedeutungen').split('\n').find(l => /^:\s*\[1\]/.test(l));
    ficha.significado = primeiro ? limpar(primeiro.replace(/^:\s*\[1\]/, '')) : null;

    ficha.rel = {
      familia: [...new Set([...links(bloco(corpo, 'Herkunft'), 20), ...links(bloco(corpo, 'Wortbildungen'), 150)])],
      sinonimos: links(bloco(corpo, 'Synonyme'), 30),
      opostos: links(bloco(corpo, 'Gegenwörter'), 30),
      acima: links(bloco(corpo, 'Oberbegriffe'), 30),
      abaixo: links(bloco(corpo, 'Unterbegriffe'), 60),
    };
    return ficha;
  }

  // Nota da ficha: lema de verdade vale mais que forma flexionada, que vale mais que nada.
  function nota(r) {
    if (!r) return 0;
    return r.forma ? 1 : 3;
  }

  // Resolve uma lista de entradas (de Regras.lerEntrada) em fichas.
  // Para cada uma tenta a grafia digitada e a com a inicial trocada ("haus" -> "Haus").
  // Formas flexionadas ("ging", "Katzen") viram o lema numa segunda rodada.
  async function resolver(entradas, aoProgredir) {
    const alternativa = t => t.charAt(0) === t.charAt(0).toLowerCase()
      ? Regras.maiuscula(t)
      : t.charAt(0).toLowerCase() + t.slice(1);

    const titulos = entradas.flatMap(e => [e.termo, alternativa(e.termo)]);
    const paginas = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
      const lote = await buscarPaginas(titulos.slice(i, i + 50));
      lote.forEach((v, k) => paginas.set(k, v));
      aoProgredir?.(Math.min(i + 50, titulos.length) / titulos.length / 2);
    }
    const lidas = new Map();
    const leitura = t => {
      if (!lidas.has(t)) lidas.set(t, paginas.has(t) ? ler(t, paginas.get(t)) : null);
      return lidas.get(t);
    };

    const escolhas = entradas.map(e => {
      const exata = leitura(e.termo);
      const alt = leitura(alternativa(e.termo));
      let escolhida = nota(alt) > nota(exata) ? alt : exata;
      // Quem escreveu artigo quer o substantivo.
      if (e.artigo && alt && alt.classe === 'substantivo' && exata?.classe !== 'substantivo') escolhida = alt;
      return { entrada: e, ficha: escolhida };
    });

    const formas = [...new Set(escolhas.filter(x => x.ficha?.forma).map(x => x.ficha.forma))];
    if (formas.length) {
      const extras = await buscarPaginas(formas);
      extras.forEach((v, k) => paginas.set(k, v));
      lidas.clear();
    }
    aoProgredir?.(1);

    return escolhas.map(({ entrada, ficha }) => {
      if (ficha?.forma) {
        const lema = leitura(ficha.forma);
        if (lema && !lema.forma) return { entrada, ficha: { ...lema, vinhaDe: entrada.termo } };
        return { entrada, ficha: null };
      }
      return { entrada, ficha };
    });
  }

  // ---------- sugestões para o que não foi achado ----------

  // Grafias sem trema ou sem ß: "Madchen" -> "Mädchen", "Strasse" -> "Straße", "frueh" -> "früh".
  function variantes(t) {
    const saida = new Set();
    const pares = [[/ae/g, 'ä'], [/oe/g, 'ö'], [/ue/g, 'ü'], [/Ae/g, 'Ä'], [/Oe/g, 'Ö'], [/Ue/g, 'Ü'], [/ss/g, 'ß']];
    for (const [re, s] of pares) if (re.test(t)) saida.add(t.replace(re, s));
    const trema = { a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü' };
    for (let i = 0; i < t.length; i++) if (trema[t[i]]) saida.add(t.slice(0, i) + trema[t[i]] + t.slice(i + 1));
    for (const v of [...saida]) saida.add(trocarInicial(v));
    saida.add(trocarInicial(t));
    saida.delete(t);
    return [...saida].slice(0, 24);
  }

  function trocarInicial(t) {
    return t.charAt(0) === t.charAt(0).toLowerCase()
      ? Regras.maiuscula(t)
      : t.charAt(0).toLowerCase() + t.slice(1);
  }

  // Distância de edição (com troca de vizinhas), ignorando trema e maiúscula.
  function distancia(a, b) {
    const dobrar = s => s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
    a = dobrar(a); b = dobrar(b);
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const custo = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  // Busca aproximada do próprio Wiktionary ("Schmetterlink~" acha "Schmetterling").
  async function pesquisar(termo) {
    const params = new URLSearchParams({
      action: 'query', list: 'search', srsearch: termo + '~', srprop: '', srlimit: '8', srnamespace: '0',
      format: 'json', formatversion: '2', origin: '*',
    });
    const json = await pedir(params);
    return (json.query?.search || []).map(r => r.title);
  }

  // Para cada termo não achado, até 3 palavras alemãs parecidas: [{ lemma, classe, genero, traducao }].
  async function sugerir(termos) {
    // título -> posição: as variantes de trema vêm na frente, depois a ordem de relevância da busca.
    const candidatos = new Map(termos.map(t => [t, new Map(variantes(t).map(v => [v, -1]))]));
    for (const t of termos) {
      try {
        (await pesquisar(t)).forEach((titulo, i) => { if (!candidatos.get(t).has(titulo)) candidatos.get(t).set(titulo, i); });
      } catch { /* sem busca aproximada, ficam só as variantes */ }
      await new Promise(r => setTimeout(r, 250)); // o Wiktionary limita pedidos em rajada
    }

    const fichas = new Map();
    const lerTodas = async titulos => {
      const faltam = titulos.filter(t => !fichas.has(t));
      if (!faltam.length) return;
      const paginas = await buscarPaginas(faltam);
      for (const t of faltam) fichas.set(t, paginas.has(t) ? ler(t, paginas.get(t)) : null);
    };
    await lerTodas([...new Set([...candidatos.values()].flatMap(m => [...m.keys()]))]);
    await lerTodas([...new Set([...fichas.values()].filter(f => f?.forma).map(f => f.forma))]);
    const lema = titulo => {
      let f = fichas.get(titulo);
      if (f?.forma) f = fichas.get(f.forma);
      return f && !f.forma ? f : null;
    };

    return new Map(termos.map(t => {
      const achados = new Map();
      for (const [c, pos] of candidatos.get(t)) {
        const f = lema(c);
        if (!f) continue;
        const antes = achados.get(f.lemma);
        if (!antes) achados.set(f.lemma, { f, d: distancia(t, f.lemma), pos });
        else antes.pos = Math.min(antes.pos, pos);
      }
      const limite = t.length <= 4 ? 1 : t.length <= 8 ? 2 : 3;
      const lista = [...achados.values()]
        .filter(x => x.d <= limite)
        // Empate: mesma caixa inicial que foi digitada ("gehenn" -> gehen, não Gehenna),
        // depois a relevância da busca ("Brüke" -> Brücke antes de Brühe).
        .sort((a, b) => a.d - b.d || (b.f.lemma[0] === t[0]) - (a.f.lemma[0] === t[0]) || a.pos - b.pos)
        .slice(0, 3)
        .map(({ f }) => ({
          lemma: f.lemma, classe: f.classe, genero: f.genero || null,
          traducao: f.traducao ? f.traducao.split(',')[0].replace(' (en)', '') : null,
        }));
      return [t, lista];
    }));
  }

  function linkPagina(lemma) {
    return 'https://de.wiktionary.org/wiki/' + encodeURIComponent(lemma.replace(/ /g, '_'));
  }

  function linkAudio(arquivo) {
    return 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(arquivo.replace(/ /g, '_'));
  }

  return { resolver, ler, sugerir, linkPagina, linkAudio };
})();
