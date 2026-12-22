# Teleprompter por Voz (offline)

Aplicativo de teleprompter para Android em que o texto **rola acompanhando as palavras faladas**, e não em velocidade fixa. Funciona **100% offline** após a primeira instalação. Uso pessoal: distribuído fora da Play Store.

## Status

🚧 Primeira versão funcional publicada em https://emersonricardo123.github.io/teleprompter/ (2026-12-20).

Ajustes de 2026-12-21:
- Menos atraso na rolagem por voz: modelo no formato v2 com busca mais leve e vocabulário restrito ao roteiro (~2× mais rápido)
- Linha de leitura (palavra atual + seta) no topo da área do texto, perto da câmera

Falta testar no Galaxy S23: microfone real, gravação, instalação e atraso.

## Resumo da solução

| Camada | Escolha |
|---|---|
| App | PWA (HTML + CSS + JavaScript, sem backend) |
| Offline | Service Worker com cache do app; o modelo de voz fica no IndexedDB (vosk-browser) |
| Reconhecimento de voz | [Vosk](https://alphacephei.com/vosk/) via WebAssembly (`vosk-browser`), modelo pequeno pt-BR (~31 MB) |
| Hospedagem | GitHub Pages (HTTPS gratuito) |
| Instalação no Android | "Instalar app" pelo Chrome (PWA) |
| Gravação de vídeo | Dentro do próprio app (MediaRecorder), reempacotada em MP4 com [Mediabunny](https://mediabunny.dev/) |

## Funcionalidades

- Colar/editar o roteiro e salvá-lo localmente (localStorage)
- Gravar vídeo com a câmera ao fundo e o texto por cima; salvar/compartilhar na Galeria
- Modo alternativo de rolagem em velocidade fixa
- Menu oculto (botão ☰) e indicador REC na parte inferior
- Rolagem guiada pela voz, com destaque da palavra/linha atual
- Tolerância a erros de reconhecimento, improvisos e trechos pulados
- Para de rolar quando você para de falar
- Tamanho de fonte, altura da área do texto, margens e escurecimento do fundo
- Linha de leitura ajustável (padrão: no topo, perto da câmera)
- Câmera frontal/traseira, resolução e bitrate configuráveis
- Modo espelhado (para uso com vidro/beam splitter)
- Tela sempre ligada (Wake Lock API)
- Tocar numa palavra para reposicionar o ponto de leitura

## Documentação

- [docs/arquitetura.md](docs/arquitetura.md): decisões técnicas, algoritmo de acompanhamento e alternativas avaliadas
- [docs/instalacao.md](docs/instalacao.md): como publicar e instalar no celular

## Pendências / decisões em aberto

- [x] Tela dividida com a câmera da Samsung? → **Não funciona**: o Android só entrega o microfone a um app por vez. A gravação fica dentro do app.
- [x] Instalar só como PWA ou gerar também o APK (TWA)? → **Só PWA via GitHub Pages** (decidido em 2026-12-20)
- [ ] Apenas português ou outros idiomas (cada modelo ≈ 50 MB)?
