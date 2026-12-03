// Regras locais: leem o que foi digitado e dão um palpite de classe quando
// o Wiktionary não responde (sem internet, ou palavra que ele não tem).
// Todo palpite daqui sai marcado como "a confirmar".

const Regras = (() => {
  const ARTIGO_GENERO = { der: 'm', die: 'f', das: 'n' };

  const LISTAS = {
    pronome: 'ich du er sie es wir ihr mich dich sich uns euch mir dir ihm ihn ihnen ihr mein dein sein unser euer man jemand niemand etwas nichts alles jeder dieser jener welcher wer was',
    preposicao: 'an auf aus bei bis durch für gegen hinter in mit nach neben ohne seit über um unter von vor wegen zu zwischen trotz statt entlang gegenüber außer',
    conjuncao: 'und oder aber denn sondern dass weil wenn ob obwohl als damit bevor nachdem während sobald falls sowie',
    adverbio: 'hier dort da heute morgen gestern jetzt immer nie oft schon noch sehr auch nur gern gerne bald dann danach vielleicht leider wieder zusammen oben unten links rechts draußen drinnen nicht mal fast ganz genug zuerst später sofort manchmal selten überall irgendwo hoffentlich natürlich eigentlich wirklich sogar trotzdem deshalb also',
    numeral: 'null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf zwanzig dreißig vierzig fünfzig hundert tausend million erste zweite dritte',
    interjeicao: 'hallo tschüss danke bitte ach oh au hurra ja nein genau servus moin',
    artigo: 'der die das den dem des ein eine einen einem einer eines',
  };
  const FUNCAO = new Map();
  for (const [classe, texto] of Object.entries(LISTAS)) {
    for (const p of texto.split(' ')) if (!FUNCAO.has(p)) FUNCAO.set(p, classe);
  }

  // Prefixos de verbo separável ("trennbar").
  const SEPARAVEIS = ['zurück', 'zusammen', 'weiter', 'vorbei', 'heraus', 'herein', 'hinaus', 'fern', 'fest', 'frei', 'los', 'weg', 'nach', 'mit', 'vor', 'auf', 'aus', 'ein', 'her', 'hin', 'zu', 'an', 'ab', 'bei', 'um'];

  // Terminação de substantivo -> gênero provável. Ordem importa: a mais longa antes.
  const SUFIXOS_GENERO = [
    ['schaft', 'f'], ['heit', 'f'], ['keit', 'f'], ['ung', 'f'], ['ion', 'f'], ['tät', 'f'], ['enz', 'f'], ['anz', 'f'], ['ie', 'f'], ['ei', 'f'], ['ik', 'f'], ['ur', 'f'],
    ['chen', 'n'], ['lein', 'n'], ['ment', 'n'], ['ium', 'n'], ['tum', 'n'], ['um', 'n'],
    ['ismus', 'm'], ['ling', 'm'], ['ist', 'm'], ['ant', 'm'], ['ent', 'm'], ['or', 'm'], ['ig', 'm'], ['er', 'm'],
    ['e', 'f'],
  ];

  const SUFIXOS_ADJETIVO = ['lich', 'isch', 'haft', 'sam', 'bar', 'los', 'voll', 'reich', 'ig'];

  // "der Hund", "Hund, der", "Hund (der)", "sich freuen", "Hund, -e"
  function lerEntrada(bruto) {
    let termo = bruto.trim().replace(/[.!?;:]+$/, '').replace(/\s+/g, ' ');
    let artigo = null;
    let reflexivo = false;
    let m;
    termo = termo.replace(/,\s*(-\S*|¨\S*)$/, '').trim();
    if ((m = termo.match(/^(der|die|das)\s+(.+)$/i))) {
      artigo = m[1].toLowerCase();
      termo = m[2];
    } else if ((m = termo.match(/^(.+?)\s*[,(]\s*(der|die|das)\s*\)?$/i))) {
      artigo = m[2].toLowerCase();
      termo = m[1];
    }
    if ((m = termo.match(/^sich\s+(.+)$/i))) {
      reflexivo = true;
      termo = m[1];
    }
    if (artigo) termo = maiuscula(termo);
    return { original: bruto.trim(), termo, artigo, reflexivo };
  }

  // Quebra o texto colado em entradas: uma por linha, ou por vírgula/ponto e vírgula.
  // Um pedaço que é só artigo ("der") ou plural ("-e") volta a grudar no anterior.
  function separarTexto(texto) {
    const saida = [];
    for (const linha of texto.split(/\n+/)) {
      const pedacos = linha.split(/[,;]/).map(p => p.trim()).filter(Boolean);
      for (const p of pedacos) {
        if (saida.length && /^(\(?(der|die|das)\)?|-\S*|¨\S*)$/i.test(p) && pedacos.length > 1) {
          saida[saida.length - 1] += ', ' + p;
        } else {
          saida.push(p);
        }
      }
    }
    return saida;
  }

  function maiuscula(t) {
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function prefixoSeparavel(verbo) {
    const v = verbo.toLowerCase();
    return SEPARAVEIS.find(p => v.startsWith(p) && v.length - p.length >= 4) || null;
  }

  function palpite(entrada) {
    const { termo, artigo, reflexivo } = entrada;
    const minus = termo.toLowerCase();
    const base = { lemma: termo, fonte: 'regra', confirmado: false };

    if (artigo) {
      return { ...base, classe: 'substantivo', genero: ARTIGO_GENERO[artigo], generoCerto: true };
    }
    if (termo.includes(' ')) return { ...base, classe: 'expressao' };
    if (FUNCAO.has(minus)) return { ...base, lemma: minus, classe: FUNCAO.get(minus) };

    const comecaMaiuscula = termo.charAt(0) !== minus.charAt(0);
    if (comecaMaiuscula) {
      const suf = SUFIXOS_GENERO.find(([s]) => minus.endsWith(s) && minus.length > s.length + 1);
      let genero = suf ? suf[1] : null;
      if (!genero && minus.startsWith('ge')) genero = 'n';
      return { ...base, classe: 'substantivo', genero, generoCerto: false };
    }
    if (reflexivo || (/(en|ern|eln)$/.test(minus) && minus.length > 3)) {
      const prefixo = prefixoSeparavel(minus);
      return {
        ...base, classe: 'verbo',
        verbo: { reflexivo, trennbar: !!prefixo, prefixo, irregular: null },
      };
    }
    if (SUFIXOS_ADJETIVO.some(s => minus.endsWith(s) && minus.length > s.length + 2)) {
      return { ...base, classe: 'adjetivo' };
    }
    return { ...base, classe: 'outro' };
  }

  return { lerEntrada, separarTexto, palpite, maiuscula, prefixoSeparavel, ARTIGO_GENERO };
})();
