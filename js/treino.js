// Treino: rodada de perguntas com as palavras do cofre que têm tradução.
// Só lê as palavras; não grava nada no palavras.json. A única coisa guardada
// é o último modo escolhido, no localStorage.

const Treino = (() => {
  const ARTIGO = { m: 'der', f: 'die', n: 'das', pl: 'die' };
  const POR_RODADA = 10;

  let el = null;
  let fonte = () => [];
  let modo = lerModo();
  let rodada = null;

  function lerModo() {
    try {
      const m = JSON.parse(localStorage.getItem('wortbaum-treino-modo'));
      if (m && ['de-pt', 'pt-de'].includes(m.direcao) && ['facil', 'dificil'].includes(m.nivel)) return m;
    } catch { /* sem armazenamento */ }
    return { direcao: 'de-pt', nivel: 'facil' };
  }
  function gravarModo() {
    try { localStorage.setItem('wortbaum-treino-modo', JSON.stringify(modo)); } catch { /* segue */ }
  }

  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Compara sem maiúsculas, acentos, pontuação e espaços extras; ä/ö/ü/ß valem ae/oe/ue/ss.
  function normalizar(t) {
    return String(t || '').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // "regra, regulamento; período" → ["regra", "regulamento", "período"]. Marca "(en)" sai.
  function sentidos(p) {
    return String(p.traducao || '').split(/[,;]/)
      .map(s => s.replace(/\((en|pt)\)/gi, '').trim())
      .filter(Boolean);
  }
  const traducaoCurta = p => sentidos(p).slice(0, 3).join(', ');

  function alemao(p) {
    const art = p.classe === 'substantivo' && p.genero ? ARTIGO[p.genero] + ' ' : '';
    const sich = p.classe === 'verbo' && p.verbo?.reflexivo ? 'sich ' : '';
    return art + sich + p.lemma;
  }

  function elegiveis() {
    return fonte().filter(p => p.lemma && sentidos(p).length);
  }

  function embaralhar(lista) {
    const a = [...lista];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Três erradas, de preferência da mesma classe, sem repetir o texto da certa.
  function opcoes(p, todas, texto) {
    const certo = normalizar(texto(p));
    const vistos = new Set([certo]);
    const mesma = embaralhar(todas.filter(q => q !== p && q.classe === p.classe));
    const outras = embaralhar(todas.filter(q => q !== p && q.classe !== p.classe));
    const erradas = [];
    for (const q of [...mesma, ...outras]) {
      const n = normalizar(texto(q));
      if (vistos.has(n)) continue;
      vistos.add(n);
      erradas.push(q);
      if (erradas.length === 3) break;
    }
    return embaralhar([p, ...erradas]);
  }

  // ---------- conferir resposta digitada ----------

  function conferirPortugues(p, resposta) {
    const r = normalizar(resposta);
    if (!r) return { certo: false };
    return { certo: sentidos(p).some(s => normalizar(s) === r) };
  }

  function conferirAlemao(p, resposta) {
    let r = normalizar(resposta);
    if (!r) return { certo: false };
    const lema = normalizar(p.lemma);
    if (p.classe === 'substantivo') {
      const m = r.match(/^(der|die|das|den|dem|des)\s+(.+)$/);
      if (m) {
        if (m[2] !== lema) return { certo: false };
        if (p.genero && m[1] !== ARTIGO[p.genero]) {
          return { certo: false, artigo: `O artigo é ${ARTIGO[p.genero]}, não ${m[1]}.` };
        }
        return { certo: true };
      }
    }
    if (p.classe === 'verbo') r = r.replace(/^sich\s+/, '');
    return { certo: r === lema };
  }

  // ---------- telas ----------

  function abrir(palavras) {
    fonte = palavras;
    if (!rodada || rodada.fim) telaInicio();
  }

  function botaoModo(grupo, valor, rotulo, atual) {
    return `<button type="button" class="treino-opcao-modo" data-grupo="${grupo}" data-valor="${valor}" aria-pressed="${atual === valor}">${rotulo}</button>`;
  }

  function telaInicio() {
    rodada = null;
    const n = elegiveis().length;
    if (n < 4) {
      el.innerHTML = `<div class="treino-cartao"><h2 class="treino-titulo">Treino</h2>
        <p class="treino-texto">O treino precisa de pelo menos 4 palavras com tradução. Hoje há ${n}.</p></div>`;
      return;
    }
    el.innerHTML = `<div class="treino-cartao">
      <h2 class="treino-titulo">Treino</h2>
      <p class="treino-texto">Rodadas de ${Math.min(POR_RODADA, n)} palavras, tiradas das ${n} que têm tradução. Nada é gravado no cofrinho.</p>
      <div class="treino-escolha">
        <span class="treino-rotulo">Sentido</span>
        <div class="treino-segmento" role="group" aria-label="Sentido">
          ${botaoModo('direcao', 'de-pt', 'Alemão → português', modo.direcao)}
          ${botaoModo('direcao', 'pt-de', 'Português → alemão', modo.direcao)}
        </div>
      </div>
      <div class="treino-escolha">
        <span class="treino-rotulo">Nível</span>
        <div class="treino-segmento" role="group" aria-label="Nível">
          ${botaoModo('nivel', 'facil', 'Fácil: 4 opções', modo.nivel)}
          ${botaoModo('nivel', 'dificil', 'Difícil: digitar', modo.nivel)}
        </div>
      </div>
      <button type="button" class="botao treino-comecar" data-treino="comecar">Começar</button>
    </div>`;
  }

  function comecar() {
    const todas = elegiveis();
    const perguntas = embaralhar(todas).slice(0, POR_RODADA);
    rodada = { todas, perguntas, i: 0, acertos: 0, erros: [], respondida: false, fim: false };
    telaPergunta();
  }

  function cabecalho() {
    return `<div class="treino-placar">
      <span>Palavra ${rodada.i + 1} de ${rodada.perguntas.length}</span>
      <span>Acertos <b>${rodada.acertos}</b></span>
    </div>
    <div class="treino-trilho"><i style="width:${(rodada.i / rodada.perguntas.length) * 100}%"></i></div>`;
  }

  function telaPergunta() {
    const p = rodada.perguntas[rodada.i];
    const deParaPt = modo.direcao === 'de-pt';
    const pergunta = deParaPt
      ? `<p class="treino-pergunta alemao" lang="de">${esc(alemao(p))}</p>`
      : `<p class="treino-pergunta">${esc(traducaoCurta(p))}</p>`;
    rodada.respondida = false;

    let corpo;
    if (modo.nivel === 'facil') {
      const texto = deParaPt ? traducaoCurta : alemao;
      rodada.opcoes = opcoes(p, rodada.todas, texto);
      corpo = `<div class="treino-opcoes">${rodada.opcoes.map((q, k) =>
        `<button type="button" class="treino-opcao${deParaPt ? '' : ' alemao'}" data-opcao="${k}"${deParaPt ? '' : ' lang="de"'}><kbd>${k + 1}</kbd><span>${esc(texto(q))}</span></button>`).join('')}</div>`;
    } else {
      corpo = `<form class="treino-digitar" data-treino="form">
        <input type="text" id="treino-resposta" class="treino-campo${deParaPt ? '' : ' alemao'}" autocomplete="off" spellcheck="false"
          ${deParaPt ? '' : 'lang="de"'} placeholder="${deParaPt ? 'Tradução em português' : 'Palavra em alemão, com artigo se for substantivo'}" aria-label="Resposta">
        ${deParaPt ? '' : `<div class="teclado" role="group" aria-label="Letras do alemão" data-alvo="#treino-resposta">
          ${['ä', 'ö', 'ü', 'ß'].map(t => `<button type="button" data-tecla="${t}">${t}</button>`).join('')}
        </div>`}
        <button type="submit" class="botao">Responder</button>
      </form>`;
    }

    el.innerHTML = `<div class="treino-cartao">${cabecalho()}
      ${pergunta}
      <p class="treino-instrucao">${deParaPt ? 'Qual é a tradução?' : 'Como se diz em alemão?'}</p>
      ${corpo}
      <div class="treino-retorno" aria-live="polite"></div>
    </div>`;
    if (modo.nivel === 'dificil') el.querySelector('#treino-resposta').focus({ preventScroll: true });
  }

  function responder(certo, detalhe, dada) {
    if (rodada.respondida) return;
    rodada.respondida = true;
    const p = rodada.perguntas[rodada.i];
    const resposta = modo.direcao === 'de-pt' ? traducaoCurta(p) : alemao(p);
    if (certo) rodada.acertos++;
    else rodada.erros.push({ p, dada });
    const ultima = rodada.i + 1 >= rodada.perguntas.length;
    el.querySelector('.treino-placar b').textContent = rodada.acertos;
    el.querySelector('.treino-retorno').innerHTML = `
      <p class="treino-veredito ${certo ? 'certo' : 'errado'}">${certo
        ? `<b>Certo.</b> <span>${esc(alemao(p))} = ${esc(traducaoCurta(p))}</span>`
        : `<b>Errado.</b> ${detalhe ? esc(detalhe) + ' ' : ''}A resposta é <strong${modo.direcao === 'pt-de' ? ' lang="de"' : ''}>${esc(resposta)}</strong>.`}</p>
      <button type="button" class="botao" data-treino="proxima">${ultima ? 'Ver resultado' : 'Próxima'} <kbd>Enter</kbd></button>`;
    el.querySelector('[data-treino="proxima"]').focus({ preventScroll: true });
  }

  function proxima() {
    rodada.i++;
    if (rodada.i >= rodada.perguntas.length) telaFim();
    else telaPergunta();
  }

  function telaFim() {
    rodada.fim = true;
    const { acertos, perguntas, erros } = rodada;
    const lista = erros.map(({ p, dada }) => `<li>
        <span class="alemao" lang="de">${esc(alemao(p))}</span>
        <span>${esc(traducaoCurta(p))}</span>
        ${dada ? `<small>Sua resposta: ${esc(dada)}</small>` : ''}
      </li>`).join('');
    el.innerHTML = `<div class="treino-cartao">
      <h2 class="treino-titulo">${acertos} de ${perguntas.length} certas</h2>
      ${erros.length
        ? `<p class="treino-texto">Para rever:</p><ul class="treino-erradas">${lista}</ul>`
        : '<p class="treino-texto">Nenhum erro nesta rodada.</p>'}
      <div class="treino-fim-acoes">
        <button type="button" class="botao" data-treino="comecar">Jogar de novo</button>
        <button type="button" class="botao-fantasma" data-treino="inicio">Trocar modo</button>
      </div>
    </div>`;
    el.querySelector('[data-treino="comecar"]').focus({ preventScroll: true });
  }

  // ---------- eventos ----------

  function ligar(elemento) {
    el = elemento;
    el.addEventListener('click', e => {
      const m = e.target.closest('.treino-opcao-modo');
      if (m) {
        modo[m.dataset.grupo] = m.dataset.valor;
        gravarModo();
        el.querySelectorAll(`[data-grupo="${m.dataset.grupo}"]`).forEach(b => b.setAttribute('aria-pressed', b === m));
        return;
      }
      const op = e.target.closest('[data-opcao]');
      if (op && rodada && !rodada.respondida) {
        const escolhida = rodada.opcoes[+op.dataset.opcao];
        const p = rodada.perguntas[rodada.i];
        const certo = escolhida === p;
        el.querySelectorAll('[data-opcao]').forEach(b => {
          b.disabled = true;
          if (rodada.opcoes[+b.dataset.opcao] === p) b.classList.add('certa');
        });
        if (!certo) op.classList.add('errada');
        responder(certo, '', certo ? '' : op.querySelector('span').textContent);
        return;
      }
      const acao = e.target.closest('[data-treino]')?.dataset.treino;
      if (acao === 'comecar') comecar();
      else if (acao === 'inicio') telaInicio();
      else if (acao === 'proxima') proxima();
    });

    el.addEventListener('submit', e => {
      e.preventDefault();
      if (!rodada || rodada.respondida) return;
      const campo = el.querySelector('#treino-resposta');
      const dada = campo.value.trim();
      if (!dada) { campo.focus(); return; }
      const p = rodada.perguntas[rodada.i];
      const r = modo.direcao === 'de-pt' ? conferirPortugues(p, dada) : conferirAlemao(p, dada);
      campo.readOnly = true;
      campo.classList.add(r.certo ? 'certa' : 'errada');
      el.querySelector('.treino-digitar [type="submit"]').disabled = true;
      responder(r.certo, r.artigo || '', r.certo ? '' : dada);
    });

    // No documento, para o 1–4 e o Enter valerem mesmo sem foco dentro do jogo.
    document.addEventListener('keydown', e => {
      if (!rodada || rodada.fim || el.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!el.contains(e.target) && e.target.closest('input, textarea, select')) return;
      if (rodada.respondida && e.key === 'Enter') {
        e.preventDefault();
        proxima();
        return;
      }
      if (!rodada.respondida && modo.nivel === 'facil' && /^[1-4]$/.test(e.key)) {
        el.querySelector(`[data-opcao="${+e.key - 1}"]`)?.click();
      }
    });
  }

  return { ligar, abrir, _normalizar: normalizar, _conferirAlemao: conferirAlemao, _conferirPortugues: conferirPortugues };
})();
