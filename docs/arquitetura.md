# Arquitetura

## Visão geral

```
┌──────────────────────────────── PWA (Chrome Android) ────────────────────────────────┐
│                                                                                      │
│  getUserMedia (câmera + microfone)                                                   │
│     │                                                                                │
│     ├─► só áudio ─► AudioContext 16 kHz ─► ScriptProcessor ─► Vosk (WASM, Worker)    │
│     │                                       gramática = palavras do roteiro          │
│     │                                                          │ parciais/finais     │
│     │                                                          ▼                     │
│     │            Roteiro (localStorage) ─► tokens ─► Alinhador (fuzzy, janela)       │
│     │                                                          │                     │
│     │                                                          ▼                     │
│     │                          Rolagem suave + destaque (linha de leitura no topo)   │
│     │                                                                                │
│     └─► MediaRecorder (vídeo + áudio) ─► Mediabunny (remux MP4) ─► Compartilhar      │
│                                                                                      │
│  Service Worker: cache do app │ IndexedDB "/vosk": modelo de voz extraído           │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

## Decisões principais

| Decisão | Motivo |
|---|---|
| PWA no GitHub Pages, sem APK/TWA | HTTPS grátis, sem domínio; instalação pelo Chrome basta |
| Gravação dentro do app | Tela dividida com a câmera da Samsung não funciona: o Android entrega o microfone a um só app |
| Vosk WASM (`vosk-browser` 0.0.8) | Único reconhecimento offline, contínuo e rápido o bastante no navegador |
| Gramática com as palavras do roteiro | Reconhecimento ~2× mais rápido e mais preciso (ver tabela em `instalacao.md`) |
| Modelo reorganizado no formato v2 | Permite `conf/model.conf` com busca mais leve (`--max-active=3000 --beam=10`) |
| Remux com Mediabunny | O MediaRecorder grava MP4 fragmentado sem duração; a Galeria mostrava ~3 s |
| Linha de leitura no topo da área | Os olhos ficam perto da câmera frontal |
| Menu oculto (☰) e REC na barra inferior | O texto ocupa o topo sem nada por cima |

## Reconhecimento de voz: alternativas avaliadas

| Opção | Offline | Veredito |
|---|---|---|
| Web Speech API (`webkitSpeechRecognition`) | Não confiável | No Android normalmente usa servidores do Google. Em modo contínuo para em silêncios, apita e reinicia. ❌ |
| **Vosk WASM (`vosk-browser`)** | ✅ | Streaming em tempo real com resultados parciais e modelo pt-BR pequeno. ✅ **Escolhido** |
| Whisper WASM | ✅ | Lento demais para tempo real em celular. ❌ |
| Nativo/Capacitor + `SpeechRecognizer` (`EXTRA_PREFER_OFFLINE`) | ✅ com pacote pt-BR baixado | Viável, mas herda as pausas/reinícios e exige projeto Android nativo. Plano B. |

### Detalhes do Vosk (`js/recognizer.js`)

- Modelo `models/pt/model-v2.tar.gz` (`vosk-model-small-pt-0.3` no layout v2,
  ~31 MB). O vosk-browser extrai e guarda no IndexedDB `/vosk`, com a URL
  como chave. Modelos listados em `MODELOS_ANTIGOS` são apagados do celular.
- `KaldiRecognizer(16000, gramática)`, com gramática
  `["palavra1 palavra2 …", "[unk]"]`, gerada por `vocabulario(tokens)`
  (palavras do roteiro, partes de palavras com hífen e números por extenso).
  O `[unk]` é removido dos resultados.
- Usa os resultados **parciais** para baixa latência e os finais para
  confirmar a posição.

## Algoritmo de acompanhamento (`js/aligner.js`)

1. **Normalização** (roteiro e fala): minúsculas, sem acentos e pontuação,
   números por extenso ("10" ↔ "dez", até 999.999).
2. **Janela de busca**: de `pos − 4` até `pos + 30`. Se nada casar por mais
   de 4 s de fala, a janela é ampliada para recuperar trechos pulados.
3. **Casamento**: as últimas palavras reconhecidas são comparadas com cada
   posição da janela.
   - Similaridade por palavra: Levenshtein normalizada (aceita ≥ 0,7;
     prefixo vale 0,85).
   - Palavras comuns ("de", "que", "o") pesam menos que palavras de conteúdo.
   - Penalidade: 0,03 por palavra de distância (0,004 quando perdido) e 0,4
     para voltar.
4. **Aceite**: ≥ 2 palavras de conteúdo e pontuação ≥ 1,4; ou 1 palavra de
   conteúdo (≥ 4 letras) até 3 posições à frente; ou só palavras comuns até
   1 posição à frente. Improvisos não casam e o texto fica parado.

## Rolagem (`js/scroller.js`)

- O roteiro vira `<p>` com um `<span class="w">` por palavra.
- A palavra atual fica amarela, as lidas esmaecidas.
- A linha atual é posicionada na **linha de leitura**: topo da área do texto
  + 10 px + `foco` × altura da área (padrão 0 = no topo, perto da câmera;
  ajustável até 60% no menu). A seta `#guia` acompanha essa posição.
- Animação por `requestAnimationFrame` com aproximação exponencial (`dt × 9`).
- Modo "velocidade fixa": rola em px/s, sem microfone.
- Toque numa palavra reposiciona a leitura; arrastar rola o texto.

## Gravação (`js/recorder.js`)

- MediaRecorder com o mesmo stream da câmera e do microfone (prefere MP4
  H.264/AAC), bitrate configurável (8–25 Mbps), resolução 720p/1080p/4K.
- Ao parar, o arquivo é reempacotado com Mediabunny (`fastStart`) para a
  Galeria mostrar a duração correta. Se falhar, mantém o original.
- Folha de resultado: Salvar/Compartilhar (Web Share com arquivo), Baixar ou
  Descartar (pede confirmação com um segundo toque).
- Opção "Tratamento de áudio do navegador" (desligada por padrão: o
  cancelamento de ruído deixa a voz abafada).

## Armazenamento

| O quê | Onde |
|---|---|
| Configurações | `localStorage` `tp-config` (com `versao` para migrações) |
| Roteiro | `localStorage` `tp-roteiro` |
| Posição de leitura | `localStorage` `tp-pos` |
| Arquivos do app | Cache Storage `tp-app-<VERSAO>` (service worker) |
| Modelo de voz | IndexedDB `/vosk` (vosk-browser) |

## Estrutura de pastas

```
teleprompter/
├── README.md
├── docs/
│   ├── arquitetura.md
│   └── instalacao.md
├── .github/workflows/pages.yml   # publica public/ no GitHub Pages
└── public/
    ├── index.html                # palco, menu ☰ e folha de resultado
    ├── manifest.webmanifest
    ├── sw.js                     # service worker (VERSAO)
    ├── icons/
    ├── css/app.css
    ├── js/
    │   ├── app.js                # interface, estado e fluxo iniciar/parar
    │   ├── recognizer.js         # Vosk + microfone
    │   ├── aligner.js            # acompanhamento da fala
    │   ├── scroller.js           # rolagem e destaque
    │   └── recorder.js           # gravação + remux MP4
    ├── vendor/vosk/vosk.js
    ├── vendor/mediabunny/
    ├── models/pt/model-v2.tar.gz
    └── teste-gravacao/           # página isolada de teste de gravação
```

## Riscos conhecidos

- Download inicial de ~31 MB do modelo, só na primeira vez.
- Precisão do modelo pequeno em ambientes ruidosos. Mitigação: alinhador
  tolerante e gramática restrita ao roteiro.
- O celular processa mais devagar que o PC. No PC o atraso ficou próximo de
  zero (0,42 s de processamento por segundo de fala). Falta medir no S23.
- O microfone e a câmera exigem HTTPS e permissão (atendidos pelo GitHub Pages).
