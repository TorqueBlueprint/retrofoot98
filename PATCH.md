# Patches de nomes (estilo editor do Elifoot)

A base de dados do RetroFoot é **100% fictícia**: nenhum jogador tem o nome de um futebolista real.
O gerador evita até coincidências com nomes de jogadores conhecidos (guarda apenas uma "impressão digital" desses nomes em `data/nomes-reservados.json`, não os nomes).

Se quiseres os teus próprios nomes (reais ou inventados), usa um **patch**: um ficheiro de texto que tu editas e que fica só no teu computador.

## 1. Criar o modelo

Na pasta do jogo, abre uma linha de comandos e escreve:

```
node tools/patch.js modelo PT
```

Isto cria `patches/modelo-PT.json` com **todos os clubes e plantéis** do país (PT, BR, EN, ES, IT, DE ou FR).

## 2. Editar

Abre o ficheiro num editor de texto (Bloco de Notas, VS Code...). Cada jogador é uma linha:

```
"POSIÇÃO|Nome|Força|Idade"
```

- **POSIÇÃO**: `G` (guarda-redes), `D` (defesa), `M` (médio) ou `A` (avançado)
- **Força**: 1 a 50 (opcional; sem força, usa a média da divisão)
- **Idade**: opcional

O campo `"nome"` de cada clube muda o nome do clube. A **chave** do clube (o texto antes dos dois pontos) tem de ser o nome original da base, por exemplo `"Felgueiras"`.

Exemplo:

```json
{
  "nome": "O meu patch",
  "paises": {
    "PT": {
      "Felgueiras": {
        "nome": "FC Felgueiras",
        "jogadores": ["G|Zé Luvas|21|29", "D|Tó Muralha|20", "A|Golo Certo|24|23"]
      }
    }
  }
}
```

Clubes ou posições que não estejam no patch são completados com jogadores fictícios.

## 3. Ativar

Guarda o ficheiro como **`data/patch.json`** e confirma que está bem escrito:

```
node tools/patch.js validar
```

- **Mundos novos** passam a usar o patch automaticamente.
- **Mundo já existente** (com o servidor desligado e fora de uma jornada):

```
node tools/patch.js aplicar "Nome do mundo"
```

Mantém os jogadores (força, contratos, valores) e troca só os nomes, posição a posição, do mais forte para o mais fraco. Antes de mudar, guarda uma cópia em `data/state.antes-patch.json`.

## Nota legal

O patch é teu e fica na tua instalação. Se partilhares o jogo, partilha-o **sem** o `data/patch.json` (a base fictícia não tem problemas de direitos). Os patches com nomes reais são da responsabilidade de quem os cria, tal como acontecia com os patches do Elifoot.
