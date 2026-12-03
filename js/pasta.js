// Onde as palavras moram de verdade. Dois jeitos, nesta ordem:
//
// 1. Pelo servidor local (servidor.py, aberto pelo atalho "Wortbaum"): grava
//    direto em cofrinho/Areas/Intercambio-Alemanha/Wortbaum/palavras.json, sem
//    pedir pasta nem permissão. É o jeito normal.
// 2. Por uma pasta do PC escolhida à mão (File System Access API, Chrome e Edge),
//    quando o index.html é aberto por duplo clique. Reserva.
//
// Dentro da pasta, nos dois casos:
//   palavras.json                      tudo, reescrito a cada mudança
//   copias/palavras-AAAA-MM-DD.json    o estado de cada dia, para voltar atrás

const Pasta = (() => {
  const ARQUIVO = 'palavras.json';
  let pasta = null;
  let servidor = false;
  let situacao = 'showDirectoryPicker' in window ? 'nenhuma' : 'sem-suporte';

  async function servidorResponde() {
    if (!location.protocol.startsWith('http')) return false;
    try {
      const r = await fetch('api/estado', { cache: 'no-store' });
      return r.ok && (await r.json()).app === 'wortbaum';
    } catch {
      return false;
    }
  }

  async function iniciar() {
    if (await servidorResponde()) {
      servidor = true;
      situacao = 'ligada';
      return situacao;
    }
    if (situacao === 'sem-suporte') return situacao;
    try {
      pasta = await Banco.ler('pasta');
    } catch {
      pasta = null;
    }
    if (!pasta) return situacao;
    const permissao = await pasta.queryPermission({ mode: 'readwrite' });
    situacao = permissao === 'granted' ? 'ligada' : 'sem-permissao';
    return situacao;
  }

  // Precisam vir de um clique: o navegador só abre o seletor e só pede permissão assim.
  async function escolher() {
    pasta = await window.showDirectoryPicker({ id: 'wortbaum', mode: 'readwrite', startIn: 'documents' });
    await Banco.gravar('pasta', pasta);
    situacao = 'ligada';
  }

  async function reconectar() {
    if (servidor) {
      situacao = (await servidorResponde()) ? 'ligada' : 'sem-permissao';
      return situacao === 'ligada';
    }
    const permissao = await pasta.requestPermission({ mode: 'readwrite' });
    situacao = permissao === 'granted' ? 'ligada' : 'sem-permissao';
    return situacao === 'ligada';
  }

  // Texto do palavras.json, ou null se ainda não existe.
  async function ler() {
    if (servidor) {
      const r = await fetch('api/palavras', { cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('o servidor não leu o palavras.json (' + r.status + ')');
      return r.text();
    }
    try {
      const arquivo = await pasta.getFileHandle(ARQUIVO);
      return await (await arquivo.getFile()).text();
    } catch (e) {
      if (e.name === 'NotFoundError') return null;
      throw e;
    }
  }

  async function gravarEm(dir, nome, texto) {
    const arquivo = await dir.getFileHandle(nome, { create: true });
    const escrita = await arquivo.createWritable();
    await escrita.write(texto);
    await escrita.close();
  }

  async function escrever(texto) {
    if (servidor) {
      const r = await fetch('api/palavras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: texto,
      });
      if (!r.ok) throw new Error('o servidor não gravou (' + r.status + ')');
      return;
    }
    await gravarEm(pasta, ARQUIVO, texto);
    const copias = await pasta.getDirectoryHandle('copias', { create: true });
    const hoje = new Date().toLocaleDateString('sv'); // AAAA-MM-DD no fuso local
    await gravarEm(copias, `palavras-${hoje}.json`, texto);
  }

  // Perdeu acesso no meio do caminho (servidor fechado, pasta apagada, permissão revogada).
  function perdeu() {
    if (pasta || servidor) situacao = 'sem-permissao';
  }

  return {
    iniciar, escolher, reconectar, ler, escrever, perdeu,
    situacao: () => situacao,
    servidor: () => servidor,
    nome: () => (servidor ? 'cofrinho' : pasta?.name || ''),
  };
})();
