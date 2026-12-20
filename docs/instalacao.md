# Publicação e instalação

## Publicação (automática)

- O repositório é `emersonricardo123/teleprompter` (público).
- A cada `git push` na branch `main`, o workflow `.github/workflows/pages.yml`
  publica a pasta `public/` no GitHub Pages.
- Endereço do app: https://emersonricardo123.github.io/teleprompter/
- Página de teste de gravação: https://emersonricardo123.github.io/teleprompter/teste-gravacao/
- Em *Settings → Pages*, a origem precisa estar como **GitHub Actions**.

### Ao alterar o app

O service worker (`public/sw.js`) serve os arquivos do cache primeiro. Ao
mudar qualquer arquivo, aumente `VERSAO` em `sw.js` (ex.: `v1` → `v2`) para os
celulares baixarem a versão nova. O app atualiza ao ser aberto duas vezes.

## Instalar no celular (Chrome do Android)

1. Abrir o endereço no Chrome, com internet.
2. Permitir câmera e microfone.
3. Esperar "Preparando reconhecimento de voz…" terminar. Na primeira vez são
   baixados cerca de 31 MB (modelo de voz).
4. Menu ⋮ → **Instalar app** ou **Adicionar à tela inicial**.
5. Depois disso funciona sem internet.

## Arquivos de terceiros (em `public/`)

| Arquivo | Origem | Licença |
|---|---|---|
| `vendor/vosk/vosk.js` | npm `vosk-browser` 0.0.8 | Apache-2.0 |
| `vendor/mediabunny/mediabunny.min.mjs` | npm `mediabunny` 1.66.8 | MPL-2.0 |
| `models/pt/model-v2.tar.gz` | `vosk-model-small-pt-0.3.zip` (alphacephei.com), reorganizado no formato novo do Vosk (`am/`, `conf/`, `graph/`) com `conf/model.conf` leve | Apache-2.0 |

O vosk-browser guarda o modelo extraído no IndexedDB do celular, com a URL
como chave. Ao trocar o arquivo do modelo, use um nome novo e acrescente o antigo em
`MODELOS_ANTIGOS` (`js/recognizer.js`), para apagar a cópia velha do celular.

## Desempenho do reconhecimento

Medido no PC (Chrome, áudio de 18 s), em segundos de processamento por
segundo de fala (quanto menor, menos atraso; acima de 1,0 o atraso cresce):

| Configuração | Tempo |
|---|---|
| Modelo original, vocabulário livre | 0,91 |
| Modelo v2 (`model.conf` leve), vocabulário livre | 0,64 |
| Modelo v2 + vocabulário restrito às palavras do roteiro | 0,42 |

O app usa a última. O celular é mais lento que o PC, por isso a folga importa.
