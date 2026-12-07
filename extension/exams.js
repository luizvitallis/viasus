/**
 * Liga os resultados de exames do PEC aos campos de resultado do protocolo
 * (ex.: "Dosagem de colesterol total (mg/dL)" → campo "colesterol total").
 * Funções puras — a leitura da página fica em pec.js.
 *
 * A extensão só usa o resultado para preencher o campo correspondente no
 * painel; nada é guardado nem enviado para fora do PEC.
 */
(function (global) {
  "use strict";

  // Exame canônico → termos que o identificam no nome do PEC ou no rótulo do
  // campo. A ordem importa: o primeiro que casar vence ("relação albumina/
  // creatinina" é microalbuminúria antes de ser creatinina).
  const SYNONYMS = [
    ["hba1c", ["hba1c", "hb a1c", "a1c", "hemoglobina glicada", "hemoglobina glicosilada"]],
    ["vldl", ["vldl"]], // antes de "ldl", que está dentro de "vldl"
    ["nao_hdl", ["nao hdl", "nao-hdl"]], // antes de "hdl"
    ["hdl", ["hdl"]],
    ["ldl", ["ldl"]],
    ["colesterol_total", ["colesterol total"]],
    ["triglicerides", ["triglicer"]],
    ["microalbuminuria", ["microalbumin", "albuminuria", "albumina/creatinina", "albumina creatinina"]],
    ["tfg", ["tfg", "filtracao glomerular"]],
    ["creatinina", ["creatinina"]],
    ["glicemia", ["glicemia", "glicose"]],
    ["ureia", ["ureia"]],
    ["acido_urico", ["acido urico"]],
    ["potassio", ["potassio"]],
    ["sodio", ["sodio"]],
    ["t4_livre", ["t4 livre", "tiroxina livre"]],
    ["tsh", ["tsh", "tireoestimulante", "tireotrofina"]],
    ["psa", ["psa", "antigeno prostatico"]],
    ["vitamina_d", ["vitamina d", "hidroxivitamina d", "25 hidroxi", "25-hidroxi"]],
    ["vitamina_b12", ["vitamina b12", "cobalamina"]],
    ["ferritina", ["ferritina"]],
    ["prolactina", ["prolactina"]],
  ];

  function normalize(text) {
    return (text || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function canonical(text) {
    const t = normalize(text);
    for (const [key, terms] of SYNONYMS) {
      if (terms.some((term) => t.includes(term))) return key;
    }
    return null;
  }

  /** Núcleo do nome sem "dosagem de", unidade entre parênteses e pontuação. */
  function core(text) {
    return normalize(text)
      .replace(/\([^)]*\)/g, " ")
      .replace(/^(dosagem|determinacao|pesquisa|contagem) de /, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** O exame `examName` do PEC corresponde ao campo `fieldLabel` do protocolo? */
  function matches(fieldLabel, examName) {
    const kf = canonical(fieldLabel);
    const ke = canonical(examName);
    if (kf || ke) return kf === ke;
    const f = core(fieldLabel);
    const e = core(examName);
    return f.length >= 4 && (e === f || e.includes(f));
  }

  /**
   * Só o número do resultado — a unidade já vem do protocolo:
   * "200,00" → "200"; "7,20 %" → "7,2"; "NR" → null.
   */
  function numericValue(raw) {
    // Número solto — não o de dentro de "HbA1c", "T4", "B12".
    const m = /(?<![\p{L}\d.,])-?\d+(?:[.,]\d+)?/u.exec((raw || "").replace(/\s+/g, " "));
    if (!m) return null;
    const [int, frac = ""] = m[0].split(/[.,]/);
    const f = frac.replace(/0+$/, "");
    return f ? `${int},${f}` : int;
  }

  /** "2026-09-16" ou "16/09/2026" → milissegundos (0 se não houver data). */
  function dateTime(d) {
    let m = /(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(d || "");
    return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
  }

  /** "2026-09-16" → "16/09/2026"; data já no formato brasileiro fica igual. */
  function formatDate(d) {
    const m = /(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
    return m ? `${m[3]}/${m[2]}/${m[1]}` : d || "";
  }

  /**
   * Melhor resultado para o campo: o do atendimento atual vence; depois o
   * mais recente dos anteriores.
   * @param {{exame:string, valor:string, data?:string, origem:"atual"|"anterior"}[]} results
   * @param {string} [fieldType] "numero" | "texto" — campo numérico só aceita número
   */
  function findResult(fieldLabel, results, fieldType) {
    const hits = results
      .filter((r) => r.valor && matches(fieldLabel, r.exame))
      .map((r) => {
        const num = numericValue(r.valor);
        // Campo numérico com resultado sem número ("NR", "Normal"): não serve.
        const valor = num !== null ? num : fieldType === "numero" ? null : r.valor.trim();
        return valor === null ? null : { ...r, valor };
      })
      .filter(Boolean);
    if (!hits.length) return null;
    hits.sort((a, b) =>
      a.origem === b.origem ? dateTime(b.data) - dateTime(a.data) : a.origem === "atual" ? -1 : 1,
    );
    return hits[0];
  }

  global.ViaSusExams = { normalize, canonical, matches, numericValue, formatDate, findResult };
})(globalThis);
