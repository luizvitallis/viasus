/**
 * Adaptador do formulário "Encaminhamento > Serviço especializado" do e-SUS
 * PEC. Tudo que depende do HTML do PEC fica aqui — se uma atualização do PEC
 * quebrar a extensão, é este arquivo que muda.
 *
 * Mapeado a partir do PEC salvo em `paginas/` (modal de encaminhamento):
 *   - Especialidade:        input[name="especialidadeSisreg"] (combobox)
 *   - Classificação risco:  input[type=radio][name="classificacaoRiscoEncaminhamento"]
 *                           valores ELETIVO | PRIORITARIO | URGENCIA | EMERGENCIA
 *   - Motivo:               editor Draft.js (react-rte), contenteditable com
 *                           aria-label "Insira o motivo do encaminhamento", 1000 caracteres
 *   - Solicitação de exames (modal do Plano, PEC 5.6.5): exames escolhidos como
 *                           "DESCRIÇÃO - CÓDIGO SIGTAP"; justificativa em
 *                           textarea[name="justificativa"] ("Insira a justificativa do
 *                           procedimento."), 500 caracteres; sem campo de prioridade
 *   - Resultados de exames (leitura, mapeado do código do PEC 5.6):
 *       atendimento atual:  seção "Resultados de exames" do Objetivo (perto de
 *                           [data-testid="botaoAdicionarResultadoExames"]), bloco
 *                           "Registrado agora" — cada exame é um <h4> com rótulos
 *                           "Resultado" / "Data de resultado" (InfoLabel: título + valor)
 *       anteriores:         cartão [data-testid="ProntuarioCard.ResultadoExames"] —
 *                           nome, "Realizado em dd/mm/aaaa" e o valor
 *       em andamento:       cópia local do formulário que o PEC mantém no localStorage
 *                           ("<acesso>/atendimento/individual/<atendimentoProfissionalId>")
 *       histórico completo: API do próprio PEC (POST /api/graphql, sessão do
 *                           profissional + X-XSRF-TOKEN): resultadosExame do prontuário
 *                           e o id do atendimento do profissional aberto
 *
 * A extensão ESCREVE motivo e risco. Dos resultados de exames, só LÊ os que
 * correspondem a campos do protocolo aberto, para preencher esses campos no
 * painel. Nada é guardado nem enviado para fora do PEC.
 */
(function (global) {
  "use strict";

  const MOTIVO_MAX_CHARS = 1000;
  const RISK_TO_PEC = {
    eletivo: "ELETIVO",
    prioritario: "PRIORITARIO",
    urgencia: "URGENCIA",
    emergencia: "EMERGENCIA",
  };
  const PEC_TO_RISK = Object.fromEntries(
    Object.entries(RISK_TO_PEC).map(([k, v]) => [v, k]),
  );

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Normaliza para comparar especialidades: sem acento, caixa alta, espaços simples. */
  function normalize(text) {
    return (text || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  }

  /** Formulário de encaminhamento aberto na tela, ou null. */
  function findForm() {
    const input = document.querySelector('input[name="especialidadeSisreg"]');
    if (!input) return null;
    const root = input.closest("form") || input.closest('[role="region"]') || document.body;
    return { root, especialidadeInput: input };
  }

  // ---- Solicitação de exames (modal do Plano): o exame escolhido aparece como
  // "DESCRIÇÃO - CÓDIGO SIGTAP" e a justificativa é um <textarea> comum.
  const JUSTIFICATIVA_MAX_CHARS = 500;

  /**
   * Onde o painel deve ficar na página. Os modais do PEC prendem o foco
   * (focus-trap): clique ou foco fora do elemento preso é cancelado. Por isso,
   * com o modal de exames aberto, o painel vai para dentro desse elemento — o
   * filho do portal do modal que envolve janela e fundo escuro.
   */
  function panelContainer(form) {
    const dialog = form && form.textarea && form.textarea.closest('[role="dialog"]');
    if (!dialog) return document.documentElement;
    let el = dialog;
    while (el.parentElement && el.parentElement.parentElement && el.parentElement.parentElement !== document.body) {
      el = el.parentElement;
    }
    return el.parentElement && el.parentElement.parentElement === document.body ? el : dialog;
  }

  /** Modal "Solicitação de exames" aberto, ou null. */
  function findExamForm() {
    const textarea = Array.from(document.querySelectorAll('textarea[name="justificativa"]')).find((t) =>
      /justificativa do procedimento/i.test(t.placeholder || ""),
    );
    if (!textarea) return null;
    const root = textarea.closest('[role="dialog"]') || textarea.closest("form") || document.body;
    return { root, textarea };
  }

  /** Texto dos exames escolhidos no modal (sem a lista de busca nem os campos). */
  function getSelectedExamsText(form) {
    const clone = form.root.cloneNode(true);
    clone.querySelectorAll('[role="listbox"], textarea, input').forEach((el) => el.remove());
    return normalize(clone.textContent);
  }

  function readJustificativa(form) {
    return (form.textarea.value || "").replace(/\s+/g, " ").trim();
  }

  /** Escreve na justificativa (React controlado: valor nativo + evento input). */
  function writeJustificativa(form, text) {
    const el = form.textarea;
    if (!el.isConnected) return false;
    if (el.value !== text) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return el.isConnected && el.value === text;
  }

  function getEspecialidade(form) {
    return normalize(form.especialidadeInput.value);
  }

  function riskInputs(form) {
    return Array.from(
      form.root.querySelectorAll('input[type="radio"][name="classificacaoRiscoEncaminhamento"]'),
    );
  }

  /** Risco marcado no PEC (eletivo/…/emergencia) ou null. */
  function getRisk(form) {
    const checked = riskInputs(form).find((i) => i.checked);
    return checked ? PEC_TO_RISK[checked.value] || null : null;
  }

  /** Marca o radio correspondente. Retorna true se o PEC ficou com esse risco. */
  function setRisk(form, risk) {
    const target = riskInputs(form).find((i) => i.value === RISK_TO_PEC[risk]);
    if (!target) return false;
    if (!target.checked) {
      // O React do PEC escuta o click do input (tabindex=-1 dentro do label).
      target.click();
      if (!target.checked) {
        const wrapper = target.closest('[role="button"]');
        if (wrapper) wrapper.click();
      }
    }
    return target.checked;
  }

  function getMotivoEditor(form) {
    return (
      form.root.querySelector(
        '.public-DraftEditor-content[aria-label="Insira o motivo do encaminhamento"]',
      ) ||
      findEditorByLabel(form.root, "Motivo do encaminhamento")
    );
  }

  function findEditorByLabel(root, labelText) {
    const label = Array.from(root.querySelectorAll("label")).find(
      (l) => normalize(l.textContent) === normalize(labelText),
    );
    const container = label && label.parentElement;
    return container ? container.querySelector('[contenteditable="true"]') : null;
  }

  function readMotivo(editor) {
    return (editor.innerText || "").replace(/\s+/g, " ").trim();
  }

  /** Ponto (nó, offset) no início ou no fim de uma folha `[data-text]` do Draft.js. */
  function leafPoint(leaf, atEnd) {
    const textNode = leaf.firstChild && leaf.firstChild.nodeType === Node.TEXT_NODE ? leaf.firstChild : null;
    if (textNode) return [textNode, atEnd ? textNode.length : 0];
    // Bloco vazio: <span data-offset-key><br data-text="true"></span>
    return [leaf.parentNode, 0];
  }

  /**
   * Seleciona todo o texto do editor ancorando nas folhas do Draft.js — ele só
   * entende seleções dentro de `[data-offset-key]`, não na raiz do editor.
   */
  function selectAll(editor) {
    editor.focus();
    const leaves = editor.querySelectorAll('[data-text="true"]');
    const range = document.createRange();
    if (leaves.length) {
      range.setStart(...leafPoint(leaves[0], false));
      range.setEnd(...leafPoint(leaves[leaves.length - 1], true));
    } else {
      range.selectNodeContents(editor);
    }
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /**
   * Substitui todo o conteúdo do editor Draft.js por `text`.
   * Nunca altera o DOM do editor direto (execCommand etc.): o React do PEC
   * quebra a página inteira quando o DOM diverge do estado do Draft.js. Usa só
   * eventos que o próprio Draft.js trata e cancela — "colar" para escrever,
   * Backspace para apagar. Retorna true se o editor terminou com esse texto.
   */
  async function writeMotivo(editor, text) {
    const expected = text.replace(/\s+/g, " ").trim();
    if (!editor.isConnected) return false;
    if (readMotivo(editor) === expected) return true;

    // A espera deixa o Draft.js registrar a seleção (evento selectionchange).
    selectAll(editor);
    await wait(30);
    if (!editor.isConnected) return false;
    try {
      if (expected) {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        editor.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
        );
      } else {
        editor.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Backspace", code: "Backspace", keyCode: 8, which: 8, bubbles: true, cancelable: true }),
        );
      }
    } catch {
      /* evento indisponível — cai no retorno false */
    }
    await wait(30);
    return editor.isConnected && readMotivo(editor) === expected;
  }

  const textOf = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

  /** Valor de um InfoLabel (div com 2 filhos: título e conteúdo) dentro de `root`. */
  function infoLabel(root, title) {
    for (const el of root.querySelectorAll("div")) {
      if (el.children.length === 2 && textOf(el.children[0]) === title) return textOf(el.children[1]);
    }
    return "";
  }

  /** Resultados lançados neste atendimento (Objetivo → "Registrado agora"). */
  function readCurrentExamResults() {
    const button = document.querySelector('[data-testid="botaoAdicionarResultadoExames"]');
    let section = button;
    while (
      section &&
      !Array.from(section.querySelectorAll("h3")).some(
        (h) => normalize(h.textContent) === "RESULTADOS DE EXAMES",
      )
    ) {
      section = section.parentElement;
    }
    if (!section) return [];
    const out = [];
    for (const h4 of section.querySelectorAll('[data-accordion-component="AccordionItemPanel"] h4')) {
      const box = h4.parentElement;
      const valor = infoLabel(box, "Resultado") || infoLabel(box, "Descrição");
      if (!valor) continue;
      out.push({
        exame: textOf(h4),
        valor,
        data: infoLabel(box, "Data de realização") || infoLabel(box, "Data de resultado"),
        origem: "atual",
      });
    }
    return out;
  }

  /** Últimos resultados de atendimentos anteriores (cartão lateral do prontuário). */
  function readPreviousExamResults() {
    const card = document.querySelector('[data-testid="ProntuarioCard.ResultadoExames"]');
    const root = card && card.parentElement;
    if (!root) return [];
    const out = [];
    for (const p of root.querySelectorAll("p")) {
      const m = /^Realizado em (\d{2}\/\d{2}\/\d{4})/.exec(textOf(p));
      if (!m) continue;
      const item = p.parentElement && p.parentElement.parentElement;
      if (!item) continue;
      const exame = textOf(item.querySelector("span"));
      const valor = Array.from(item.querySelectorAll("p"))
        .map(textOf)
        .filter((t) => t && !t.startsWith("Realizado em"))
        .pop();
      if (exame && valor) out.push({ exame, valor, data: m[1], origem: "anterior" });
    }
    return out;
  }

  // Atendimento do profissional aberto (vem da API). Só com ele a cópia local
  // do formulário é lida — o mesmo computador pode ter atendimentos de outros
  // cidadãos guardados.
  let currentAtendimentoProfissionalId = null;

  /**
   * Resultados lançados neste atendimento: o PEC guarda o formulário em
   * andamento no localStorage ("<acesso>/atendimento/individual/<id>",
   * {__version, item}) e o atualiza a cada mudança.
   */
  function readCachedFormResults() {
    if (!currentAtendimentoProfissionalId) return [];
    const suffix = "/atendimento/individual/" + currentAtendimentoProfissionalId;
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.endsWith(suffix)) continue;
        const stored = JSON.parse(localStorage.getItem(key));
        out.push(...draftResults(stored && "item" in stored ? stored.item : stored));
      }
    } catch {
      /* cópia ilegível: fica com as outras fontes */
    }
    return out;
  }

  function readExamResults() {
    return [...readCurrentExamResults(), ...readCachedFormResults(), ...readPreviousExamResults()];
  }

  // ---- Histórico completo pela API do próprio PEC (mesma consulta da tela
  // "Histórico de resultados de exames"), com a sessão do profissional. Só os
  // campos de exame são pedidos — nada de identificação do cidadão.
  const GQL_ATENDIMENTO = `query ViaSusAtendimento($id: ID!) {
  atendimento(id: $id) { id prontuario { id } atendimentoProfissional { id rascunho } }
}`;
  const GQL_RESULTADOS = `query ViaSusResultadosExame($input: ResultadosExameQueryInput!) {
  resultadosExame(input: $input) {
    content {
      id exame { id descricao } resultado dataRealizacao dataResultado
      especifico { id valor } atendimentoProfissionalResultado { id }
    }
  }
}`;

  async function gql(query, variables) {
    const cookie = document.cookie.split("; ").find((c) => c.startsWith("XSRF-TOKEN="));
    const res = await fetch("/api/graphql", {
      method: "POST",
      credentials: "same-origin",
      headers: Object.assign(
        { "Content-Type": "application/json" },
        cookie ? { "X-XSRF-TOKEN": decodeURIComponent(cookie.slice("XSRF-TOKEN=".length)) } : {},
      ),
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error("PEC respondeu " + res.status);
    const body = await res.json();
    if (!body.data) throw new Error((body.errors && body.errors[0] && body.errors[0].message) || "resposta vazia");
    return body.data;
  }

  /** Atendimento aberto: /lista-atendimento/atendimento/86/soap → "86". */
  function atendimentoId() {
    const m = /\/atendimento\/(\d+)/.exec(location.pathname);
    return m ? m[1] : null;
  }

  /**
   * Resultados de exame dentro de um formulário do atendimento (cópia local ou
   * rascunho do servidor): qualquer objeto com `exame.descricao` + `resultado`.
   */
  function draftResults(rascunho) {
    let draft;
    try {
      draft = typeof rascunho === "string" ? JSON.parse(rascunho) : rascunho;
    } catch {
      return [];
    }
    const out = [];
    (function walk(v) {
      if (!v || typeof v !== "object") return;
      if (Array.isArray(v)) return v.forEach(walk);
      const exame = v.exame && v.exame.descricao;
      const valor = v.resultado != null ? v.resultado : v.especifico && v.especifico.valor;
      if (exame && valor != null && String(valor).trim()) {
        out.push({ exame, valor: String(valor), data: v.dataRealizado || v.dataResultado || "", origem: "atual" });
        return;
      }
      Object.values(v).forEach(walk);
    })(draft);
    return out;
  }

  /** Rascunho do atendimento atual + todos os resultados salvos do prontuário. */
  async function fetchExamResults() {
    const id = atendimentoId();
    if (!id) return [];
    const { atendimento } = await gql(GQL_ATENDIMENTO, { id });
    if (!atendimento || !atendimento.prontuario) return [];
    const prof = atendimento.atendimentoProfissional || {};
    currentAtendimentoProfissionalId = prof.id || null;
    const { resultadosExame } = await gql(GQL_RESULTADOS, {
      input: { prontuarioId: atendimento.prontuario.id, pageParams: { unpaged: true } },
    });
    const saved = ((resultadosExame && resultadosExame.content) || []).map((r) => ({
      exame: (r.exame && r.exame.descricao) || "",
      valor:
        r.resultado != null && String(r.resultado).trim()
          ? String(r.resultado)
          : r.especifico && r.especifico.valor != null
            ? String(r.especifico.valor)
            : "",
      data: r.dataRealizacao || r.dataResultado || "",
      origem: r.atendimentoProfissionalResultado && r.atendimentoProfissionalResultado.id === prof.id ? "atual" : "anterior",
    }));
    return [...draftResults(prof.rascunho), ...saved];
  }

  global.ViaSusPec = {
    readExamResults,
    fetchExamResults,
    MOTIVO_MAX_CHARS,
    JUSTIFICATIVA_MAX_CHARS,
    findExamForm,
    panelContainer,
    getSelectedExamsText,
    readJustificativa,
    writeJustificativa,
    normalize,
    findForm,
    getEspecialidade,
    getRisk,
    setRisk,
    getMotivoEditor,
    readMotivo,
    writeMotivo,
  };
})(globalThis);
