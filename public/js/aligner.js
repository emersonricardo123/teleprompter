// Alinhador: descobre em que ponto do roteiro a pessoa está, a partir das
// palavras reconhecidas pelo Vosk. Ver docs/arquitetura.md.

const STOPWORDS = new Set((
  'a o e de da do das dos em no na nos nas um uma uns umas que se por para pra ' +
  'com sem ao aos as os ou mas eh e ja nao sim me te lhe eu tu ele ela nos vos ' +
  'eles elas isso isto aquilo esse essa este esta meu minha seu sua mais muito ' +
  'como quando onde porque pois entao la aqui ai so tem ter foi ser sao era ' +
  'vai vou ta tao bem'
).split(' '));

export function normalizar(txt) {
  return txt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// ---------- números por extenso (0 a 999.999) ----------
const UNID = ['zero', 'um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez',
  'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CEN = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos',
  'setecentos', 'oitocentos', 'novecentos'];

function ate999(n) {
  if (n < 20) return [UNID[n]];
  if (n < 100) return n % 10 ? [DEZ[Math.floor(n / 10)], 'e', UNID[n % 10]] : [DEZ[n / 10]];
  if (n === 100) return ['cem'];
  const resto = n % 100;
  return resto ? [CEN[Math.floor(n / 100)], 'e', ...ate999(resto)] : [CEN[n / 100]];
}

export function porExtenso(n) {
  if (!Number.isInteger(n) || n < 0 || n > 999999) return null;
  if (n < 1000) return ate999(n);
  const mil = Math.floor(n / 1000), resto = n % 1000;
  const cab = mil === 1 ? ['mil'] : [...ate999(mil), 'mil'];
  if (!resto) return cab;
  const liga = resto < 100 || resto % 100 === 0 ? ['e'] : [];
  return [...cab, ...liga, ...ate999(resto)];
}

const NUMEROS_FALADOS = ('zero um uma dois duas três quatro cinco seis sete oito nove dez onze doze treze ' +
  'quatorze catorze quinze dezesseis dezessete dezoito dezenove vinte trinta quarenta cinquenta sessenta ' +
  'setenta oitenta noventa cem cento duzentos duzentas trezentos quatrocentos quinhentos seiscentos ' +
  'setecentos oitocentos novecentos mil e').split(' ');

// Palavras do roteiro como o modelo de voz as escreve (minúsculas, com acento),
// para restringir o vocabulário do reconhecedor.
export function vocabulario(tokens) {
  const v = new Set();
  let temNumero = false;
  for (const t of tokens) {
    const limpo = t.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ').trim();
    for (const p of limpo.split(/\s+/)) {
      if (!p) continue;
      if (/\d/.test(p)) { temNumero = true; continue; }
      v.add(p);
      if (p.includes('-')) p.split('-').filter(Boolean).forEach((x) => v.add(x));
    }
  }
  if (temNumero) NUMEROS_FALADOS.forEach((n) => v.add(n));
  return [...v];
}

// Converte um token de exibição em chaves de comparação.
function chavesDoToken(token) {
  const out = [];
  for (const p of normalizar(token)) {
    if (/^\d+$/.test(p)) {
      const ext = porExtenso(Number(p));
      if (ext) { out.push(...ext); continue; }
    }
    out.push(p);
  }
  return out;
}

// ---------- similaridade ----------
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1), cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

export function similaridade(a, b) {
  if (a === b) return 1;
  const min = Math.min(a.length, b.length);
  if (min >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

const LIMIAR_PALAVRA = 0.7;
const peso = (w) => (STOPWORDS.has(w) || w.length <= 2 ? 0.3 : 1);

// ---------- alinhador ----------
export class Alinhador {
  constructor() {
    this.seq = [];      // [{ chave, token }] – token = índice da palavra na tela
    this.pos = 0;       // próximo índice de seq a ser lido
    this.ultimoAcerto = performance.now();
  }

  carregar(tokens) {
    this.seq = [];
    tokens.forEach((t, i) => chavesDoToken(t).forEach((chave) => this.seq.push({ chave, token: i })));
    this.pos = 0;
    this.ultimoAcerto = performance.now();
  }

  // índice do token na tela correspondente à posição atual
  tokenAtual() {
    if (!this.seq.length) return 0;
    return this.seq[Math.min(this.pos, this.seq.length - 1)].token;
  }

  irParaToken(tokenIdx) {
    const i = this.seq.findIndex((s) => s.token >= tokenIdx);
    this.pos = i < 0 ? this.seq.length : i;
    this.ultimoAcerto = performance.now();
  }

  // Pontua a hipótese de que a última palavra falada corresponde a seq[j].
  pontuar(falado, j) {
    const n = falado.length;
    const s0 = similaridade(falado[n - 1], this.seq[j].chave);
    if (s0 < LIMIAR_PALAVRA) return null;
    let score = s0 * peso(this.seq[j].chave);
    let conteudo = peso(this.seq[j].chave) === 1 ? 1 : 0;
    let cursor = j - 1;
    for (let i = n - 2; i >= 0 && cursor >= 0; i--) {
      // procura a palavra falada até 2 posições atrás no roteiro
      for (let k = 0; k < 3 && cursor - k >= 0; k++) {
        const s = similaridade(falado[i], this.seq[cursor - k].chave);
        if (s >= LIMIAR_PALAVRA) {
          const p = peso(this.seq[cursor - k].chave);
          score += s * p - k * 0.15;
          if (p === 1) conteudo++;
          cursor = cursor - k - 1;
          break;
        }
      }
    }
    return { score, conteudo };
  }

  // Recebe o texto reconhecido (parcial ou final). Retorna true se a posição mudou.
  ouvir(texto) {
    const palavras = normalizar(texto);
    if (!palavras.length || !this.seq.length) return false;
    const falado = palavras.slice(-5);

    const perdido = performance.now() - this.ultimoAcerto > 4000;
    const lo = Math.max(0, this.pos - (perdido ? 25 : 4));
    const hi = Math.min(this.seq.length - 1, this.pos + (perdido ? 200 : 30));

    let melhor = null;
    for (let j = lo; j <= hi; j++) {
      const r = this.pontuar(falado, j);
      if (!r) continue;
      const dist = j + 1 - this.pos;
      const penal = Math.abs(dist) * (perdido ? 0.004 : 0.03) + (dist < 0 ? 0.4 : 0);
      const total = r.score - penal;
      const aceito =
        (r.conteudo >= 2 && total >= 1.4) ||
        (r.conteudo === 1 && dist >= 0 && dist <= 3 && this.seq[j].chave.length >= 4 && total >= 0.8) ||
        (r.conteudo === 0 && dist >= 0 && dist <= 1 && total >= 0.25);
      if (aceito && (!melhor || total > melhor.total)) melhor = { j, total };
    }

    if (!melhor) return false;
    this.ultimoAcerto = performance.now();
    const novo = melhor.j + 1;
    if (novo === this.pos) return false;
    this.pos = novo;
    return true;
  }
}
