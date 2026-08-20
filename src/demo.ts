/*
 * Amostras usadas só para inspecionar o visual num navegador comum
 * (`npm run dev` sem o Tauri). O bundle de produção descarta este módulo.
 */

export const SAMPLES: Array<[string, string]> = [
  [
    "exemplo.py",
    `import json
from pathlib import Path


class Config:
    """Carrega configuração de um arquivo JSON."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.data: dict = {}

    def load(self) -> dict:
        if not self.path.exists():
            raise FileNotFoundError(f"não encontrado: {self.path}")
        with open(self.path, encoding="utf-8") as fp:
            self.data = json.load(fp)
        return self.data


if __name__ == "__main__":
    cfg = Config(Path("config.json"))
    print(cfg.load())  # 42 itens
`,
  ],
  [
    "exemplo.ts",
    `interface Usuario {
  id: number;
  nome: string;
  ativo: boolean;
}

const BASE = "https://api.exemplo.com";

export async function buscarUsuarios(pagina = 1): Promise<Usuario[]> {
  const resposta = await fetch(BASE + "/usuarios?p=" + pagina);
  if (!resposta.ok) {
    throw new Error("Falhou: " + resposta.status);
  }
  return (await resposta.json()) as Usuario[];
}

// Filtra apenas quem está ativo.
export const ativos = (lista: Usuario[]) => lista.filter((u) => u.ativo);
`,
  ],
  [
    "exemplo.html",
    `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>Página</title>
  </head>
  <body>
    <div class="card" id="app">Olá!</div>
  </body>
</html>
`,
  ],
  [
    "estilo.css",
    `:root {
  --cor-fundo: #1e1e1e;
  --cor-texto: #d4d4d4;
}

.card {
  padding: 16px 24px;
  border-radius: 8px;
  background: var(--cor-fundo);
  color: var(--cor-texto);
  box-shadow: 0 2px 8px rgb(0 0 0 / 40%);
}

@media (max-width: 600px) {
  .card { padding: 12px; }
}
`,
  ],
  [
    "dados.json",
    `{
  "nome": "quickcode",
  "versao": "0.1.0",
  "leve": true,
  "linguagens": ["python", "javascript", "typescript", "html", "css"],
  "limites": { "arquivos": 999, "tamanhoMb": 32 }
}
`,
  ],
  [
    "Programa.cs",
    `using System;
using System.Collections.Generic;

namespace Exemplo
{
    public class Pedido
    {
        public int Id { get; set; }
        public string Cliente { get; set; } = "";

        public decimal Total(IEnumerable<decimal> itens)
        {
            decimal soma = 0m;
            foreach (var item in itens) soma += item;
            return soma;
        }
    }
}
`,
  ],
  [
    "instalar.sh",
    `#!/usr/bin/env bash
set -euo pipefail

DESTINO="\${1:-/opt/app}"
VERSAO="1.4.2"

if [ ! -d "$DESTINO" ]; then
  echo "criando $DESTINO"
  mkdir -p "$DESTINO"
fi

for arquivo in dist/*.tar.gz; do
  tar -xzf "$arquivo" -C "$DESTINO"
done
`,
  ],
  [
    "index.php",
    `<?php

declare(strict_types=1);

class Carrinho
{
    private array $itens = [];

    public function adicionar(string $nome, float $preco): void
    {
        $this->itens[] = ['nome' => $nome, 'preco' => $preco];
    }

    public function total(): float
    {
        return array_sum(array_column($this->itens, 'preco'));
    }
}

$carrinho = new Carrinho();
$carrinho->adicionar('Café', 19.90);
echo $carrinho->total();
`,
  ],
];
