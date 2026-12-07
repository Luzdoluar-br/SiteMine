// Forgotten Depths (aventura/): a página. Menu do Daily Aventura, partida, controles (teclado, mouse, toque), pausa, "parar por aqui" e resumo.
// O jogo em si está em aventura-motor.js. TUDO que vale (recompensa, Daily, teto) é decidido no servidor: aqui só se joga e se pede.
// Segurança: nada entra na página por HTML (só textContent); o token vai no cabeçalho Authorization (js/comum.js).
"use strict";

(() => {
  const { $, api, el, numero } = VULPUS;
  const M = AVENTURA_MOTOR;
  const R = "/painel/api/aventura";

  const NOMES_ESTADO = { extraida: "Parou por aqui", morte: "Caiu", vitoria: "Venceu", expirada: "Tempo esgotado", ativa: "Em andamento" };
  const NOMES_MOTIVO = {
    resgatado: "Você já levou o Daily de hoje (aqui ou no Discord). Amanhã tem outro. O treino continua liberado.",
    em_andamento: "Você tem uma partida do Daily em andamento. Continue de onde parou.",
    desligado: "A Aventura está desligada pela equipe no momento.",
  };

  const PASSOS = [
    ["Andar:", "W A S D (ou o direcional na tela)."],
    ["Atirar:", "setas do teclado, ou mouse (mirar e clicar), ou o botão Atacar no celular."],
    ["Deslizar:", "espaço ou Shift. Você fica invulnerável por um instante."],
    ["Salas:", "limpe todos os inimigos para as portas abrirem. O mapa fica no canto: B é o chefe, T o baú, R o altar de relíquias, D o desafio."],
    ["Baú e altar:", "o baú dá Caudas e um coração; no altar você escolhe 1 de 3 relíquias que valem só nesta partida."],
    ["Chefe:", "o Guardião da Raiz Antiga. Ao vencer, a saída aparece no centro da sala."],
    ["Parar por aqui:", "a qualquer momento, com confirmação. Você leva as Caudas acumuladas (até o teto do dia). Se morrer, perde as da aventura, mas o Daily e a sequência estão salvos."],
  ];
  let est = null; // resposta de /estado
  let partida = null;
  let limite = { dia: 60, usado: 0, restante: 60, bonus_vitoria: 10 };
  let jogo = null;
  let ctx = null;
  let mctx = null;
  let raf = 0;
  let ultimo = 0;
  let acc = 0;
  let fila = Promise.resolve();
  let encerrando = false;
  let abertas = 0;
  let toqueLigado = false;
  let msgTimer = 0;
  let audio = null;
  const teclas = new Set();
  const joy = { x: 0, y: 0, id: null };
  const mouse = { x: 0, y: 0, ativo: false };

  const guardar = {
    ler(k, pad = "") { try { return localStorage.getItem(k) ?? pad; } catch { return pad; } },
    gravar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* sem armazenamento */ } },
  };
  const pref = {
    som: guardar.ler("av_som", "0") === "1",
    reduzir: guardar.ler("av_reduzir", matchMedia("(prefers-reduced-motion: reduce)").matches ? "1" : "0") === "1",
  };

  // ------------------------------------------------------------------ telas
  function mostrar(qual) {
    for (const id of ["av-carregando", "av-entrar", "av-menu", "av-jogo"]) $(id).hidden = id !== qual;
  }
  function aviso(texto) {
    $("av-erro").textContent = texto || "";
    $("av-erro").hidden = !texto;
  }
  function abrir(id) {
    $(id).hidden = false;
    abertas += 1;
    if (jogo) jogo.pausado = true;
    const b = $(id).querySelector("button");
    if (b) b.focus();
  }
  function fechar(id) {
    if ($(id).hidden) return;
    $(id).hidden = true;
    abertas = Math.max(0, abertas - 1);
    if (jogo && abertas === 0 && !encerrando && !jogo.fim) {
      jogo.pausado = false;
      ultimo = performance.now();
    }
  }
  const algumaTelaAberta = () => abertas > 0;

  // ------------------------------------------------------------------ menu
  async function carregar() {
    aviso("");
    mostrar("av-carregando");
    if (!VULPUS.sessao()) return mostrar("av-entrar");
    let r;
    let d;
    try {
      ({ r, d } = await api(`${R}/estado`));
    } catch {
      mostrar("av-menu");
      return aviso("Sem conexão com a Vulpus agora. Tente de novo em instantes.");
    }
    if (r.status === 401 || r.status === 403) {
      if (r.status === 403) { mostrar("av-entrar"); return aviso(d.mensagem || "Você precisa estar no servidor da Vulpus no Discord."); }
      guardar.gravar("vulpus_sessao", ""); // sessão vencida: tira do navegador, senão o "Entrar" volta para cá sem logar
      return mostrar("av-entrar");
    }
    if (!r.ok || !d.ok) { mostrar("av-menu"); return aviso(d.mensagem || "Não consegui carregar a Aventura agora."); }
    est = d;
    limite = d.limite;
    desenharMenu();
    mostrar("av-menu");
  }

  function linha(dl, nome, valor) {
    dl.append(el("dt", "", nome), el("dd", "", valor));
  }

  function tempo(s) {
    s = Math.max(0, Math.floor(s || 0));
    return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, "0")}s`;
  }

  function desenharMenu() {
    const d = est.daily;
    const ativa = est.ativa;
    $("av-daily-texto").textContent = d.disponivel
      ? `O Daily de hoje está disponível. Sua sequência é de ${numero(d.sequencia)} dia(s); jogando e fechando a partida, ela continua.`
      : NOMES_MOTIVO[d.motivo] || "O Daily de hoje não está disponível.";
    $("av-teto").textContent = `Aventura de hoje: ${numero(est.limite.usado)} de ${numero(est.limite.dia)} Caudas (restam ${numero(est.limite.restante)}).`;
    $("av-jogar-daily").disabled = !d.disponivel || !!ativa;
    $("av-jogar-treino").disabled = !est.ligado || !!ativa;
    $("av-continuar").hidden = !ativa;
    $("av-jogar-daily").hidden = !!ativa && ativa.modo === "daily" ? true : false;
    $("av-continuar").textContent = ativa ? `Continuar partida (${ativa.modo === "daily" ? "Daily" : "treino"}, ${ativa.salas_limpas} sala(s))` : "Continuar partida";

    const rec = $("av-recordes");
    rec.replaceChildren();
    const p = est.perfil;
    linha(rec, "Partidas", numero(p.partidas));
    linha(rec, "Vitórias", numero(p.vitorias));
    linha(rec, "Voltas seguras", numero(p.extracoes));
    linha(rec, "Mortes", numero(p.mortes));
    linha(rec, "Mais salas numa partida", numero(p.melhor_salas));
    linha(rec, "Maior acumulado", `${numero(p.maior_acumulado)} Caudas`);
    linha(rec, "Inimigos derrotados", numero(p.inimigos_total));
    linha(rec, "Baús abertos", numero(p.tesouros_total));
    linha(rec, "Melhor vitória", p.melhor_tempo_s ? tempo(p.melhor_tempo_s) : "ainda não");
    linha(rec, "Caudas ganhas aqui", numero(p.caudas_total));

    const cq = $("av-conquistas");
    cq.replaceChildren();
    for (const c of est.conquistas) {
      const li = el("li", c.ok ? "ok" : "");
      li.append(el("b", "", c.nome), el("small", "", c.texto));
      cq.append(li);
    }

    const h = $("av-historico");
    h.replaceChildren();
    if (!est.historico.length) h.append(el("li", "av-vazio", "Nenhuma partida ainda. A primeira descida é a mais curiosa."));
    for (const x of est.historico) {
      const li = el("li");
      li.append(el("span", "", `${x.dia.slice(8)}/${x.dia.slice(5, 7)} · ${x.modo === "daily" ? "Daily" : "Treino"} · ${NOMES_ESTADO[x.estado] || x.estado}`));
      li.append(el("span", "", `${x.salas_limpas} salas · +${numero(x.garantido)} Caudas`));
      h.append(li);
    }
  }

  async function iniciar(modo) {
    aviso("");
    $("av-jogar-daily").disabled = true;
    $("av-jogar-treino").disabled = true;
    let r;
    let d;
    try {
      ({ r, d } = await api(`${R}/iniciar`, { method: "POST", body: JSON.stringify({ modo }) }));
    } catch {
      aviso("Sem conexão com a Vulpus agora.");
      return carregar();
    }
    if (!r.ok || !d.ok) {
      aviso(d.mensagem || "Não consegui começar a partida.");
      return carregar();
    }
    limite = d.limite || limite;
    comecar(d.partida, d.masmorra);
  }

  // ------------------------------------------------------------------ partida
  function comecar(p, masmorra) {
    partida = p;
    encerrando = false;
    fila = Promise.resolve();
    abertas = 0;
    for (const id of ["av-pausa", "av-confirma", "av-tutorial", "av-fim"]) $(id).hidden = true;
    mostrar("av-jogo");
    const canvas = $("av-canvas");
    ctx = canvas.getContext("2d");
    mctx = $("av-mini").getContext("2d");
    jogo = new M.Jogo({
      masmorra, semente: p.semente, limpas: p.limpas, reliquias: p.reliquias, hp: p.hp, hpMax: p.hp_max, reduzirMovimento: pref.reduzir,
      ev: { salaLimpa, morreu: () => finalizar("morte"), venceu: () => finalizar("vitoria"), msg: mensagem, som },
    });
    $("av-modo").textContent = p.modo === "daily" ? "Daily (Aventura)" : "Treino (sem Caudas)";
    $("av-chip-garantido").hidden = p.modo !== "daily";
    hud();
    ligarToque();
    if (guardar.ler("av_tut", "0") !== "1") {
      guardar.gravar("av_tut", "1");
      abrir("av-tutorial");
    }
    ultimo = performance.now();
    acc = 0;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(laco);
    canvas.focus({ preventScroll: true });
    $("av-jogo").scrollIntoView({ block: "start" });
  }

  function garantidoAgora() {
    if (!partida || partida.modo !== "daily") return 0;
    return Math.min(partida.acumulado, limite.restante);
  }

  function hud() {
    $("av-salas").textContent = numero(partida.salas_limpas);
    $("av-acumulado").textContent = numero(partida.acumulado);
    $("av-garantido").textContent = numero(garantidoAgora());
    const ul = $("av-reliquias");
    ul.replaceChildren();
    for (const id of jogo ? jogo.reliquias : partida.reliquias) {
      const li = el("li", AVENTURA_NUCLEO.RELIQUIAS[id] || "", M.NOMES_RELIQUIAS[id] ? M.NOMES_RELIQUIAS[id][0] : id);
      li.title = M.NOMES_RELIQUIAS[id] ? M.NOMES_RELIQUIAS[id][1] : "";
      ul.append(li);
    }
  }

  function mensagem(t) {
    const m = $("av-msg");
    m.textContent = t;
    m.classList.add("vis");
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => m.classList.remove("vis"), 2600);
  }

  function esperar(ms) {
    return new Promise((ok) => setTimeout(ok, ms));
  }

  // ------------------------------------------------------------------ servidor: sala limpa
  function salaLimpa(d) {
    fila = fila.then(() => enviarSala(d)).catch(() => {});
  }

  async function enviarSala(d, tentativa = 0) {
    const corpo = { id: partida.id, sala: d.sala, hp: Math.round(jogo.p.hp), hp_max: Math.round(jogo.p.hpMax), reliquia: d.reliquia };
    let r;
    let resp;
    try {
      ({ r, d: resp } = await api(`${R}/sala`, { method: "POST", body: JSON.stringify(corpo) }));
    } catch {
      if (tentativa < 3) { await esperar(1500); return enviarSala(d, tentativa + 1); }
      return falhaSync("Perdi a conexão com a Vulpus. Sua partida continua guardada: volte ao menu para retomar.");
    }
    if (r.ok && resp.ok) {
      partida = resp.partida;
      hud();
      return undefined;
    }
    if (resp.erro === "rapido_demais" && tentativa < 5) {
      await esperar((resp.espere_ms || 1500) + 250);
      return enviarSala(d, tentativa + 1);
    }
    return falhaSync(resp.mensagem || "O servidor não aceitou essa sala.");
  }

  function falhaSync(texto) {
    if (encerrando) return;
    encerrando = true;
    pararLaco();
    aviso(texto);
    carregar();
  }

  // ------------------------------------------------------------------ fim: parar por aqui, morte, vitória
  function pedirParar() {
    if (encerrando || !jogo || jogo.fim) return;
    if (!$("av-pausa").hidden) fechar("av-pausa");
    const diaria = partida.modo === "daily";
    const g = garantidoAgora();
    $("av-conf-texto").textContent = diaria
      ? `Tem certeza que deseja parar por aqui? Você garantirá ${numero(g)} Caudas.`
      : "Tem certeza que deseja parar por aqui? O treino não rende Caudas.";
    const resumo = `Salas limpas: ${partida.salas_limpas} · Inimigos: ${partida.inimigos} · Baús: ${partida.tesouros} · Acumulado: ${numero(partida.acumulado)}`;
    const extra = diaria
      ? ` · Garantido: ${numero(g)}${partida.acumulado > g ? ` (o teto do dia deixa ${numero(partida.acumulado - g)} de fora)` : ""}. O Daily de hoje será pago agora (Caudas do Daily e Jornada). Se continuar e morrer, você perde as ${numero(partida.acumulado)} da aventura, mas o Daily e a sequência continuam salvos.`
      : "";
    $("av-conf-aviso").textContent = resumo + extra;
    abrir("av-confirma");
  }

  async function finalizar(desfecho) {
    if (encerrando) return;
    encerrando = true;
    jogo.pausado = true;
    for (const id of ["av-pausa", "av-confirma", "av-tutorial"]) $(id).hidden = true;
    abertas = 0;
    await fila;
    if (!jogo) return;
    let r;
    let d;
    try {
      ({ r, d } = await api(`${R}/finalizar`, { method: "POST", body: JSON.stringify({ id: partida.id, desfecho, ...(desfecho === "extrair" ? { confirmar: true } : {}) }) }));
    } catch {
      encerrando = false;
      aviso("Perdi a conexão ao encerrar. Volte ao menu e tente de novo: nada foi perdido.");
      return carregar();
    }
    if (!r.ok || !d.ok) {
      aviso(d.mensagem || "Não consegui encerrar a partida.");
      return carregar();
    }
    pararLaco();
    mostrarFim(desfecho, d);
  }

  function mostrarFim(desfecho, d) {
    const p = d.partida;
    const diaria = p.modo === "daily";
    const caixa = $("av-fim");
    const titulos = { vitoria: "Guardião derrotado!", extrair: "Você parou por aqui", morte: "Você caiu nas profundezas" };
    const textos = {
      vitoria: diaria ? "A raiz antiga se calou e a saída se abriu. Você leva o que juntou, mais o bônus da vitória." : "A raiz antiga se calou e a saída se abriu. Foi só treino, mas valeu.",
      extrair: diaria ? "Você voltou para a toca com o que juntou." : "Você voltou para a toca. No treino não há Caudas em jogo.",
      morte: diaria ? "As Caudas da aventura ficaram para trás, mas o seu Daily de hoje e a sua sequência estão a salvo." : "No treino nada se perde. Tente outra vez.",
    };
    $("av-fim-titulo").textContent = titulos[desfecho];
    $("av-fim-texto").textContent = textos[desfecho];
    caixa.classList.toggle("av-fim-venceu", desfecho === "vitoria");
    const dl = $("av-fim-dados");
    dl.replaceChildren();
    linha(dl, "Salas limpas", numero(p.salas_limpas));
    linha(dl, "Inimigos derrotados", numero(p.inimigos));
    linha(dl, "Baús abertos", numero(p.tesouros));
    if (diaria) {
      linha(dl, "Caudas acumuladas", numero(p.acumulado));
      linha(dl, "Caudas garantidas", numero(p.garantido));
      if (p.perdido) linha(dl, "Caudas perdidas", numero(p.perdido));
      if (p.limitado) linha(dl, "Passaram do teto do dia", numero(p.limitado));
    }
    linha(dl, "Tempo", tempo((p.encerrado_em || p.criado_em) - p.criado_em));
    const dp = $("av-fim-daily");
    if (diaria) {
      dp.hidden = false;
      if (d.daily) {
        const partes = [`+${numero(d.daily.caudas_base)} Caudas do Daily`];
        if (d.daily.shards) partes.push(`+${numero(d.daily.shards)} Shards da Jornada`);
        dp.textContent = `Daily de hoje pago: ${partes.join(", ")}. Sequência: ${numero(d.sequencia)} dia(s).`;
      } else dp.textContent = `Daily de hoje: sequência de ${numero(d.sequencia)} dia(s). Se algo faltar, o servidor confirma em instantes.`;
    } else dp.hidden = true;
    const nv = $("av-fim-conquistas");
    nv.replaceChildren();
    for (const c of d.novas_conquistas || []) nv.append(el("li", "", `Nova conquista: ${c.nome}`));
    caixa.hidden = false;
    abertas = 1;
    $("av-fim-menu").focus();
  }

  // ------------------------------------------------------------------ laço e entrada
  function pararLaco() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function laco(ts) {
    raf = requestAnimationFrame(laco);
    if (!jogo) return;
    const dt = Math.min(0.1, (ts - ultimo) / 1000);
    ultimo = ts;
    if (!jogo.pausado && !document.hidden) {
      acc += dt;
      while (acc >= 1 / 60) {
        montarEntrada();
        jogo.passo(1 / 60);
        acc -= 1 / 60;
      }
      if (jogo.reliquias.length !== $("av-reliquias").childElementCount) hud();
    }
    jogo.desenhar(ctx);
    jogo.desenharMini(mctx, 84, 84);
  }

  function montarEntrada() {
    const e = jogo.entrada;
    const k = (c) => (teclas.has(c) ? 1 : 0);
    e.mx = k("KeyD") - k("KeyA") + joy.x;
    e.my = k("KeyS") - k("KeyW") + joy.y;
    e.ax = k("ArrowRight") - k("ArrowLeft");
    e.ay = k("ArrowDown") - k("ArrowUp");
    e.alvo = mouse.ativo ? { x: mouse.x, y: mouse.y } : null;
    e.atira = mouse.ativo;
  }

  function teclado(ev, abaixo) {
    const t = ev.target;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== "checkbox") return;
    if (!jogo || $("av-jogo").hidden) return;
    const c = ev.code;
    const jogoTecla = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight"].includes(c);
    if (jogoTecla && !algumaTelaAberta()) ev.preventDefault();
    if (abaixo) {
      if (c === "Escape" || c === "KeyP") {
        if (!$("av-pausa").hidden) fechar("av-pausa");
        else if (!$("av-confirma").hidden) fechar("av-confirma");
        else if (!$("av-tutorial").hidden) fechar("av-tutorial");
        else if (!algumaTelaAberta()) pausar();
        return;
      }
      if ((c === "Space" || c === "ShiftLeft" || c === "ShiftRight") && !ev.repeat && !algumaTelaAberta()) jogo.entrada.dash = true;
      teclas.add(c);
    } else teclas.delete(c);
  }

  function pausar() {
    if (!jogo || encerrando || jogo.fim || algumaTelaAberta()) return;
    $("av-som").checked = pref.som;
    $("av-reduzir").checked = pref.reduzir;
    abrir("av-pausa");
    teclas.clear();
    joy.x = joy.y = 0;
    mouse.ativo = false;
  }

  function pontoNoMapa(ev) {
    const r = $("av-canvas").getBoundingClientRect();
    mouse.x = ((ev.clientX - r.left) / r.width) * M.W;
    mouse.y = ((ev.clientY - r.top) / r.height) * M.H;
  }

  function ligarMouse() {
    const c = $("av-canvas");
    c.addEventListener("pointermove", (ev) => { if (ev.pointerType === "mouse") pontoNoMapa(ev); });
    c.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType !== "mouse" || ev.button !== 0 || algumaTelaAberta()) return;
      pontoNoMapa(ev);
      mouse.ativo = true;
      c.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    const soltar = (ev) => { if (ev.pointerType === "mouse") mouse.ativo = false; };
    c.addEventListener("pointerup", soltar);
    c.addEventListener("pointercancel", soltar);
    $("av-palco").addEventListener("contextmenu", (ev) => ev.preventDefault());
  }

  function ligarToque() {
    const quer = matchMedia("(pointer: coarse)").matches || matchMedia("(hover: none)").matches || toqueLigado;
    $("av-toque").hidden = !quer;
  }

  function ligarControlesToque() {
    window.addEventListener("touchstart", () => { toqueLigado = true; if (jogo) ligarToque(); }, { passive: true, once: true });
    const base = $("av-joy");
    const bola = $("av-joy-bola");
    const mover = (ev) => {
      const r = base.getBoundingClientRect();
      const raio = r.width / 2;
      let dx = ev.clientX - (r.left + raio);
      let dy = ev.clientY - (r.top + raio);
      const m = Math.hypot(dx, dy);
      const lim = raio * 0.7;
      if (m > lim) { dx = (dx / m) * lim; dy = (dy / m) * lim; }
      bola.style.transform = `translate(${dx}px, ${dy}px)`;
      const f = Math.min(1, m / lim);
      joy.x = m < raio * 0.12 ? 0 : (dx / (m || 1)) * f;
      joy.y = m < raio * 0.12 ? 0 : (dy / (m || 1)) * f;
    };
    base.addEventListener("pointerdown", (ev) => { joy.id = ev.pointerId; base.setPointerCapture(ev.pointerId); mover(ev); ev.preventDefault(); });
    base.addEventListener("pointermove", (ev) => { if (ev.pointerId === joy.id) mover(ev); });
    const fim = (ev) => { if (ev.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; bola.style.transform = ""; };
    base.addEventListener("pointerup", fim);
    base.addEventListener("pointercancel", fim);
    base.addEventListener("lostpointercapture", fim);

    const atq = $("av-bt-atq");
    const ligaAtq = (v) => (ev) => { if (jogo && !algumaTelaAberta()) jogo.entrada.auto = v; atq.classList.toggle("on", v); ev.preventDefault(); };
    atq.addEventListener("pointerdown", (ev) => { atq.setPointerCapture(ev.pointerId); ligaAtq(true)(ev); });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) atq.addEventListener(t, (ev) => { if (jogo) jogo.entrada.auto = false; atq.classList.remove("on"); ev.preventDefault(); });
    $("av-bt-hab").addEventListener("pointerdown", (ev) => { if (jogo && !algumaTelaAberta()) jogo.entrada.dash = true; ev.preventDefault(); });
    $("av-bt-pausa").addEventListener("pointerdown", (ev) => { pausar(); ev.preventDefault(); });
  }

  // ------------------------------------------------------------------ som (opcional, desligado por padrão)
  function som(tipo) {
    if (!pref.som) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const notas = { tiro: [520, 0.03, "square", 0.03], dano: [120, 0.18, "sawtooth", 0.08], morre: [300, 0.1, "triangle", 0.06], limpa: [660, 0.25, "triangle", 0.06], dash: [220, 0.08, "sine", 0.05], reliquia: [880, 0.3, "triangle", 0.07], cura: [740, 0.15, "sine", 0.05] };
      const [f, dur, onda, vol] = notas[tipo] || notas.tiro;
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = onda;
      o.frequency.value = f;
      g.gain.setValueAtTime(vol, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + dur);
    } catch {
      pref.som = false;
    }
  }

  // ------------------------------------------------------------------ ligações
  function iniciarPagina() {
    $("av-jogar-daily").addEventListener("click", () => iniciar("daily"));
    $("av-jogar-treino").addEventListener("click", () => iniciar("livre"));
    $("av-continuar").addEventListener("click", () => est && est.ativa && comecar(est.ativa, est.masmorra));
    $("av-ver-tutorial").addEventListener("click", () => {
      $("av-como").open = true;
      $("av-como").scrollIntoView({ behavior: pref.reduzir ? "auto" : "smooth", block: "center" });
    });
    for (const id of ["av-passos", "av-passos-menu"]) {
      for (const [t, d] of PASSOS) {
        const li = el("li");
        li.append(el("b", "", t), document.createTextNode(` ${d}`));
        $(id).append(li);
      }
    }
    $("av-pausar").addEventListener("click", pausar);
    $("av-parar").addEventListener("click", pedirParar);
    $("av-voltar").addEventListener("click", () => fechar("av-pausa"));
    $("av-pausa-parar").addEventListener("click", pedirParar);
    $("av-conf-sim").addEventListener("click", () => finalizar("extrair"));
    $("av-conf-nao").addEventListener("click", () => fechar("av-confirma"));
    $("av-tut-ok").addEventListener("click", () => fechar("av-tutorial"));
    $("av-fim-menu").addEventListener("click", () => { $("av-fim").hidden = true; abertas = 0; jogo = null; carregar(); });
    $("av-fim-treino").addEventListener("click", () => { $("av-fim").hidden = true; abertas = 0; jogo = null; iniciar("livre"); });
    $("av-som").addEventListener("change", (ev) => { pref.som = ev.target.checked; guardar.gravar("av_som", pref.som ? "1" : "0"); });
    $("av-reduzir").addEventListener("change", (ev) => { pref.reduzir = ev.target.checked; guardar.gravar("av_reduzir", pref.reduzir ? "1" : "0"); if (jogo) jogo.reduzir = pref.reduzir; });
    document.addEventListener("keydown", (ev) => teclado(ev, true));
    document.addEventListener("keyup", (ev) => teclado(ev, false));
    document.addEventListener("visibilitychange", () => { if (document.hidden) pausar(); });
    window.addEventListener("blur", () => pausar());
    ligarMouse();
    ligarControlesToque();
    carregar();
  }

  iniciarPagina();
})();
