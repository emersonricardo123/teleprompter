import { Alinhador, vocabulario } from './aligner.js';
import { Rolagem } from './scroller.js';
import { Reconhecedor } from './recognizer.js';
import { Gravador, suportaGravacao } from './recorder.js';

const $ = (id) => document.getElementById(id);

// ---------- configuração ----------
const PADRAO = {
  modo: 'voz', velocidade: 50,
  fonte: 34, altura: 50, margem: 6, foco: 0, opacidade: 55, espelhar: false,
  camera: true, lado: 'user', resolucao: 1080, bitrate: 12, tratamento: false,
};
const cfg = { ...PADRAO, ...lerJSON('tp-config') };
// v2: a linha de leitura passou a ficar no topo (perto da câmera) por padrão.
if (!cfg.versao) { if (cfg.foco === 30) cfg.foco = 0; cfg.versao = 2; }
const salvarCfg = () => localStorage.setItem('tp-config', JSON.stringify(cfg));

const EXEMPLO = `Bem-vindo ao teleprompter por voz.

Toque no botão de menu, no canto inferior esquerdo, para colar o seu roteiro e ajustar o tamanho da letra, a altura da área do texto e a câmera.

Depois toque no botão vermelho para começar. O texto vai acompanhar a sua fala: quando você para de falar, ele para também. Se pular um trecho, ele procura onde você está.

Para recomeçar, use "Voltar ao início" no menu ou toque em qualquer palavra.`;

function lerJSON(chave) {
  try { return JSON.parse(localStorage.getItem(chave)) || {}; } catch { return {}; }
}

// ---------- estado ----------
const area = $('area'), video = $('camera'), btnIniciar = $('btnIniciar');
const rolagem = new Rolagem(area, $('texto'));
const alinhador = new Alinhador();
const reconhecedor = new Reconhecedor();
const gravador = new Gravador();

let roteiro = localStorage.getItem('tp-roteiro') ?? EXEMPLO;
let stream = null;
let rodando = false;
let ocupado = false;
let wakeLock = null;
let timerRec = null, timerAuto = null;
let resultado = null;
let roteiroAlterado = false;
let tokens = [];

// ---------- utilidades ----------
let timerAviso = null;
function aviso(msg, ms = 4000) {
  const el = $('aviso');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => (el.hidden = true), ms);
}

function status(msg) { $('status').textContent = msg || ''; }

const mmss = (ms) => {
  const s = Math.floor(ms / 1000);
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};
const mb = (b) => (b / 1e6).toFixed(1) + ' MB';

async function manterTelaLigada(ligar) {
  try {
    if (ligar && !wakeLock) wakeLock = await navigator.wakeLock?.request('screen');
    if (!ligar && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}

// ---------- roteiro ----------
function carregarRoteiro(posToken = 0) {
  tokens = rolagem.renderizar(roteiro);
  alinhador.carregar(tokens);
  alinhador.irParaToken(posToken);
  requestAnimationFrame(() => rolagem.destacar(alinhador.tokenAtual(), { instantaneo: true }));
}

function irPara(token, opcoes) {
  alinhador.irParaToken(token);
  rolagem.destacar(token, opcoes);
  localStorage.setItem('tp-pos', token);
}

// ---------- aparência ----------
function aplicarAparencia() {
  const r = document.documentElement.style;
  r.setProperty('--fonte', cfg.fonte + 'px');
  r.setProperty('--altura', cfg.altura + '%');
  r.setProperty('--margem', cfg.margem + '%');
  r.setProperty('--foco', cfg.foco + '%');
  r.setProperty('--fundo', `rgba(0,0,0,${cfg.opacidade / 100})`);
  area.classList.toggle('espelhar', cfg.espelhar);
  rolagem.foco = cfg.foco / 100;
  video.hidden = !cfg.camera;
  video.classList.toggle('espelhar', cfg.lado === 'user');
  requestAnimationFrame(() => rolagem.centralizar(true));
}

// ---------- câmera e microfone ----------
function restricoes() {
  const alt = Number(cfg.resolucao);
  const audio = {
    echoCancellation: cfg.tratamento, noiseSuppression: cfg.tratamento, autoGainControl: cfg.tratamento,
    channelCount: { ideal: 1 },
  };
  if (!cfg.camera) return { audio, video: false };
  return {
    audio,
    video: {
      facingMode: cfg.lado,
      width: { ideal: Math.round(alt * 16 / 9) },
      height: { ideal: alt },
      frameRate: { ideal: 30 },
    },
  };
}

function fecharStream() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
}

async function abrirStream() {
  fecharStream();
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Abra pelo Chrome, em HTTPS.');
  stream = await navigator.mediaDevices.getUserMedia(restricoes());
  if (cfg.camera) {
    video.srcObject = stream;
    const v = stream.getVideoTracks()[0]?.getSettings() || {};
    $('infoCamera').textContent = `Câmera entregando ${v.width}×${v.height} a ${Math.round(v.frameRate || 0)} fps.`;
  }
  return stream;
}

async function prepararCamera() {
  if (!cfg.camera) { fecharStream(); return; }
  try {
    await abrirStream();
  } catch (e) {
    aviso('Não foi possível abrir a câmera: ' + (e.message || e.name));
  }
}

// O stream atual serve? (tem áudio e, se a câmera estiver ligada, vídeo)
function streamServe() {
  if (!stream || !stream.getAudioTracks().some((t) => t.readyState === 'live')) return false;
  return !cfg.camera || stream.getVideoTracks().some((t) => t.readyState === 'live');
}

// ---------- reconhecimento ----------
function textoModelo() {
  $('infoModelo').textContent = reconhecedor.pronto
    ? 'Modelo de voz carregado. Funciona sem internet.'
    : 'O modelo de voz em português (~31 MB) é baixado na primeira vez que você usa o modo "Acompanhar a voz". ' +
      'Depois disso fica guardado no celular e funciona sem internet.';
  $('btnBaixarModelo').hidden = reconhecedor.pronto;
}

async function carregarModelo() {
  if (reconhecedor.pronto) return;
  status('Preparando reconhecimento de voz…');
  try {
    await reconhecedor.carregar();
    status(rodando ? '' : 'Pronto');
  } catch (e) {
    status('');
    aviso('Falha ao carregar o modelo de voz: ' + e.message, 6000);
    throw e;
  } finally {
    textoModelo();
  }
}

let ultimoOuvido = '';
function aoOuvir(texto) {
  ultimoOuvido = texto.split(' ').slice(-6).join(' ');
  status('🎤 ' + ultimoOuvido);
  if (alinhador.ouvir(texto)) rolagem.destacar(alinhador.tokenAtual());
}

// ---------- iniciar / parar ----------
async function iniciar() {
  if (ocupado) return;
  ocupado = true;
  btnIniciar.disabled = true;
  try {
    const precisaMic = cfg.modo === 'voz' || cfg.camera;
    if (precisaMic && !streamServe()) await abrirStream();

    if (cfg.modo === 'voz') {
      await carregarModelo();
      await reconhecedor.iniciar(stream, aoOuvir, vocabulario(tokens));
      status('🎤 Pode começar a falar');
    } else {
      rolagem.auto = cfg.velocidade;
      timerAuto = setInterval(() => rolagem.destacar(rolagem.tokenNoFoco(), { mover: false }), 300);
      status('Rolagem automática');
    }

    if (cfg.camera && suportaGravacao()) {
      gravador.iniciar(stream, cfg.bitrate);
      $('rec').hidden = false;
      $('recTempo').textContent = '00:00';
      timerRec = setInterval(() => {
        $('recTempo').textContent = mmss(Date.now() - gravador.inicio);
      }, 500);
    }

    rodando = true;
    btnIniciar.textContent = '■';
    btnIniciar.setAttribute('aria-label', 'Parar');
    btnIniciar.classList.add('ativo');
    document.body.classList.add('rodando');
    manterTelaLigada(true);
  } catch (e) {
    reconhecedor.parar();
    aviso('Não foi possível iniciar: ' + (e.message || e.name), 6000);
  } finally {
    ocupado = false;
    btnIniciar.disabled = false;
  }
}

async function parar() {
  if (ocupado) return;
  ocupado = true;
  btnIniciar.disabled = true;
  reconhecedor.parar();
  rolagem.auto = 0;
  clearInterval(timerAuto);
  clearInterval(timerRec);
  $('rec').hidden = true;
  rodando = false;
  document.body.classList.remove('rodando');
  btnIniciar.textContent = '▶';
  btnIniciar.setAttribute('aria-label', 'Iniciar');
  btnIniciar.classList.remove('ativo');
  localStorage.setItem('tp-pos', rolagem.atual);
  manterTelaLigada(false);

  try {
    if (gravador.gravando) {
      status('Finalizando vídeo…');
      const r = await gravador.parar((p) => status('Finalizando vídeo… ' + Math.round(p * 100) + '%'));
      mostrarResultado(r);
    }
  } catch (e) {
    aviso('Erro ao finalizar a gravação: ' + e.message, 6000);
  } finally {
    status('Pronto');
    ocupado = false;
    btnIniciar.disabled = false;
  }
}

// ---------- resultado da gravação ----------
function mostrarResultado(r) {
  resultado = { ...r, url: URL.createObjectURL(r.arquivo), salvo: false };
  $('playback').src = resultado.url;
  $('resumo').textContent =
    `${r.arquivo.name}\nDuração ${mmss(r.duracao)} · ${mb(r.arquivo.size)}` + (r.obs ? '\n' + r.obs : '');
  $('btnCompartilhar').hidden = !(navigator.canShare && navigator.canShare({ files: [r.arquivo] }));
  $('btnVoltar').textContent = 'Descartar e voltar';
  $('resultado').hidden = false;
}

function fecharResultado() {
  $('playback').pause();
  $('playback').removeAttribute('src');
  if (resultado) URL.revokeObjectURL(resultado.url);
  resultado = null;
  $('resultado').hidden = true;
}

let confirmarDescarte = 0;
$('btnVoltar').addEventListener('click', () => {
  if (resultado && !resultado.salvo && Date.now() - confirmarDescarte > 3000) {
    confirmarDescarte = Date.now();
    $('btnVoltar').textContent = 'Toque de novo para descartar';
    return;
  }
  fecharResultado();
});

$('btnCompartilhar').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [resultado.arquivo], title: resultado.arquivo.name });
    resultado.salvo = true;
    $('btnVoltar').textContent = 'Voltar';
  } catch (e) {
    if (e.name !== 'AbortError') aviso('Não foi possível compartilhar: ' + e.message);
  }
});

$('btnBaixar').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = resultado.url;
  a.download = resultado.arquivo.name;
  a.click();
  resultado.salvo = true;
  $('btnVoltar').textContent = 'Voltar';
});

// ---------- toque e arrasto no texto ----------
let toque = null;
area.addEventListener('pointerdown', (e) => {
  toque = { y: e.clientY, inicio: e.clientY, moveu: false, id: e.pointerId };
});
area.addEventListener('pointermove', (e) => {
  if (!toque || e.pointerId !== toque.id) return;
  if (!toque.moveu && Math.abs(e.clientY - toque.inicio) > 10) {
    toque.moveu = true;
    rolagem.arrastando = true;
    area.setPointerCapture(e.pointerId);
  }
  if (toque.moveu) {
    rolagem.arrastar(e.clientY - toque.y);
    toque.y = e.clientY;
  }
});
function fimToque(e) {
  if (!toque || e.pointerId !== toque.id) return;
  if (toque.moveu) {
    rolagem.arrastando = false;
    irPara(rolagem.tokenNoFoco(), { mover: false });
  } else {
    const w = e.target.closest?.('.w');
    if (w) irPara(Number(w.dataset.i));
  }
  toque = null;
}
area.addEventListener('pointerup', fimToque);
area.addEventListener('pointercancel', fimToque);

// ---------- menu ----------
const CAMPOS = {
  cfgModo: 'modo', cfgVelocidade: 'velocidade', cfgFonte: 'fonte', cfgAltura: 'altura',
  cfgMargem: 'margem', cfgFoco: 'foco', cfgOpacidade: 'opacidade', cfgEspelhar: 'espelhar',
  cfgCamera: 'camera', cfgLado: 'lado', cfgResolucao: 'resolucao', cfgBitrate: 'bitrate',
  cfgTratamento: 'tratamento',
};
const CAMPOS_CAMERA = ['cfgCamera', 'cfgLado', 'cfgResolucao', 'cfgTratamento'];
const SAIDAS = {
  outVelocidade: () => cfg.velocidade + ' px/s', outFonte: () => cfg.fonte + ' px',
  outAltura: () => cfg.altura + '%', outMargem: () => cfg.margem + '%',
  outFoco: () => (cfg.foco ? cfg.foco + '% abaixo do topo' : 'no topo, perto da câmera'), outOpacidade: () => cfg.opacidade + '%',
};

function atualizarMenu() {
  for (const [id, chave] of Object.entries(CAMPOS)) {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = !!cfg[chave];
    else el.value = cfg[chave];
  }
  for (const [id, f] of Object.entries(SAIDAS)) $(id).textContent = f();
  document.querySelectorAll('[data-modo=auto]').forEach((el) => (el.hidden = cfg.modo !== 'auto'));
  document.querySelector('[data-camera]').hidden = !cfg.camera;
  // Durante a gravação não dá para trocar câmera/microfone.
  [...CAMPOS_CAMERA, 'cfgModo', 'cfgBitrate'].forEach((id) => ($(id).disabled = rodando));
  $('cfgRoteiro').disabled = rodando;
  textoModelo();
}

for (const [id, chave] of Object.entries(CAMPOS)) {
  const el = $(id);
  el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (typeof PADRAO[chave] === 'number') v = Number(v);
    cfg[chave] = v;
    salvarCfg();
    aplicarAparencia();
    atualizarMenu();
    if (chave === 'velocidade' && rodando && cfg.modo === 'auto') rolagem.auto = cfg.velocidade;
    if (CAMPOS_CAMERA.includes(id) && !rodando) prepararCamera();
    if (chave === 'modo' && cfg.modo === 'voz') carregarModelo().catch(() => {});
  });
}

$('cfgRoteiro').addEventListener('input', () => {
  roteiro = $('cfgRoteiro').value;
  localStorage.setItem('tp-roteiro', roteiro);
  roteiroAlterado = true;
});

$('btnMenu').addEventListener('click', () => {
  $('cfgRoteiro').value = roteiro;
  roteiroAlterado = false;
  atualizarMenu();
  $('menu').hidden = false;
});

$('btnFecharMenu').addEventListener('click', () => {
  $('menu').hidden = true;
  if (roteiroAlterado) { carregarRoteiro(0); localStorage.setItem('tp-pos', 0); }
});

$('btnInicio').addEventListener('click', () => {
  $('menu').hidden = true;
  if (roteiroAlterado) carregarRoteiro(0);
  roteiroAlterado = false;
  irPara(0, { instantaneo: true });
});

$('btnLimpar').addEventListener('click', () => {
  $('cfgRoteiro').value = '';
  $('cfgRoteiro').dispatchEvent(new Event('input'));
  $('cfgRoteiro').focus();
});

$('btnBaixarModelo').addEventListener('click', () => carregarModelo().catch(() => {}));

btnIniciar.addEventListener('click', () => (rodando ? parar() : iniciar()));

// ---------- ciclo de vida ----------
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && rodando) manterTelaLigada(true);
});
window.addEventListener('resize', () => rolagem.centralizar(true));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}

// ---------- início ----------
aplicarAparencia();
carregarRoteiro(Number(localStorage.getItem('tp-pos')) || 0);
status('Pronto');
prepararCamera();
if (cfg.modo === 'voz') carregarModelo().catch(() => {});
