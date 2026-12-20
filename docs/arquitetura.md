# Arquitetura

## Visão geral

```
┌──────────────────────────── PWA (navegador / TWA) ────────────────────────────┐
│                                                                              │
│  Microfone ──► AudioWorklet ──► Vosk (WASM, Web Worker) ──► palavras parciais │
│                                                                    │         │
│                                                                    ▼         │
│  Roteiro (IndexedDB) ──► tokenização ──► Alinhador (fuzzy, janela à frente)   │
│                                                                    │         │
│                                                                    ▼         │
│                                   Rolagem suave + destaque da palavra atual   │
│                                                                              │
│  Service Worker: cache de HTML/JS/CSS/WASM + modelo de voz ──► offline total  │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Por que TWA/PWA funciona offline

- TWA = APK que abre a PWA no Chrome em tela cheia. Exige site em HTTPS com
  verificação de domínio (`/.well-known/assetlinks.json`).
- O Service Worker guarda todos os recursos em cache. Depois da primeira
  abertura com internet, o app abre e funciona sem conexão.
- A instalação fora da loja é feita por sideload do APK (permitir "fontes
  desconhecidas") ou instalando a PWA direto pelo Chrome.

## Reconhecimento de voz: alternativas avaliadas

| Opção | Offline | Veredito |
|---|---|---|
| Web Speech API (`webkitSpeechRecognition`) | Não confiável | No Android normalmente usa servidores do Google. Em modo contínuo para em silêncios, apita e reinicia. ❌ |
| **Vosk WASM (`vosk-browser`)** | ✅ | Streaming em tempo real com resultados parciais e modelo pt-BR pequeno. ✅ **Escolhido** |
| Whisper WASM | ✅ | Lento demais para tempo real em celular. ❌ |
| Nativo/Capacitor + `SpeechRecognizer` (`EXTRA_PREFER_OFFLINE`) | ✅ com pacote pt-BR baixado | Viável, mas herda as pausas/reinícios e exige projeto Android nativo. Plano B. |

### Detalhes do Vosk

- Modelo: `vosk-model-small-pt-0.3` (~31 MB compactado). Fica em cache no
  primeiro uso, via Cache Storage.
- Roda num Web Worker para não travar a interface.
- Usa os resultados **parciais** (`partialResult`) para baixa latência e o
  resultado final para confirmar a posição.
- Opcional: passar uma gramática com o vocabulário do roteiro para aumentar a
  precisão (o Vosk aceita uma lista de palavras). Avaliar se ajuda ou atrapalha
  quando há improviso.

## Algoritmo de acompanhamento (alinhador)

1. **Normalização** (roteiro e fala): minúsculas, remoção de acentos
   (`normalize('NFD')`), remoção de pontuação, números por extenso quando
   possível ("10" ↔ "dez").
2. **Tokenização do roteiro**: array de palavras com referência ao elemento
   `<span>` correspondente na tela.
3. **Janela de busca**: a partir da posição atual `p`, olhar as próximas
   ~30 palavras (e um pequeno recuo de ~3 para correções).
4. **Casamento**: pegar as últimas 3–4 palavras reconhecidas e procurar a
   melhor sequência na janela.
   - Similaridade por palavra: distância de Levenshtein normalizada
     (aceita ≥ 0,7)
   - Pontuação da sequência = soma das similaridades, com penalidade
     proporcional à distância de `p`, favorecendo avançar pouco
5. **Avanço**: só mover `p` para frente se a pontuação passar de um limiar.
   Isso evita saltos por palavras comuns ("de", "que", "o").
6. **Recuperação**: se nada casar por N segundos de fala, ampliar a janela
   (ex.: 100 palavras) para recuperar trechos pulados.
7. **Rolagem**: animar (`requestAnimationFrame`, easing) para manter a linha
   atual a ~1/3 do topo da tela. Palavras já lidas ficam esmaecidas.

## Armazenamento

- Roteiros e configurações: IndexedDB (ou `localStorage` para configurações
  simples).
- Modelo de voz: Cache Storage (gerenciado pelo Service Worker).

## Estrutura de pastas prevista

```
teleprompter/
├── README.md
├── docs/
├── public/
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js                 # service worker
│   ├── icons/
│   ├── css/
│   ├── js/
│   │   ├── app.js            # interface e estado
│   │   ├── recognizer.js     # integração Vosk (worker)
│   │   ├── aligner.js        # algoritmo de acompanhamento
│   │   ├── scroller.js       # rolagem e destaque
│   │   └── storage.js        # IndexedDB
│   ├── vendor/vosk/          # vosk-browser (WASM)
│   └── models/pt/            # modelo pt-BR
│   └── .well-known/assetlinks.json   # só se usar TWA
└── twa/                      # projeto Bubblewrap (opcional)
```

## Riscos conhecidos

- Tamanho do download inicial (~50 MB), só na primeira vez.
- Precisão do modelo pequeno em ambientes ruidosos. Mitigação: alinhador
  tolerante e uso de gramática.
- Desempenho em celulares muito antigos (WASM + áudio contínuo).
- O microfone exige HTTPS e permissão do usuário (atendidos pela PWA/TWA).
