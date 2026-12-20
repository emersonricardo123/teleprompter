// Integração com o Vosk (vosk-browser, WebAssembly). O modelo roda num Web
// Worker criado pela própria biblioteca.

const VOSK_JS = new URL('../vendor/vosk/vosk.js', import.meta.url).href;
// model-v2: mesmo modelo pt-BR, reorganizado no formato novo do Vosk com
// conf/model.conf (feixe de busca menor = decodificação mais rápida).
export const MODELO_URL = new URL('../models/pt/model-v2.tar.gz', import.meta.url).href;
const MODELOS_ANTIGOS = [new URL('../models/pt/model.tar.gz', import.meta.url).href];

// O vosk-browser guarda cada modelo extraído no IndexedDB "/vosk", com a URL
// como chave. Apaga as cópias de versões antigas (~50 MB cada).
async function limparModelosAntigos() {
  try {
    if (!indexedDB.databases || !(await indexedDB.databases()).some((d) => d.name === '/vosk')) return;
    const db = await new Promise((ok, falha) => {
      const r = indexedDB.open('/vosk');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => falha(r.error);
    });
    if (!db.objectStoreNames.contains('FILE_DATA')) { db.close(); return; }
    const tx = db.transaction('FILE_DATA', 'readwrite');
    const store = tx.objectStore('FILE_DATA');
    for (const url of MODELOS_ANTIGOS) {
      const prefixo = '/vosk/' + url.replace(/[\W]/g, '_');
      store.delete(IDBKeyRange.bound(prefixo, prefixo + '￿'));
    }
    await new Promise((ok) => { tx.oncomplete = tx.onerror = tx.onabort = ok; });
    db.close();
  } catch (e) {
    console.warn('limpeza do modelo antigo', e);
  }
}

function carregarScript(src) {
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => falha(new Error('não foi possível carregar ' + src));
    document.head.appendChild(s);
  });
}

export class Reconhecedor {
  constructor() {
    this.modelo = null;
    this._carregando = null;
    this.ctx = null;
  }

  get pronto() { return !!this.modelo; }

  carregar() {
    if (this.modelo) return Promise.resolve();
    if (!this._carregando) {
      this._carregando = (async () => {
        await limparModelosAntigos();
        if (!window.Vosk) await carregarScript(VOSK_JS);
        const modelo = await window.Vosk.createModel(MODELO_URL);
        modelo.setLogLevel?.(-1);
        this.modelo = modelo;
      })().catch((e) => { this._carregando = null; throw e; });
    }
    return this._carregando;
  }

  // Começa a ouvir o áudio do stream. aoOuvir(texto, final) é chamado a cada resultado.
  // vocabulario: palavras do roteiro. Restringir o reconhecedor a elas deixa a
  // decodificação ~2× mais rápida (menos atraso) e mais precisa; o que for dito
  // fora do roteiro vira "[unk]" e é ignorado pelo alinhador.
  async iniciar(stream, aoOuvir, vocabulario = []) {
    await this.carregar();
    this.parar();

    let ctx;
    try { ctx = new AudioContext({ sampleRate: 16000 }); }
    catch { ctx = new AudioContext(); }
    if (ctx.state === 'suspended') await ctx.resume();

    const gramatica = vocabulario.length ? JSON.stringify([vocabulario.join(' '), '[unk]']) : undefined;
    const rec = gramatica
      ? new this.modelo.KaldiRecognizer(ctx.sampleRate, gramatica)
      : new this.modelo.KaldiRecognizer(ctx.sampleRate);
    const limpar = (t) => (t || '').replace(/\[unk\]/g, ' ').trim();
    rec.on('partialresult', (m) => { const t = limpar(m.result?.partial); if (t) aoOuvir(t, false); });
    rec.on('result', (m) => { const t = limpar(m.result?.text); if (t) aoOuvir(t, true); });

    // Usa só a trilha de áudio, para não segurar a câmera.
    const soAudio = new MediaStream(stream.getAudioTracks());
    const fonte = ctx.createMediaStreamSource(soAudio);
    const no = ctx.createScriptProcessor(2048, 1, 1);
    no.onaudioprocess = (ev) => {
      try { rec.acceptWaveform(ev.inputBuffer); } catch (e) { console.warn('acceptWaveform', e); }
    };
    fonte.connect(no);
    no.connect(ctx.destination); // necessário para o Chrome disparar onaudioprocess (saída é silêncio)

    this.ctx = ctx;
    this._rec = rec;
    this._fonte = fonte;
    this._no = no;
  }

  parar() {
    if (!this.ctx) return;
    try { this._fonte.disconnect(); this._no.disconnect(); } catch {}
    this._no.onaudioprocess = null;
    try { this._rec.remove(); } catch {}
    this.ctx.close().catch(() => {});
    this.ctx = this._rec = this._fonte = this._no = null;
  }
}
