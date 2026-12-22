/**
 * Gerador de justificativa e risco — PORTE em JS puro de `lib/referral.ts`.
 * O texto que a extensão escreve no PEC tem de ser idêntico ao do
 * visualizador público. Ao mudar lib/referral.ts, mude aqui também e rode
 * `pnpm test:extension`.
 */
(function (global) {
  "use strict";

  const EMPTY_VALUE_PLACEHOLDER = "___";
  const RISKS = ["eletivo", "prioritario", "urgencia", "emergencia"];

  function valueKey(nodeId, fieldId) {
    return nodeId + "::" + fieldId;
  }

  function formatFieldValue(field, raw) {
    const value = raw.trim();
    if (!value) return EMPTY_VALUE_PLACEHOLDER;
    if (field.type === "data") {
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      if (iso) return iso[3] + "/" + iso[2] + "/" + iso[1];
    }
    return value;
  }

  function escapeRegExp(input) {
    return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function tokenRegExp(key) {
    return new RegExp("\\{\\s*" + escapeRegExp(key) + "\\s*\\}", "gi");
  }

  function hasFieldToken(text, key) {
    return tokenRegExp(key).test(text || "");
  }

  function renderNodeText(node, values, dates) {
    dates = dates || {};
    const original = (node.text_when_checked || "").trim();
    if (!original) return "";

    let text = original;
    const appended = [];
    const tokenDates = new Set();
    let hasAppendableField = false;

    for (const field of node.fields || []) {
      const key = valueKey(node.id, field.id);
      const raw = (values[key] || "").trim();
      const date = raw ? (dates[key] || "").trim() || undefined : undefined;

      if (hasFieldToken(original, field.key)) {
        text = text.replace(
          tokenRegExp(field.key),
          raw ? formatFieldValue(field, raw) : EMPTY_VALUE_PLACEHOLDER,
        );
        if (date) tokenDates.add(date);
        continue;
      }

      hasAppendableField = true;
      if (!raw) continue;
      const unit = field.unit ? field.unit.trim() : "";
      const sep = unit && /^[%°]/.test(unit) ? "" : " ";
      appended.push({
        text: field.label + " " + formatFieldValue(field, raw) + (unit ? sep + unit : ""),
        date,
      });
    }

    if (tokenDates.size) text = text + " (em " + Array.from(tokenDates).join(", ") + ")";

    const isList = original.endsWith(":");

    if (appended.length === 0) {
      return isList && hasAppendableField ? "" : text;
    }

    const joined = joinAppended(appended);
    return isList ? text + " " + joined : text + " (" + joined + ")";
  }

  // Espelha joinAppended() de lib/referral.ts.
  function joinAppended(items) {
    const groups = new Map();
    for (const it of items) {
      if (it.date) groups.set(it.date, (groups.get(it.date) || []).concat(it.text));
    }
    const byRecent = Array.from(groups).sort((a, b) => brDateTime(b[0]) - brDateTime(a[0]));
    return items
      .filter((it) => !it.date)
      .map((it) => it.text)
      .concat(byRecent.map(([date, texts]) => "em " + date + ": " + texts.join(", ")))
      .join("; ");
  }

  function brDateTime(d) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
    return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
  }

  function generateJustification(data, checkedIds, values, dates) {
    values = values || {};
    dates = dates || {};
    const fragments = [];

    (function walk(nodes) {
      for (const n of nodes) {
        if (checkedIds.has(n.id)) {
          const text = renderNodeText(n, values, dates);
          if (text) fragments.push(text);
        }
        if (n.children && n.children.length > 0) walk(n.children);
      }
    })(data.tree);

    const body =
      fragments.length > 0
        ? fragments.join("; ").replace(/\s*[.;]\s*$/, "") + "."
        : "";

    const parts = [
      (data.introduction || "").trim(),
      body,
      (data.closing || "").trim(),
    ].filter(Boolean);

    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  // Espelha nodeRisk() de lib/referral.ts.
  const RISK_EMOJI = [
    [/\u{1F534}/u, "emergencia"],
    [/[\u{1F7E1}\u{1F7E0}]/u, "urgencia"],
    [/\u{1F7E2}/u, "prioritario"],
    [/\u{1F535}/u, "eletivo"],
  ];

  function nodeRisk(node) {
    if (node.risk) return node.risk;
    for (const [re, risk] of RISK_EMOJI) {
      if (re.test(node.label || "")) return risk;
    }
    return null;
  }

  function computeRisk(tree, checkedIds) {
    let max = -1;
    (function walk(nodes) {
      for (const n of nodes) {
        const risk = checkedIds.has(n.id) ? nodeRisk(n) : null;
        if (risk) max = Math.max(max, RISKS.indexOf(risk));
        if (n.children) walk(n.children);
      }
    })(tree);
    return max >= 0 ? RISKS[max] : null;
  }

  global.ViaSusReferral = {
    RISKS,
    valueKey,
    renderNodeText,
    nodeRisk,
    generateJustification,
    computeRisk,
  };
})(globalThis);
