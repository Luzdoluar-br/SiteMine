// VULPUS: Forgotten Depths · motor do jogo (Canvas 2D, sem dependências, sem imagens: tudo é desenhado em código).
// Visão de cima, uma sala por tela. O motor NÃO fala com o servidor: avisa a página por eventos (ev.salaLimpa, ev.morreu, ev.venceu)
// e a página confirma tudo no servidor, que gera a mesma masmorra e confere. Nada aqui decide recompensa.
// A lógica (passo) não depende do desenho nem do DOM, então roda em Node (tools/simular-aventura.cjs).
"use strict";

const AVENTURA_MOTOR = (() => {
  const N = typeof AVENTURA_NUCLEO !== "undefined" ? AVENTURA_NUCLEO : require("./aventura-nucleo.js");
  const T = 32;
  const COLS = 15;
  const ROWS = 11;
  const W = COLS * T;
  const H = ROWS * T;
  const PC = 7; // coluna da porta (norte/sul)
  const PR = 5; // linha da porta (leste/oeste)
  const LADOS = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }]; // mesma ordem de N.DIRS: leste, oeste, sul, norte
  const COR = { laranja: "#e5731c", brasa: "#f59a3b", ouro: "#f2c14e", roxo: "#7b4bb7", lilas: "#b58cff", noite: "#0e0b12", musgo: "#2c4a34", pedra: "#3a3328", verde: "#7fcf6a", vermelho: "#d9503a", osso: "#efe3cb" };

  const NOMES_RELIQUIAS = {
    brasa_raposa: ["Brasa da Raposa", "Seus tiros queimam mais: +dano."],
    cauda_veloz: ["Cauda Veloz", "Você corre mais rápido."],
    lanterna_dourada: ["Lanterna Dourada", "Seus tiros vão mais longe."],
    folha_cura: ["Folha de Cura", "Recupera meio coração ao limpar uma sala."],
    talisma_kitsune: ["Talismã Kitsune", "+1 coração e cura total de um coração."],
    pelagem_runica: ["Pelagem Rúnica", "Ficar invulnerável depois de um golpe dura mais."],
    pedra_lunar: ["Pedra Lunar", "Seus tiros atravessam um inimigo."],
    selo_dobrado: ["Selo Dobrado", "Você atira dois tiros de uma vez."],
    espirito_orbital: ["Espírito Orbital", "Um espírito gira ao seu redor ferindo quem tocar."],
  };

  const INIMIGOS = {
    limo: { nome: "Limo de Musgo", hp: 3, vel: 46, r: 10, cor: "#6fbf5c" },
    atirador: { nome: "Lanterna Vazia", hp: 2, vel: 42, r: 9, cor: "#9a6be0" },
    javali: { nome: "Javali Rúnico", hp: 4, vel: 0, r: 11, cor: "#b5532f" },
    vaga: { nome: "Vaga-lume Corrompido", hp: 3, vel: 72, r: 8, cor: "#e8c04a" },
    guardiao: { nome: "Guardião da Raiz Antiga", hp: 50, vel: 34, r: 22, cor: "#8a5a2b" },
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const hash2 = (a, b) => {
    let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  class Jogo {
    constructor(cfg) {
      this.masmorra = cfg.masmorra;
      this.salas = cfg.masmorra.salas;
      this.chefeId = cfg.masmorra.chefe;
      this.semente = cfg.semente;
      this.limpas = new Set(cfg.limpas || []);
      this.limpas.add(0);
      this.reliquias = (cfg.reliquias || []).slice();
      this.ev = cfg.ev || {};
      this.reduzir = !!cfg.reduzirMovimento;
      this.entrada = { mx: 0, my: 0, ax: 0, ay: 0, atira: false, auto: false, alvo: null, dash: false };
      this.pausado = false;
      this.fim = false;
      this.t = 0;
      this.visitadas = new Set([0]);
      this.abatidos = 0;
      this.danoRecebido = 0;
      this.particulas = [];
      this.textos = [];
      this.tremor = 0;
      this.cacheChao = new Map();
      this.p = { x: W / 2, y: H / 2, r: 6, hp: cfg.hp || 6, hpMax: cfg.hpMax || 6, inv: 0, dashT: 0, dashCd: 0, fireCd: 0, fx: 0, fy: 1, vx: 0, vy: 0, orbita: 0 };
      this.recalcular();
      this.p.hp = Math.min(this.p.hp, this.p.hpMax);
      const ultima = [...this.limpas].filter((i) => i !== 0).pop();
      this.entrarSala(ultima === undefined ? 0 : ultima, null);
    }

    // ------------------------------------------------------------------ atributos vindos das relíquias
    tem(id) {
      return this.reliquias.includes(id);
    }

    recalcular() {
      const n = (id) => (this.tem(id) ? 1 : 0);
      this.dano = 1 + 0.6 * n("brasa_raposa");
      this.velJogador = 118 * (1 + 0.15 * n("cauda_veloz"));
      this.alcance = 0.85 * (1 + 0.4 * n("lanterna_dourada"));
      this.iframes = 1 + 0.6 * n("pelagem_runica");
      this.pierce = n("pedra_lunar");
      this.dobrado = n("selo_dobrado");
      this.orbital = n("espirito_orbital");
      const base = 6 + 2 * n("talisma_kitsune");
      if (this.p) {
        const ganhou = base - this.p.hpMax;
        this.p.hpMax = base;
        if (ganhou > 0) this.p.hp = Math.min(this.p.hpMax, this.p.hp + ganhou);
      }
    }

    pegarReliquia(id) {
      if (!this.tem(id)) this.reliquias.push(id);
      this.recalcular();
    }

    // ------------------------------------------------------------------ salas
    vizinhoNoLado(i) {
      const s = this.salas[this.sala.id];
      const alvo = this.salas.find((o) => o.x === s.x + LADOS[i].dx && o.y === s.y + LADOS[i].dy);
      return alvo ? alvo.id : -1;
    }

    entrarSala(id, ladoSaida) {
      const def = this.salas[id];
      const rng = N.criarRng(N.sementeDaSala(this.semente, id));
      const S = {
        id, def, estado: "limpa", portas: [-1, -1, -1, -1], mapa: new Uint8Array(COLS * ROWS), inimigos: [], tiros: [], tirosInimigo: [], marcas: [], itens: [],
        ondas: [], bau: null, altar: null, portal: null, aberta: true, tempoEntrada: 0, chefeMorto: false, rng,
      };
      this.sala = S;
      for (let i = 0; i < 4; i += 1) S.portas[i] = this.vizinhoNoLado(i);
      this.visitadas.add(id);
      // obstáculos (nunca nas faixas das portas nem no centro, para o caminho nunca fechar)
      const livre = (c, r) => !(Math.abs(c - PC) <= 1 || Math.abs(r - PR) <= 1);
      const qtd = def.tipo === "chefe" ? 0 : def.tipo === "tesouro" || def.tipo === "recompensa" ? 2 : 3 + rng.inteiro(4);
      for (let k = 0; k < qtd; k += 1) {
        const c = 2 + rng.inteiro(COLS - 4);
        const r = 2 + rng.inteiro(ROWS - 4);
        if (livre(c, r)) S.mapa[r * COLS + c] = 1;
        if (livre(c + 1, r) && rng.prox() < 0.4 && c + 1 < COLS - 2) S.mapa[r * COLS + c + 1] = 1;
      }
      if (def.tipo === "chefe") for (const [c, r] of [[3, 2], [11, 2], [3, 8], [11, 8]]) S.mapa[r * COLS + c] = 1;
      // posição de entrada
      const e = ladoSaida;
      if (e === null) {
        this.p.x = W / 2;
        this.p.y = H / 2;
      } else if (e === 0) { this.p.x = T * 1.8; this.p.y = H / 2; }
      else if (e === 1) { this.p.x = W - T * 1.8; this.p.y = H / 2; }
      else if (e === 2) { this.p.x = W / 2; this.p.y = T * 1.8; }
      else { this.p.x = W / 2; this.p.y = H - T * 1.8; }
      this.tiros = [];
      const jaLimpa = this.limpas.has(id);
      if (jaLimpa) {
        S.estado = "limpa";
        if (def.tipo === "tesouro") S.bau = { x: W / 2, y: H / 2, aberto: true };
        if (def.tipo === "chefe") S.portal = { x: W / 2, y: H / 2, t: 0 };
      } else if (def.tipo === "tesouro") {
        S.estado = "interativa";
        S.bau = { x: W / 2, y: H / 2, aberto: false };
      } else if (def.tipo === "recompensa") {
        S.estado = "interativa";
        const of = N.ofertas(this.semente, id);
        S.altar = of.map((rid, i) => ({ x: W / 2 + (i - 1) * 92, y: H / 2 - 10, id: rid, pego: false }));
      } else if (def.tipo === "inicio") {
        S.estado = "limpa";
      } else {
        this.montarOndas(S, def, rng);
        S.estado = "entrando";
        S.aberta = false;
        S.tempoEntrada = 0.55;
      }
      S.aberta = S.estado === "limpa" || S.estado === "interativa";
      this.ev.sala && this.ev.sala({ id, tipo: def.tipo, limpa: jaLimpa });
    }

    montarOndas(S, def, rng) {
      const dist_ = def.dist;
      const pesos = dist_ >= 3 ? [["limo", 3], ["atirador", 3], ["javali", 2], ["vaga", 2]] : [["limo", 5], ["atirador", 2], ["javali", 1]];
      const total = pesos.reduce((a, b) => a + b[1], 0);
      const escolher = () => {
        let v = rng.prox() * total;
        for (const [k, p] of pesos) { v -= p; if (v <= 0) return k; }
        return "limo";
      };
      if (def.tipo === "chefe") {
        S.ondas = [[{ tipo: "guardiao", x: W / 2, y: H / 2 - 40 }]];
        return;
      }
      const lista = [];
      for (let i = 0; i < def.inimigos; i += 1) lista.push({ tipo: escolher(), elite: def.tipo === "desafio" });
      const pos = () => {
        for (let k = 0; k < 60; k += 1) {
          const c = 2 + rng.inteiro(COLS - 4);
          const r = 2 + rng.inteiro(ROWS - 4);
          const x = c * T + T / 2;
          const y = r * T + T / 2;
          if (S.mapa[r * COLS + c] === 0 && dist(x, y, this.p.x, this.p.y) > 120) return { x, y };
        }
        return { x: W / 2, y: H / 2 };
      };
      for (const l of lista) Object.assign(l, pos());
      S.ondas = def.tipo === "desafio" ? [lista.slice(0, Math.ceil(lista.length / 2)), lista.slice(Math.ceil(lista.length / 2))] : [lista];
    }

    soltarOnda(S) {
      const onda = S.ondas.shift();
      if (!onda) return;
      for (const l of onda) S.marcas.push({ ...l, t: 0.7 });
    }

    criarInimigo(l) {
      const d = INIMIGOS[l.tipo];
      const mult = l.elite ? 1.5 : 1;
      return {
        tipo: l.tipo, x: l.x, y: l.y, r: d.r, hp: d.hp * mult, hpMax: d.hp * mult, vel: d.vel * (l.elite ? 1.12 : 1), elite: !!l.elite, cor: d.cor,
        t: Math.random() * 2, estado: "anda", et: 0.8 + Math.random() * 0.8, tiroT: 1 + Math.random() * 1.2, dx: 0, dy: 0, flash: 0, fase: 1, ang: Math.random() * 6.28, lateral: Math.random() < 0.5 ? 1 : -1,
      };
    }

    // ------------------------------------------------------------------ colisão
    solidoTile(S, c, r) {
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return true;
      if (c === 0 || r === 0 || c === COLS - 1 || r === ROWS - 1) {
        if (!S.aberta) return true;
        if (c === COLS - 1 && r === PR && S.portas[0] >= 0) return false;
        if (c === 0 && r === PR && S.portas[1] >= 0) return false;
        if (r === ROWS - 1 && c === PC && S.portas[2] >= 0) return false;
        if (r === 0 && c === PC && S.portas[3] >= 0) return false;
        return true;
      }
      return S.mapa[r * COLS + c] === 1;
    }

    solidoPx(S, x, y) {
      return this.solidoTile(S, Math.floor(x / T), Math.floor(y / T));
    }

    colide(S, x, y, r) {
      return this.solidoPx(S, x - r, y - r) || this.solidoPx(S, x + r, y - r) || this.solidoPx(S, x - r, y + r) || this.solidoPx(S, x + r, y + r);
    }

    mover(S, e, dx, dy) {
      if (!this.colide(S, e.x + dx, e.y, e.r)) e.x += dx;
      if (!this.colide(S, e.x, e.y + dy, e.r)) e.y += dy;
    }

    // ------------------------------------------------------------------ passo
    passo(dt) {
      if (this.pausado || this.fim) return;
      dt = Math.min(dt, 0.05);
      this.t += dt;
      const S = this.sala;
      const p = this.p;
      p.inv = Math.max(0, p.inv - dt);
      p.fireCd = Math.max(0, p.fireCd - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      this.tremor = Math.max(0, this.tremor - dt * 20);
      this.moverJogador(S, dt);
      this.atirar(S, dt);
      this.orbitais(S, dt);
      this.atualizarSala(S, dt);
      this.atualizarTiros(S, dt);
      this.itensDaSala(S, dt);
      for (const f of this.particulas) { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; f.t -= dt; }
      this.particulas = this.particulas.filter((f) => f.t > 0);
      for (const f of this.textos) { f.y -= 22 * dt; f.t -= dt; }
      this.textos = this.textos.filter((f) => f.t > 0);
      this.entrada.dash = false;
      this.atravessarPortas(S);
    }

    moverJogador(S, dt) {
      const p = this.p;
      const e = this.entrada;
      let mx = clamp(e.mx, -1, 1);
      let my = clamp(e.my, -1, 1);
      const m = Math.hypot(mx, my);
      if (m > 1) { mx /= m; my /= m; }
      if (e.dash && p.dashCd <= 0 && (Math.abs(mx) + Math.abs(my) > 0.1 || p.fx || p.fy)) {
        p.dashT = 0.16;
        p.dashCd = 1.6;
        p.inv = Math.max(p.inv, 0.28);
        const d = Math.hypot(mx, my) > 0.1 ? [mx / Math.hypot(mx, my), my / Math.hypot(mx, my)] : [p.fx, p.fy];
        p.dvx = d[0];
        p.dvy = d[1];
        this.rastro(p.x, p.y, COR.brasa, 8);
        this.ev.som && this.ev.som("dash");
      }
      let vx;
      let vy;
      if (p.dashT > 0) {
        p.dashT -= dt;
        vx = p.dvx * 420;
        vy = p.dvy * 420;
        if (Math.random() < 0.7) this.rastro(p.x, p.y, COR.ouro, 1);
      } else {
        vx = mx * this.velJogador;
        vy = my * this.velJogador;
      }
      p.vx = vx;
      p.vy = vy;
      this.mover(S, p, vx * dt, vy * dt);
      // ajuda para acertar a porta: perto de uma porta aberta, a raposa é puxada suavemente para o meio dela
      if (S.aberta) {
        const k = Math.min(1, dt * 9);
        if (S.portas[0] >= 0 && p.x > W - T * 1.4 && Math.abs(p.y - H / 2) < T * 0.9) p.y += (H / 2 - p.y) * k;
        if (S.portas[1] >= 0 && p.x < T * 1.4 && Math.abs(p.y - H / 2) < T * 0.9) p.y += (H / 2 - p.y) * k;
        if (S.portas[2] >= 0 && p.y > H - T * 1.4 && Math.abs(p.x - W / 2) < T * 0.9) p.x += (W / 2 - p.x) * k;
        if (S.portas[3] >= 0 && p.y < T * 1.4 && Math.abs(p.x - W / 2) < T * 0.9) p.x += (W / 2 - p.x) * k;
      }
      p.x = clamp(p.x, 2, W - 2);
      p.y = clamp(p.y, 2, H - 2);
      p.orbita += dt * 3.2;
    }

    alvoDoTiro() {
      const p = this.p;
      const e = this.entrada;
      if (e.ax || e.ay) {
        const m = Math.hypot(e.ax, e.ay);
        return [e.ax / m, e.ay / m];
      }
      if (e.alvo) {
        const d = dist(e.alvo.x, e.alvo.y, p.x, p.y);
        if (d > 4) return [(e.alvo.x - p.x) / d, (e.alvo.y - p.y) / d];
      }
      if (e.auto) {
        let melhor = null;
        let md = 1e9;
        for (const i of this.sala.inimigos) {
          const d = dist(i.x, i.y, p.x, p.y);
          if (d < md) { md = d; melhor = i; }
        }
        if (melhor) return [(melhor.x - p.x) / md, (melhor.y - p.y) / md];
        return [p.fx, p.fy];
      }
      return null;
    }

    atirar(S, dt) {
      const p = this.p;
      const e = this.entrada;
      if (!(e.atira || e.auto || e.ax || e.ay) || p.fireCd > 0 || p.dashT > 0) return;
      const d = this.alvoDoTiro();
      if (!d) return;
      p.fx = d[0];
      p.fy = d[1];
      p.fireCd = 0.3;
      const ang = Math.atan2(d[1], d[0]);
      const angs = this.dobrado ? [ang - 0.11, ang + 0.11] : [ang];
      for (const a of angs) {
        S.tiros.push({ x: p.x + Math.cos(a) * 10, y: p.y + Math.sin(a) * 10, vx: Math.cos(a) * 270, vy: Math.sin(a) * 270, r: 4, vida: this.alcance, dano: this.dano, pierce: this.pierce, acertou: new Set() });
      }
      this.ev.som && this.ev.som("tiro");
    }

    orbitais(S, dt) {
      if (!this.orbital) return;
      const p = this.p;
      for (let k = 0; k < this.orbital + 1; k += 1) {
        const a = p.orbita * 1.5 + (k * Math.PI * 2) / (this.orbital + 1);
        const ox = p.x + Math.cos(a) * 34;
        const oy = p.y + Math.sin(a) * 34;
        for (const i of S.inimigos) {
          if (i.orbCd > 0) { i.orbCd -= dt / (this.orbital + 1); continue; }
          if (dist(ox, oy, i.x, i.y) < i.r + 6) { this.ferirInimigo(S, i, 0.8); i.orbCd = 0.45; }
        }
      }
    }

    atualizarSala(S, dt) {
      const p = this.p;
      if (S.estado === "entrando") {
        S.tempoEntrada -= dt;
        if (S.tempoEntrada <= 0) { S.estado = "luta"; this.soltarOnda(S); }
        return;
      }
      for (const m of S.marcas) m.t -= dt;
      for (const m of S.marcas.filter((x) => x.t <= 0)) {
        S.inimigos.push(this.criarInimigo(m));
        this.rastro(m.x, m.y, COR.lilas, 6);
      }
      S.marcas = S.marcas.filter((m) => m.t > 0);
      for (const i of S.inimigos) this.pensar(S, i, dt);
      S.inimigos = S.inimigos.filter((i) => i.hp > 0);
      if (S.estado === "luta" && S.inimigos.length === 0 && S.marcas.length === 0) {
        if (S.ondas.length) {
          S.espera = (S.espera || 0) + dt;
          if (S.espera > 1) { S.espera = 0; this.soltarOnda(S); this.mensagem("Mais um bando!"); }
        } else this.limparSala(S);
      }
      if (S.portal) {
        S.portal.t += dt;
        if (dist(p.x, p.y, S.portal.x, S.portal.y) < 22 && !this.fim) {
          this.fim = true;
          this.ev.venceu && this.ev.venceu();
        }
      }
    }

    pensar(S, i, dt) {
      const p = this.p;
      i.t += dt;
      i.flash = Math.max(0, i.flash - dt);
      const dx = p.x - i.x;
      const dy = p.y - i.y;
      const d = Math.max(0.001, Math.hypot(dx, dy));
      const ux = dx / d;
      const uy = dy / d;
      if (i.tipo === "limo") {
        this.mover(S, i, ux * i.vel * dt, uy * i.vel * dt);
      } else if (i.tipo === "atirador") {
        const querDist = 150;
        const dir = d < querDist - 30 ? -1 : d > querDist + 40 ? 1 : 0;
        this.mover(S, i, (ux * dir + -uy * 0.4 * i.lateral) * i.vel * dt, (uy * dir + ux * 0.4 * i.lateral) * i.vel * dt);
        i.tiroT -= dt;
        if (i.tiroT <= 0) { i.tiroT = 1.9; this.tiroInimigo(S, i.x, i.y, ux, uy, 140, 1); }
      } else if (i.tipo === "javali") {
        i.et -= dt;
        if (i.estado === "anda") {
          this.mover(S, i, ux * 26 * dt, uy * 26 * dt);
          if (i.et <= 0) { i.estado = "mira"; i.et = 0.55; i.dx = ux; i.dy = uy; }
        } else if (i.estado === "mira") {
          i.dx = ux; i.dy = uy;
          if (i.et <= 0) { i.estado = "investe"; i.et = 1.2; }
        } else if (i.estado === "investe") {
          const antes = [i.x, i.y];
          this.mover(S, i, i.dx * 250 * dt, i.dy * 250 * dt);
          if ((Math.abs(i.x - antes[0]) + Math.abs(i.y - antes[1])) < 250 * dt * 0.5 || i.et <= 0) { i.estado = "tonto"; i.et = 0.9; this.tremor = Math.max(this.tremor, 4); this.rastro(i.x, i.y, COR.osso, 6); }
        } else if (i.et <= 0) { i.estado = "anda"; i.et = 0.8 + Math.random() * 0.8; }
      } else if (i.tipo === "vaga") {
        i.ang += dt * 1.6 * i.lateral;
        const alvoX = p.x + Math.cos(i.ang) * 100;
        const alvoY = p.y + Math.sin(i.ang) * 80;
        const vx = alvoX - i.x;
        const vy = alvoY - i.y;
        const vm = Math.max(0.001, Math.hypot(vx, vy));
        this.mover(S, i, (vx / vm) * i.vel * dt, (vy / vm) * i.vel * dt);
        i.tiroT -= dt;
        if (i.tiroT <= 0) {
          i.tiroT = 2.6;
          for (let k = 0; k < 4; k += 1) { const a = i.ang + (k * Math.PI) / 2; this.tiroInimigo(S, i.x, i.y, Math.cos(a), Math.sin(a), 110, 1); }
        }
      } else if (i.tipo === "guardiao") {
        this.pensarChefe(S, i, dt, ux, uy, d);
      }
      // dano de contato (o chefe e a investida machucam mais)
      if (i.hp > 0 && p.inv <= 0 && dist(i.x, i.y, p.x, p.y) < i.r + 7) {
        this.ferirJogador(i.tipo === "guardiao" ? 2 : 1, ux, uy);
      }
    }

    pensarChefe(S, b, dt, ux, uy, d) {
      b.fase = b.hp <= b.hpMax / 2 ? 2 : 1;
      if (b.estado === "anda" || b.estado === "tonto") {
        const v = b.fase === 2 ? 52 : 34;
        this.mover(S, b, ux * v * dt, uy * v * dt);
      }
      b.tiroT -= dt;
      if (b.tiroT <= 0 && b.estado === "anda") {
        const n = b.fase === 2 ? 12 : 8;
        b.espiral = (b.espiral || 0) + 0.33;
        for (let k = 0; k < n; k += 1) { const a = b.espiral + (k * Math.PI * 2) / n; this.tiroInimigo(S, b.x, b.y, Math.cos(a), Math.sin(a), b.fase === 2 ? 125 : 105, 1); }
        b.tiroT = b.fase === 2 ? 1.7 : 2.3;
        this.tremor = Math.max(this.tremor, 3);
      }
      b.invoca = (b.invoca === undefined ? 5 : b.invoca) - dt;
      if (b.invoca <= 0 && S.inimigos.length < 4) {
        b.invoca = b.fase === 2 ? 6 : 9;
        for (let k = 0; k < 2; k += 1) S.marcas.push({ tipo: "limo", x: clamp(b.x + (k ? 60 : -60), T * 2, W - T * 2), y: clamp(b.y + 40, T * 2, H - T * 2), t: 0.8 });
      }
      if (b.fase === 2) {
        b.et -= dt;
        if (b.estado === "anda" && b.et <= 0) { b.estado = "mira"; b.et = 0.7; }
        else if (b.estado === "mira") { b.dx = ux; b.dy = uy; if (b.et <= 0) { b.estado = "investe"; b.et = 0.9; } }
        else if (b.estado === "investe") {
          this.mover(S, b, b.dx * 230 * dt, b.dy * 230 * dt);
          if (b.et <= 0) { b.estado = "tonto"; b.et = 1.1; this.tremor = Math.max(this.tremor, 6); }
        } else if (b.estado === "tonto" && b.et <= 0) { b.estado = "anda"; b.et = 4 + Math.random() * 2; }
      }
    }

    tiroInimigo(S, x, y, ux, uy, vel, dano) {
      S.tirosInimigo.push({ x, y, vx: ux * vel, vy: uy * vel, r: 4, vida: 4, dano });
    }

    atualizarTiros(S, dt) {
      const p = this.p;
      for (const t of S.tiros) {
        t.x += t.vx * dt;
        t.y += t.vy * dt;
        t.vida -= dt;
        if (this.solidoPx(S, t.x, t.y)) { t.vida = 0; this.rastro(t.x, t.y, COR.brasa, 3); continue; }
        for (const i of S.inimigos) {
          if (t.acertou.has(i) || i.hp <= 0) continue;
          if (dist(t.x, t.y, i.x, i.y) < i.r + t.r) {
            t.acertou.add(i);
            this.ferirInimigo(S, i, t.dano);
            if (t.pierce > 0) t.pierce -= 1;
            else { t.vida = 0; break; }
          }
        }
      }
      S.tiros = S.tiros.filter((t) => t.vida > 0);
      for (const t of S.tirosInimigo) {
        t.x += t.vx * dt;
        t.y += t.vy * dt;
        t.vida -= dt;
        if (this.solidoPx(S, t.x, t.y)) { t.vida = 0; continue; }
        if (p.inv <= 0 && dist(t.x, t.y, p.x, p.y) < 7 + t.r) { t.vida = 0; this.ferirJogador(t.dano, t.vx, t.vy); }
      }
      S.tirosInimigo = S.tirosInimigo.filter((t) => t.vida > 0);
    }

    ferirInimigo(S, i, dano) {
      i.hp -= dano;
      i.flash = 0.12;
      this.rastro(i.x, i.y, i.cor, 3);
      if (i.hp <= 0 && !i.morto) {
        i.morto = true;
        this.abatidos += 1;
        this.rastro(i.x, i.y, i.cor, i.tipo === "guardiao" ? 40 : 10);
        this.ev.som && this.ev.som("morre");
        if (i.tipo === "guardiao") {
          S.chefeMorto = true;
          S.tirosInimigo = [];
          S.marcas = [];
          S.ondas = [];
          S.inimigos.forEach((o) => { o.hp = 0; });
          this.tremor = 10;
        }
      }
    }

    ferirJogador(dano, dx, dy) {
      const p = this.p;
      if (p.inv > 0 || this.fim) return;
      p.hp -= dano;
      this.danoRecebido += dano;
      p.inv = this.iframes;
      this.tremor = Math.max(this.tremor, 6);
      this.rastro(p.x, p.y, COR.vermelho, 10);
      const m = Math.max(0.001, Math.hypot(dx, dy));
      this.mover(this.sala, p, (dx / m) * 14, (dy / m) * 14);
      this.ev.som && this.ev.som("dano");
      if (p.hp <= 0) {
        p.hp = 0;
        this.fim = true;
        this.ev.morreu && this.ev.morreu();
      }
    }

    limparSala(S) {
      if (S.estado === "limpa") return;
      S.estado = "limpa";
      S.aberta = true;
      this.limpas.add(S.id);
      if (S.def.tipo === "chefe") S.portal = { x: W / 2, y: H / 2, t: 0 };
      const folha = this.tem("folha_cura") ? 1 : 0;
      if (folha) this.curar(folha);
      if (S.def.tipo === "combate" || S.def.tipo === "desafio") {
        if (Math.random() < 0.3) S.itens.push({ tipo: "coracao", x: W / 2, y: H / 2 + 36, valor: 2 });
      }
      if (S.def.valor > 0) this.textos.push({ x: this.p.x, y: this.p.y - 18, t: 1.8, txt: `+${S.def.valor} Caudas (temporárias)`, cor: COR.ouro });
      this.mensagem(S.def.tipo === "chefe" ? "O Guardião caiu! A saída se abriu." : "Sala limpa.");
      this.ev.som && this.ev.som("limpa");
      this.ev.salaLimpa && this.ev.salaLimpa({ sala: S.id, reliquia: null });
    }

    itensDaSala(S, dt) {
      const p = this.p;
      if (S.bau && !S.bau.aberto && dist(p.x, p.y, S.bau.x, S.bau.y) < 22) {
        S.bau.aberto = true;
        this.rastro(S.bau.x, S.bau.y, COR.ouro, 18);
        S.itens.push({ tipo: "coracao", x: S.bau.x, y: S.bau.y + 30, valor: 2 });
        this.limparSala(S);
      }
      if (S.altar && S.estado === "interativa") {
        for (const a of S.altar) {
          if (!a.pego && dist(p.x, p.y, a.x, a.y) < 20) {
            a.pego = true;
            for (const o of S.altar) if (o !== a) o.some = true;
            this.pegarReliquia(a.id);
            this.mensagem(`${NOMES_RELIQUIAS[a.id][0]}: ${NOMES_RELIQUIAS[a.id][1]}`);
            this.rastro(a.x, a.y, COR.lilas, 20);
            S.estado = "limpa";
            S.aberta = true;
            this.limpas.add(S.id);
            this.ev.som && this.ev.som("reliquia");
            this.ev.salaLimpa && this.ev.salaLimpa({ sala: S.id, reliquia: a.id });
            break;
          }
        }
      }
      for (const it of S.itens) {
        if (dist(p.x, p.y, it.x, it.y) < 16 && p.hp < p.hpMax) {
          this.curar(it.valor);
          it.pego = true;
        }
      }
      S.itens = S.itens.filter((i) => !i.pego);
    }

    curar(v) {
      this.p.hp = Math.min(this.p.hpMax, this.p.hp + v);
      this.textos.push({ x: this.p.x, y: this.p.y - 14, t: 1.2, txt: "+ vida", cor: COR.verde });
      this.ev.som && this.ev.som("cura");
    }

    atravessarPortas(S) {
      const p = this.p;
      if (!S.aberta || this.fim) return;
      let lado = -1;
      if (p.x > W - 11 && S.portas[0] >= 0) lado = 0;
      else if (p.x < 11 && S.portas[1] >= 0) lado = 1;
      else if (p.y > H - 11 && S.portas[2] >= 0) lado = 2;
      else if (p.y < 11 && S.portas[3] >= 0) lado = 3;
      if (lado < 0) return;
      const alvo = S.portas[lado];
      // chega pelo lado oposto: saiu pelo leste (0), entra pelo oeste: o índice do lado de ENTRADA na sala nova é o mesmo mapeamento de entrarSala
      this.entrarSala(alvo, lado);
    }

    mensagem(t) {
      this.ev.msg && this.ev.msg(t);
    }

    rastro(x, y, cor, n) {
      if (this.reduzir) n = Math.ceil(n / 3);
      for (let k = 0; k < n; k += 1) {
        const a = Math.random() * 6.283;
        const v = 20 + Math.random() * 70;
        this.particulas.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.3 + Math.random() * 0.4, cor, s: 1 + Math.random() * 2, g: 0 });
      }
    }

    // ------------------------------------------------------------------ resumo para o HUD
    resumo() {
      const S = this.sala;
      const chefe = S.inimigos.find((i) => i.tipo === "guardiao");
      return {
        sala: S.id, tipo: S.def.tipo, hp: this.p.hp, hpMax: this.p.hpMax, vivos: S.inimigos.length + S.marcas.length, chefe: chefe ? chefe.hp / chefe.hpMax : null,
        dash: 1 - this.p.dashCd / 1.6, limpas: this.limpas.size - 1, reliquias: this.reliquias.slice(), estado: S.estado,
      };
    }

    // ------------------------------------------------------------------ desenho
    chao(S) {
      let c = this.cacheChao.get(S.id);
      if (c) return c;
      const doc = typeof document !== "undefined" ? document : null;
      if (!doc) return null;
      c = doc.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d");
      const rng = N.criarRng(N.sementeDaSala(this.semente, S.id) ^ 0x5bd1e995);
      for (let r = 0; r < ROWS; r += 1) {
        for (let q = 0; q < COLS; q += 1) {
          const borda = q === 0 || r === 0 || q === COLS - 1 || r === ROWS - 1;
          const v = hash2(q, r + S.id * 13);
          if (borda) {
            g.fillStyle = v < 0.5 ? "#2b2218" : "#32281c";
            g.fillRect(q * T, r * T, T, T);
            g.fillStyle = "rgba(0,0,0,.35)";
            g.fillRect(q * T, r * T + T - 3, T, 3);
            g.fillStyle = "rgba(255,220,160,.07)";
            g.fillRect(q * T, r * T, T, 2);
            g.fillStyle = "rgba(0,0,0,.25)";
            g.fillRect(q * T + (v < 0.5 ? 10 : 20), r * T, 2, T - 3);
          } else {
            g.fillStyle = v < 0.33 ? "#22332a" : v < 0.66 ? "#26382e" : "#1f2e25";
            g.fillRect(q * T, r * T, T, T);
            g.fillStyle = "rgba(0,0,0,.28)";
            g.fillRect(q * T, r * T, T, 1);
            g.fillRect(q * T, r * T, 1, T);
          }
        }
      }
      for (let k = 0; k < 26; k += 1) {
        const x = T + rng.prox() * (W - 2 * T);
        const y = T + rng.prox() * (H - 2 * T);
        g.fillStyle = "rgba(60,120,70,.22)";
        g.beginPath();
        g.ellipse(x, y, 8 + rng.prox() * 16, 5 + rng.prox() * 9, rng.prox() * 3, 0, 6.283);
        g.fill();
      }
      g.strokeStyle = "rgba(0,0,0,.35)";
      for (let k = 0; k < 8; k += 1) {
        let x = T + rng.prox() * (W - 2 * T);
        let y = T + rng.prox() * (H - 2 * T);
        g.beginPath();
        g.moveTo(x, y);
        for (let j = 0; j < 4; j += 1) { x += (rng.prox() - 0.5) * 22; y += (rng.prox() - 0.5) * 22; g.lineTo(x, y); }
        g.stroke();
      }
      // runas apagadas no centro
      g.strokeStyle = "rgba(181,140,255,.10)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(W / 2, H / 2, 64, 0, 6.283);
      g.stroke();
      g.beginPath();
      g.arc(W / 2, H / 2, 46, 0, 6.283);
      g.stroke();
      this.cacheChao.set(S.id, c);
      return c;
    }

    desenhar(g) {
      const S = this.sala;
      const p = this.p;
      g.save();
      g.clearRect(0, 0, W, H);
      if (this.tremor > 0.2 && !this.reduzir) g.translate((Math.random() - 0.5) * this.tremor, (Math.random() - 0.5) * this.tremor);
      const ch = this.chao(S);
      if (ch) g.drawImage(ch, 0, 0);
      else { g.fillStyle = "#18231d"; g.fillRect(0, 0, W, H); }
      this.desenharPortas(g, S);
      this.desenharObstaculos(g, S);
      this.desenharObjetos(g, S);
      for (const m of S.marcas) {
        const a = 1 - m.t / 0.7;
        g.strokeStyle = `rgba(181,140,255,${0.3 + a * 0.6})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(m.x, m.y, 6 + (1 - a) * 12, 0, 6.283);
        g.stroke();
      }
      for (const it of S.itens) this.desenharCoracao(g, it.x, it.y, 6, COR.vermelho);
      for (const i of S.inimigos) this.desenharInimigo(g, i);
      for (const t of S.tirosInimigo) { g.fillStyle = COR.lilas; g.beginPath(); g.arc(t.x, t.y, t.r, 0, 6.283); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(t.x, t.y, 1.6, 0, 6.283); g.fill(); }
      for (const t of S.tiros) {
        g.fillStyle = "rgba(245,154,59,.35)";
        g.beginPath(); g.arc(t.x - t.vx * 0.02, t.y - t.vy * 0.02, t.r + 2, 0, 6.283); g.fill();
        g.fillStyle = COR.ouro; g.beginPath(); g.arc(t.x, t.y, t.r, 0, 6.283); g.fill();
      }
      this.desenharJogador(g);
      if (this.orbital) for (let k = 0; k < this.orbital + 1; k += 1) {
        const a = p.orbita * 1.5 + (k * Math.PI * 2) / (this.orbital + 1);
        g.fillStyle = COR.lilas; g.beginPath(); g.arc(p.x + Math.cos(a) * 34, p.y + Math.sin(a) * 34, 5, 0, 6.283); g.fill();
        g.fillStyle = "#fff"; g.beginPath(); g.arc(p.x + Math.cos(a) * 34, p.y + Math.sin(a) * 34, 2, 0, 6.283); g.fill();
      }
      for (const f of this.particulas) { g.globalAlpha = clamp(f.t * 2.5, 0, 1); g.fillStyle = f.cor; g.fillRect(f.x, f.y, f.s, f.s); }
      g.globalAlpha = 1;
      for (const f of this.textos) { g.globalAlpha = clamp(f.t, 0, 1); g.fillStyle = f.cor; g.font = "bold 11px sans-serif"; g.textAlign = "center"; g.fillText(f.txt, f.x, f.y); }
      g.globalAlpha = 1;
      this.desenharLuz(g);
      g.restore();
      this.desenharHud(g, S);
    }

    desenharPortas(g, S) {
      const lugares = [[W - T, PR * T, 1, 0], [0, PR * T, -1, 0], [PC * T, H - T, 0, 1], [PC * T, 0, 0, -1]];
      for (let i = 0; i < 4; i += 1) {
        if (S.portas[i] < 0) continue;
        const [x, y] = lugares[i];
        if (S.aberta) {
          g.fillStyle = "#07050a";
          g.fillRect(x, y, T, T);
          g.fillStyle = COR.ouro;
          if (i < 2) { g.fillRect(x, y, T, 2); g.fillRect(x, y + T - 2, T, 2); } else { g.fillRect(x, y, 2, T); g.fillRect(x + T - 2, y, 2, T); }
        } else {
          g.fillStyle = "#3a2616";
          g.fillRect(x, y, T, T);
          g.strokeStyle = "rgba(181,140,255,.8)";
          g.lineWidth = 2;
          g.strokeRect(x + 3, y + 3, T - 6, T - 6);
          g.beginPath();
          if (i < 2) { g.moveTo(x + 6, y + T / 2); g.lineTo(x + T - 6, y + T / 2); } else { g.moveTo(x + T / 2, y + 6); g.lineTo(x + T / 2, y + T - 6); }
          g.stroke();
        }
      }
    }

    desenharObstaculos(g, S) {
      for (let r = 1; r < ROWS - 1; r += 1) {
        for (let c = 1; c < COLS - 1; c += 1) {
          if (S.mapa[r * COLS + c] !== 1) continue;
          const x = c * T;
          const y = r * T;
          g.fillStyle = "rgba(0,0,0,.4)";
          g.fillRect(x + 2, y + 6, T - 2, T - 2);
          g.fillStyle = "#4a4a40";
          g.fillRect(x + 1, y + 1, T - 4, T - 6);
          g.fillStyle = "#5d5b4e";
          g.fillRect(x + 1, y + 1, T - 4, 6);
          g.fillStyle = COR.musgo;
          g.fillRect(x + 3, y + 1, 10, 4);
          g.fillRect(x + 18, y + 2, 7, 3);
        }
      }
    }

    desenharObjetos(g, S) {
      if (S.bau) {
        const b = S.bau;
        g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(b.x - 14, b.y + 8, 28, 6);
        g.fillStyle = "#6b4423"; g.fillRect(b.x - 13, b.y - 6, 26, 15);
        g.fillStyle = b.aberto ? "#2a1a0e" : "#8a5a2b"; g.fillRect(b.x - 13, b.y - 12, 26, b.aberto ? 4 : 8);
        g.fillStyle = COR.ouro; g.fillRect(b.x - 2, b.y - 6, 4, 6);
        if (b.aberto) { g.fillStyle = "rgba(242,193,78,.25)"; g.beginPath(); g.arc(b.x, b.y - 6, 14, 0, 6.283); g.fill(); }
      }
      if (S.altar) {
        for (const a of S.altar) {
          if (a.some) continue;
          g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(a.x - 13, a.y + 12, 26, 6);
          g.fillStyle = "#4a4a40"; g.fillRect(a.x - 11, a.y + 4, 22, 12);
          const cor = N.RELIQUIAS[a.id] === "epica" ? COR.lilas : N.RELIQUIAS[a.id] === "rara" ? "#6fc0ff" : COR.ouro;
          const flut = Math.sin(this.t * 3 + a.x) * 3;
          g.fillStyle = cor; g.globalAlpha = 0.25; g.beginPath(); g.arc(a.x, a.y - 8 + flut, 14, 0, 6.283); g.fill(); g.globalAlpha = 1;
          this.desenharRelicario(g, a.id, a.x, a.y - 8 + flut, cor);
          if (dist(this.p.x, this.p.y, a.x, a.y) < 70 && !a.pego) {
            g.fillStyle = "#fff"; g.font = "bold 10px sans-serif"; g.textAlign = "center";
            g.fillText(NOMES_RELIQUIAS[a.id][0], a.x, a.y + 30);
          }
        }
      }
      if (S.portal) {
        const p = S.portal;
        const r = 18 + Math.sin(p.t * 3) * 2;
        g.fillStyle = "rgba(181,140,255,.25)"; g.beginPath(); g.arc(p.x, p.y, r + 10, 0, 6.283); g.fill();
        g.strokeStyle = COR.lilas; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, r, 0, 6.283); g.stroke();
        g.strokeStyle = COR.ouro; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, r - 7, p.t * 2, p.t * 2 + 4); g.stroke();
        g.fillStyle = "#fff"; g.font = "bold 10px sans-serif"; g.textAlign = "center"; g.fillText("Saída", p.x, p.y + r + 14);
      }
    }

    desenharRelicario(g, id, x, y, cor) {
      g.fillStyle = cor;
      g.strokeStyle = cor;
      g.lineWidth = 2;
      g.beginPath();
      if (id === "brasa_raposa") { g.moveTo(x, y - 9); g.quadraticCurveTo(x + 9, y, x, y + 8); g.quadraticCurveTo(x - 9, y, x, y - 9); g.fill(); }
      else if (id === "cauda_veloz") { g.moveTo(x - 9, y + 5); g.quadraticCurveTo(x, y - 12, x + 9, y - 2); g.stroke(); }
      else if (id === "lanterna_dourada") { g.fillRect(x - 5, y - 6, 10, 12); g.clearRect(x - 2, y - 3, 4, 6); g.fillRect(x - 2, y - 3, 4, 6); }
      else if (id === "folha_cura") { g.ellipse(x, y, 9, 5, -0.6, 0, 6.283); g.fill(); }
      else if (id === "talisma_kitsune") { g.moveTo(x, y - 9); g.lineTo(x + 7, y); g.lineTo(x, y + 9); g.lineTo(x - 7, y); g.closePath(); g.fill(); }
      else if (id === "pelagem_runica") { g.arc(x, y, 8, 0, 6.283); g.stroke(); }
      else if (id === "pedra_lunar") { g.arc(x, y, 9, 0.6, 5.7); g.stroke(); }
      else if (id === "selo_dobrado") { g.arc(x - 4, y, 6, 0, 6.283); g.stroke(); g.beginPath(); g.arc(x + 4, y, 6, 0, 6.283); g.stroke(); }
      else { g.arc(x, y, 4, 0, 6.283); g.fill(); g.beginPath(); g.arc(x, y, 9, 0, 6.283); g.stroke(); }
    }

    desenharCoracao(g, x, y, s, cor) {
      g.fillStyle = cor;
      g.beginPath();
      g.arc(x - s / 2, y - s / 3, s / 2, 0, 6.283);
      g.arc(x + s / 2, y - s / 3, s / 2, 0, 6.283);
      g.fill();
      g.beginPath();
      g.moveTo(x - s, y - s / 5);
      g.lineTo(x, y + s);
      g.lineTo(x + s, y - s / 5);
      g.fill();
    }

    desenharJogador(g) {
      const p = this.p;
      if (p.inv > 0 && !this.reduzir && Math.floor(this.t * 20) % 2 === 0 && p.dashT <= 0) return;
      const ang = Math.atan2(p.fy, p.fx);
      g.save();
      g.translate(p.x, p.y);
      g.fillStyle = "rgba(0,0,0,.35)";
      g.beginPath(); g.ellipse(0, 7, 9, 4, 0, 0, 6.283); g.fill();
      g.fillStyle = "rgba(245,154,59,.25)"; g.beginPath(); g.arc(0, 0, 15, 0, 6.283); g.fill();
      // cauda de chama atrás
      const m = Math.hypot(p.vx, p.vy) > 5 ? Math.atan2(p.vy, p.vx) + Math.PI : ang + Math.PI;
      g.fillStyle = COR.ouro;
      g.beginPath();
      g.moveTo(Math.cos(m + 0.5) * 6, Math.sin(m + 0.5) * 6);
      g.quadraticCurveTo(Math.cos(m) * 20 + Math.sin(this.t * 8) * 2, Math.sin(m) * 20, Math.cos(m - 0.5) * 6, Math.sin(m - 0.5) * 6);
      g.fill();
      // corpo (um espírito-raposa sem rosto: orbe, duas orelhas e um brilho)
      g.fillStyle = COR.laranja; g.beginPath(); g.arc(0, 0, 8, 0, 6.283); g.fill();
      g.fillStyle = COR.brasa; g.beginPath(); g.arc(-2, -2, 5, 0, 6.283); g.fill();
      g.fillStyle = COR.laranja;
      for (const s of [-1, 1]) {
        const a = ang + s * 0.9;
        g.beginPath();
        g.moveTo(Math.cos(a - 0.3) * 6, Math.sin(a - 0.3) * 6);
        g.lineTo(Math.cos(a) * 15, Math.sin(a) * 15);
        g.lineTo(Math.cos(a + 0.3) * 6, Math.sin(a + 0.3) * 6);
        g.fill();
      }
      g.fillStyle = "#fff3d6"; g.beginPath(); g.arc(Math.cos(ang) * 3, Math.sin(ang) * 3, 2, 0, 6.283); g.fill();
      g.restore();
    }

    desenharInimigo(g, i) {
      g.save();
      g.translate(i.x, i.y);
      g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(0, i.r * 0.8, i.r, i.r * 0.4, 0, 0, 6.283); g.fill();
      const flash = i.flash > 0;
      const cor = flash ? "#ffffff" : i.cor;
      if (i.tipo === "limo") {
        const sq = 1 + Math.sin(i.t * 6) * 0.08;
        g.fillStyle = cor; g.beginPath(); g.ellipse(0, 0, i.r * sq, i.r / sq * 0.9, 0, 0, 6.283); g.fill();
        g.fillStyle = "rgba(255,255,255,.25)"; g.beginPath(); g.ellipse(-3, -4, 4, 2.5, 0, 0, 6.283); g.fill();
        g.fillStyle = "rgba(20,60,20,.5)"; g.beginPath(); g.arc(2, 2, 3, 0, 6.283); g.arc(-4, 3, 2, 0, 6.283); g.fill();
      } else if (i.tipo === "atirador") {
        const fl = Math.sin(i.t * 4) * 2;
        g.translate(0, fl);
        g.fillStyle = flash ? cor : "#2b1f44"; g.fillRect(-6, -7, 12, 14);
        g.strokeStyle = cor; g.lineWidth = 2; g.strokeRect(-6, -7, 12, 14);
        g.fillStyle = flash ? cor : COR.lilas; g.beginPath(); g.arc(0, 0, 4, 0, 6.283); g.fill();
        g.fillStyle = "rgba(181,140,255,.25)"; g.beginPath(); g.arc(0, 0, 13, 0, 6.283); g.fill();
      } else if (i.tipo === "javali") {
        const ang = Math.atan2(i.dy || 1, i.dx || 0);
        g.rotate(i.estado === "anda" || i.estado === "tonto" ? Math.atan2(this.p.y - i.y, this.p.x - i.x) : ang);
        g.fillStyle = cor; g.beginPath(); g.ellipse(0, 0, i.r + 2, i.r - 1, 0, 0, 6.283); g.fill();
        g.fillStyle = flash ? cor : "#e8c04a";
        g.beginPath(); g.moveTo(i.r, -4); g.lineTo(i.r + 8, -1); g.lineTo(i.r, 0); g.fill();
        g.beginPath(); g.moveTo(i.r, 4); g.lineTo(i.r + 8, 1); g.lineTo(i.r, 0); g.fill();
        g.fillStyle = i.estado === "mira" ? "#fff" : COR.lilas;
        g.fillRect(-6, -2, 3, 4); g.fillRect(-1, -3, 3, 6);
      } else if (i.tipo === "vaga") {
        const asa = Math.sin(i.t * 30) * 3;
        g.fillStyle = "rgba(232,192,74,.35)"; g.beginPath(); g.ellipse(-4, -2, 6, 2 + Math.abs(asa), -0.5, 0, 6.283); g.ellipse(4, -2, 6, 2 + Math.abs(asa), 0.5, 0, 6.283); g.fill();
        g.fillStyle = cor; g.beginPath(); g.arc(0, 0, i.r - 2, 0, 6.283); g.fill();
        g.fillStyle = COR.roxo; g.beginPath(); g.arc(0, 3, 3, 0, 6.283); g.fill();
      } else if (i.tipo === "guardiao") {
        const f2 = i.fase === 2;
        g.fillStyle = flash ? cor : "#4a2f16";
        for (let k = 0; k < 8; k += 1) {
          const a = (k * Math.PI) / 4 + Math.sin(i.t * 2 + k) * 0.1;
          g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a - 0.12) * (i.r + 14), Math.sin(a - 0.12) * (i.r + 14)); g.lineTo(Math.cos(a + 0.12) * (i.r + 14), Math.sin(a + 0.12) * (i.r + 14)); g.fill();
        }
        g.fillStyle = flash ? cor : "#6b4423"; g.beginPath(); g.arc(0, 0, i.r, 0, 6.283); g.fill();
        g.fillStyle = COR.musgo; g.beginPath(); g.arc(0, -i.r * 0.6, i.r * 0.7, Math.PI, 0); g.fill();
        g.fillStyle = f2 ? COR.vermelho : COR.laranja; g.beginPath(); g.arc(0, 2, 9 + Math.sin(i.t * 6) * 2, 0, 6.283); g.fill();
        g.fillStyle = "#fff3d6"; g.beginPath(); g.arc(0, 2, 4, 0, 6.283); g.fill();
        if (i.estado === "mira") { g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, i.r + 6, 0, 6.283); g.stroke(); }
      }
      if (i.elite) { g.strokeStyle = COR.ouro; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, i.r + 3, 0, 6.283); g.stroke(); }
      g.restore();
    }

    desenharLuz(g) {
      // escuridão com furo de luz ao redor da raposa e das tochas dos cantos
      const p = this.p;
      const gr = g.createRadialGradient(p.x, p.y, 70, p.x, p.y, 340);
      gr.addColorStop(0, "rgba(10,8,16,0)");
      gr.addColorStop(1, "rgba(10,8,16,.5)");
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
      const flick = this.reduzir ? 1 : 0.85 + Math.sin(this.t * 9) * 0.08 + Math.sin(this.t * 23) * 0.05;
      for (const [x, y] of [[T, T], [W - T, T], [T, H - T], [W - T, H - T]]) {
        const l = g.createRadialGradient(x, y, 2, x, y, 90 * flick);
        l.addColorStop(0, "rgba(245,154,59,.30)");
        l.addColorStop(1, "rgba(245,154,59,0)");
        g.fillStyle = l;
        g.fillRect(x - 100, y - 100, 200, 200);
        g.fillStyle = COR.brasa;
        g.fillRect(x - 2, y - 4, 4, 6);
      }
    }

    desenharHud(g, S) {
      const p = this.p;
      for (let k = 0; k < p.hpMax / 2; k += 1) {
        const x = 18 + k * 20;
        const cheio = p.hp - k * 2;
        this.desenharCoracao(g, x, 18, 7, "rgba(0,0,0,.6)");
        if (cheio >= 2) this.desenharCoracao(g, x, 18, 6, COR.vermelho);
        else if (cheio === 1) { g.save(); g.beginPath(); g.rect(x - 8, 6, 8, 20); g.clip(); this.desenharCoracao(g, x, 18, 6, COR.vermelho); g.restore(); }
      }
      g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(14, 32, 60, 5);
      g.fillStyle = p.dashCd <= 0 ? COR.ouro : COR.laranja; g.fillRect(14, 32, 60 * (1 - p.dashCd / 1.6), 5);
      const chefe = S.inimigos.find((i) => i.tipo === "guardiao");
      if (chefe) {
        g.fillStyle = "rgba(0,0,0,.65)"; g.fillRect(W / 2 - 120, H - 24, 240, 10);
        g.fillStyle = chefe.fase === 2 ? COR.vermelho : COR.laranja; g.fillRect(W / 2 - 119, H - 23, 238 * Math.max(0, chefe.hp / chefe.hpMax), 8);
        g.fillStyle = "#fff"; g.font = "bold 10px sans-serif"; g.textAlign = "center"; g.fillText(INIMIGOS.guardiao.nome, W / 2, H - 28);
      }
    }

    desenharMini(g, w, h) {
      g.clearRect(0, 0, w, h);
      const s = Math.floor(Math.min(w, h) / 7);
      const ox = (w - s * 7) / 2;
      const oy = (h - s * 7) / 2;
      const visivel = new Set(this.visitadas);
      for (const id of this.visitadas) for (const v of this.salas[id].viz) visivel.add(v);
      for (const id of visivel) {
        const sl = this.salas[id];
        const x = ox + sl.x * s;
        const y = oy + sl.y * s;
        for (const v of sl.viz) {
          if (v < id || !visivel.has(v)) continue;
          const o = this.salas[v];
          g.fillStyle = "rgba(239,227,203,.3)";
          g.fillRect(Math.min(x, ox + o.x * s) + s / 2 - 1, Math.min(y, oy + o.y * s) + s / 2 - 1, Math.abs(o.x - sl.x) * s + 2, Math.abs(o.y - sl.y) * s + 2);
        }
      }
      for (const id of visivel) {
        const sl = this.salas[id];
        const x = ox + sl.x * s;
        const y = oy + sl.y * s;
        const conhecida = this.visitadas.has(id);
        g.fillStyle = id === this.sala.id ? COR.laranja : this.limpas.has(id) ? "#8a7a4a" : conhecida ? COR.roxo : "#2a2430";
        g.fillRect(x + 2, y + 2, s - 4, s - 4);
        if (conhecida || sl.tipo === "chefe") {
          const letra = { chefe: "B", tesouro: "T", recompensa: "R", desafio: "D", inicio: "I" }[sl.tipo];
          if (letra && (conhecida || this.limpas.size > 0)) { g.fillStyle = "#fff"; g.font = `bold ${Math.floor(s * 0.55)}px sans-serif`; g.textAlign = "center"; g.fillText(letra, x + s / 2, y + s * 0.72); }
        }
      }
    }
  }

  return { Jogo, W, H, T, COLS, ROWS, NOMES_RELIQUIAS, INIMIGOS, LADOS };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AVENTURA_MOTOR;
