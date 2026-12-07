// VULPUS: Forgotten Depths · núcleo compartilhado: gerador de masmorra com semente.
// É o MESMO algoritmo de BotVulpus/utils/aventura.py (o servidor gera a mesma masmorra para conferir a partida).
// Não mexa aqui sem mexer lá: tests/test_aventura.py compara os dois.
"use strict";

const AVENTURA_NUCLEO = (() => {
  const LARGURA = 7;
  const ALTURA = 7;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const RELIQUIAS = {
    brasa_raposa: "comum",
    cauda_veloz: "comum",
    lanterna_dourada: "comum",
    folha_cura: "rara",
    talisma_kitsune: "rara",
    pelagem_runica: "rara",
    pedra_lunar: "rara",
    selo_dobrado: "epica",
    espirito_orbital: "epica",
  };
  const IDS_RELIQUIAS = Object.keys(RELIQUIAS);

  function mulberry32(semente) {
    let a = semente | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function criarRng(semente) {
    const f = mulberry32(semente);
    return { prox: f, inteiro: (n) => Math.floor(f() * n) };
  }

  function sementeDaSala(semente, sala) {
    return (semente ^ Math.imul(sala + 1, 0x9e3779b1)) >>> 0;
  }

  function gerar(semente) {
    const r = criarRng(semente);
    const alvo = 9 + r.inteiro(3);
    const salas = [{ id: 0, x: 3, y: 3 }];
    const mapa = new Map([["3,3", 0]]);
    let tent = 0;
    while (salas.length < alvo && tent < 600) {
      tent += 1;
      const base = salas[r.inteiro(salas.length)];
      const d = DIRS[r.inteiro(4)];
      const x = base.x + d[0];
      const y = base.y + d[1];
      if (x < 0 || y < 0 || x >= LARGURA || y >= ALTURA || mapa.has(`${x},${y}`)) continue;
      let viz = 0;
      for (const e of DIRS) if (mapa.has(`${x + e[0]},${y + e[1]}`)) viz += 1;
      if (viz > 1 && !(viz === 2 && r.prox() < 0.25)) continue;
      mapa.set(`${x},${y}`, salas.length);
      salas.push({ id: salas.length, x, y });
    }
    for (const s of salas) {
      s.viz = [];
      for (const e of DIRS) {
        const k = `${s.x + e[0]},${s.y + e[1]}`;
        if (mapa.has(k)) s.viz.push(mapa.get(k));
      }
    }
    const dist = { 0: 0 };
    const fila = [0];
    while (fila.length) {
      const i = fila.shift();
      for (const v of salas[i].viz) {
        if (dist[v] === undefined) {
          dist[v] = dist[i] + 1;
          fila.push(v);
        }
      }
    }
    for (const s of salas) s.dist = dist[s.id];
    const folhas = salas.filter((s) => s.id !== 0 && s.viz.length === 1).map((s) => s.id);
    const pool = folhas.length ? folhas : salas.filter((s) => s.id !== 0).map((s) => s.id);
    const chefe = pool.slice().sort((a, b) => dist[b] - dist[a] || a - b)[0];
    const tipos = { 0: "inicio", [chefe]: "chefe" };
    const escolher = (lista) => (lista.length ? lista[r.inteiro(lista.length)] : null);
    let t = escolher(folhas.filter((i) => tipos[i] === undefined));
    if (t !== null) tipos[t] = "tesouro";
    let rec = escolher(folhas.filter((i) => tipos[i] === undefined));
    if (rec === null) rec = escolher(salas.filter((s) => tipos[s.id] === undefined && dist[s.id] >= 2).map((s) => s.id));
    if (rec !== null) tipos[rec] = "recompensa";
    const des = escolher(salas.filter((s) => tipos[s.id] === undefined && dist[s.id] >= 2).map((s) => s.id));
    if (des !== null) tipos[des] = "desafio";
    for (const s of salas) {
      const tipo = tipos[s.id] || "combate";
      s.tipo = tipo;
      if (tipo === "combate") {
        s.inimigos = 3 + r.inteiro(3) + (s.dist >= 3 ? 1 : 0);
        s.valor = 3 + r.inteiro(3);
      } else if (tipo === "tesouro") {
        s.inimigos = 0;
        s.valor = 8 + r.inteiro(5);
      } else if (tipo === "desafio") {
        s.inimigos = 6 + r.inteiro(3);
        s.valor = 12 + r.inteiro(5);
      } else if (tipo === "chefe") {
        s.inimigos = 1;
        s.valor = 20;
      } else {
        s.inimigos = 0;
        s.valor = 0;
      }
    }
    return { semente, salas, chefe };
  }

  function ofertas(semente, sala) {
    const r = criarRng(sementeDaSala(semente, sala));
    const pool = IDS_RELIQUIAS.slice();
    const saida = [];
    for (let i = 0; i < 3; i += 1) saida.push(pool.splice(r.inteiro(pool.length), 1)[0]);
    return saida;
  }

  return { LARGURA, ALTURA, DIRS, RELIQUIAS, IDS_RELIQUIAS, mulberry32, criarRng, sementeDaSala, gerar, ofertas };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AVENTURA_NUCLEO;
