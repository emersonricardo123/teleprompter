// Integração com o Vosk (vosk-browser, WebAssembly). O modelo roda num Web
// Worker criado pela própria biblioteca.

const VOSK_JS = new URL('../vendor/vosk/vosk.js', import.meta.url).href;
export const MODELO_URL = new URL('../models/pt/model.tar.gz', import.meta.url).href;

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
        if (!window.Vosk) await carregarScript(VOSK_JS);
        const modelo = await window.Vosk.createModel(MODELO_URL);
        modelo.setLogLevel?.(-1);
        this.modelo = modelo;
      })().catch((e) => { this._carregando = null; throw e; });
    }
    return this._carregando;
  }

  // Começa a ouvir o áudio do stream. aoOuvir(texto, final) é chamado a cada resultado.
  async iniciar(stream, aoOuvir) {
    await this.carregar();
    this.parar();

    let ctx;
    try { ctx = new AudioContext({ sampleRate: 16000 }); }
    catch { ctx = new AudioContext(); }
    if (ctx.state === 'suspended') await ctx.resume();

    const rec = new this.modelo.KaldiRecognizer(ctx.sampleRate);
    rec.on('partialresult', (m) => { const t = m.result?.partial; if (t) aoOuvir(t, false); });
    rec.on('result', (m) => { const t = m.result?.text; if (t) aoOuvir(t, true); });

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
