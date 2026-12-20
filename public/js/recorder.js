// Gravação de vídeo (MediaRecorder) e correção do arquivo para a Galeria.

const MEDIABUNNY = new URL('../vendor/mediabunny/mediabunny.min.mjs', import.meta.url).href;

const TIPOS = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];

export function suportaGravacao() {
  return typeof window.MediaRecorder === 'function';
}

export class Gravador {
  constructor() {
    this.mr = null;
    this.pedacos = [];
    this.inicio = 0;
  }

  get gravando() { return this.mr?.state === 'recording'; }

  tamanho() { return this.pedacos.reduce((s, b) => s + b.size, 0); }

  iniciar(stream, mbps) {
    const tipo = TIPOS.find((t) => MediaRecorder.isTypeSupported(t));
    const config = { videoBitsPerSecond: mbps * 1e6, audioBitsPerSecond: 192000 };
    if (tipo) config.mimeType = tipo;
    this.pedacos = [];
    this.mr = new MediaRecorder(stream, config);
    this.mr.ondataavailable = (ev) => { if (ev.data.size) this.pedacos.push(ev.data); };
    this.mr.start(1000);
    this.inicio = Date.now();
  }

  // Para e devolve { arquivo, duracao, obs }.
  parar(aoProgredir) {
    return new Promise((ok) => {
      const mr = this.mr;
      mr.onstop = async () => {
        const duracao = Date.now() - this.inicio;
        const tipo = mr.mimeType || this.pedacos[0]?.type || 'video/webm';
        let blob = new Blob(this.pedacos, { type: tipo.split(';')[0] });
        this.pedacos = [];
        let ext = tipo.includes('mp4') ? 'mp4' : 'webm';
        let obs = '';
        try {
          blob = await reempacotar(blob, aoProgredir);
          ext = 'mp4';
        } catch (e) {
          obs = 'A duração pode aparecer errada na Galeria (' + e.message + ').';
        }
        const carimbo = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
        const arquivo = new File([blob], `teleprompter-${carimbo}.${ext}`, { type: blob.type });
        this.mr = null;
        ok({ arquivo, duracao, obs });
      };
      mr.stop();
    });
  }
}

// O Chrome grava MP4 fragmentado (ou WebM) sem a duração no cabeçalho; a
// Galeria lê só o primeiro trecho. Reempacota em MP4 normal, sem recodificar.
async function reempacotar(blob, aoProgredir) {
  const mb = await import(MEDIABUNNY);
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(blob) });
  const output = new mb.Output({
    format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new mb.BufferTarget(),
  });
  const conv = await mb.Conversion.init({ input, output, copy: { mode: 'forced' } });
  if (!conv.isValid || conv.discardedTracks.length) {
    throw new Error(conv.discardedTracks.map((d) => d.reason).join(', ') || 'conversão inválida');
  }
  if (aoProgredir) conv.onProgress = aoProgredir;
  await conv.execute();
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
