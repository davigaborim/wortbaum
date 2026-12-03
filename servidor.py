"""Servidor local do Wortbaum: serve o app e grava as palavras direto no cofrinho.

    pythonw servidor.py          sobe o servidor (ou reaproveita o que já roda) e abre o Chrome
    python  servidor.py --sem-abrir

As palavras ficam em cofrinho/Areas/Intercambio-Alemanha/Wortbaum/palavras.json,
com uma cópia por dia em copias/. O navegador não guarda nada que importe.
Só biblioteca padrão. Escuta só em 127.0.0.1.
"""

import json
import os
import socket
import subprocess
import sys
import webbrowser
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORTA = 8765
APP = Path(__file__).resolve().parent
COFRINHO = APP.parent.parent  # codigos/wortbaum -> cofrinho
DADOS = COFRINHO / "Areas" / "Intercambio-Alemanha" / "Wortbaum"
ARQUIVO = DADOS / "palavras.json"
CHROME = [
    Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
]
HOSTS = {f"127.0.0.1:{PORTA}", f"localhost:{PORTA}"}


def gravar_atomico(destino: Path, texto: str) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    temp = destino.with_suffix(".tmp")
    temp.write_text(texto, encoding="utf-8")
    os.replace(temp, destino)


class Pedido(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP), **kwargs)

    def log_message(self, *args):  # pythonw não tem console
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def host_valido(self) -> bool:
        # Bloqueia DNS rebinding: só aceita quem chamou pelo nome local.
        return self.headers.get("Host", "") in HOSTS

    def responder(self, codigo: int, corpo: dict) -> None:
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_GET(self):
        if not self.host_valido():
            return self.responder(403, {"erro": "host"})
        if self.path.startswith("/api/estado"):
            return self.responder(200, {"app": "wortbaum", "pasta": str(DADOS), "existe": ARQUIVO.exists()})
        if self.path.startswith("/api/palavras"):
            if not ARQUIVO.exists():
                return self.responder(404, {"erro": "ainda sem palavras.json"})
            dados = ARQUIVO.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)
            return
        if self.path.startswith("/servidor.py"):
            return self.responder(404, {"erro": "não"})
        super().do_GET()

    def do_PUT(self):
        if not self.host_valido():
            return self.responder(403, {"erro": "host"})
        if not self.path.startswith("/api/palavras"):
            return self.responder(404, {"erro": "caminho"})
        tamanho = int(self.headers.get("Content-Length", 0))
        texto = self.rfile.read(tamanho).decode("utf-8")
        try:
            dados = json.loads(texto)
            if not isinstance(dados.get("palavras"), list):
                raise ValueError("sem lista de palavras")
        except (ValueError, AttributeError) as e:
            return self.responder(400, {"erro": f"não gravei: {e}"})
        gravar_atomico(ARQUIVO, texto)
        gravar_atomico(DADOS / "copias" / f"palavras-{date.today().isoformat()}.json", texto)
        self.responder(200, {"ok": True, "palavras": len(dados["palavras"])})


def ja_rodando() -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORTA)) == 0


def abrir_chrome() -> None:
    url = f"http://localhost:{PORTA}/"
    for caminho in CHROME:
        if caminho.exists():
            subprocess.Popen([str(caminho), url])
            return
    webbrowser.open(url)


def main() -> None:
    abrir = "--sem-abrir" not in sys.argv
    if ja_rodando():
        if abrir:
            abrir_chrome()
        return
    servidor = ThreadingHTTPServer(("127.0.0.1", PORTA), Pedido)
    if abrir:
        abrir_chrome()
    servidor.serve_forever()


if __name__ == "__main__":
    main()
