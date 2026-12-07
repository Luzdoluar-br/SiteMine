// Simula partidas inteiras do motor (sem navegador) com um robô: confere que dá para limpar todas as salas, matar o chefe,
// sair pelo portal, que morrer e vencer disparam os eventos certos e que o desenho não quebra.   node tools/simular-aventura.cjs
"use strict";
const N = require("../js/aventura-nucleo.js");
const M = require("../js/aventura-motor.js");

const { W, H, T, COLS, ROWS } = M;

/** Contexto 2D falso: aceita qualquer chamada (só para exercitar o código de desenho). */
function ctxFalso() {
  const grad = { addColorStop() {} };
  return new Proxy({}, { get: (_, k) => (k === "createRadialGradient" ? () => grad : typeof k === "string" ? () => {} : undefined), set: () => true });
}

function caminho(jogo, alvoX, alvoY) {
  // busca em largura nos ladrilhos livres da sala atual; devolve o próximo ponto (centro de ladrilho) rumo ao alvo
  const S = jogo.sala;
  const sc = Math.floor(jogo.p.x / T);
  const sr = Math.floor(jogo.p.y / T);
  const tc = Math.floor(alvoX / T);
  const tr = Math.floor(alvoY / T);
  const prev = new Map();
  const fila = [[sc, sr]];
  prev.set(`${sc},${sr}`, null);
  while (fila.length) {
    const [c, r] = fila.shift();
    if (c === tc && r === tr) break;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      const k = `${nc},${nr}`;
      if (prev.has(k) || jogo.solidoTile(S, nc, nr)) continue;
      prev.set(k, `${c},${r}`);
      fila.push([nc, nr]);
    }
  }
  let k = `${tc},${tr}`;
  if (!prev.has(k)) return [alvoX, alvoY];
  let passo = k;
  while (prev.get(k) !== null && prev.get(k) !== `${sc},${sr}`) k = prev.get(k);
  passo = k;
  const [c, r] = passo.split(",").map(Number);
  return [c * T + T / 2, r * T + T / 2];
}

function irPara(jogo, x, y) {
  const [px, py] = caminho(jogo, x, y);
  const dx = px - jogo.p.x;
  const dy = py - jogo.p.y;
  const m = Math.hypot(dx, dy) || 1;
  jogo.entrada.mx = Math.abs(dx) < 2 && Math.abs(dy) < 2 ? 0 : dx / m;
  jogo.entrada.my = Math.abs(dx) < 2 && Math.abs(dy) < 2 ? 0 : dy / m;
}

function proximaSala(jogo, alvo) {
  // primeira porta no caminho (busca em largura no grafo de salas) até a sala alvo
  const atual = jogo.sala.id;
  if (atual === alvo) return -1;
  const prev = { [atual]: null };
  const fila = [atual];
  while (fila.length) {
    const i = fila.shift();
    for (const v of jogo.salas[i].viz) if (!(v in prev)) { prev[v] = i; fila.push(v); }
  }
  let k = alvo;
  while (prev[k] !== atual) k = prev[k];
  return jogo.sala.portas.indexOf(k);
}

function portaCentro(lado) {
  return [[W - T / 2, H / 2], [T / 2, H / 2], [W / 2, H - T / 2], [W / 2, T / 2]][lado];
}

/** Joga com um robô. `imortal` impede a morte (testa só a progressão). Devolve o resultado. */
function jogar(semente, { imortal = true, maxS = 900, habil = true } = {}) {
  const masmorra = N.gerar(semente);
  const eventos = { limpas: [], morreu: 0, venceu: 0 };
  const jogo = new M.Jogo({ masmorra, semente, ev: {
    salaLimpa: (d) => eventos.limpas.push(d), morreu: () => { eventos.morreu += 1; }, venceu: () => { eventos.venceu += 1; },
  } });
  const g = ctxFalso();
  let t = 0;
  const pendentes = masmorra.salas.filter((s) => s.id !== 0).map((s) => s.id);
  while (t < maxS && !jogo.fim) {
    if (imortal) jogo.p.hp = jogo.p.hpMax;
    const S = jogo.sala;
    const e = jogo.entrada;
    e.mx = e.my = 0;
    e.atira = false;
    e.alvo = null;
    if (S.inimigos.length && habil) {
      // atira no mais perto e mantém distância, desviando para o lado
      let alvo = S.inimigos[0];
      for (const i of S.inimigos) if (Math.hypot(i.x - jogo.p.x, i.y - jogo.p.y) < Math.hypot(alvo.x - jogo.p.x, alvo.y - jogo.p.y)) alvo = i;
      e.alvo = { x: alvo.x, y: alvo.y };
      e.atira = true;
      const d = Math.hypot(alvo.x - jogo.p.x, alvo.y - jogo.p.y) || 1;
      const rx = -(alvo.y - jogo.p.y) / d;
      const ry = (alvo.x - jogo.p.x) / d;
      const afasta = d < 110 ? -1 : d > 190 ? 0.6 : 0;
      e.mx = ((alvo.x - jogo.p.x) / d) * afasta + rx * 0.7 * (Math.floor(t / 1.3) % 2 ? 1 : -1);
      e.my = ((alvo.y - jogo.p.y) / d) * afasta + ry * 0.7 * (Math.floor(t / 1.3) % 2 ? 1 : -1);
      if (S.tiros.length === 0 && Math.random() < 0.01) e.dash = true;
    } else if (S.estado === "interativa") {
      if (S.bau && !S.bau.aberto) irPara(jogo, S.bau.x, S.bau.y);
      else if (S.altar) { const a = S.altar[0]; irPara(jogo, a.x, a.y); }
    } else if (S.estado === "limpa") {
      if (S.portal) irPara(jogo, S.portal.x, S.portal.y);
      else {
        // próxima sala ainda não limpa (o chefe por último)
        const alvos = pendentes.filter((i) => !jogo.limpas.has(i) && i !== masmorra.chefe);
        const alvo = alvos.length ? alvos[0] : masmorra.chefe;
        const lado = proximaSala(jogo, alvo);
        if (lado >= 0) { const [x, y] = portaCentro(lado); irPara(jogo, x, y); if (Math.abs(jogo.p.x - x) + Math.abs(jogo.p.y - y) < 30) { e.mx = lado === 0 ? 1 : lado === 1 ? -1 : 0; e.my = lado === 2 ? 1 : lado === 3 ? -1 : 0; } }
      }
    }
    jogo.passo(1 / 60);
    if (Math.floor(t * 60) % 30 === 0) { jogo.desenhar(g); jogo.desenharMini(g, 70, 70); }
    t += 1 / 60;
  }
  return { jogo, eventos, t, masmorra };
}

module.exports = { jogar };
if (require.main !== module) return;
let falhas = 0;
const confere = (ok, msg) => { if (!ok) { falhas += 1; console.log("FALHOU:", msg); } };

const sementes = [1, 2, 3, 7, 42, 99, 1234, 777, 31337, 2024];
for (const s of sementes) {
  const r = jogar(s, { imortal: true });
  const salasNecessarias = r.masmorra.salas.length - 1;
  confere(r.eventos.venceu === 1, `semente ${s}: não chegou à saída (limpas ${r.eventos.limpas.length}/${salasNecessarias}, ${r.t.toFixed(0)}s, sala ${r.jogo.sala.id})`);
  confere(r.eventos.limpas.length === salasNecessarias, `semente ${s}: salas limpas ${r.eventos.limpas.length} de ${salasNecessarias}`);
  confere(new Set(r.eventos.limpas.map((l) => l.sala)).size === r.eventos.limpas.length, `semente ${s}: sala avisada duas vezes`);
  // todo aviso de sala é uma sala vizinha de alguma já limpa (o servidor exige isso)
  const feitas = new Set([0]);
  for (const l of r.eventos.limpas) {
    confere(r.masmorra.salas[l.sala].viz.some((v) => feitas.has(v)), `semente ${s}: sala ${l.sala} limpa sem vizinha limpa`);
    feitas.add(l.sala);
  }
  const rel = r.eventos.limpas.filter((l) => l.reliquia);
  confere(rel.every((l) => N.ofertas(s, l.sala).includes(l.reliquia)), `semente ${s}: relíquia fora da oferta`);
}

// robô ruim (não desvia, parado): precisa morrer e avisar uma vez só
let mortes = 0;
for (const s of [5, 6, 8]) {
  const r = jogar(s, { imortal: false, habil: false, maxS: 600 });
  if (r.eventos.morreu) mortes += 1;
  confere(r.eventos.morreu <= 1 && r.eventos.venceu <= 1, `semente ${s}: evento duplicado`);
  confere(!(r.eventos.morreu && r.eventos.venceu), `semente ${s}: morreu e venceu`);
}
confere(mortes >= 1, "um robô que não ataca nunca morreu");

// retomar partida: salas já limpas voltam sem inimigos e o chefe pode ser enfrentado direto
{
  const m = N.gerar(42);
  const limpas = m.salas.filter((s) => s.id !== 0 && s.id !== m.chefe).map((s) => s.id);
  const j = new M.Jogo({ masmorra: m, semente: 42, limpas, reliquias: ["selo_dobrado", "brasa_raposa"], hp: 4, hpMax: 6, ev: {} });
  confere(j.sala.estado === "limpa" && j.sala.inimigos.length === 0, "retomada: sala não veio limpa");
  confere(j.dobrado === 1 && j.dano > 1, "retomada: relíquias não valeram");
  confere(j.p.hp === 4, "retomada: vida não foi restaurada");
}

if (falhas) { console.log(`${falhas} falha(s)`); process.exit(1); }
console.log("ok: simulação de", sementes.length, "partidas completas e robôs de morte/retomada");
