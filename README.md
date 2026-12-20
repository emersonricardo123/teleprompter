# Teleprompter por Voz (offline)

Aplicativo de teleprompter para Android em que o texto **rola acompanhando as palavras faladas**, e não em velocidade fixa. Funciona **100% offline** após a primeira instalação. Uso pessoal: distribuído fora da Play Store.

## Status

📄 Fase de planejamento: só documentação por enquanto.

## Resumo da solução

| Camada | Escolha |
|---|---|
| App | PWA (HTML + CSS + JavaScript, sem backend) |
| Offline | Service Worker com cache de todos os arquivos e do modelo de voz |
| Reconhecimento de voz | [Vosk](https://alphacephei.com/vosk/) via WebAssembly (`vosk-browser`), modelo pequeno pt-BR (~40–50 MB) |
| Hospedagem | GitHub Pages (HTTPS gratuito) |
| Instalação no Android | Opção A: "Instalar app" pelo Chrome (PWA) · Opção B: APK via TWA gerado com Bubblewrap |

## Funcionalidades planejadas

- Colar/editar o roteiro e salvá-lo localmente (IndexedDB)
- Rolagem guiada pela voz, com destaque da palavra/linha atual
- Tolerância a erros de reconhecimento, improvisos e trechos pulados
- Para de rolar quando você para de falar
- Tamanho de fonte, margens, velocidade de suavização
- Modo espelhado (para uso com vidro/beam splitter)
- Tela sempre ligada (Wake Lock API)
- Tocar numa palavra para reposicionar o ponto de leitura

## Documentação

- [docs/arquitetura.md](docs/arquitetura.md): decisões técnicas, algoritmo de acompanhamento e alternativas avaliadas
- [docs/instalacao.md](docs/instalacao.md): como publicar e instalar no celular (PWA e APK/TWA)

## Pendências / decisões em aberto

- [x] Instalar só como PWA ou gerar também o APK (TWA)? → **Só PWA via GitHub Pages** (decidido em 2026-12-20)
- [ ] Apenas português ou outros idiomas (cada modelo ≈ 50 MB)?
