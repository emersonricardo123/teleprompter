// Renderiza o roteiro em <span>s, controla a rolagem suave e o destaque.

const MARGEM_TOPO = 10; // px entre o topo da área e a linha de leitura

export class Rolagem {
  constructor(area, texto) {
    this.area = area;       // janela visível (overflow hidden)
    this.texto = texto;     // conteúdo que é deslocado com translateY
    this.spans = [];
    this.offset = 0;        // deslocamento atual (px)
    this.alvo = 0;          // deslocamento desejado (px)
    this.foco = 0;          // posição da linha de leitura (fração da altura da área; 0 = no topo)
    this.atual = -1;        // token destacado
    this.auto = 0;          // velocidade da rolagem automática (px/s); 0 = parado
    this.arrastando = false;
    this._ultimo = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  // Monta os spans e devolve a lista de tokens (texto de cada palavra).
  renderizar(roteiro) {
    this.texto.textContent = '';
    this.spans = [];
    const tokens = [];
    const paragrafos = roteiro.replace(/\r/g, '').split(/\n{2,}/);
    for (const par of paragrafos) {
      const p = document.createElement('p');
      par.split('\n').forEach((linha, li) => {
        if (li) p.appendChild(document.createElement('br'));
        for (const palavra of linha.split(/\s+/).filter(Boolean)) {
          const s = document.createElement('span');
          s.className = 'w';
          s.textContent = palavra;
          s.dataset.i = tokens.length;
          p.appendChild(s);
          p.appendChild(document.createTextNode(' '));
          this.spans.push(s);
          tokens.push(palavra);
        }
      });
      this.texto.appendChild(p);
    }
    this.atual = -1;
    this.offset = this.alvo = 0;
    this._aplicar();
    return tokens;
  }

  // Marca o token i como atual, esmaece os anteriores e centraliza na linha de foco.
  destacar(i, { instantaneo = false, mover = true } = {}) {
    i = Math.max(0, Math.min(i, this.spans.length - 1));
    if (!this.spans.length) return;
    const ant = this.atual;
    if (ant < 0) {
      this.spans.forEach((s, k) => s.classList.toggle('lido', k < i));
    } else if (i > ant) {
      for (let k = Math.max(0, ant); k < i; k++) this.spans[k].classList.add('lido');
    } else if (i < ant) {
      for (let k = i; k <= ant && k < this.spans.length; k++) this.spans[k].classList.remove('lido');
    }
    if (ant >= 0) this.spans[ant]?.classList.remove('atual');
    this.spans[i].classList.add('atual');
    this.atual = i;
    if (mover) this.centralizar(instantaneo);
  }

  // Distância (px) do topo da área até o topo da linha de leitura.
  // offsetTop dos spans já inclui o padding-top da área (recorte da câmera).
  yFoco() {
    const pad = parseFloat(getComputedStyle(this.area).paddingTop) || 0;
    return pad + MARGEM_TOPO + this.area.clientHeight * this.foco;
  }

  centralizar(instantaneo = false) {
    const s = this.spans[this.atual];
    if (!s) return;
    this.alvo = Math.max(0, s.offsetTop - this.yFoco());
    if (instantaneo) { this.offset = this.alvo; this._aplicar(); }
  }

  // Token cujo centro está mais perto da linha de foco (para arrasto manual).
  tokenNoFoco() {
    const y = this.offset + this.yFoco() + (this.spans[0]?.offsetHeight || 0) / 2;
    let melhor = 0, dist = Infinity;
    for (let k = 0; k < this.spans.length; k++) {
      const s = this.spans[k];
      const d = Math.abs(s.offsetTop + s.offsetHeight / 2 - y);
      if (d < dist - 1) { dist = d; melhor = k; }
      else if (s.offsetTop > y + 200) break;
    }
    return melhor;
  }

  arrastar(dy) {
    this.offset = Math.max(0, this.offset - dy);
    this.alvo = this.offset;
    this._aplicar();
  }

  _aplicar() {
    this.texto.style.transform = `translate3d(0, ${-this.offset}px, 0)`;
  }

  _loop(t) {
    const dt = Math.min(0.1, (t - this._ultimo) / 1000);
    this._ultimo = t;
    if (!this.arrastando) {
      if (this.auto) {
        const max = Math.max(0, this.texto.scrollHeight - this.yFoco());
        this.alvo = Math.min(max, this.alvo + this.auto * dt);
        this.offset = this.alvo;
        this._aplicar();
      } else if (Math.abs(this.alvo - this.offset) > 0.5) {
        this.offset += (this.alvo - this.offset) * Math.min(1, dt * 9);
        this._aplicar();
      }
    }
    requestAnimationFrame(this._loop);
  }
}
