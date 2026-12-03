// Chave-valor no IndexedDB do navegador. Guarda o cache das palavras e a
// referência da pasta escolhida (o navegador deixa guardar a "alça" da pasta).

const Banco = (() => {
  function abrir() {
    return new Promise((ok, erro) => {
      const req = indexedDB.open('wortbaum', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('estado');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    });
  }

  async function ler(chave) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const req = db.transaction('estado').objectStore('estado').get(chave);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    });
  }

  async function gravar(chave, valor) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const tx = db.transaction('estado', 'readwrite');
      tx.objectStore('estado').put(valor, chave);
      tx.oncomplete = () => ok();
      tx.onerror = () => erro(tx.error);
    });
  }

  return { ler, gravar };
})();
