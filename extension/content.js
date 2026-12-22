/**
 * Orquestra a extensão na página do PEC:
 *   1. Observa o campo "Especialidade" do encaminhamento e os exames escolhidos
 *      no modal "Solicitação de exames".
 *   2. Se existir protocolo ViaSus publicado para essa especialidade (ou para
 *      esse exame), abre o painel.
 *   3. A cada item marcado, reescreve o "Motivo do encaminhamento" e marca a
 *      "Classificação de risco" com o maior risco entre os itens — ou, na
 *      solicitação de exames, reescreve a "Justificativa do procedimento" com a
 *      prioridade no fim (a tela de exames não tem campo de prioridade).
 *   4. Se o profissional editar o texto ou trocar o risco à mão, a extensão
 *      para de sobrescrever aquele campo (e oferece voltar ao gerado).
 */
(function () {
  "use strict";

  // Pode ser injetado de novo (instalação/atualização com a aba aberta).
  if (globalThis.__viasusPecLoaded) return;
  globalThis.__viasusPecLoaded = true;
  // Painel de uma cópia anterior da extensão (antes de recarregar) sai da tela.
  document.querySelectorAll("#viasus-pec-extension").forEach((el) => el.remove());

  const R = globalThis.ViaSusReferral;
  const PEC = globalThis.ViaSusPec;
  const X = globalThis.ViaSusExams;
  const TICK_MS = 700;
  const VALUE_DEBOUNCE_MS = 450;
  const API_REFRESH_MS = 15000;

  // Prioridade escrita no fim da justificativa de exame.
  const PRIORITY_TEXT = {
    emergencia: "VERMELHO (emergência)",
    urgencia: "AMARELO (urgência)",
    prioritario: "VERDE (prioritário)",
    eletivo: "AZUL (eletivo)",
  };

  const state = {
    protocols: [],
    config: null,
    // O que abre o protocolo agora: "esp:<especialidade>" ou "exame:<protocolo>".
    contextKey: "",
    // "encaminhamento" (motivo + risco) ou "exame" (justificativa do procedimento).
    kind: "encaminhamento",
    protocol: null,
    checked: new Set(),
    values: {},
    // Campos preenchidos com resultado de exame do PEC (chave → origem) e os
    // que o profissional digitou — esses a extensão não sobrescreve mais.
    examValues: {},
    // Data de realização do exame de cada valor vindo do PEC (dd/mm/aaaa) —
    // o motivo agrupa os resultados por data.
    valueDates: {},
    typedKeys: new Set(),
    // Resultados vindos da API do PEC (histórico + rascunho do atendimento).
    apiResults: [],
    apiFetchedAt: 0,
    justification: "",
    risk: null,
    lastWrittenMotivo: null,
    lastWrittenRisk: null,
    motivoStatus: "idle", // idle | ok | edited | failed
    riskStatus: "idle", // idle | ok | overridden | failed
    copied: false,
    loadedAt: 0,
  };

  let panel = null;
  let syncing = false;
  let syncAgain = false;
  let syncTimer = null;

  function loadProtocols(force) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "viasus:getProtocols", force: !!force }, (res) => {
        if (chrome.runtime.lastError || !res) {
          console.warn("[ViaSus] sem resposta do service worker", chrome.runtime.lastError);
          return resolve();
        }
        if (res.error) console.warn("[ViaSus]", res.error);
        state.protocols = res.protocols || [];
        state.config = res.config;
        state.loadedAt = Date.now();
        resolve();
      });
    });
  }

  function findProtocol(especialidade) {
    if (!especialidade) return null;
    return (
      state.protocols.find(
        (p) => p.especialidade_sisreg && PEC.normalize(p.especialidade_sisreg) === especialidade,
      ) || null
    );
  }

  /** Protocolo cujos "Exames no e-SUS PEC" aparecem entre os exames escolhidos. */
  function findExamProtocol(selectedText) {
    if (!selectedText) return null;
    return (
      state.protocols.find((p) =>
        ((p.referral_data && p.referral_data.exames_pec) || []).some(
          (t) => t && selectedText.includes(PEC.normalize(t)),
        ),
      ) || null
    );
  }

  /**
   * Onde o profissional está. O modal de Solicitação de exames fica por cima
   * do atendimento, então vence; senão, o formulário de encaminhamento.
   */
  function currentContext() {
    const exam = PEC.findExamForm();
    if (exam) {
      const protocol = findExamProtocol(PEC.getSelectedExamsText(exam));
      return { kind: "exame", form: exam, key: protocol ? "exame:" + protocol.id : "", protocol };
    }
    const form = PEC.findForm();
    const especialidade = form ? PEC.getEspecialidade(form) : "";
    return {
      kind: "encaminhamento",
      form,
      key: especialidade ? "esp:" + especialidade : "",
      protocol: findProtocol(especialidade),
    };
  }

  function currentForm() {
    return state.kind === "exame" ? PEC.findExamForm() : PEC.findForm();
  }

  function resetSelection(protocol) {
    state.protocol = protocol;
    state.checked = new Set();
    state.values = {};
    state.examValues = {};
    state.valueDates = {};
    state.typedKeys = new Set();
    state.apiResults = [];
    state.apiFetchedAt = 0;
    state.justification = "";
    state.risk = null;
    state.lastWrittenMotivo = null;
    state.lastWrittenRisk = null;
    state.motivoStatus = "idle";
    state.riskStatus = "idle";
    state.copied = false;
  }

  function viewState() {
    return {
      protocol: state.protocol,
      checked: state.checked,
      justification: state.justification,
      risk: state.risk,
      motivoStatus: state.motivoStatus,
      riskStatus: state.riskStatus,
      copied: state.copied,
      mode: state.kind,
      maxChars: state.kind === "exame" ? PEC.JUSTIFICATIVA_MAX_CHARS : PEC.MOTIVO_MAX_CHARS,
      baseUrl: state.config ? state.config.baseUrl : "",
      tenant: state.config ? state.config.tenant : "",
      valueKey: R.valueKey,
    };
  }

  function render() {
    if (panel && state.protocol) panel.render(viewState());
  }

  function recompute() {
    const data = state.protocol.referral_data;
    state.justification = R.generateJustification(data, state.checked, state.values, state.valueDates);
    // Na solicitação de exame, sem indicação marcada não há o que justificar.
    if (state.kind === "exame" && state.checked.size === 0) state.justification = "";
    state.risk = R.computeRisk(data.tree, state.checked);
    if (state.kind === "exame" && state.justification && state.risk) {
      state.justification += " Classificação de prioridade: " + PRIORITY_TEXT[state.risk] + ".";
    }
    state.copied = false;
  }

  /** Campos de resultado do protocolo (as datas ficam com o profissional). */
  function resultFields(nodes, out = []) {
    for (const n of nodes) {
      for (const f of n.fields || []) {
        if (f.type !== "data") out.push({ key: R.valueKey(n.id, f.id), label: f.label, type: f.type });
      }
      if (n.children) resultFields(n.children, out);
    }
    return out;
  }

  /**
   * Preenche os campos de resultado com os exames lançados no PEC (atendimento
   * atual primeiro, depois os anteriores). Campo que o profissional digitou
   * não é tocado; campo vindo do PEC acompanha se o exame mudar ou sumir.
   */
  function fillFromExams() {
    if (!state.protocol || !panel) return;
    const results = [...PEC.readExamResults(), ...state.apiResults];
    let changed = false;
    for (const { key, label, type } of resultFields(state.protocol.referral_data.tree)) {
      if (state.typedKeys.has(key)) continue;
      const hit = X.findResult(label, results, type);
      if (hit) {
        const date = X.formatDate(hit.data);
        const source =
          hit.origem === "atual"
            ? "do PEC · atendimento atual" + (date ? " · " + date : "")
            : "do PEC · " + (date || "atendimento anterior");
        if (state.values[key] === hit.valor && state.examValues[key] === source) continue;
        state.values[key] = hit.valor;
        state.examValues[key] = source;
        if (date) state.valueDates[key] = date;
        else delete state.valueDates[key];
        panel.setFieldValue(key, hit.valor, source);
        changed = true;
      } else if (key in state.examValues) {
        delete state.examValues[key];
        delete state.valueDates[key];
        state.values[key] = "";
        panel.setFieldValue(key, "", null);
        changed = true;
      }
    }
    if (!changed) return;
    recompute();
    render();
    if (state.checked.size) scheduleSync(VALUE_DEBOUNCE_MS);
  }

  let fetchingExams = false;

  /** Busca (de novo) o histórico de resultados na API do PEC. */
  async function refreshApiResults() {
    if (fetchingExams || !state.protocol || !resultFields(state.protocol.referral_data.tree).length) return;
    fetchingExams = true;
    const protocolId = state.protocol.id;
    try {
      const results = await PEC.fetchExamResults();
      if (!state.protocol || state.protocol.id !== protocolId) return;
      state.apiResults = results;
      const atual = results.filter((r) => r.origem === "atual").length;
      const naTela = PEC.readExamResults().filter((r) => r.origem === "atual").length;
      console.info(
        `[ViaSus] resultados de exames: ${naTela} no atendimento em andamento, ` +
          `${atual} salvos neste atendimento, ${results.length - atual} de atendimentos anteriores`,
      );
      fillFromExams();
    } catch (err) {
      console.warn("[ViaSus] não consegui buscar os resultados de exames no PEC:", err && err.message);
    } finally {
      state.apiFetchedAt = Date.now();
      fetchingExams = false;
    }
  }

  function scheduleSync(delay) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, delay);
  }

  /** Escreve motivo e risco (ou a justificativa do exame) no PEC, respeitando edições manuais. */
  async function sync() {
    if (syncing) {
      syncAgain = true;
      return;
    }
    const form = currentForm();
    if (!form || !state.protocol) return;
    syncing = true;
    const focused = panel && panel.activeElement();

    try {
      if (state.kind === "exame") {
        if (state.motivoStatus !== "edited") {
          const text = state.justification;
          if (text || state.lastWrittenMotivo !== null) {
            const ok = PEC.writeJustificativa(form, text);
            state.motivoStatus = ok ? "ok" : "failed";
            state.lastWrittenMotivo = text;
          }
        }
      } else {
        if (state.motivoStatus !== "edited") {
          const editor = PEC.getMotivoEditor(form);
          const text = state.justification;
          if (!editor) {
            state.motivoStatus = "failed";
          } else if (text || state.lastWrittenMotivo !== null) {
            const ok = await PEC.writeMotivo(editor, text);
            state.motivoStatus = ok ? "ok" : "failed";
            state.lastWrittenMotivo = text;
          }
        }

        if (state.riskStatus !== "overridden") {
          // Sem risco nos marcados: volta ao padrão do PEC (Eletivo) se já tínhamos mexido.
          const target = state.risk || (state.lastWrittenRisk ? "eletivo" : null);
          if (target) {
            const ok = PEC.setRisk(form, target);
            state.riskStatus = ok ? "ok" : "failed";
            state.lastWrittenRisk = target;
          }
        }
      }
    } finally {
      syncing = false;
    }

    // Devolve o foco ao campo do painel em que o profissional estava digitando.
    if (focused && typeof focused.focus === "function") focused.focus();
    render();
    if (syncAgain) {
      syncAgain = false;
      sync();
    }
  }

  /** Detecta se o profissional mexeu à mão no motivo ou no risco. */
  function detectManualEdits(form) {
    let changed = false;
    if (state.motivoStatus === "ok" && state.lastWrittenMotivo !== null) {
      const expected = state.lastWrittenMotivo.replace(/\s+/g, " ").trim();
      let current = null;
      if (state.kind === "exame") current = PEC.readJustificativa(form);
      else {
        const editor = PEC.getMotivoEditor(form);
        if (editor) current = PEC.readMotivo(editor);
      }
      if (current !== null && current !== expected) {
        state.motivoStatus = "edited";
        changed = true;
      }
    }
    if (state.kind === "exame") {
      if (changed) render();
      return;
    }
    if (state.riskStatus === "ok" && state.lastWrittenRisk) {
      if (PEC.getRisk(form) !== state.lastWrittenRisk) {
        state.riskStatus = "overridden";
        changed = true;
      }
    }
    if (changed) render();
  }

  const handlers = {
    onToggle(id, on) {
      if (on) state.checked.add(id);
      else state.checked.delete(id);
      recompute();
      render();
      scheduleSync(60);
    },
    onValue(key, value) {
      state.values[key] = value;
      state.typedKeys.add(key);
      delete state.valueDates[key];
      if (key in state.examValues) {
        delete state.examValues[key];
        panel.setFieldValue(key, value, null);
      }
      recompute();
      render();
      scheduleSync(VALUE_DEBOUNCE_MS);
    },
    onReplaceMotivo() {
      state.motivoStatus = "idle";
      scheduleSync(0);
    },
    onUseProtocolRisk() {
      state.riskStatus = "idle";
      scheduleSync(0);
    },
    async onCopy() {
      try {
        await navigator.clipboard.writeText(state.justification);
        state.copied = true;
      } catch {
        state.copied = false;
      }
      render();
    },
  };

  /** No modal de exames o painel precisa estar dentro da área presa do PEC. */
  function placePanel(form) {
    if (!panel) return;
    panel.attachTo(state.kind === "exame" && form ? PEC.panelContainer(form) : document.documentElement);
  }

  async function tick() {
    // Extensão recarregada/atualizada: esta cópia ficou órfã — sai de cena.
    if (!chrome.runtime || !chrome.runtime.id) {
      clearInterval(interval);
      if (panel) panel.destroy();
      panel = null;
      return;
    }
    let ctx = currentContext();
    const form = ctx.form;

    if (ctx.key !== state.contextKey) {
      state.contextKey = ctx.key;
      if (ctx.key && Date.now() - state.loadedAt > 5 * 60 * 1000) {
        await loadProtocols(false);
        ctx = currentContext();
      }
      const protocol = ctx.protocol;
      if (!protocol) {
        if (panel) panel.destroy();
        panel = null;
        resetSelection(null);
        return;
      }
      resetSelection(protocol);
      state.kind = ctx.kind;
      // Texto já digitado antes de abrir o protocolo: não sobrescreve.
      if (state.kind === "exame") {
        if (PEC.readJustificativa(form)) state.motivoStatus = "edited";
      } else {
        const editor = PEC.getMotivoEditor(form);
        if (editor && PEC.readMotivo(editor)) state.motivoStatus = "edited";
      }
      // Painel aberto em outro contexto (ex.: encaminhamento → exame): recria.
      if (panel) panel.destroy();
      panel = globalThis.ViaSusPanel.createPanel(handlers);
      placePanel(form);
      recompute();
      render();
      fillFromExams();
      refreshApiResults();
      return;
    }

    placePanel(form);
    if (form && state.protocol && !syncing) detectManualEdits(form);
    if (form && state.protocol) {
      fillFromExams();
      if (Date.now() - state.apiFetchedAt > API_REFRESH_MS) refreshApiResults();
    }
  }

  // Começa a observar já; a lista de protocolos chega quando a busca terminar
  // (tick refaz a casa da especialidade quando a lista muda).
  loadProtocols(false).then(() => {
    state.contextKey = "";
    tick();
  });
  const interval = setInterval(tick, TICK_MS);
})();
