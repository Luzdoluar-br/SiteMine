// THE THREE CROWNS: três vitrines, um rei por dimensão, em 3D no Canvas 2D (sem bibliotecas).
// O personagem é montado texel a texel a partir da skin real (PNG 64x64) e usa a coroa vestível (data/coroas_caixas.json).
// Convenções (as mesmas do Python que gerou as imagens): frente = -z, direita do personagem = +x, y para cima, 1 texel = 1 unidade.
// Dados ao vivo: GET /painel/api/publico/reis. Sem a API (ou sem ?demo=1) nunca se mostram dados inventados.
"use strict";

(() => {
  const { $, api, el, data: fmtData } = VULPUS;
  const PARAMS = new URLSearchParams(location.search);
  const DEMO = PARAMS.get("demo") === "1";
  const ABRIR = PARAMS.get("abrir") === "1"; // só para conferir o visual: já abre as três vitrines
  const REDUZIDO = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TOQUE = matchMedia("(hover: none)").matches;

  // ------------------------------------------------------------------------------------------ as três dimensões
  const DIMS = {
    overworld: {
      chave: "overworld", nome: "Overworld", coroa: "Verdant Regalia", titulo: "Rei do Overworld",
      cor: [32, 201, 120], luz: [141, 255, 208], borda: [120, 230, 170],
    },
    nether: {
      chave: "nether", nome: "Nether", coroa: "Infernal Sovereign", titulo: "Rei do Nether",
      cor: [216, 41, 53], luz: [255, 106, 50], borda: [255, 120, 70],
    },
    end: {
      chave: "end", nome: "The End", coroa: "Void Emperor", titulo: "Rei do End",
      cor: [150, 97, 232], luz: [216, 185, 255], borda: [200, 160, 255],
    },
  };
  const ORDEM = ["overworld", "nether", "end"];
  const MODELO = { overworld: "verdant", nether: "infernal", end: "void" }; // nome da coroa no data/coroas_caixas.json

  // ------------------------------------------------------------------------------------------ matemática
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) + 1e-9;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const fixa = (v, a, b) => Math.max(a, Math.min(b, v));
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  function rotacionar(v, eixo, graus, p) {
    const a = (graus * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    let x = v[0] - p[0], y = v[1] - p[1], z = v[2] - p[2];
    if (eixo === "x") [y, z] = [y * c - z * s, y * s + z * c];
    else if (eixo === "y") [x, z] = [x * c + z * s, -x * s + z * c];
    else [x, y] = [x * c - y * s, x * s + y * c];
    return [x + p[0], y + p[1], z + p[2]];
  }

  class Camera {
    constructor(alvo, dist, yaw, pitch, foco) {
      const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
      this.pos = [alvo[0] + dist * Math.sin(y) * Math.cos(p), alvo[1] + dist * Math.sin(p), alvo[2] - dist * Math.cos(y) * Math.cos(p)];
      this.f = norm(sub(alvo, this.pos));
      this.r = norm(cross(this.f, [0, 1, 0]));
      this.u = cross(this.r, this.f);
      this.foco = foco;
    }
    proj(v, W, H, out, k) {
      const dx = v[0] - this.pos[0], dy = v[1] - this.pos[1], dz = v[2] - this.pos[2];
      const z = dx * this.f[0] + dy * this.f[1] + dz * this.f[2];
      const s = this.foco / z;
      out[k] = W / 2 + (dx * this.r[0] + dy * this.r[1] + dz * this.r[2]) * s;
      out[k + 1] = H / 2 - (dx * this.u[0] + dy * this.u[1] + dz * this.u[2]) * s;
    }
  }

  // ------------------------------------------------------------------------------------------ jogador a partir da skin
  const PARTES = ["perna_d", "perna_e", "tronco", "braco_d", "braco_e", "cabeca"];
  // ângulo de caminhada: positivo = para a frente (-z); braço e perna do mesmo lado vão em sentidos opostos
  const FASE = { perna_d: 1, perna_e: -1, tronco: 0, braco_d: -1, braco_e: 1, cabeca: 0 };

  function eFino(rgba) {
    for (let y = 20; y < 32; y++) if (rgba[(y * 64 + 47) * 4 + 3] > 0) return false;
    return true;
  }

  function partesDaSkin(fino) {
    const aw = fino ? 3 : 4;
    return [
      ["perna_d", [0, 0, -2], [4, 12, 4], [0, 16], [0, 32], 0.25],
      ["perna_e", [-4, 0, -2], [4, 12, 4], [16, 48], [0, 48], 0.25],
      ["tronco", [-4, 12, -2], [8, 12, 4], [16, 16], [16, 32], 0.25],
      ["braco_d", [4, 12, -2], [aw, 12, 4], [40, 16], [40, 32], 0.25],
      ["braco_e", [-4 - aw, 12, -2], [aw, 12, 4], [32, 48], [48, 48], 0.25],
      ["cabeca", [-4, 24, -4], [8, 8, 8], [0, 0], [32, 0], 0.5],
    ];
  }

  /** Skin antiga 64x32: o lado esquerdo é o direito espelhado. */
  function expandirSkin(rgba, h) {
    if (h === 64) return rgba;
    const saida = new Uint8ClampedArray(64 * 64 * 4);
    saida.set(rgba.subarray(0, 64 * 32 * 4));
    const copiar = (sx, sy, dx, dy, w, hh) => {
      for (let y = 0; y < hh; y++)
        for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) saida[((dy + y) * 64 + dx + x) * 4 + c] = rgba[((sy + y) * 64 + sx + (w - 1 - x)) * 4 + c];
    };
    copiar(0, 16, 16, 48, 16, 16);
    copiar(40, 16, 32, 48, 16, 16);
    return saida;
  }

  /** Quadrados (um por faixa de texels da mesma cor) do corpo inteiro, com as camadas base e overlay. */
  function montarJogador(rgba, fino) {
    const quads = [];
    const px = (x, y) => (y * 64 + x) * 4;
    for (const camada of [0, 1]) {
      for (let pi = 0; pi < 6; pi++) {
        const [nome, o, s, uvb, uvo, inf] = partesDaSkin(fino)[pi];
        const [u, v] = camada === 0 ? uvb : uvo;
        const infl = camada === 0 ? 0 : inf;
        const x0 = o[0] - infl, y0 = o[1] - infl, z0 = o[2] - infl;
        const w = s[0] + 2 * infl, h = s[1] + 2 * infl, d = s[2] + 2 * infl;
        const x1 = x0 + w, y1 = y0 + h, z1 = z0 + d;
        const [sw, sh, sd] = s;
        const sx = w / sw, sy = h / sh, sz = d / sd;
        const faces = [
          { tu: u + sd, tv: v + sd, nu: sw, nv: sh, P: [x1, y1, z0], du: [-sx, 0, 0], dv: [0, -sy, 0], n: [0, 0, -1] },
          { tu: u + sd + sw + sd, tv: v + sd, nu: sw, nv: sh, P: [x0, y1, z1], du: [sx, 0, 0], dv: [0, -sy, 0], n: [0, 0, 1] },
          { tu: u, tv: v + sd, nu: sd, nv: sh, P: [x1, y1, z1], du: [0, 0, -sz], dv: [0, -sy, 0], n: [1, 0, 0] },
          { tu: u + sd + sw, tv: v + sd, nu: sd, nv: sh, P: [x0, y1, z0], du: [0, 0, sz], dv: [0, -sy, 0], n: [-1, 0, 0] },
          { tu: u + sd, tv: v, nu: sw, nv: sd, P: [x1, y1, z1], du: [-sx, 0, 0], dv: [0, 0, -sz], n: [0, 1, 0] },
          { tu: u + sd + sw, tv: v, nu: sw, nv: sd, P: [x1, y0, z0], du: [-sx, 0, 0], dv: [0, 0, sz], n: [0, -1, 0] },
        ];
        for (const f of faces) {
          for (let j = 0; j < f.nv; j++) {
            let i = 0;
            while (i < f.nu) {
              const k = px(f.tu + i, f.tv + j);
              if (rgba[k + 3] < 128) {
                i++;
                continue;
              }
              const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
              let i2 = i + 1; // junta os texels vizinhos de mesma cor numa faixa só (menos polígonos)
              while (i2 < f.nu) {
                const k2 = px(f.tu + i2, f.tv + j);
                if (rgba[k2 + 3] < 128 || rgba[k2] !== r || rgba[k2 + 1] !== g || rgba[k2 + 2] !== b) break;
                i2++;
              }
              const A = (a, bb) => [f.P[0] + f.du[0] * a + f.dv[0] * bb, f.P[1] + f.du[1] * a + f.dv[1] * bb, f.P[2] + f.du[2] * a + f.dv[2] * bb];
              quads.push({ p: [A(i, j), A(i2, j), A(i2, j + 1), A(i, j + 1)], n: f.n, c: [r, g, b], parte: pi, camada });
              i = i2;
            }
          }
        }
      }
    }
    return quads;
  }

  // ------------------------------------------------------------------------------------------ coroa
  const FACES = [
    [[0, 1, 3, 2]], [[4, 6, 7, 5]], [[0, 4, 5, 1]], [[2, 3, 7, 6]], [[0, 2, 6, 4]], [[1, 5, 7, 3]],
  ].map((x) => x[0]);
  const ALTURA_COROA = 33.4; // ALTURA_CABECA + 1.4 (igual ao coroas_jogador.py)

  function montarCoroa(modelo) {
    const quads = [];
    const cores = modelo.cores.map((n) => hexRgb(modelo.paleta[n]));
    for (const c of modelo.caixas) {
      const [x, y, z, w, h, d, ci, mi, emi, orb, rot] = c;
      const v = [];
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++)
          for (let k = 0; k < 2; k++) {
            let p = [x + i * w, y + j * h, z + k * d];
            for (const [e, g, piv] of rot) p = rotacionar(p, e, g, piv);
            v.push([p[0], p[1] + ALTURA_COROA, p[2]]);
          }
      const centro = [0, 1, 2].map((a) => v.reduce((s, p) => s + p[a], 0) / 8);
      const fase = (x * 12.9898 + z * 78.233 + y * 3.1) % 6.283;
      for (const idx of FACES) {
        const q = idx.map((i) => v[i]);
        let n = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
        const cf = [0, 1, 2].map((a) => (q[0][a] + q[1][a] + q[2][a] + q[3][a]) / 4);
        if (dot(n, sub(cf, centro)) < 0) n = [-n[0], -n[1], -n[2]];
        quads.push({ p: q, n, cf, c: cores[ci], mat: modelo.mats[mi], emi: !!emi, orb: !!orb, fase });
      }
    }
    return quads;
  }

  // ------------------------------------------------------------------------------------------ luz (a mesma do Python)
  const KEY = norm([0.55, 0.85, -0.7]);
  const FILL = norm([-0.8, 0.25, -0.5]);
  const BORDA = norm([-0.2, 0.35, 0.9]);
  const SILHUETA = [9, 8, 13];
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const css = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

  // ------------------------------------------------------------------------------------------ cenários (camadas desenhadas uma vez)
  function azar(semente) {
    let s = semente >>> 0 || 1;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  }
  function tela(W, H) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(W));
    c.height = Math.max(1, Math.round(H));
    return c;
  }
  const bl = (g, x, y, w, h, c) => {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  };

  function arvore(g, x, base, alt, cs, tronco, folha, folha2, rnd) {
    const larg = cs * (2 + (rnd() > 0.6 ? 1 : 0));
    bl(g, x - larg / 2, base - alt, larg, alt, tronco);
    const topo = base - alt;
    const linhas = [3, 5, 7, 7, 5, 3];
    for (let k = 0; k < linhas.length; k++) {
      const n = linhas[k] + (rnd() > 0.7 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        if ((i === 0 || i === n - 1) && rnd() > 0.55) continue;
        bl(g, x - (n * cs) / 2 + i * cs, topo - (linhas.length - k) * cs * 0.9 + cs * 2, cs + 0.6, cs * 0.9 + 0.6, rnd() > 0.55 ? folha2 : folha);
      }
    }
  }

  function cenaOverworld(W, H, rnd) {
    const cs = Math.max(4, W / 70);
    const fundo = tela(W * 1.18, H), g = fundo.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#03110c");
    gr.addColorStop(0.55, "#0a2a1c");
    gr.addColorStop(1, "#0d3624");
    g.fillStyle = gr;
    g.fillRect(0, 0, fundo.width, H);
    // árvores ao longe, em névoa
    for (let i = 0; i < 12; i++) arvore(g, (i + 0.3 + rnd() * 0.4) * (fundo.width / 12), H * 0.78, H * (0.28 + rnd() * 0.22), cs * 0.9, "#0c3322", "#0e4029", "#12502f", rnd);
    bl(g, 0, H * 0.5, fundo.width, H * 0.3, "rgba(110,255,190,0.045)");
    const meio = tela(W * 1.18, H), m = meio.getContext("2d");
    for (let i = 0; i < 7; i++) arvore(m, (i + 0.4 + rnd() * 0.3) * (meio.width / 7), H * 0.86, H * (0.42 + rnd() * 0.25), cs * 1.5, "#0a2517", "#0e3a24", "#14502f", rnd);
    const perto = tela(W * 1.3, H), p = perto.getContext("2d");
    for (const [x, lado] of [[W * 0.04, 1], [perto.width - W * 0.1, -1]]) {
      bl(p, x - cs * 3, 0, cs * 6, H, "#030a07");
      bl(p, x - cs * 3 + (lado > 0 ? cs * 5 : 0), 0, cs * 1.2, H, "rgba(141,255,208,0.12)");
      for (let k = 0; k < 9; k++) {
        const cx = x + (rnd() - 0.5) * cs * 12, cy = rnd() * H * 0.45;
        bl(p, cx, cy, cs * (1 + rnd() * 2), cs * (1 + rnd() * 2), rnd() > 0.5 ? "#04130c" : "#06180f");
      }
      for (let k = 0; k < 6; k++) bl(p, x + (rnd() - 0.5) * cs * 9, 0, cs * 0.7, H * (0.18 + rnd() * 0.3), "#05150d"); // trepadeiras
    }
    return { fundo, meio, perto, par: [0.012, 0.035, 0.085] };
  }

  function cenaNether(W, H, rnd) {
    const cs = Math.max(4, W / 62);
    const fundo = tela(W * 1.18, H), g = fundo.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#0d0306");
    gr.addColorStop(0.6, "#2c0a0d");
    gr.addColorStop(1, "#4a1210");
    g.fillStyle = gr;
    g.fillRect(0, 0, fundo.width, H);
    // fortaleza ao longe: muralha com ameias, torres e janelas acesas
    const base = H * 0.8, wmax = fundo.width;
    let x = 0;
    while (x < wmax) {
      const alt = cs * (4 + Math.floor(rnd() * 5)), larg = cs * (6 + Math.floor(rnd() * 10));
      bl(g, x, base - alt, larg, alt, "#1a0709");
      for (let k = 0; k < larg / cs; k += 2) bl(g, x + k * cs, base - alt - cs, cs, cs, "#1a0709"); // ameias
      if (rnd() > 0.55) {
        const th = cs * (10 + Math.floor(rnd() * 9)), tw = cs * 4;
        bl(g, x + cs, base - th, tw, th, "#210a0d");
        bl(g, x + cs - cs * 0.5, base - th - cs, tw + cs, cs, "#210a0d");
        bl(g, x + cs * 2.2, base - th + cs * 3, cs * 0.9, cs * 1.4, "rgba(255,120,50,0.9)");
      }
      for (let k = 0; k < 2; k++) if (rnd() > 0.5) bl(g, x + cs * (1 + k * 3), base - alt + cs, cs * 0.8, cs * 1.2, "rgba(255,106,50,0.75)");
      x += larg + cs * (rnd() > 0.7 ? 2 : 0);
    }
    bl(g, 0, base, wmax, H - base, "#140607");
    const meio = tela(W * 1.18, H), m = meio.getContext("2d");
    for (let i = 0; i < 7; i++) { // pilares de tijolo do Nether, com correntes
      const px = (i + 0.3 + rnd() * 0.4) * (meio.width / 7), ph = H * (0.3 + rnd() * 0.35), pw = cs * (3 + Math.floor(rnd() * 2));
      bl(m, px, H * 0.88 - ph, pw, ph, "#2a0c10");
      bl(m, px, H * 0.88 - ph, pw * 0.25, ph, "rgba(255,120,70,0.16)");
      bl(m, px - cs * 0.6, H * 0.88 - ph - cs, pw + cs * 1.2, cs, "#3a1115");
      for (let k = 0; k < ph / cs; k += 3) bl(m, px + pw * 0.4, H * 0.88 - ph + k * cs, pw * 0.2, cs * 0.5, "#1a0709");
    }
    const perto = tela(W * 1.3, H), p = perto.getContext("2d");
    for (const [x, lado] of [[W * 0.05, 1], [perto.width - W * 0.12, -1]]) { // colunas de basalto
      for (let k = 0; k < 4; k++) {
        const cx = x + k * cs * 3 * lado, ch = H * (0.5 + rnd() * 0.5), cw = cs * 2.6;
        bl(p, cx, H - ch, cw, ch, "#080305");
        bl(p, cx + (lado > 0 ? cw - cs * 0.5 : 0), H - ch, cs * 0.5, ch, "rgba(255,106,50,0.22)");
        bl(p, cx, H - ch, cw, cs * 0.4, "rgba(255,160,90,0.3)");
      }
    }
    return { fundo, meio, perto, par: [0.012, 0.035, 0.09] };
  }

  function cenaEnd(W, H, rnd) {
    const cs = Math.max(4, W / 66);
    const fundo = tela(W * 1.18, H), g = fundo.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#04020c");
    gr.addColorStop(0.7, "#140a2c");
    gr.addColorStop(1, "#1d0f3e");
    g.fillStyle = gr;
    g.fillRect(0, 0, fundo.width, H);
    for (const [cx, cy, r, c] of [[0.3, 0.3, 0.45, "rgba(150,97,232,0.18)"], [0.78, 0.18, 0.38, "rgba(67,35,111,0.45)"], [0.55, 0.55, 0.5, "rgba(216,185,255,0.07)"]]) {
      const rg = g.createRadialGradient(fundo.width * cx, H * cy, 0, fundo.width * cx, H * cy, H * r);
      rg.addColorStop(0, c);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg;
      g.fillRect(0, 0, fundo.width, H);
    }
    for (let i = 0; i < 90; i++) bl(g, rnd() * fundo.width, rnd() * H * 0.72, cs * 0.18 * (1 + rnd() * 1.4), cs * 0.18 * (1 + rnd() * 1.4), `rgba(235,225,255,${0.25 + rnd() * 0.6})`);
    // pilares de obsidiana com cristais no topo
    for (let i = 0; i < 6; i++) {
      const px = (i + 0.4 + rnd() * 0.3) * (fundo.width / 6), ph = H * (0.28 + rnd() * 0.3), pw = cs * 3;
      bl(g, px, H * 0.8 - ph, pw, ph, "#0a0616");
      bl(g, px, H * 0.8 - ph, cs * 0.5, ph, "rgba(184,140,255,0.2)");
      bl(g, px - cs * 0.4, H * 0.8 - ph - cs * 0.6, pw + cs * 0.8, cs * 0.6, "#9661e8");
      for (let k = 0; k < 3; k++) bl(g, px + pw / 2 - cs * 0.5, H * 0.8 - ph - cs * (2 + k * 1.2), cs, cs * 1.1, k % 2 ? "#d8b9ff" : "#9661e8");
    }
    const meio = tela(W * 1.18, H), m = meio.getContext("2d");
    for (let i = 0; i < 3; i++) { // ruínas: arcos de pedra do End
      const ax = (i + 0.5) * (meio.width / 3) + (rnd() - 0.5) * cs * 5, aw = cs * 9, ah = H * (0.34 + rnd() * 0.12), cw = cs * 2.4;
      const topo = H * 0.86 - ah;
      bl(m, ax, topo, cw, ah, "#1d1733");
      bl(m, ax + aw - cw, topo, cw, ah, "#1d1733");
      bl(m, ax - cs, topo - cs * 1.6, aw + cs * 2, cs * 1.6, "#27204a");
      bl(m, ax - cs, topo - cs * 1.6, aw + cs * 2, cs * 0.35, "rgba(184,140,255,0.4)");
      bl(m, ax, topo, cw * 0.3, ah, "rgba(184,140,255,0.2)");
      for (let k = 0; k < 4; k++) bl(m, ax + cs * (1.5 + k * 1.6), topo + cs * 0.2, cs * 0.8, cs * (1 + rnd() * 3), "#9661e8"); // cristais pendurados
    }
    const perto = tela(W * 1.3, H), p = perto.getContext("2d");
    for (const [x, lado] of [[W * 0.03, 1], [perto.width - W * 0.08, -1]]) { // cristais escuros nos cantos
      for (let k = 0; k < 5; k++) {
        const cw = cs * (1.2 + rnd() * 1.6), ch = H * (0.12 + rnd() * 0.3), cx = x + lado * k * cs * 2.2;
        bl(p, cx, H - ch, cw, ch, "#1b0f3a");
        bl(p, cx + (lado > 0 ? cw - cs * 0.4 : 0), H - ch, cs * 0.4, ch, "rgba(216,185,255,0.35)");
        bl(p, cx, H - ch - cs * 0.6, cw, cs * 0.6, "#9661e8");
      }
    }
    return { fundo, meio, perto, par: [0.01, 0.03, 0.08] };
  }
  const CENAS = { overworld: cenaOverworld, nether: cenaNether, end: cenaEnd };

  // ------------------------------------------------------------------------------------------ vitrine
  const ESTADO = { modelos: null, padrao: null, vitrines: [], t0: performance.now() };

  class Vitrine {
    constructor(secao, dim) {
      this.sec = secao;
      this.dim = dim;
      this.tela = secao.querySelector(".vitrine-tela");
      this.g = this.tela.getContext("2d");
      this.glow = tela(8, 8);
      this.rei = null; // dados do rei (ou null)
      this.erro = false;
      this.skin = null; // quads do jogador
      this.coroa = montarCoroa(ESTADO.modelos[MODELO[dim.chave]]);
      this.t = ABRIR ? 1 : 0; // quanto está revelada (0 silhueta, 1 skin e coroa)
      this.hover = false;
      this.toque = false;
      this.foco = false;
      this.yawExtra = 0;
      this.arrasto = null;
      this.mouse = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5 };
      this.particulas = [];
      this.visivel = false;
      this.proximo = 0;
      this.W = 0;
      this.H = 0;
      this.cena = null;
      this.sujo = true;
      this.liga();
      this.dimensionar();
    }

    liga() {
      const s = this.sec;
      s.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "mouse") this.hover = true;
      });
      s.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "mouse") this.hover = false;
        this.mouse.x = 0.5;
        this.mouse.y = 0.5;
      });
      s.addEventListener("pointermove", (e) => {
        const b = this.tela.getBoundingClientRect();
        this.mouse.x = fixa((e.clientX - b.left) / b.width, 0, 1);
        this.mouse.y = fixa((e.clientY - b.top) / b.height, 0, 1);
        if (this.arrasto) {
          if (Math.abs(e.clientX - this.arrasto.x) > 6) this.arrasto.moveu = true;
          this.yawExtra = fixa(this.arrasto.yaw + (e.clientX - this.arrasto.x) * 0.45, -120, 120);
          this.sujo = true;
        }
      });
      this.tela.addEventListener("pointerdown", (e) => {
        this.arrasto = { x: e.clientX, yaw: this.yawExtra, moveu: false };
        try {
          this.tela.setPointerCapture(e.pointerId);
        } catch {
          // sem captura: o arrasto só vale dentro da tela
        }
      });
      const solta = () => {
        this.arrastou = !!(this.arrasto && this.arrasto.moveu);
        this.arrasto = null;
      };
      this.tela.addEventListener("pointerup", solta);
      this.tela.addEventListener("pointercancel", solta);
      s.addEventListener("click", (e) => {
        if (e.pointerType === "mouse" && !TOQUE) return; // no computador quem revela é o mouse
        if (this.arrastou) {
          this.arrastou = false; // era um arrasto para girar, não um toque
          return;
        }
        this.toque = !this.toque;
        this.sujo = true;
      });
      s.addEventListener("focus", () => {
        this.foco = true;
        this.sujo = true;
      });
      s.addEventListener("blur", () => {
        this.foco = false;
        this.sujo = true;
      });
      s.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.toque = !this.toque;
          this.sujo = true;
        } else if (e.key === "Escape") {
          this.toque = false;
          this.foco = false;
        }
      });
    }

    dimensionar() {
      const b = this.tela.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      const W = Math.max(160, Math.round(b.width * dpr)), H = Math.max(200, Math.round(b.height * dpr));
      if (W === this.W && H === this.H) return;
      this.W = W;
      this.H = H;
      this.tela.width = W;
      this.tela.height = H;
      this.glow.width = Math.max(8, W >> 2);
      this.glow.height = Math.max(8, H >> 2);
      this.cena = CENAS[this.dim.chave](W, H, azar(77 + this.dim.chave.length * 13));
      this.iniciarParticulas();
      this.sujo = true;
    }

    iniciarParticulas() {
      const rnd = azar(5 + this.dim.chave.length), W = this.W, H = this.H, n = REDUZIDO ? 10 : 34;
      this.particulas = Array.from({ length: n }, () => this.nova(rnd, W, H, true));
    }

    nova(rnd, W, H, inicio) {
      const k = this.dim.chave;
      const p = { x: rnd() * W, y: inicio ? rnd() * H : (k === "nether" ? H * (0.8 + rnd() * 0.2) : -10), fase: rnd() * 6.283, tam: (1 + rnd() * 2.2) * (W / 420), vel: 0.4 + rnd(), frente: rnd() > 0.7 };
      if (k === "nether") { p.vy = -(10 + rnd() * 26); p.vx = (rnd() - 0.5) * 10; }
      else if (k === "overworld") { p.vy = 8 + rnd() * 14; p.vx = (rnd() - 0.5) * 12; }
      else { p.vy = -(1 + rnd() * 6); p.vx = (rnd() - 0.5) * 5; }
      return p;
    }

    /** Põe o rei (ou o trono vazio) na vitrine e prepara o modelo do personagem. */
    async definir(rei, erro) {
      this.rei = rei;
      this.erro = !!erro;
      const prefixo = this.dim.chave;
      const nome = this.sec.querySelector(".rei-nome"), vazio = this.sec.querySelector(".trono-vazio"), dados = this.sec.querySelector(".vitrine-dados");
      const aviso = this.sec.querySelector(".aviso-skin");
      let rgba = null, fino = false, semSkin = false;
      if (rei) {
        rgba = await carregarSkin(rei);
        if (!rgba) semSkin = true;
      }
      if (!rgba) rgba = ESTADO.padrao.rgba;
      fino = rgba === ESTADO.padrao.rgba ? false : eFino(rgba);
      this.skin = montarJogador(rgba, fino);
      aviso.hidden = !(rei && semSkin);
      this.sec.dataset.estado = erro ? "erro" : rei ? "rei" : "vazio";
      if (rei) {
        nome.textContent = rei.nome;
        this.sec.querySelector(".dado-tempo").textContent = horas(rei.segundos);
        this.sec.querySelector(".dado-reinado").textContent = reinado(rei.coroado_em);
        this.sec.querySelector(".dado-desde").textContent = rei.coroado_em ? fmtData(rei.coroado_em) : "sem data";
      }
      vazio.textContent = erro ? "Não foi possível ler o trono agora" : "THE THRONE IS EMPTY";
      dados.hidden = false;
      this.sec.setAttribute("aria-label", `${this.dim.coroa}, ${this.dim.titulo}: ${rei ? `${rei.nome}, ${horas(rei.segundos)} acumuladas` : erro ? "dados indisponíveis" : "trono vazio"}`);
      this.sujo = true;
      void prefixo;
    }

    alvo() {
      if (!this.rei) return this.hover || this.foco || this.toque ? 0.12 : 0; // sem rei: nada a revelar (só um respiro de luz)
      return this.hover || this.foco || this.toque || ABRIR ? 1 : 0;
    }

    /** Um quadro. `agora` em segundos, `dt` em segundos. */
    quadro(agora, dt) {
      const a = this.alvo();
      const antes = this.t;
      const k = 1 - Math.exp(-dt * (a > this.t ? 3.2 : 2.2)); // entra um pouco mais rápido do que sai
      this.t += (a - this.t) * k;
      if (Math.abs(a - this.t) < 0.002) this.t = a;
      this.mouse.sx += (this.mouse.x - this.mouse.sx) * (1 - Math.exp(-dt * 4));
      this.mouse.sy += (this.mouse.y - this.mouse.sy) * (1 - Math.exp(-dt * 4));
      if (!this.arrasto && this.yawExtra) this.yawExtra *= Math.exp(-dt * 0.9);
      this.t !== antes && (this.sujo = true);
      this.sec.classList.toggle("revelada", this.rei ? a >= 0.5 : false);
      this.desenhar(agora, dt);
    }

    /** O que precisa de movimento contínuo? Revelado (anda e gira), em transição, arrastando. Parado: só o respiro do cenário. */
    ativa() {
      return this.t > 0.01 || this.alvo() > 0 || !!this.arrasto || Math.abs(this.yawExtra) > 0.5;
    }

    desenhar(agora, dt) {
      const g = this.g, W = this.W, H = this.H, t = this.t, d = this.dim;
      const intro = this.intro(agora);
      const paralaxe = (this.mouse.sx - 0.5) * 2;
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, W, H);
      const sc = this.cena;
      const camada = (c, f, folga) => g.drawImage(c, -(c.width - W) / 2 - paralaxe * f * W * 2.2 - (folga || 0), 0);
      camada(sc.fundo, sc.par[0]);
      this.brilhoDoCenario(g, agora, W, H, t, intro);
      camada(sc.meio, sc.par[1]);
      // sombra escura no cenário quando a vitrine está em silhueta; clareia ao revelar
      g.fillStyle = `rgba(0,0,0,${(0.5 * (1 - t) - 0.12 * intro).toFixed(3)})`;
      g.fillRect(0, 0, W, H);
      // câmera: gira devagar quando revelada
      const yaw = 14 + this.yawExtra + (REDUZIDO ? 0 : Math.sin(agora * 0.55) * 20 * t) + paralaxe * 4;
      const foco = Math.min(H * 0.74, W * 1.05);
      const cam = new Camera([0, 15.5, 0], 82, yaw, 7, foco);
      const pe = [0, 0, 0, 0];
      cam.proj([0, 0, 0], W, H, pe, 0);
      this.trono(g, W, H, pe[1], t, intro, agora);
      // halo atrás do personagem: deixa a silhueta legível e cresce ao revelar
      const hx = W / 2, hy = pe[1] - H * 0.3;
      const rg = g.createRadialGradient(hx, hy, 0, hx, hy, H * 0.5);
      const forca = 0.2 + 0.38 * t + 0.22 * intro;
      rg.addColorStop(0, `rgba(${d.luz[0]},${d.luz[1]},${d.luz[2]},${forca.toFixed(3)})`);
      rg.addColorStop(1, `rgba(${d.luz[0]},${d.luz[1]},${d.luz[2]},0)`);
      g.globalCompositeOperation = "lighter";
      g.fillStyle = rg;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "source-over";
      this.sombra(g, W, H, pe[1], t);
      this.desenharParticulas(g, dt, agora, false);
      this.personagem(g, cam, W, H, agora, t);
      this.desenharParticulas(g, dt, agora, true);
      camada(sc.perto, sc.par[2], 0);
      // vinheta
      const vg = g.createRadialGradient(W / 2, H * 0.48, H * 0.3, W / 2, H * 0.48, H * 0.85);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.55)");
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);
    }

    intro(agora) {
      if (REDUZIDO) return 0;
      const i = ORDEM.indexOf(this.dim.chave);
      const x = (agora - 0.5 - i * 0.55) / 2.6;
      return x < 0 || x > 1 ? 0 : Math.sin(Math.PI * x) * 0.9;
    }

    /** Luz viva do cenário (raios no Overworld, lava no Nether, estrelas e cristais no End). */
    brilhoDoCenario(g, agora, W, H, t, intro) {
      const d = this.dim, k = d.chave;
      g.globalCompositeOperation = "lighter";
      if (k === "overworld") {
        for (let i = 0; i < 5; i++) {
          const x0 = W * (0.1 + i * 0.2) + Math.sin(agora * 0.3 + i) * W * 0.02;
          const a = (0.04 + 0.06 * t + 0.07 * this.intro(agora)) * (0.7 + 0.3 * Math.sin(agora * 0.6 + i * 1.7));
          g.fillStyle = `rgba(141,255,208,${a.toFixed(3)})`;
          g.beginPath();
          g.moveTo(x0, 0);
          g.lineTo(x0 + W * 0.09, 0);
          g.lineTo(x0 + W * 0.09 - W * 0.22, H * 0.86);
          g.lineTo(x0 - W * 0.22, H * 0.86);
          g.closePath();
          g.fill();
        }
      } else if (k === "nether") {
        const pul = 0.75 + 0.25 * Math.sin(agora * 1.3);
        const rg = g.createRadialGradient(W / 2, H * 0.84, 0, W / 2, H * 0.84, W * 0.8);
        rg.addColorStop(0, `rgba(255,106,50,${((0.34 + 0.2 * t) * pul + 0.15 * intro).toFixed(3)})`);
        rg.addColorStop(1, "rgba(255,106,50,0)");
        g.fillStyle = rg;
        g.fillRect(0, 0, W, H);
        // rio de lava: células que piscam
        const rnd = azar(9);
        for (let i = 0; i < 40; i++) {
          const x = rnd() * W, y = H * (0.8 + rnd() * 0.05), w = W * (0.02 + rnd() * 0.05);
          const a = 0.35 + 0.35 * Math.sin(agora * (0.8 + rnd()) + rnd() * 6);
          g.fillStyle = `rgba(255,${120 + (rnd() * 90) | 0},50,${(a * (0.5 + 0.5 * t)).toFixed(3)})`;
          g.fillRect(x, y, w, H * 0.008);
        }
      } else {
        const rnd = azar(33);
        for (let i = 0; i < 26; i++) {
          const x = rnd() * W, y = rnd() * H * 0.7, ph = rnd() * 6;
          const a = (0.12 + 0.55 * Math.max(0, Math.sin(agora * (0.7 + rnd()) + ph))) * (0.5 + 0.7 * t);
          g.fillStyle = `rgba(235,225,255,${a.toFixed(3)})`;
          g.fillRect(x, y, W / 160, W / 160);
        }
        const pul = 0.6 + 0.4 * Math.sin(agora * 0.8);
        const rg = g.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, H * 0.6);
        rg.addColorStop(0, `rgba(150,97,232,${((0.12 + 0.2 * t) * pul + 0.12 * intro).toFixed(3)})`);
        rg.addColorStop(1, "rgba(150,97,232,0)");
        g.fillStyle = rg;
        g.fillRect(0, 0, W, H);
      }
      g.globalCompositeOperation = "source-over";
    }

    /** O estrado e o encosto do trono, ancorados no chão do personagem (`y0` = onde os pés tocam). */
    trono(g, W, H, y0, t, intro, agora) {
      const k = this.dim.chave, d = this.dim, cx = W / 2, cs = Math.max(4, W / 58);
      const luz = (a) => `rgba(${d.luz[0]},${d.luz[1]},${d.luz[2]},${(a * (0.5 + 0.5 * t) + 0.2 * intro * a).toFixed(3)})`;
      const cor = {
        overworld: ["#14261c", "#1d3829", "#294d38", "#5f8a6c"],
        nether: ["#140a0c", "#1e1013", "#2c181b", "#6a2a22"],
        end: ["#0b0714", "#150d26", "#201538", "#5a3fa0"],
      }[k];
      // encosto alto atrás do rei
      const bw = cs * 9, topo = y0 - H * 0.62;
      g.fillStyle = cor[0];
      if (k === "overworld") {
        bl(g, cx - bw / 2, topo + cs * 6, cs * 2.4, y0 - topo - cs * 6, cor[0]);
        bl(g, cx + bw / 2 - cs * 2.4, topo + cs * 6, cs * 2.4, y0 - topo - cs * 6, cor[0]);
        bl(g, cx - bw / 2 - cs, topo + cs * 4, bw + cs * 2, cs * 2.4, cor[1]);
        bl(g, cx - bw / 2 + cs * 1.4, topo + cs * 2, bw - cs * 2.8, cs * 2.4, cor[1]);
        for (let i = 0; i < 5; i++) bl(g, cx - bw / 2 + cs * (1 + i * 1.8), topo + cs * 6.4, cs * 0.5, cs * (4 + ((i * 7) % 5)), "#2f6f45"); // trepadeiras
      } else if (k === "nether") {
        bl(g, cx - bw / 2, topo + cs * 5, bw, y0 - topo - cs * 5, cor[0]);
        for (let i = 0; i < 5; i++) bl(g, cx - bw / 2 + i * (bw / 4.5), topo + cs * (i % 2 ? 3 : 0), cs * 1.9, cs * (i % 2 ? 6 : 8), cor[1]); // espinhos
        bl(g, cx - bw / 2, topo + cs * 5, bw, cs * 0.4, "rgba(255,120,70,0.35)");
      } else {
        bl(g, cx - cs * 2.4, topo, cs * 4.8, y0 - topo, cor[0]); // monólito
        bl(g, cx - cs * 4, topo + cs * 8, cs * 2, y0 - topo - cs * 8, cor[1]);
        bl(g, cx + cs * 2, topo + cs * 5, cs * 2, y0 - topo - cs * 5, cor[1]);
        bl(g, cx - cs * 2.4, topo, cs * 0.5, y0 - topo, "rgba(216,185,255,0.3)");
      }
      // brilho nas bordas do encosto (acende ao revelar)
      g.globalCompositeOperation = "lighter";
      g.fillStyle = luz(0.22);
      g.fillRect(cx - bw / 2, topo + cs * 4, bw, cs * 0.35);
      g.globalCompositeOperation = "source-over";
      // degraus
      const degraus = [[cs * 17, cor[0], 0], [cs * 14.5, cor[1], cs * 1.5], [cs * 12, cor[2], cs * 3]];
      for (const [w, c, dy] of degraus) {
        bl(g, cx - w / 2, y0 - cs * 2.2 + dy, w, cs * 1.5, c);
        bl(g, cx - w / 2, y0 - cs * 2.2 + dy, w, cs * 0.3, cor[3]);
      }
      g.globalCompositeOperation = "lighter";
      g.fillStyle = luz(0.35);
      for (const [w, , dy] of degraus) g.fillRect(cx - w / 2, y0 - cs * 2.2 + dy, w, cs * 0.25);
      if (k === "nether") for (let i = 0; i < 6; i++) g.fillRect(cx - cs * 6 + i * cs * 2.3, y0 - cs * 0.8, cs * 0.35, cs * (0.4 + 0.3 * Math.sin(agora * 2 + i)));
      g.globalCompositeOperation = "source-over";
    }

    sombra(g, W, H, y0, t) {
      g.fillStyle = `rgba(0,0,0,${(0.35 + 0.25 * t).toFixed(3)})`;
      g.beginPath();
      g.ellipse(W / 2, y0 - H * 0.012, W * 0.13, H * 0.012, 0, 0, 6.283);
      g.fill();
    }

    desenharParticulas(g, dt, agora, frente) {
      const W = this.W, H = this.H, k = this.dim.chave, d = this.dim, t = this.t;
      const rnd = Math.random;
      g.globalCompositeOperation = "lighter";
      for (let i = 0; i < this.particulas.length; i++) {
        const p = this.particulas[i];
        if (p.frente !== frente) continue;
        if (!frente || true) {
          p.x += (p.vx + Math.sin(agora * p.vel + p.fase) * 6) * dt * (W / 420);
          p.y += p.vy * dt * (W / 420);
        }
        if (p.y < -20 || p.y > H + 20 || p.x < -20 || p.x > W + 20) {
          const n = this.nova(rnd, W, H, false);
          Object.assign(p, n, { frente: p.frente });
        }
        const brilho = (0.25 + 0.5 * Math.abs(Math.sin(agora * 1.4 + p.fase))) * (0.45 + 0.55 * t);
        if (k === "overworld") {
          g.fillStyle = `rgba(${d.luz[0]},${d.luz[1]},${d.luz[2]},${brilho.toFixed(3)})`;
          const s = p.tam * (frente ? 1.7 : 1.1);
          g.fillRect(p.x, p.y, s * 1.6, s);
        } else if (k === "nether") {
          g.fillStyle = `rgba(255,${130 + ((p.fase * 20) | 0)},50,${brilho.toFixed(3)})`;
          g.fillRect(p.x, p.y, p.tam, p.tam);
        } else {
          g.fillStyle = `rgba(216,185,255,${brilho.toFixed(3)})`;
          const s = p.tam * (frente ? 1.5 : 1);
          g.fillRect(p.x, p.y, s, s);
        }
      }
      g.globalCompositeOperation = "source-over";
    }

    /** Corpo (skin) e coroa, com o mesmo algoritmo do pintor do Python. */
    personagem(g, cam, W, H, agora, t) {
      const d = this.dim, olho = cam.pos;
      const sil = SILHUETA;
      const borda = d.borda;
      const andar = REDUZIDO ? 0 : Math.sin(agora * 3.1) * 28 * t;
      const balanco = REDUZIDO ? 0 : Math.abs(Math.sin(agora * 3.1)) * 0.7 * t;
      const ang = { perna_d: FASE.perna_d * andar, perna_e: FASE.perna_e * andar, braco_d: FASE.braco_d * andar, braco_e: FASE.braco_e * andar, tronco: 0, cabeca: 0 };
      const trig = PARTES.map((n) => {
        const a = (ang[n] * Math.PI) / 180;
        return [Math.cos(a), Math.sin(a), ang[n] !== 0];
      });
      const pivo = [
        [12, 0], [12, 0], [24, 0], [24, 0], [24, 0], [32, 0],
      ];
      const lista = [];
      const pts = new Float32Array(8);
      for (const q of this.skin) {
        const [c, s, gira] = trig[q.parte];
        let P = q.p, n = q.n;
        if (gira) {
          const pv = pivo[q.parte];
          P = P.map((p) => {
            const dy = p[1] - pv[0], dz = p[2] - pv[1];
            return [p[0], pv[0] + dy * c - dz * s, pv[1] + dy * s + dz * c];
          });
          n = [n[0], n[1] * c - n[2] * s, n[1] * s + n[2] * c];
        }
        const cx = (P[0][0] + P[2][0]) / 2, cy = (P[0][1] + P[2][1]) / 2 + balanco, cz = (P[0][2] + P[2][2]) / 2;
        const ox = olho[0] - cx, oy = olho[1] - cy, oz = olho[2] - cz;
        if (n[0] * ox + n[1] * oy + n[2] * oz <= 0) continue;
        lista.push({ q, P, n, dist: ox * ox + oy * oy + oz * oz, dy: balanco });
      }
      lista.sort((a, b) => b.dist - a.dist);
      for (const it of lista) {
        const { q, P, n, dy } = it;
        const dif = 0.4 + 0.62 * Math.max(0, dot(n, KEY)) + 0.2 * Math.max(0, dot(n, FILL));
        const rim = 0.35 * Math.max(0, dot(n, BORDA)) ** 1.5;
        const real = [q.c[0] * dif + borda[0] * rim, q.c[1] * dif + borda[1] * rim, q.c[2] * dif + borda[2] * rim];
        const silc = [sil[0] + borda[0] * rim * (0.9 - 0.5 * t) + 12 * Math.max(0, dot(n, KEY)), sil[1] + borda[1] * rim * (0.9 - 0.5 * t) + 10 * Math.max(0, dot(n, KEY)), sil[2] + borda[2] * rim * (0.9 - 0.5 * t) + 16 * Math.max(0, dot(n, KEY))];
        const c = mix(silc, real, t);
        for (let i = 0; i < 4; i++) cam.proj([P[i][0], P[i][1] + dy, P[i][2]], W, H, pts, i * 2);
        poligono(g, pts, css(c));
      }
      // coroa
      const gl = this.glow.getContext("2d");
      gl.globalCompositeOperation = "source-over";
      gl.clearRect(0, 0, this.glow.width, this.glow.height);
      const kx = this.glow.width / W, ky = this.glow.height / H;
      const lc = [];
      for (const q of this.coroa) {
        const flut = q.orb && !REDUZIDO ? Math.sin(agora * 1.1 + q.fase) * 0.7 : 0;
        const cy = q.cf[1] + balanco + flut;
        const ox = olho[0] - q.cf[0], oy = olho[1] - cy, oz = olho[2] - q.cf[2];
        if (q.n[0] * ox + q.n[1] * oy + q.n[2] * oz <= 0) continue;
        lc.push({ q, flut, dist: ox * ox + oy * oy + oz * oz });
      }
      lc.sort((a, b) => b.dist - a.dist);
      const brilhoG = [];
      for (const { q, flut } of lc) {
        const dyy = balanco + flut;
        const n = q.n;
        const bril = { metal: 1, gema: 1.15, folha: 0.95, fosco: 0.85, magma: 1.2 }[q.mat] || 1;
        const dif = 0.34 + 0.62 * Math.max(0, dot(n, KEY)) + 0.22 * Math.max(0, dot(n, FILL));
        let real = [q.c[0] * dif * bril, q.c[1] * dif * bril, q.c[2] * dif * bril];
        const rim = 0.55 * Math.max(0, dot(n, BORDA)) ** 1.5;
        real = [real[0] + borda[0] * rim, real[1] + borda[1] * rim, real[2] + borda[2] * rim];
        if (q.mat === "metal" || q.mat === "gema") {
          const v = norm(sub(olho, q.cf));
          const meio = norm([KEY[0] + v[0], KEY[1] + v[1], KEY[2] + v[2]]);
          const esp = (q.mat === "gema" ? 0.5 : 0.28) * Math.max(0, dot(n, meio)) ** (q.mat === "gema" ? 24 : 14) * 255;
          real = [real[0] + esp, real[1] + esp * 0.98, real[2] + esp * 0.9];
        }
        if (q.emi) real = [q.c[0] * 1.05 + 16, q.c[1] * 1.05 + 16, q.c[2] * 1.05 + 16];
        const silc = [sil[0] + borda[0] * rim * 0.35 * (1 - t) + 8, sil[1] + borda[1] * rim * 0.35 * (1 - t) + 7, sil[2] + borda[2] * rim * 0.35 * (1 - t) + 11];
        const c = mix(silc, real, t);
        const P = q.p;
        for (let i = 0; i < 4; i++) cam.proj([P[i][0], P[i][1] + dyy, P[i][2]], W, H, pts, i * 2);
        poligono(g, pts, css(c));
        if (q.emi && t > 0.02) {
          gl.fillStyle = `rgba(${Math.min(255, q.c[0] * 1.1) | 0},${Math.min(255, q.c[1] * 1.1) | 0},${Math.min(255, q.c[2] * 1.1) | 0},${t.toFixed(3)})`;
          gl.beginPath();
          gl.moveTo(pts[0] * kx, pts[1] * ky);
          for (let i = 1; i < 4; i++) gl.lineTo(pts[i * 2] * kx, pts[i * 2 + 1] * ky);
          gl.closePath();
          gl.fill();
        }
      }
      void brilhoG;
      if (t > 0.02) {
        g.globalCompositeOperation = "lighter";
        g.imageSmoothingEnabled = true;
        g.globalAlpha = 0.9;
        g.drawImage(this.glow, 0, 0, W, H);
        g.globalAlpha = 0.5;
        g.drawImage(this.glow, -W * 0.01, -H * 0.01, W * 1.02, H * 1.02);
        g.globalAlpha = 1;
        g.globalCompositeOperation = "source-over";
      }
    }
  }

  /** Polígono com leve expansão: sem contorno (mais rápido) e sem frestas entre os texels. */
  function poligono(g, pts, cor) {
    let cx = 0, cy = 0;
    for (let i = 0; i < 4; i++) {
      cx += pts[i * 2];
      cy += pts[i * 2 + 1];
    }
    cx /= 4;
    cy /= 4;
    g.fillStyle = cor;
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const dx = pts[i * 2] - cx, dy = pts[i * 2 + 1] - cy, l = Math.hypot(dx, dy) + 1e-6;
      const e = 1 + 0.55 / l;
      const x = cx + dx * e, y = cy + dy * e;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
    g.fill();
  }

  // ------------------------------------------------------------------------------------------ dados e textos
  function horas(seg) {
    seg = Math.max(0, Math.floor(seg || 0));
    return `${Math.floor(seg / 3600)}h ${String(Math.floor((seg % 3600) / 60)).padStart(2, "0")}min`;
  }
  function reinado(coroadoEm) {
    if (!coroadoEm) return "sem data";
    const s = Math.max(0, Math.floor(Date.now() / 1000 - coroadoEm));
    const dias = Math.floor(s / 86400);
    if (dias >= 1) return `${dias} ${dias === 1 ? "dia" : "dias"}`;
    const h = Math.floor(s / 3600);
    return h >= 1 ? `${h}h` : "recém-coroado";
  }
  function duracaoLonga(seg) {
    seg = Math.max(0, Math.floor(seg || 0));
    const d = Math.floor(seg / 86400);
    return d >= 1 ? `${d} ${d === 1 ? "dia" : "dias"}` : seg >= 3600 ? `${Math.floor(seg / 3600)}h` : `${Math.max(1, Math.floor(seg / 60))}min`;
  }

  /** Baixa o PNG da skin (CORS) e devolve os pixels RGBA 64x64, ou null (qualquer falha vira skin ausente). */
  async function carregarSkin(rei) {
    if (!rei.skin) return null;
    try {
      const url = /^https?:/.test(rei.skin) ? rei.skin : rei.skin.startsWith("/") && !rei.demo ? VULPUS.API + rei.skin : VULPUS_RAIZ + rei.skin.replace(/^\.?\//, "");
      const r = await fetch(url, { credentials: "omit" });
      if (!r.ok) return null;
      return await pixels(await r.blob());
    } catch {
      return null;
    }
  }
  async function pixels(blob) {
    const bmp = await createImageBitmap(blob);
    if (bmp.width !== 64 || (bmp.height !== 64 && bmp.height !== 32)) return null;
    const c = tela(64, bmp.height);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    return expandirSkin(g.getImageData(0, 0, 64, bmp.height).data, bmp.height);
  }

  const DEMO_DADOS = () => {
    const agora = Math.floor(Date.now() / 1000), dia = 86400;
    const R = (nome, h, m, dias, arq) => ({ nome, segundos: h * 3600 + m * 60, coroado_em: agora - dias * dia, skin: `img/coroas/demo/${arq}`, demo: true });
    return {
      ativo: true, desde: agora - 40 * dia,
      reis: { overworld: R("Dream", 184, 32, 12, "dream.png"), nether: R("Technoblade", 151, 5, 6, "technoblade.png"), end: R("Wemmbu", 97, 48, 3, "wemmbu.png") },
      historico: [
        { dimensao: "end", nome: "Luna", coroado_em: agora - 21 * dia, fim: agora - 3 * dia, duracao_s: 18 * dia, maior_s: 88 * 3600 },
        { dimensao: "overworld", nome: "Kope", coroado_em: agora - 30 * dia, fim: agora - 12 * dia, duracao_s: 18 * dia, maior_s: 160 * 3600 + 900 },
        { dimensao: "nether", nome: "Mirai", coroado_em: agora - 25 * dia, fim: agora - 6 * dia, duracao_s: 19 * dia, maior_s: 120 * 3600 },
      ],
    };
  };

  function legado(lista) {
    const alvo = $("legado-lista");
    alvo.replaceChildren();
    if (!lista.length) {
      alvo.append(el("p", "legado-vazio", "Nenhum reinado encerrado ainda."));
      return;
    }
    for (const h of lista) {
      const d = DIMS[h.dimensao];
      if (!d) continue;
      const li = el("li", `legado-item dim-${d.chave}`);
      const cab = el("div", "legado-cab");
      cab.append(el("span", "legado-dim", d.nome), el("strong", "legado-nome", h.nome));
      const dl = el("dl", "legado-dados");
      const par = (rot, val) => {
        const bloco = el("div");
        bloco.append(el("dt", "", rot), el("dd", "", val));
        dl.append(bloco);
      };
      par("Coroado em", h.coroado_em ? fmtData(h.coroado_em) : "sem data");
      par("Reinado até", h.fim ? fmtData(h.fim) : "sem data");
      par("Duração", duracaoLonga(h.duracao_s));
      par("Maior tempo", horas(h.maximo_s ?? h.maior_s));
      li.append(cab, dl);
      alvo.append(li);
    }
  }

  // ------------------------------------------------------------------------------------------ início
  async function carregarJson(caminho) {
    const r = await fetch(VULPUS_RAIZ + caminho);
    if (!r.ok) throw new Error(caminho);
    return r.json();
  }

  async function iniciar() {
    let dados = null, erro = false;
    const base = Promise.all([carregarJson("data/coroas_caixas.json"), fetch(VULPUS_RAIZ + "img/coroas/padrao.png").then((r) => r.blob()).then(pixels)]);
    if (DEMO) {
      $("aviso-demo").hidden = false;
      dados = DEMO_DADOS();
    } else {
      try {
        const { r, d } = await api("/painel/api/publico/reis");
        if (r.ok && d && d.reis) dados = d;
        else erro = true;
      } catch {
        erro = true;
      }
    }
    const [modelos, padrao] = await base;
    ESTADO.modelos = modelos;
    ESTADO.padrao = { rgba: padrao };
    for (const chave of ORDEM) ESTADO.vitrines.push(new Vitrine($(`v-${chave}`), DIMS[chave]));
    if (erro) $("estado").hidden = false;
    else if (dados && dados.ativo === false) {
      const e = $("estado");
      e.textContent = "A Monarquia ainda não começou: os tronos estão vazios até o sistema ser ativado.";
      e.hidden = false;
    }
    await Promise.all(ESTADO.vitrines.map((v) => v.definir(dados && dados.ativo !== false ? dados.reis[v.dim.chave] || null : null, erro)));
    legado(dados ? dados.historico || [] : []);
    if (erro) $("legado-lista").replaceChildren(el("p", "legado-vazio", "Não foi possível carregar o histórico agora."));
    observar();
    ciclo();
  }

  function observar() {
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        const v = ESTADO.vitrines.find((x) => x.sec === e.target);
        if (v) {
          v.visivel = e.isIntersecting;
          v.sujo = true;
        }
      }
    }, { rootMargin: "80px" });
    for (const v of ESTADO.vitrines) io.observe(v.sec);
    new ResizeObserver(() => {
      for (const v of ESTADO.vitrines) v.dimensionar();
    }).observe(document.body);
    document.addEventListener("visibilitychange", () => (ESTADO.parado = document.hidden));
  }

  function ciclo(agoraMs = performance.now()) {
    requestAnimationFrame(ciclo);
    if (ESTADO.parado) return;
    const agora = (agoraMs - ESTADO.t0) / 1000;
    for (const v of ESTADO.vitrines) {
      if (!v.visivel) continue;
      // revelada ou em movimento: quadro cheio; parada: um quadro leve só de vez em quando (o cenário respira devagar)
      const ativa = v.ativa();
      if (REDUZIDO && !ativa && !v.sujo) continue;
      const espera = ativa ? 0 : v.sujo ? 0 : 1000 / 12;
      if (agoraMs - v.proximo < espera) continue;
      const dtv = Math.min(0.1, (agoraMs - (v.ultimoMs || agoraMs - 16)) / 1000);
      v.ultimoMs = agoraMs;
      v.proximo = agoraMs;
      v.sujo = false;
      v.quadro(agora, dtv);
    }
  }

  iniciar().catch((e) => {
    console.error("coroas:", e);
    const s = $("estado");
    s.hidden = false;
  });
})();
