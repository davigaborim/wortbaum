// A rede, no jeito do grafo do Obsidian: física de forças (d3-force, em
// js/vendor), nós de grupo que funcionam como as tags de lá (Wortschatz →
// Substantivos → der → palavras; temas como #comida), e as conexões entre
// palavras cruzando de um aglomerado para outro.

const Rede = (() => {
  const ARTIGO = { m: 'der', f: 'die', n: 'das', pl: 'die (pl.)' };
  const TIPO_VERBO = p => p.verbo?.modal ? 'modais' : p.verbo?.irregular ? 'irregulares' : p.verbo?.irregular === false ? 'regulares' : null;

  let tela, ctx, aoEscolher;
  let nos = [], fios = [], vizinhos = new Map();
  let sim = null;
  let vista = { x: 0, y: 0, k: 1 };
  let largura = 0, altura = 0, dpr = 1;
  let sobre = null, escolhido = null, arrastado = null;
  let cores = {};
  let opcoes = { grupos: true, soltas: true };
  let ultimo = null; // últimos dados recebidos, para remontar ao ligar/desligar opções
  const posicoes = new Map();

  function lerCores() {
    const css = getComputedStyle(document.documentElement);
    const v = n => css.getPropertyValue(n).trim();
    cores = {
      m: v('--der'), f: v('--die'), n: v('--das'), pl: v('--plural'),
      verbo: v('--verbo'), adjetivo: v('--adjetivo'), outro: v('--outro'),
      tinta: v('--tinta'), tinta2: v('--tinta-2'), tinta3: v('--tinta-3'), fio: v('--fio'), ramo: v('--ramo'), foco: v('--foco'), fundo: v('--superficie'),
    };
  }

  function corDe(n) {
    if (n.hub) return cores[n.corChave] || cores.tinta;
    const p = n.p;
    if (p.classe === 'substantivo') return cores[p.genero] || cores.outro;
    if (p.classe === 'verbo') return cores.verbo;
    if (p.classe === 'adjetivo') return cores.adjetivo;
    return cores.outro;
  }

  // ---------- montar o grafo ----------

  function montar(palavras, conexoes, nomesClasse) {
    const ns = [];
    const ls = [];
    const hubs = new Map();
    const hub = (id, rotulo, corChave, pai) => {
      if (!hubs.has(id)) {
        const h = { id, rotulo, corChave, hub: true };
        hubs.set(id, h);
        ns.push(h);
        if (pai) ls.push({ source: pai, target: h, tipo: 'estrutura' });
      }
      return hubs.get(id);
    };

    const raiz = opcoes.grupos && palavras.length ? hub('h:raiz', 'Wortschatz', 'tinta', null) : null;
    const porId = new Map();
    for (const p of palavras) {
      const n = { id: p.id, p, rotulo: p.lemma };
      ns.push(n);
      porId.set(p.id, n);
      if (!raiz) continue;
      const corClasse = ['verbo', 'adjetivo'].includes(p.classe) ? p.classe : p.classe === 'substantivo' ? 'tinta' : 'outro';
      const classe = hub('h:' + p.classe, nomesClasse[p.classe] || p.classe, corClasse, raiz);
      let dono = classe;
      if (p.classe === 'substantivo' && p.genero) dono = hub('h:s:' + p.genero, ARTIGO[p.genero], p.genero, classe);
      if (p.classe === 'verbo' && TIPO_VERBO(p)) dono = hub('h:v:' + TIPO_VERBO(p), TIPO_VERBO(p), 'verbo', classe);
      ls.push({ source: dono, target: n, tipo: 'grupo' });
      for (const t of p.temas || []) ls.push({ source: hub('h:t:' + t, '#' + t, 'foco', raiz), target: n, tipo: 'tema' });
    }
    for (const [id, lista] of conexoes) {
      for (const c of lista) {
        if (id < c.id && porId.has(c.id)) ls.push({ source: porId.get(id), target: porId.get(c.id), tipo: c.tipo });
      }
    }

    const grau = new Map();
    for (const l of ls) for (const n of [l.source, l.target]) grau.set(n, (grau.get(n) || 0) + 1);
    const visiveis = opcoes.soltas ? ns : ns.filter(n => n.hub || ls.some(l => (l.source === n || l.target === n) && l.tipo !== 'grupo' && l.tipo !== 'tema'));
    const conjunto = new Set(visiveis);
    const fiosVisiveis = ls.filter(l => conjunto.has(l.source) && conjunto.has(l.target));

    for (const n of visiveis) {
      const g = grau.get(n) || 0;
      n.r = n.hub ? Math.min(16, 6 + Math.sqrt(g) * 1.3) : Math.min(11, 3.5 + Math.sqrt(g) * 1.4);
    }
    return { ns: visiveis, ls: fiosVisiveis };
  }

  // ---------- carregar e simular ----------

  function iniciar(elemento, escolher) {
    tela = elemento;
    ctx = tela.getContext('2d');
    aoEscolher = escolher;
    new ResizeObserver(medir).observe(tela);
    ligarGestos();
  }

  function medir() {
    const r = tela.getBoundingClientRect();
    if (!r.width) return;
    dpr = window.devicePixelRatio || 1;
    const primeiraVez = !largura;
    largura = r.width;
    altura = r.height;
    tela.width = r.width * dpr;
    tela.height = r.height * dpr;
    if (primeiraVez && nos.length) ajustar(false);
    desenhar();
  }

  function carregar(palavras, conexoes, nomesClasse) {
    ultimo = [palavras, conexoes, nomesClasse];
    lerCores();
    const { ns, ls } = montar(palavras, conexoes, nomesClasse);

    // Quem já existia fica onde estava; quem é novo nasce perto do seu grupo.
    let novos = 0;
    for (const n of ns) {
      const antes = posicoes.get(n.id);
      if (antes) { n.x = antes.x; n.y = antes.y; n.vx = antes.vx; n.vy = antes.vy; continue; }
      novos++;
      const dono = ls.find(l => l.target === n)?.source;
      const base = dono && posicoes.get(dono.id);
      if (base) { n.x = base.x + (Math.random() - .5) * 40; n.y = base.y + (Math.random() - .5) * 40; }
    }
    const primeiraVez = posicoes.size === 0;
    nos = ns;
    fios = ls;
    vizinhos = new Map(nos.map(n => [n, new Set()]));
    for (const l of fios) { vizinhos.get(l.source).add(l.target); vizinhos.get(l.target).add(l.source); }
    if (escolhido) escolhido = nos.find(n => n.id === escolhido.id) || null;

    if (!sim) {
      sim = d3.forceSimulation()
        .force('carga', d3.forceManyBody().strength(n => n.hub ? -380 : -90).distanceMax(800))
        .force('fio', d3.forceLink()
          .distance(l => ({ estrutura: 140, grupo: 52, tema: 110 }[l.tipo] ?? 80))
          .strength(l => ({ estrutura: .5, grupo: .8, tema: .06 }[l.tipo] ?? .22)))
        .force('x', d3.forceX().strength(.035))
        .force('y', d3.forceY().strength(.035))
        .force('colisao', d3.forceCollide(n => n.r + 6))
        .on('tick', () => { for (const n of nos) posicoes.set(n.id, n); desenhar(); });
    }
    sim.nodes(nos);
    sim.force('fio').links(fios);
    montarLegenda();

    if (primeiraVez) {
      // Assenta a rede antes de mostrar, e enquadra.
      sim.alpha(1).stop();
      for (let i = 0; i < 220; i++) sim.tick();
      for (const n of nos) posicoes.set(n.id, n);
      ajustar(false);
      sim.alpha(.15).restart();
    } else {
      sim.alpha(novos ? .5 : .08).restart();
    }
  }

  function montarLegenda() {
    const itens = [['der', 'm'], ['die', 'f'], ['das', 'n'], ['verbo', 'verbo'], ['adjetivo', 'adjetivo'], ['outras', 'outro']];
    const palavras = nos.filter(n => !n.hub).length;
    const ligacoes = fios.filter(l => !['grupo', 'tema', 'estrutura'].includes(l.tipo)).length;
    document.getElementById('legenda').innerHTML =
      itens.map(([nome, k]) => `<span><i style="background:${cores[k]}"></i>${nome}</span>`).join('') +
      `<span>${palavras} palavras · ${ligacoes} conexões</span>`;
  }

  // ---------- câmera ----------

  function ajustar(animar = true) {
    if (!nos.length || !largura) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nos) {
      x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
      x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y);
    }
    const k = Math.max(.15, Math.min(2.2, .88 * Math.min(largura / (x1 - x0 + 80), altura / (y1 - y0 + 80))));
    irPara({ k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k }, animar);
  }

  let animacao = null;
  function irPara(alvo, animar) {
    cancelAnimationFrame(animacao);
    if (!animar || matchMedia('(prefers-reduced-motion: reduce)').matches) { vista = alvo; desenhar(); return; }
    const de = { ...vista };
    const t0 = performance.now();
    const passo = agora => {
      const t = Math.min(1, (agora - t0) / 450);
      const e = 1 - Math.pow(1 - t, 3);
      vista = { k: de.k + (alvo.k - de.k) * e, x: de.x + (alvo.x - de.x) * e, y: de.y + (alvo.y - de.y) * e };
      desenhar();
      if (t < 1) animacao = requestAnimationFrame(passo);
    };
    animacao = requestAnimationFrame(passo);
  }

  const paraMundo = (sx, sy) => [(sx - largura / 2 - vista.x) / vista.k, (sy - altura / 2 - vista.y) / vista.k];

  // ---------- desenho ----------

  function desenhar() {
    if (!ctx || !largura) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, largura, altura);
    ctx.translate(largura / 2 + vista.x, altura / 2 + vista.y);
    ctx.scale(vista.k, vista.k);

    const foco = arrastado || sobre || escolhido;
    const perto = foco ? vizinhos.get(foco) || new Set() : null;
    const k = vista.k;

    // Fios: primeiro todos, apagados; depois os do foco, acesos.
    ctx.lineWidth = 1 / Math.max(k, .6);
    ctx.strokeStyle = cores.fio || cores.ramo;
    ctx.globalAlpha = foco ? .12 : .4;
    ctx.beginPath();
    for (const l of fios) {
      if (foco && (l.source === foco || l.target === foco)) continue;
      ctx.moveTo(l.source.x, l.source.y);
      ctx.lineTo(l.target.x, l.target.y);
    }
    ctx.stroke();
    if (foco) {
      ctx.globalAlpha = .9;
      ctx.strokeStyle = cores.foco;
      ctx.lineWidth = 1.6 / Math.max(k, .6);
      ctx.beginPath();
      for (const l of fios) {
        if (l.source !== foco && l.target !== foco) continue;
        ctx.moveTo(l.source.x, l.source.y);
        ctx.lineTo(l.target.x, l.target.y);
      }
      ctx.stroke();
    }

    // Nós.
    for (const n of nos) {
      const apagado = foco && n !== foco && !perto.has(n);
      ctx.globalAlpha = apagado ? .16 : 1;
      const cor = corDe(n);
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      if (n.corChave === 'foco') {
        // Tema: anel vazado, para não confundir com as cores de gênero.
        ctx.fillStyle = cores.fundo;
        ctx.fill();
        ctx.lineWidth = 2.5 / Math.max(k, .5);
        ctx.strokeStyle = cor;
        ctx.stroke();
        if (n === foco) anel(n, cor, k);
        continue;
      }
      ctx.fill();
      if (n === foco) anel(n, cor, k);
      if (n.hub && n !== foco) {
        ctx.lineWidth = 2 / Math.max(k, .5);
        ctx.strokeStyle = cores.fundo;
        ctx.stroke();
      }
    }

    // Nomes: grupos sempre; palavras aparecem conforme aproxima, ou quando estão perto do foco.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    const fadePalavra = Math.max(0, Math.min(1, (k - .9) / .4));
    for (const n of nos) {
      let alfa = n.hub ? 1 : fadePalavra;
      if (foco) alfa = n === foco || perto.has(n) ? 1 : (n.hub ? .25 : 0);
      if (alfa <= .02) continue;
      // Tamanho fixo na tela: aproximar abre espaço entre os nomes em vez de inflá-los.
      const tam = (n.hub ? 15 : 12) / k;
      ctx.font = n.hub
        ? `600 ${tam}px "Instrument Sans", system-ui, sans-serif`
        : `${n === foco ? 600 : 500} ${tam}px Literata, Georgia, serif`;
      ctx.globalAlpha = alfa;
      const y = n.y + n.r + 3 / k;
      ctx.lineWidth = 3.5 / k;
      ctx.strokeStyle = cores.fundo;
      ctx.strokeText(n.rotulo, n.x, y);
      ctx.fillStyle = n.hub || n === foco ? cores.tinta : cores.tinta2;
      ctx.fillText(n.rotulo, n.x, y);
    }
    ctx.globalAlpha = 1;
  }

  // Foco: anel de 2 px na tela, afastado do nó por uma folga da cor do fundo.
  function anel(n, cor, k) {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r + 4 / k, 0, Math.PI * 2);
    ctx.lineWidth = 2 / k;
    ctx.strokeStyle = cor;
    ctx.stroke();
  }

  // ---------- gestos ----------

  function noEm(sx, sy) {
    const [wx, wy] = paraMundo(sx, sy);
    let melhor = null, dist = Infinity;
    for (const n of nos) {
      const d = Math.hypot(n.x - wx, n.y - wy) - n.r;
      if (d < dist) { dist = d; melhor = n; }
    }
    return dist * vista.k < 6 ? melhor : null;
  }

  function ligarGestos() {
    let gesto = null;
    const pos = e => { const r = tela.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    tela.addEventListener('pointerdown', e => {
      const [sx, sy] = pos(e);
      tela.setPointerCapture(e.pointerId);
      const n = noEm(sx, sy);
      gesto = { sx, sy, vx: vista.x, vy: vista.y, no: n, moveu: false };
      if (n) {
        arrastado = n;
        n.fx = n.x; n.fy = n.y;
        sim.alphaTarget(.25).restart();
      }
      tela.classList.add('arrastando');
    });

    tela.addEventListener('pointermove', e => {
      const [sx, sy] = pos(e);
      if (gesto) {
        if (Math.abs(sx - gesto.sx) + Math.abs(sy - gesto.sy) > 3) gesto.moveu = true;
        if (gesto.no) {
          const [wx, wy] = paraMundo(sx, sy);
          gesto.no.fx = wx; gesto.no.fy = wy;
        } else {
          vista.x = gesto.vx + sx - gesto.sx;
          vista.y = gesto.vy + sy - gesto.sy;
          desenhar();
        }
        return;
      }
      const n = noEm(sx, sy);
      if (n !== sobre) {
        sobre = n;
        tela.style.cursor = n ? 'pointer' : '';
        desenhar();
      }
    });

    const soltar = () => {
      tela.classList.remove('arrastando');
      if (!gesto) return;
      if (gesto.no) {
        gesto.no.fx = null; gesto.no.fy = null;
        sim.alphaTarget(0);
      }
      if (!gesto.moveu) {
        if (gesto.no && !gesto.no.hub) aoEscolher(gesto.no.id);
        else { escolhido = gesto.no; desenhar(); }
      }
      arrastado = null;
      gesto = null;
    };
    tela.addEventListener('pointerup', soltar);
    tela.addEventListener('pointercancel', soltar);
    tela.addEventListener('pointerleave', () => { if (!gesto && sobre) { sobre = null; desenhar(); } });
    tela.addEventListener('dblclick', e => { if (!noEm(...pos(e))) ajustar(); });

    tela.addEventListener('wheel', e => {
      e.preventDefault();
      cancelAnimationFrame(animacao);
      const [sx, sy] = pos(e);
      const [wx, wy] = paraMundo(sx, sy);
      const k = Math.max(.12, Math.min(6, vista.k * Math.exp(-e.deltaY * .0015)));
      vista = { k, x: sx - largura / 2 - wx * k, y: sy - altura / 2 - wy * k };
      desenhar();
    }, { passive: false });
  }

  // ---------- de fora ----------

  function marcar(id) {
    escolhido = id ? nos.find(n => n.id === id) || null : null;
    // Se a palavra escolhida está fora da tela, a câmera vai até ela.
    if (escolhido && largura) {
      const sx = largura / 2 + vista.x + escolhido.x * vista.k;
      const sy = altura / 2 + vista.y + escolhido.y * vista.k;
      if (sx < 40 || sy < 40 || sx > largura - 40 || sy > altura - 40) {
        const k = Math.max(vista.k, 1.1);
        irPara({ k, x: -escolhido.x * k, y: -escolhido.y * k }, true);
        return;
      }
    }
    desenhar();
  }

  function alternar(nome, valor) {
    opcoes[nome] = valor;
    if (ultimo) carregar(...ultimo);
  }

  return { iniciar, carregar, marcar, medir, ajustar, alternar, lerCores: () => { lerCores(); montarLegenda(); desenhar(); } };
})();
