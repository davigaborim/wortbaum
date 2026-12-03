// A interface: caixa de escrever, árvore, rede e a ficha da palavra escolhida.

(() => {
  const $ = s => document.querySelector(s);

  const CLASSES = [
    ['substantivo', 'Substantivos', 'substantivo'],
    ['verbo', 'Verbos', 'verbo'],
    ['adjetivo', 'Adjetivos', 'adjetivo'],
    ['adverbio', 'Advérbios', 'advérbio'],
    ['pronome', 'Pronomes', 'pronome'],
    ['preposicao', 'Preposições', 'preposição'],
    ['conjuncao', 'Conjunções', 'conjunção'],
    ['artigo', 'Artigos', 'artigo'],
    ['numeral', 'Numerais', 'numeral'],
    ['particula', 'Partículas', 'partícula'],
    ['interjeicao', 'Interjeições e saudações', 'interjeição'],
    ['expressao', 'Expressões', 'expressão'],
    ['outro', 'Sem classe definida', 'outro'],
  ];
  const PLURAL_CLASSE = Object.fromEntries(CLASSES.map(([k, pl]) => [k, pl]));
  const SINGULAR_CLASSE = Object.fromEntries(CLASSES.map(([k, , s]) => [k, s]));
  const ARTIGO = { m: 'der', f: 'die', n: 'das', pl: 'die' };
  const GENERO = { m: 'masculino', f: 'feminino', n: 'neutro', pl: 'só plural' };
  const colar = new Intl.Collator('de', { sensitivity: 'base' });

  let selecionado = null;
  let visao = 'arvore';
  let agruparPor = 'classe';
  let busca = '';
  let abertos = lerLocal('wortbaum-abertos', {});

  // ---------- utilidades ----------

  function lerLocal(chave, padrao) {
    try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; }
  }
  function gravarLocal(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento: segue sem lembrar */ }
  }
  function esc(t) {
    return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function normalizar(t) {
    return String(t || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  const ordenar = lista => [...lista].sort((a, b) => colar.compare(a.lemma, b.lemma));

  function artigoDe(p) {
    if (p.classe !== 'substantivo') return '';
    if (!p.genero) return '<span class="art pl">?</span>';
    return `<span class="art ${p.genero}">${ARTIGO[p.genero]}</span>`;
  }

  // "anfangen" com o prefixo separável destacado; "sich" na frente do reflexivo.
  function lemaHtml(p) {
    if (p.classe !== 'verbo' || !p.verbo) return esc(p.lemma);
    const v = p.verbo;
    let corpo = esc(p.lemma);
    if (v.trennbar && v.prefixo && p.lemma.toLowerCase().startsWith(v.prefixo)) {
      corpo = `<span class="pref">${esc(p.lemma.slice(0, v.prefixo.length))}</span>${esc(p.lemma.slice(v.prefixo.length))}`;
    }
    return (v.reflexivo ? '<span class="pref">sich </span>' : '') + corpo;
  }

  function combina(p) {
    if (!busca) return true;
    const alvo = normalizar([p.lemma, p.traducao, (p.temas || []).join(' '), p.entrada].join(' '));
    return alvo.includes(busca);
  }

  // ---------- contagem do topo ----------

  function contagem() {
    const n = Cerebro.palavras().length;
    $('#contagem').innerHTML = n ? `<b>${n}</b> ${n === 1 ? 'palavra' : 'palavras'}` : 'Nenhuma palavra ainda';
  }

  // ---------- árvore ----------

  function grupos(lista) {
    if (agruparPor === 'tema') {
      const mapa = new Map();
      for (const p of lista) {
        const temas = p.temas?.length ? p.temas : ['sem tema'];
        for (const t of temas) {
          if (!mapa.has(t)) mapa.set(t, []);
          mapa.get(t).push(p);
        }
      }
      return [...mapa.entries()]
        .sort(([a], [b]) => (a === 'sem tema') - (b === 'sem tema') || colar.compare(a, b))
        .map(([t, ps]) => ({ chave: 'tema/' + t, nome: esc(t), total: ps.length, folhas: ps }));
    }

    return CLASSES.map(([classe, nome]) => {
      const ps = lista.filter(p => p.classe === classe);
      if (!ps.length) return null;
      const g = { chave: classe, nome, total: ps.length };
      if (classe === 'substantivo') {
        g.filhos = [['m'], ['f'], ['n'], ['pl'], [null]].map(([gen]) => {
          const f = ps.filter(p => (p.genero || null) === gen);
          if (!f.length) return null;
          return gen
            ? { chave: 'substantivo/' + gen, semArtigo: true, marca: 'bg-' + gen, nome: `<span class="${gen}">${ARTIGO[gen]}</span>`, sub: GENERO[gen], total: f.length, folhas: f }
            : { chave: 'substantivo/?', nome: 'gênero a confirmar', total: f.length, folhas: f };
        }).filter(Boolean);
      } else if (classe === 'verbo') {
        const tipo = p => p.verbo?.modal ? 'modais' : p.verbo?.irregular ? 'irregulares' : p.verbo?.irregular === false ? 'regulares' : 'a confirmar';
        g.filhos = ['regulares', 'irregulares', 'modais', 'a confirmar'].map(t => {
          const f = ps.filter(p => tipo(p) === t);
          return f.length ? { chave: 'verbo/' + t, nome: t, total: f.length, folhas: f } : null;
        }).filter(Boolean);
      } else {
        g.folhas = ps;
      }
      return g;
    }).filter(Boolean);
  }

  // Dentro do galho der/die/das o artigo já está no nome do galho; a folha não repete.
  function folhaHtml(p, semArtigo) {
    const duvida = !p.confirmado ? '<span class="marca-duvida" title="Palpite, a confirmar"></span>' : '';
    const trad = p.traducao ? `<span class="trad">${esc(p.traducao)}</span>` : '';
    return `<button type="button" class="folha" data-id="${p.id}" aria-current="${p.id === selecionado}"><span class="folha-linha">${semArtigo ? '' : artigoDe(p)}<span class="palavra">${lemaHtml(p)}</span>${duvida}</span>${trad}</button>`;
  }

  function galhoHtml(g) {
    const aberto = busca ? true : (abertos[g.chave] ?? true);
    const marca = g.marca ? `<span class="galho-marca ${g.marca}"></span>` : '';
    const sub = g.sub ? `${g.sub} · ` : '';
    let dentro = '';
    if (g.filhos) dentro = g.filhos.map(f => `<li>${galhoHtml(f)}</li>`).join('');
    else dentro = `<li class="folhas-item"><div class="folhas">${ordenar(g.folhas).map(p => folhaHtml(p, g.semArtigo)).join('')}</div></li>`;
    return `<details class="galho" data-chave="${esc(g.chave)}"${aberto ? ' open' : ''}>
      <summary>${marca}<span class="galho-nome">${g.nome}</span><span class="galho-conta">${sub}${g.total}</span></summary>
      <ul class="ramos">${dentro}</ul>
    </details>`;
  }

  function desenharArvore() {
    const todas = Cerebro.palavras();
    const el = $('#arvore');
    if (!todas.length) {
      el.innerHTML = `<div class="vazio"><strong>A árvore ainda não tem folhas</strong>Escreva lá em cima todas as palavras em alemão que você lembrar. Eu separo por classe, artigo e tipo de verbo.</div>`;
      return;
    }
    const lista = todas.filter(combina);
    if (!lista.length) {
      el.innerHTML = `<div class="vazio"><strong>Nada com “${esc($('#busca').value)}”</strong>Se é palavra nova, escreva lá em cima para catalogar.</div>`;
      return;
    }
    el.innerHTML = `<ul class="ramos raiz">${grupos(lista).map(g => `<li>${galhoHtml(g)}</li>`).join('')}</ul>`;
  }

  // ---------- ficha ----------

  function linhasFormas(p) {
    const linhas = [];
    if (p.classe === 'substantivo' && p.plural) linhas.push(['Plural', `die ${esc(p.plural)}`]);
    if (p.classe === 'verbo' && p.verbo) {
      const v = p.verbo;
      if (v.presente) linhas.push(['Presente', `er ${esc(v.presente)}`]);
      if (v.preterito) linhas.push(['Präteritum', `ich ${esc(v.preterito)}`]);
      if (v.participio) {
        const aux = v.auxiliar === 'sein' ? 'ist' : v.auxiliar === 'haben' ? 'hat' : esc(v.auxiliar || '');
        linhas.push(['Perfekt', `er ${aux} ${esc(v.participio)}`.replace('  ', ' ')]);
      }
    }
    if (p.classe === 'adjetivo' && p.adjetivo) {
      if (p.adjetivo.comparativo) linhas.push(['Comparativo', esc(p.adjetivo.comparativo)]);
      if (p.adjetivo.superlativo) linhas.push(['Superlativo', `am ${esc(p.adjetivo.superlativo)}`]);
    }
    return linhas;
  }

  function etiquetas(p) {
    const e = [SINGULAR_CLASSE[p.classe] || p.classe];
    if (p.classe === 'substantivo' && p.genero) e.push(GENERO[p.genero]);
    if (p.verbo) {
      if (p.verbo.modal) e.push('modal');
      else if (p.verbo.irregular) e.push('irregular');
      else if (p.verbo.irregular === false) e.push('regular');
      if (p.verbo.trennbar) e.push('separável');
      if (p.verbo.reflexivo) e.push('reflexivo');
    }
    for (const c of p.outrasClasses || []) e.push('também ' + SINGULAR_CLASSE[c]);
    return e.map(t => `<span class="etiqueta">${esc(t)}</span>`).join('');
  }

  function desenharFicha() {
    const el = $('#ficha');
    const p = selecionado && Cerebro.porId(selecionado);
    if (!p) {
      selecionado = null;
      el.classList.remove('aberta');
      el.classList.add('resumo');
      el.innerHTML = resumoHtml();
      return;
    }
    el.classList.remove('resumo');
    el.classList.add('aberta');

    const conexoes = (Cerebro.conexoes().get(p.id) || [])
      .map(c => ({ ...c, q: Cerebro.porId(c.id) }))
      .filter(c => c.q)
      .sort((a, b) => colar.compare(a.q.lemma, b.q.lemma));
    const formas = linhasFormas(p);

    let avisos = '';
    if (p.pendente) {
      avisos += `<div class="aviso-caixa"><strong>Sem internet na hora de catalogar.</strong> Classifiquei pelas regras. <button type="button" class="botao-fantasma botao-pequeno" data-acao="buscar">Buscar no dicionário</button></div>`;
    } else if (!p.confirmado) {
      avisos += `<div class="aviso-caixa"><strong>Palpite, não achei no dicionário.</strong> Pode ser erro de digitação (você escreveu “${esc(p.entrada)}”). Confira a classe abaixo, ou corrija e busque de novo.</div>`;
    }
    if (p.vinhaDe && p.vinhaDe !== p.lemma) {
      avisos += `<div class="aviso-caixa">Você escreveu <strong>${esc(p.vinhaDe)}</strong>; guardei a forma do dicionário.</div>`;
    }

    const opcoesClasse = CLASSES.map(([k, , s]) => `<option value="${k}"${k === p.classe ? ' selected' : ''}>${s}</option>`).join('');
    const opcoesGenero = [['', 'a confirmar'], ['m', 'der · masculino'], ['f', 'die · feminino'], ['n', 'das · neutro'], ['pl', 'só plural']]
      .map(([k, s]) => `<option value="${k}"${(p.genero || '') === k ? ' selected' : ''}>${s}</option>`).join('');

    el.innerHTML = `
      <div class="ficha-cabeca">
        <h2>${artigoDe(p)}${lemaHtml(p)}</h2>
        <button type="button" class="fechar" data-acao="fechar" aria-label="Fechar">×</button>
      </div>
      <p class="ipa">
        <button type="button" class="ouvir" data-acao="ouvir" aria-label="Ouvir a pronúncia"><svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg></button>
        ${p.ipa ? `[${esc(p.ipa)}]` : '<span>ouvir</span>'}
      </p>
      ${p.traducao ? `<p class="traducao-grande">${esc(p.traducao)}</p>` : ''}
      <div class="etiquetas">${etiquetas(p)}</div>
      ${avisos}
      ${formas.length ? `<div class="bloco"><h3>Formas</h3><dl class="formas">${formas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>` : ''}
      ${p.significado ? `<div class="bloco"><h3>No dicionário alemão</h3><p class="significado">${esc(p.significado)}</p></div>` : ''}
      <div class="bloco">
        <h3>Conexões no seu cérebro</h3>
        ${conexoes.length
          ? `<div class="conexoes">${conexoes.map(c => `<span class="conexao"><button type="button" data-ir="${c.q.id}">${artigoDe(c.q)}${esc(c.q.lemma)} <small>${Cerebro.TIPOS[c.tipo]}</small></button><button type="button" class="soltar" data-soltar="${c.q.id}" aria-label="Desfazer conexão com ${esc(c.q.lemma)}">×</button></span>`).join('')}</div>`
          : '<p class="significado">Nenhuma ainda. Quando você guardar palavras da mesma família, sinônimos ou opostos, elas se ligam aqui sozinhas.</p>'}
      </div>
      <div class="bloco">
        <h3>Suas anotações</h3>
        <div class="campos">
          <div class="duas">
            <label class="campo">Classe<select data-campo="classe">${opcoesClasse}</select></label>
            ${p.classe === 'substantivo' ? `<label class="campo">Artigo<select data-campo="genero">${opcoesGenero}</select></label>` : '<span></span>'}
          </div>
          <label class="campo">Tradução<input data-campo="traducao" value="${esc(p.traducao)}" placeholder="o que ela quer dizer"></label>
          <label class="campo">Temas<input data-campo="temas" value="${esc((p.temas || []).join(', '))}" placeholder="casa, comida, viagem"></label>
          <label class="campo">Nota<textarea data-campo="nota" placeholder="frase de exemplo, onde você ouviu, macete">${esc(p.nota)}</textarea></label>
        </div>
      </div>
      <div class="ficha-rodape">
        <button type="button" class="botao-fantasma botao-pequeno" data-acao="buscar">Buscar de novo</button>
        <button type="button" class="botao-fantasma botao-pequeno perigo" data-acao="excluir">Excluir</button>
        <a href="${Wiktionary.linkPagina(p.lemma)}" target="_blank" rel="noopener">Wiktionary ↗</a>
      </div>`;
  }

  function resumoHtml() {
    const lista = Cerebro.palavras();
    if (!lista.length) {
      return `<h2 class="resumo-titulo">Seu cérebro em alemão</h2>
        <p class="significado resumo-sub">Comece despejando tudo o que você lembra, sem se preocupar com ordem. Cada palavra vai para o galho certo: substantivos por artigo, verbos por tipo, e o resto por classe.</p>
        ${Pasta.situacao() === 'ligada'
          ? `<p class="significado resumo-sub">Cada palavra é gravada na hora em <code>palavras.json</code>, ${Pasta.servidor() ? 'dentro do cofrinho' : `na pasta <b>${esc(Pasta.nome())}</b>`}.</p>`
          : `<div class="aviso-caixa">${avisoSemCofrinho()}</div>`}`;
    }
    const total = lista.length;
    const porClasse = CLASSES.map(([k, nome]) => [nome, lista.filter(p => p.classe === k).length, k]).filter(([, n]) => n);
    const maiorClasse = Math.max(...porClasse.map(([, n]) => n));
    const barras = porClasse
      .map(([nome, n, k]) => {
        const cor = k === 'verbo' ? 'var(--verbo)' : k === 'adjetivo' ? 'var(--adjetivo)' : k === 'substantivo' ? 'var(--der)' : 'var(--outro)';
        return `<li><span>${nome}</span><span class="barra"><i style="width:${(n / maiorClasse) * 100}%;background:${cor}"></i></span><b>${n}</b></li>`;
      }).join('');
    const subs = lista.filter(p => p.classe === 'substantivo');
    const generos = ['m', 'f', 'n'].map(g => [g, subs.filter(p => p.genero === g).length]);
    const maiorGenero = Math.max(1, ...generos.map(([, n]) => n));
    const duvidas = lista.filter(p => !p.confirmado);
    const pendentes = lista.filter(p => p.pendente);
    const recentes = [...lista].sort((a, b) => (b.criada || '').localeCompare(a.criada || '')).slice(0, 8);
    const conexoes = [...Cerebro.conexoes().values()].reduce((s, l) => s + l.length, 0) / 2;

    const avisoPasta = Pasta.situacao() === 'ligada' ? '' : `<div class="aviso-caixa">${avisoSemCofrinho()}</div>`;

    return `<h2 class="resumo-titulo">Seu vocabulário</h2>
      <p class="significado resumo-sub">${total} palavras e ${conexoes} conexões entre elas.</p>
      ${avisoPasta}
      <div class="bloco"><h3>Por classe</h3><ul class="resumo-lista">${barras}</ul></div>
      ${subs.length ? `<div class="bloco"><h3>Artigos</h3><ul class="resumo-lista">${generos.map(([g, n]) => `<li><span class="${g} resumo-artigo">${ARTIGO[g]}</span><span class="barra"><i class="bg-${g}" style="width:${(n / maiorGenero) * 100}%"></i></span><b>${n}</b></li>`).join('')}</ul></div>` : ''}
      ${pendentes.length ? `<div class="aviso-caixa"><strong>${pendentes.length} catalogadas sem internet.</strong> <button type="button" class="botao-fantasma botao-pequeno" data-acao="buscar-pendentes">Buscar no dicionário agora</button></div>` : ''}
      ${duvidas.length ? `<div class="bloco"><h3>Para conferir (${duvidas.length})</h3><div class="chips">${duvidas.slice(0, 30).map(p => `<button type="button" class="chip" data-ir="${p.id}">${esc(p.lemma)}</button>`).join('')}</div></div>` : ''}
      <div class="bloco"><h3>Últimas que entraram</h3><div class="chips">${recentes.map(p => `<button type="button" class="chip" data-ir="${p.id}">${artigoDe(p)} ${esc(p.lemma)}</button>`).join('')}</div></div>`;
  }

  // ---------- relatório depois de catalogar ----------

  function mostrarRelatorio(r) {
    const el = $('#relatorio');
    const chip = p => `<button type="button" class="chip" data-ir="${p.id}">${artigoDe(p)} ${lemaHtml(p)}${p.traducao ? ` <small>${esc(p.traducao.split(',')[0])}</small>` : ''}</button>`;
    const partes = [];
    if (r.novas.length) partes.push(`<div class="chips">${r.novas.map(chip).join('')}</div>`);
    if (r.semConexao) partes.push(`<p class="linha-aviso">Sem conexão com o dicionário: classifiquei pelas regras. Quando a internet voltar, peça para buscar de novo no painel ao lado.</p>`);
    for (const a of r.artigoErrado) {
      partes.push(`<p class="linha-aviso">Atenção ao artigo: é <strong class="${a.certo}">${ARTIGO[a.certo]} ${esc(a.lemma)}</strong>, não ${esc(a.escrito)}.</p>`);
    }
    if (r.formas.length) partes.push(`<p>Guardei a forma do dicionário: ${r.formas.map(p => `${esc(p.vinhaDe)} → <strong>${esc(p.lemma)}</strong>`).join(', ')}.</p>`);
    if (r.aConfirmar.length && !r.semConexao) partes.push(`<p class="linha-aviso">Não achei no dicionário: ${r.aConfirmar.map(p => esc(p.lemma)).join(', ')}. Ficaram como palpite (ponto laranja), confira.</p>`);
    if (r.repetidas.length) partes.push(`<p>Já estavam no cérebro: ${r.repetidas.map(x => x.vinhaDe ? `${esc(x.vinhaDe)} (= ${esc(x.palavra.lemma)})` : esc(x.palavra.lemma)).join(', ')}.</p>`);
    for (const n of r.negadas || []) {
      partes.push(`<p class="linha-negada">Não achei <strong>${esc(n.texto)}</strong>. ${n.sugestoes.length
        ? `Não é ${n.sugestoes.map(s => botaoSugestao(n, s)).join(' ou ')}?`
        : 'Nenhuma palavra parecida no dicionário.'} <span class="dica">Ficou nas palavras negadas.</span></p>`);
    }

    const titulo = r.novas.length
      ? `${r.novas.length} ${r.novas.length === 1 ? 'palavra nova catalogada' : 'palavras novas catalogadas'}`
      : r.negadas?.length ? 'Não reconheci' : 'Nada novo desta vez';
    el.innerHTML = `<div class="relatorio-topo"><h2>${titulo}</h2><button type="button" class="fechar" data-acao="fechar-relatorio" aria-label="Fechar">×</button></div>${partes.join('')}`;
    el.hidden = false;
  }

  function botaoSugestao(n, s) {
    const art = s.classe === 'substantivo' && s.genero ? `<span class="art ${s.genero}">${ARTIGO[s.genero]}</span> ` : '';
    return `<button type="button" class="chip sugestao" data-aceitar="${n.id}" data-lemma="${esc(s.lemma)}">${art}${esc(s.lemma)}${s.traducao ? ` <small>${esc(s.traducao)}</small>` : ''}</button>`;
  }

  // ---------- palavras negadas ----------
  // Bloco à parte: não é galho da árvore, não entra na rede, nas conexões nem na contagem.

  let negadasAberto = lerLocal('wortbaum-negadas-aberto', true);

  function desenharNegadas() {
    const el = $('#negadas');
    const lista = Cerebro.negadas();
    el.hidden = visao !== 'arvore' || !lista.length;
    if (!lista.length) { el.innerHTML = ''; return; }
    const itens = [...lista].sort((a, b) => (b.criada || '').localeCompare(a.criada || '')).map(n => `
      <li data-negada="${n.id}">
        <input class="negada-texto" value="${esc(n.texto)}" spellcheck="false" autocomplete="off" aria-label="Corrigir ${esc(n.texto)}" title="Corrija e aperte Enter">
        <div class="negada-sugestoes">${n.sugestoes?.length
          ? `<span>Não é</span> ${n.sugestoes.map(s => botaoSugestao(n, s)).join('<span>ou</span>')}<span>?</span>`
          : `<span class="dica">${n.semBusca ? 'Procurando palavras parecidas…' : 'Nada parecido no dicionário.'}</span>`}</div>
        <div class="negada-acoes">
          <button type="button" class="botao-fantasma botao-pequeno" data-negada-acao="guardar" title="Guardar na árvore mesmo sem o dicionário (gíria, nome próprio)">Guardar assim</button>
          <button type="button" class="fechar" data-negada-acao="excluir" aria-label="Excluir ${esc(n.texto)}">×</button>
        </div>
      </li>`).join('');
    el.innerHTML = `<details${negadasAberto ? ' open' : ''}>
      <summary><span class="galho-nome">Palavras negadas</span><span class="galho-conta">${lista.length} · fora da contagem</span></summary>
      <p class="dica">O dicionário não reconheceu estas. Aceite uma sugestão, corrija a grafia e aperte Enter, guarde assim mesmo ou exclua.</p>
      <ul class="negadas-lista">${itens}</ul>
    </details>`;
  }

  function corrigirNegada(id, texto) {
    if (!texto.trim()) return;
    enfileirar(() => Cerebro.corrigirNegada(id, texto, f => progresso(Math.max(.05, f))));
  }

  // ---------- ações ----------

  function progresso(fracao) {
    const el = $('#progresso');
    el.hidden = fracao == null;
    el.firstElementChild.style.width = ((fracao || 0) * 100) + '%';
  }

  // A caixa esvazia na hora do Enter, para já dar para digitar a próxima;
  // os envios entram em fila e são catalogados um depois do outro.
  let filaCatalogar = Promise.resolve();
  function enfileirar(tarefa, aoFalhar) {
    filaCatalogar = filaCatalogar.then(async () => {
      progresso(.05);
      try {
        mostrarRelatorio(await tarefa());
        tudo();
      } catch (e) {
        aoFalhar?.();
        alert('Não consegui catalogar: ' + e.message);
      } finally {
        setTimeout(() => progresso(null), 300);
      }
    });
  }

  function catalogar() {
    const caixa = $('#texto');
    const texto = caixa.value;
    caixa.focus();
    if (!texto.trim()) return;
    // Sem lugar de verdade para gravar, não aceita palavra: foi assim que tudo se perdeu
    // (só no cache do navegador). O texto fica na caixa.
    if (Pasta.situacao() !== 'ligada') {
      const rel = $('#relatorio');
      rel.innerHTML = `<p class="linha-aviso"><strong>Não guardei nada.</strong> ${avisoSemCofrinho()}</p>`;
      rel.hidden = false;
      return;
    }
    caixa.value = '';
    enfileirar(
      () => Cerebro.catalogar(texto, f => progresso(Math.max(.05, f))),
      () => { caixa.value = texto + (caixa.value ? ', ' + caixa.value : ''); },
    );
  }

  async function buscarDeNovo(ids) {
    progresso(.05);
    try {
      const achadas = await Cerebro.buscarDeNovo(ids, f => progresso(Math.max(.05, f)));
      if (!achadas && ids.length === 1) alert('O dicionário ainda não achou essa palavra. Se tiver erro de digitação, exclua e escreva de novo.');
    } catch {
      alert('Sem conexão com o Wiktionary agora. Tente de novo mais tarde.');
    } finally {
      progresso(null);
      tudo();
    }
  }

  function ouvir(p) {
    const falar = () => {
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance((p.classe === 'substantivo' && p.genero ? ARTIGO[p.genero] + ' ' : '') + p.lemma);
      u.lang = 'de-DE';
      u.rate = .9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    };
    if (!p.audio) return falar();
    const som = $('#som');
    som.src = Wiktionary.linkAudio(p.audio);
    som.play().catch(falar);
  }

  function escolher(id) {
    selecionado = id;
    desenharFicha();
    document.querySelectorAll('.folha[aria-current="true"]').forEach(b => b.setAttribute('aria-current', 'false'));
    document.querySelector(`.folha[data-id="${id}"]`)?.setAttribute('aria-current', 'true');
    if (visao === 'rede') Rede.marcar(id);
    if (window.matchMedia('(min-width: 981px)').matches) $('#ficha').scrollTop = 0;
  }

  function mudarVisao(v) {
    visao = v;
    document.querySelectorAll('.aba').forEach(a => a.setAttribute('aria-selected', a.dataset.visao === v));
    $('#arvore').hidden = v !== 'arvore';
    $('#rede').hidden = v !== 'rede';
    $('#treino').hidden = v !== 'treino';
    $('#agrupar').hidden = v !== 'arvore';
    $('#busca').hidden = v === 'treino';
    desenharNegadas();
    if (v === 'treino') Treino.abrir(Cerebro.palavras);
    if (v === 'rede') {
      Rede.carregar(Cerebro.palavras(), Cerebro.conexoes(), PLURAL_CLASSE);
      Rede.medir();
      Rede.marcar(selecionado);
    }
  }

  function tudo() {
    contagem();
    desenharArvore();
    desenharNegadas();
    desenharFicha();
    if (visao === 'rede') {
      Rede.carregar(Cerebro.palavras(), Cerebro.conexoes(), PLURAL_CLASSE);
      Rede.marcar(selecionado);
    }
  }

  // ---------- eventos ----------

  $('#form-escrever').addEventListener('submit', e => { e.preventDefault(); catalogar(); });
  $('#texto').addEventListener('keydown', e => {
    // Enter envia; Shift+Enter quebra linha. Colar uma lista com várias linhas continua funcionando.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); catalogar(); }
  });

  $('#busca').addEventListener('input', e => {
    busca = normalizar(e.target.value.trim());
    desenharArvore();
  });
  $('#busca').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const achada = ordenar(Cerebro.palavras().filter(combina))[0];
    if (achada) escolher(achada.id);
  });

  $('#agrupar-por').addEventListener('change', e => { agruparPor = e.target.value; desenharArvore(); });
  document.querySelectorAll('.aba').forEach(a => a.addEventListener('click', () => mudarVisao(a.dataset.visao)));

  // Lembra quais galhos ficaram abertos (só fora da busca, que abre tudo).
  $('#arvore').addEventListener('toggle', e => {
    const g = e.target.closest?.('.galho');
    if (!g || busca) return;
    abertos[g.dataset.chave] = g.open;
    gravarLocal('wortbaum-abertos', abertos);
  }, true);

  document.addEventListener('click', e => {
    const aceitar = e.target.closest('[data-aceitar]');
    if (aceitar) {
      corrigirNegada(aceitar.dataset.aceitar, aceitar.dataset.lemma);
      return;
    }
    const acaoNegada = e.target.closest('[data-negada-acao]');
    if (acaoNegada) {
      const id = acaoNegada.closest('[data-negada]').dataset.negada;
      if (acaoNegada.dataset.negadaAcao === 'excluir') Cerebro.removerNegada(id);
      else {
        const p = Cerebro.guardarNegada(id);
        if (p) selecionado = p.id;
      }
      tudo();
      return;
    }
    const folha = e.target.closest('[data-id], [data-ir]');
    if (folha && !e.target.closest('[data-soltar]')) {
      escolher(folha.dataset.id || folha.dataset.ir);
      return;
    }
    const soltar = e.target.closest('[data-soltar]');
    if (soltar && selecionado) {
      Cerebro.desligar(selecionado, soltar.dataset.soltar);
      desenharFicha();
      return;
    }
    const acao = e.target.closest('[data-acao]')?.dataset.acao;
    const p = selecionado && Cerebro.porId(selecionado);
    if (acao === 'fechar') { selecionado = null; tudo(); }
    else if (acao === 'fechar-relatorio') $('#relatorio').hidden = true;
    else if (acao === 'ouvir' && p) ouvir(p);
    else if (acao === 'buscar' && p) buscarDeNovo([p.id]);
    else if (acao === 'pasta') cliquePasta();
    else if (acao === 'buscar-pendentes') buscarDeNovo(Cerebro.palavras().filter(q => q.pendente).map(q => q.id));
    else if (acao === 'excluir' && p && confirm(`Excluir “${p.lemma}” do cérebro?`)) {
      Cerebro.remover(p.id);
      selecionado = null;
      tudo();
    }
  });

  $('#negadas').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('.negada-texto')) return;
    e.preventDefault();
    corrigirNegada(e.target.closest('[data-negada]').dataset.negada, e.target.value);
  });
  $('#negadas').addEventListener('toggle', e => {
    negadasAberto = e.target.open;
    gravarLocal('wortbaum-negadas-aberto', negadasAberto);
  }, true);

  // ---------- teclado de ä ö ü ß ----------
  // Escreve no último campo de texto usado, sem tirar o cursor de lá.

  let alvoTeclado = $('#texto');
  document.addEventListener('focusin', e => {
    if (e.target.matches('textarea, input[type="search"], input:not([type]), input[type="text"]')) alvoTeclado = e.target;
  });
  // Vale para todo teclado da página (o da caixa e o do Treino, que traz data-alvo).
  document.addEventListener('mousedown', e => { if (e.target.closest('.teclado [data-tecla]')) e.preventDefault(); });
  document.addEventListener('click', e => {
    const tecla = e.target.closest('.teclado [data-tecla]');
    if (!tecla) return;
    const fixo = tecla.closest('[data-alvo]') && document.querySelector(tecla.closest('[data-alvo]').dataset.alvo);
    const campo = fixo || (alvoTeclado && document.contains(alvoTeclado) ? alvoTeclado : $('#texto'));
    if (campo.readOnly) return;
    campo.focus();
    campo.setRangeText(tecla.dataset.tecla, campo.selectionStart, campo.selectionEnd, 'end');
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Edição na ficha: texto salva enquanto digita; classe e artigo redesenham a ficha.
  $('#ficha').addEventListener('input', e => {
    const campo = e.target.dataset.campo;
    if (!campo || !selecionado || e.target.tagName === 'SELECT') return;
    const valor = campo === 'temas'
      ? e.target.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)
      : e.target.value;
    Cerebro.atualizar(selecionado, { [campo]: valor });
    contagem();
    desenharArvore();
  });
  $('#ficha').addEventListener('change', e => {
    const campo = e.target.dataset.campo;
    if (e.target.tagName !== 'SELECT' || !campo || !selecionado) return;
    const mudancas = { [campo]: e.target.value || null, confirmado: true };
    if (campo === 'genero') mudancas.generoCerto = !!e.target.value;
    Cerebro.atualizar(selecionado, mudancas);
    tudo();
  });

  $('#exportar').addEventListener('click', () => {
    const blob = new Blob([Cerebro.exportar()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `wortbaum-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importar').addEventListener('change', async e => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    try {
      const n = Cerebro.importar(await arquivo.text());
      alert(n ? `${n} palavras importadas.` : 'Todas as palavras desse arquivo já estavam aqui.');
      tudo();
    } catch (erro) {
      alert('Não consegui ler esse arquivo: ' + erro.message);
    }
    e.target.value = '';
  });

  $('#tema').addEventListener('click', () => {
    const atual = document.documentElement.dataset.theme
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const novo = atual === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = novo;
    gravarLocal('wortbaum-tema', novo);
    Rede.lerCores();
  });
  const temaSalvo = lerLocal('wortbaum-tema', null);
  if (temaSalvo) document.documentElement.dataset.theme = temaSalvo;

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && selecionado && !e.target.closest('input, textarea, select')) { selecionado = null; tudo(); }
  });

  // ---------- pasta no PC ----------

  const ICONE_PASTA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const ICONE_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  // Por que não está gravando, e o que fazer. Vale para o aviso do painel e para o bloqueio da caixa.
  function avisoSemCofrinho() {
    const s = Pasta.situacao();
    if (Pasta.servidor()) {
      return 'O Wortbaum perdeu contato com o servidor que grava no cofrinho. Abra o atalho <b>Wortbaum</b> da Área de Trabalho de novo e clique em <button type="button" class="botao-fantasma botao-pequeno" data-acao="pasta">Reconectar</button>';
    }
    if (s === 'sem-permissao') {
      return 'A pasta está desconectada. <button type="button" class="botao-fantasma botao-pequeno" data-acao="pasta">Reconectar</button>';
    }
    return 'Este Wortbaum foi aberto sem o atalho, então as palavras não iriam para o cofrinho. Feche esta aba e abra pelo atalho <b>Wortbaum</b> da Área de Trabalho.';
  }

  function desenharPasta() {
    const b = $('#pasta');
    const s = Pasta.situacao();
    b.hidden = false;
    b.className = 'botao-fantasma pasta ' + s;
    if (s === 'ligada' && Pasta.servidor()) {
      b.innerHTML = `${ICONE_OK}<span>Salvo no <b>cofrinho</b></span>`;
      b.title = 'Tudo gravado em Areas/Intercambio-Alemanha/Wortbaum/palavras.json, com uma cópia por dia em copias/.';
    } else if (Pasta.servidor()) {
      b.innerHTML = `${ICONE_PASTA}<span>Reconectar ao <b>cofrinho</b></span>`;
      b.title = 'O servidor fechou. Abra o atalho Wortbaum de novo e clique aqui; o que ficou pendente entra no arquivo.';
    } else if (s === 'ligada') {
      b.innerHTML = `${ICONE_OK}<span>Salvo em <b>${esc(Pasta.nome())}</b></span>`;
      b.title = 'Tudo gravado em palavras.json nessa pasta. Clique para trocar de pasta.';
    } else if (s === 'sem-permissao') {
      b.innerHTML = `${ICONE_PASTA}<span>Reconectar à pasta <b>${esc(Pasta.nome())}</b></span>`;
      b.title = 'O navegador pede licença de novo para gravar na pasta.';
    } else if (s === 'nenhuma') {
      b.innerHTML = `${ICONE_PASTA}<span>Guardar numa pasta do PC</span>`;
      b.title = 'Escolha uma pasta: as palavras passam a ficar num arquivo lá.';
    } else {
      b.innerHTML = '<span>Este navegador não grava em pasta</span>';
      b.title = 'Abra no Chrome ou no Edge para guardar num arquivo do PC. Até lá, use Exportar.';
    }
  }

  async function cliquePasta() {
    const s = Pasta.situacao();
    try {
      if (Pasta.servidor()) {
        if (s === 'sem-permissao') await Cerebro.reconectarPasta();
      } else if (s === 'sem-permissao') await Cerebro.reconectarPasta();
      else if (s === 'nenhuma') await Cerebro.escolherPasta();
      else if (s === 'ligada' && confirm(`As palavras estão sendo gravadas em "${Pasta.nome()}". Trocar de pasta?`)) await Cerebro.escolherPasta();
      else if (s === 'sem-suporte') alert('Este navegador não deixa sites gravarem numa pasta. Abra o index.html no Chrome ou no Edge.');
    } catch (e) {
      if (e.name !== 'AbortError') alert('Não consegui usar essa pasta: ' + e.message);
    }
    desenharPasta();
    tudo();
  }

  $('#pasta').addEventListener('click', cliquePasta);
  Cerebro.aoGravar(desenharPasta);

  Rede.iniciar($('#tela'), escolher);
  Treino.ligar($('#treino'));
  $('#rede-grupos').addEventListener('change', e => Rede.alternar('grupos', e.target.checked));
  $('#rede-soltas').addEventListener('change', e => Rede.alternar('soltas', e.target.checked));
  $('#rede-ajustar').addEventListener('click', () => Rede.ajustar());
  Cerebro.carregar()
    .catch(e => alert('O palavras.json da pasta não pôde ser lido, então não mexi nele. Suas palavras estão no navegador até resolver.\n\n' + e.message))
    .finally(() => {
      desenharPasta();
      tudo();
      // Negadas sem sugestão (vindas de antes, ou de quando a busca falhou) procuram agora.
      Cerebro.sugerirPendentes().then(achou => { if (achou) desenharNegadas(); }).catch(() => {});
    });
})();
