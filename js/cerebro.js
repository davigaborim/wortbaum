// O cérebro: guarda as palavras, cataloga texto novo e calcula as conexões
// entre as palavras que já estão guardadas.
//
// Onde as palavras moram: no palavras.json da pasta escolhida no PC (ver
// pasta.js), que é a fonte da verdade. O IndexedDB do navegador é só cache —
// segura as mudanças feitas enquanto a pasta está desconectada, marcadas com
// `sujo`, e elas se juntam ao arquivo quando a pasta volta.
//
// Palavras que o dicionário não reconhece não entram na árvore: vão para
// `negadas`, uma lista à parte, sem conexão com nada e fora de toda contagem,
// com as sugestões de grafia ("não é Hund?") para corrigir depois.

const Cerebro = (() => {
  const CHAVE = 'principal';

  let estado = { palavras: [], desligadas: [], negadas: [], sujo: false };
  let conexoesCache = null;
  let aoGravar = null;

  // ---------- armazenamento ----------

  async function carregar() {
    try {
      const salvo = await Banco.ler(CHAVE);
      if (salvo) estado = { palavras: [], desligadas: [], negadas: [], ...salvo };
    } catch (e) {
      console.warn('IndexedDB indisponível', e);
    }
    navigator.storage?.persist?.().catch(() => {});
    if ((await Pasta.iniciar()) === 'ligada') await sincronizarComPasta();
    migrarPalpites();
    conexoesCache = null;
    return estado;
  }

  // Se o arquivo da pasta não dá para ler, solta a pasta em vez de sobrescrevê-lo.
  async function sincronizarComPasta() {
    try {
      await lerDaPastaEJuntar();
    } catch (e) {
      Pasta.perdeu();
      throw e;
    }
  }

  // Lê o palavras.json e decide: se nada mudou por aqui desde a última gravação,
  // o arquivo manda; se mudou (pasta estava desconectada), junta os dois.
  async function lerDaPastaEJuntar() {
    const texto = await Pasta.ler();
    if (texto) {
      const dados = JSON.parse(texto); // arquivo quebrado para aqui, antes de sobrescrever
      if (!Array.isArray(dados.palavras)) throw new Error('palavras.json sem lista de palavras');
      if (estado.sujo || !estado.palavras.length) {
        if (!estado.palavras.length) estado = { palavras: [], desligadas: [], negadas: [], sujo: false };
        juntar(dados);
      } else {
        estado = { palavras: dados.palavras, desligadas: dados.desligadas || [], negadas: dados.negadas || [], sujo: false };
      }
    }
    conexoesCache = null;
    await gravar();
  }

  async function gravar() {
    let naPasta = false;
    if (Pasta.situacao() === 'ligada') {
      try {
        await Pasta.escrever(exportar());
        naPasta = true;
      } catch (e) {
        console.error('Não consegui gravar na pasta', e);
        Pasta.perdeu();
      }
    }
    estado.sujo = !naPasta;
    try {
      await Banco.gravar(CHAVE, estado);
    } catch (e) {
      console.error('Não consegui gravar no navegador', e);
    }
    aoGravar?.();
  }

  // Gravações em fila, para duas nunca escreverem o arquivo ao mesmo tempo.
  let fila = Promise.resolve();
  let espera = null;
  function salvar() {
    conexoesCache = null;
    estado.sujo = true;
    clearTimeout(espera);
    espera = setTimeout(() => { fila = fila.then(gravar); }, 200);
  }

  async function escolherPasta() {
    await Pasta.escolher();
    estado.sujo = true; // o que está no navegador se junta ao que já houver na pasta
    await sincronizarComPasta();
  }

  async function reconectarPasta() {
    if (await Pasta.reconectar()) await sincronizarComPasta();
  }

  // ---------- consulta ----------

  const palavras = () => estado.palavras;
  const porId = id => estado.palavras.find(p => p.id === id);
  const porLemma = lemma => estado.palavras.find(p => p.lemma === lemma);

  function novoId() {
    return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  // ---------- catalogar ----------

  // Recebe o texto colado e devolve um relatório do que aconteceu.
  async function catalogar(texto, aoProgredir) {
    const entradas = Regras.separarTexto(texto).map(Regras.lerEntrada).filter(e => e.termo);
    const relatorio = { novas: [], repetidas: [], aConfirmar: [], artigoErrado: [], formas: [], negadas: [], semConexao: false };
    if (!entradas.length) return relatorio;

    let resultados;
    try {
      resultados = await Wiktionary.resolver(entradas, aoProgredir);
    } catch (e) {
      console.warn(e);
      relatorio.semConexao = true;
      resultados = entradas.map(entrada => ({ entrada, ficha: null }));
    }

    const naoAchadas = [];
    for (const { entrada, ficha: achada } of resultados) {
      // Com internet e sem verbete: não vira palavra, vai para as negadas.
      if (!achada && !relatorio.semConexao) {
        naoAchadas.push(entrada);
        continue;
      }
      const ficha = achada || Regras.palpite(entrada);
      ajustarComEntrada(ficha, entrada, relatorio);

      const existente = porLemma(ficha.lemma);
      if (existente) {
        // Se a que estava era só palpite e agora veio do Wiktionary, atualiza.
        if (existente.fonte === 'regra' && ficha.fonte === 'wiktionary') {
          Object.assign(existente, ficha, { pendente: false });
          relatorio.novas.push(existente);
        } else {
          relatorio.repetidas.push({ palavra: existente, vinhaDe: ficha.vinhaDe });
        }
        continue;
      }

      const palavra = {
        id: novoId(),
        ...ficha,
        entrada: entrada.original,
        temas: [],
        nota: '',
        criada: new Date().toISOString(),
        pendente: relatorio.semConexao,
      };
      estado.palavras.push(palavra);
      relatorio.novas.push(palavra);
      if (ficha.vinhaDe) relatorio.formas.push(palavra);
      if (!palavra.confirmado) relatorio.aConfirmar.push(palavra);
    }
    relatorio.negadas = await negar(naoAchadas.map(e => ({ texto: e.original, termo: e.termo })));
    salvar();
    return relatorio;
  }

  // O que a pessoa escreveu ("sich", "der") entra por cima do que veio de fora.
  function ajustarComEntrada(ficha, entrada, relatorio) {
    if (entrada.reflexivo && ficha.classe === 'verbo') {
      ficha.verbo = { ...(ficha.verbo || {}), reflexivo: true };
    }
    if (entrada.artigo && ficha.classe === 'substantivo') {
      const escrito = Regras.ARTIGO_GENERO[entrada.artigo];
      if (!ficha.genero) {
        ficha.genero = escrito;
        ficha.generoCerto = true;
      } else if (ficha.genero !== escrito && ficha.genero !== 'pl') {
        relatorio.artigoErrado.push({ lemma: ficha.lemma, escrito: entrada.artigo, certo: ficha.genero });
      }
    }
  }

  // Busca de novo o que ficou como palpite (sem internet na hora, ou erro de digitação corrigido).
  async function buscarDeNovo(ids, aoProgredir) {
    const alvos = ids.map(porId).filter(Boolean);
    const entradas = alvos.map(p => Regras.lerEntrada(p.entrada || p.lemma));
    const resultados = await Wiktionary.resolver(entradas, aoProgredir);
    let achadas = 0;
    const paraNegar = [];
    resultados.forEach(({ ficha }, i) => {
      const p = alvos[i];
      p.pendente = false;
      if (!ficha) {
        if (!p.confirmado) paraNegar.push(p);
        return;
      }
      const outra = porLemma(ficha.lemma);
      if (outra && outra !== p) {
        remover(p.id);
        return;
      }
      const manter = { id: p.id, entrada: p.entrada, temas: p.temas, nota: p.nota, criada: p.criada };
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, ficha, manter);
      achadas++;
    });
    if (paraNegar.length) {
      estado.palavras = estado.palavras.filter(p => !paraNegar.includes(p));
      await negar(paraNegar.map(p => ({ texto: p.entrada || p.lemma, termo: p.lemma })));
    }
    salvar();
    return achadas;
  }

  function atualizar(id, mudancas) {
    const p = porId(id);
    if (!p) return;
    Object.assign(p, mudancas);
    salvar();
  }

  function remover(id) {
    estado.palavras = estado.palavras.filter(p => p.id !== id);
    estado.desligadas = estado.desligadas.filter(par => !par.includes(id));
    salvar();
  }

  function desligar(a, b) {
    estado.desligadas.push(parChave(a, b));
    salvar();
  }

  // ---------- negadas ----------

  const negadas = () => estado.negadas;

  // Guarda o que não foi achado, com até 3 sugestões de grafia. Devolve as negadas criadas.
  async function negar(itens) {
    if (!itens.length) return [];
    let sugestoes = new Map();
    try {
      sugestoes = await Wiktionary.sugerir(itens.map(i => i.termo));
    } catch (e) {
      console.warn('Sem sugestões agora', e);
    }
    const criadas = [];
    for (const { texto, termo } of itens) {
      const igual = estado.negadas.find(n => n.termo.toLowerCase() === termo.toLowerCase());
      const n = igual || { id: novoId(), texto, termo, criada: new Date().toISOString() };
      n.sugestoes = sugestoes.get(termo) || n.sugestoes || [];
      n.semBusca = !sugestoes.has(termo);
      if (!igual) estado.negadas.push(n);
      criadas.push(n);
    }
    salvar();
    return criadas;
  }

  // Palpites antigos (de antes das negadas existirem) que o dicionário não achou saem da árvore.
  function migrarPalpites() {
    const velhos = estado.palavras.filter(p => p.fonte === 'regra' && !p.confirmado && !p.pendente);
    if (!velhos.length) return;
    estado.palavras = estado.palavras.filter(p => !velhos.includes(p));
    for (const p of velhos) {
      const termo = p.lemma;
      if (estado.negadas.some(n => n.termo === termo)) continue;
      estado.negadas.push({ id: novoId(), texto: p.entrada || termo, termo, criada: p.criada, sugestoes: [], semBusca: true });
    }
    salvar();
  }

  // Negadas guardadas sem sugestão (vieram da migração, ou a busca falhou): tenta de novo.
  async function sugerirPendentes() {
    const alvos = estado.negadas.filter(n => n.semBusca);
    if (!alvos.length) return false;
    await negar(alvos.map(n => ({ texto: n.texto, termo: n.termo })));
    return true;
  }

  function removerNegada(id) {
    const n = estado.negadas.find(x => x.id === id);
    estado.negadas = estado.negadas.filter(x => x.id !== id);
    salvar();
    return n;
  }

  // Aceitar "não é Hund?" ou corrigir o texto: sai das negadas e é catalogada de novo.
  // Se ainda assim não for achada, volta para as negadas sozinha.
  async function corrigirNegada(id, texto, aoProgredir) {
    removerNegada(id);
    return catalogar(texto, aoProgredir);
  }

  // Guardar assim mesmo (gíria, nome próprio): vira palavra sem classe, confirmada à mão.
  function guardarNegada(id) {
    const n = removerNegada(id);
    if (!n) return null;
    const entrada = Regras.lerEntrada(n.texto);
    const existente = porLemma(entrada.termo);
    if (existente) return existente;
    const palavra = {
      id: novoId(), ...Regras.palpite(entrada), fonte: 'manual', confirmado: true,
      entrada: n.texto, temas: [], nota: '', criada: new Date().toISOString(),
    };
    estado.palavras.push(palavra);
    salvar();
    return palavra;
  }

  // ---------- conexões ----------

  const TIPOS = {
    sinonimo: 'sinônimo',
    oposto: 'oposto',
    familia: 'família',
    raiz: 'mesma raiz',
    categoria: 'categoria',
  };
  const PRIORIDADE = ['sinonimo', 'oposto', 'familia', 'categoria', 'raiz'];

  const parChave = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

  function raiz(p) {
    const l = p.lemma.toLowerCase();
    if (p.classe === 'verbo') {
      const r = l.replace(/(en|ern|eln|n)$/, m => (m === 'ern' || m === 'eln' ? m.slice(0, 2) : ''));
      return r.length >= 4 ? r : null;
    }
    return l.length >= 4 && !l.includes(' ') ? l : null;
  }

  // Mapa id -> [{ id, tipo }]. Recalcula só quando algo muda.
  function conexoes() {
    if (conexoesCache) return conexoesCache;
    const lista = estado.palavras;
    const desligadas = new Set(estado.desligadas);
    const indice = new Map();
    for (const p of lista) {
      const k = p.lemma.toLowerCase();
      if (!indice.has(k)) indice.set(k, []);
      indice.get(k).push(p);
    }
    const pares = new Map();
    const ligar = (a, b, tipo) => {
      if (a.id === b.id) return;
      const k = parChave(a.id, b.id);
      if (desligadas.has(k)) return;
      const atual = pares.get(k);
      if (!atual || PRIORIDADE.indexOf(tipo) < PRIORIDADE.indexOf(atual)) pares.set(k, tipo);
    };

    for (const p of lista) {
      const rel = p.rel || {};
      const grupos = [['sinonimos', 'sinonimo'], ['opostos', 'oposto'], ['familia', 'familia'], ['acima', 'categoria'], ['abaixo', 'categoria']];
      for (const [campo, tipo] of grupos) {
        for (const alvo of rel[campo] || []) {
          for (const q of indice.get(alvo.toLowerCase()) || []) ligar(p, q, tipo);
        }
      }
      // "essen" e "Essen": mesma palavra em classes diferentes.
      for (const q of indice.get(p.lemma.toLowerCase())) if (q !== p) ligar(p, q, 'familia');
    }

    // Compostos e derivados: "Haus" dentro de "Haustür", "fahr" dentro de "Fahrrad".
    const raizes = lista.map(p => [p, raiz(p)]).filter(([, r]) => r);
    for (const [p, r] of raizes) {
      for (const q of lista) {
        if (q === p) continue;
        const l = q.lemma.toLowerCase();
        if (l.includes(r)) ligar(p, q, 'raiz');
      }
    }

    const mapa = new Map(lista.map(p => [p.id, []]));
    for (const [k, tipo] of pares) {
      const [a, b] = k.split('|');
      mapa.get(a)?.push({ id: b, tipo });
      mapa.get(b)?.push({ id: a, tipo });
    }
    conexoesCache = mapa;
    return mapa;
  }

  // ---------- importar / exportar ----------

  function exportar() {
    const { palavras, desligadas, negadas } = estado;
    return JSON.stringify({ app: 'wortbaum', versao: 1, gravado: new Date().toISOString(), palavras, desligadas, negadas }, null, 1);
  }

  // Acrescenta as palavras de outro arquivo que ainda não estão aqui. Não apaga nada.
  function juntar(dados) {
    let novas = 0;
    for (const p of dados.palavras) {
      if (!p.lemma || porLemma(p.lemma)) continue;
      estado.palavras.push({ temas: [], nota: '', ...p, id: p.id && !porId(p.id) ? p.id : novoId() });
      novas++;
    }
    for (const par of dados.desligadas || []) if (!estado.desligadas.includes(par)) estado.desligadas.push(par);
    for (const n of dados.negadas || []) {
      if (n.termo && !estado.negadas.some(x => x.termo === n.termo) && !porLemma(n.termo)) estado.negadas.push(n);
    }
    return novas;
  }

  function importar(texto) {
    const dados = JSON.parse(texto);
    if (!Array.isArray(dados.palavras)) throw new Error('Arquivo sem lista de palavras');
    const novas = juntar(dados);
    salvar();
    return novas;
  }

  return {
    carregar, palavras, porId, catalogar, buscarDeNovo, atualizar, remover, desligar,
    conexoes, exportar, importar, escolherPasta, reconectarPasta, TIPOS,
    negadas, sugerirPendentes, removerNegada, corrigirNegada, guardarNegada,
    aoGravar: f => { aoGravar = f; },
    pendenteDeGravar: () => estado.sujo,
  };
})();
