/**
 * Garante que extension/referral.js (porte em JS puro) gera exatamente o
 * mesmo motivo e o mesmo risco que lib/referral.ts. Rode após mudar qualquer
 * um dos dois: `pnpm test:extension`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { computeRisk, generateJustification } from "../lib/referral";
import type { ReferralData, ReferralValueDates, ReferralValues } from "../types/domain";

const sandbox: { ViaSusReferral?: Record<string, (...args: unknown[]) => unknown> } = {};
(sandbox as Record<string, unknown>).globalThis = sandbox;
runInNewContext(
  readFileSync(join(__dirname, "..", "extension", "referral.js"), "utf8"),
  sandbox,
);
const ext = sandbox.ViaSusReferral!;

const data: ReferralData = {
  especialidade_sisreg: "CONSULTA EM CARDIOLOGIA",
  introduction: "Encaminho paciente para avaliação em cardiologia por:",
  closing: "Solicito avaliação.",
  tree: [
    {
      id: "a",
      label: "HAS resistente",
      text_when_checked: "HAS resistente com PA {pa} mmHg em uso de 3 anti-hipertensivos",
      risk: "prioritario",
      fields: [{ id: "f1", key: "pa", label: "PA" }],
      children: [
        {
          id: "a1",
          label: "Com LOA",
          text_when_checked: "com lesão de órgão-alvo",
          risk: "urgencia",
        },
      ],
    },
    {
      id: "b",
      label: "Exames",
      text_when_checked: "Exames recentes:",
      fields: [
        { id: "f2", key: "cr", label: "Creatinina", unit: "mg/dL", type: "numero" },
        { id: "f3", key: "k", label: "Potássio", unit: "mEq/L" },
        { id: "f4", key: "dt", label: "Data", type: "data" },
      ],
    },
    {
      id: "c",
      label: "Dor torácica típica em repouso",
      text_when_checked: "Dor torácica típica em repouso.",
      risk: "emergencia",
    },
    { id: "d", label: "Sem texto", risk: "eletivo" },
    { id: "e", label: "🟡 Angina com piora progressiva", text_when_checked: "Angina instável" },
    { id: "g", label: "🟢 Suspeita de HAS secundária", text_when_checked: "Suspeita de HAS secundária" },
    {
      id: "h",
      label: "Dislipidemia",
      text_when_checked: "dislipidemia",
      fields: [
        { id: "ct", key: "ct", label: "colesterol total", unit: "mg/dL", type: "numero" },
        { id: "ldl", key: "ldl", label: "LDL", unit: "mg/dL", type: "numero" },
        { id: "tg", key: "tg", label: "triglicerídeos", unit: "mg/dL", type: "numero" },
        { id: "pa", key: "pa", label: "PA", unit: "mmHg" },
      ],
    },
  ],
};

const cases: {
  name: string;
  checked: string[];
  values?: ReferralValues;
  dates?: ReferralValueDates;
  /** Texto esperado, quando o caso confere o formato além da paridade. */
  expect?: string;
}[] = [
  { name: "nada marcado", checked: [] },
  { name: "item com marcador vazio", checked: ["a"] },
  {
    name: "marcador preenchido + filho",
    checked: ["a", "a1"],
    values: { "a::f1": "170/100" },
  },
  { name: "lista sem resultados", checked: ["b"] },
  {
    name: "lista com resultados e data",
    checked: ["b"],
    values: { "b::f2": "1,4", "b::f4": "2026-10-01" },
  },
  { name: "emergência + sem texto", checked: ["c", "d"] },
  { name: "tudo", checked: ["a", "a1", "b", "c", "d"], values: { "b::f3": "4,2" } },
  { name: "risco pelo emoji 🟡", checked: ["e", "g"] },
  { name: "risco pelo emoji 🟢 + eletivo explícito", checked: ["g", "d"] },
  {
    name: "exames agrupados por data, mais recente primeiro",
    checked: ["b"],
    values: { "b::f2": "1,4", "b::f3": "4,2" },
    dates: { "b::f2": "16/09/2026", "b::f3": "06/12/2026" },
    expect: "Encaminho paciente para avaliação em cardiologia por: Exames recentes: em 06/12/2026: Potássio 4,2 mEq/L; em 16/09/2026: Creatinina 1,4 mg/dL. Solicito avaliação.",
  },
  {
    name: "digitado (sem data) antes dos blocos por data",
    checked: ["h"],
    values: { "h::ct": "250", "h::ldl": "60", "h::tg": "200", "h::pa": "150/90" },
    dates: { "h::ct": "06/12/2026", "h::ldl": "06/12/2026", "h::tg": "16/09/2026" },
    expect: "Encaminho paciente para avaliação em cardiologia por: dislipidemia (PA 150/90 mmHg; em 06/12/2026: colesterol total 250 mg/dL, LDL 60 mg/dL; em 16/09/2026: triglicerídeos 200 mg/dL). Solicito avaliação.",
  },
  {
    name: "marcador na frase: data no fim",
    checked: ["a"],
    values: { "a::f1": "170/100" },
    dates: { "a::f1": "06/12/2026" },
  },
  {
    name: "sem datas: texto igual ao de antes",
    checked: ["h"],
    values: { "h::ct": "250", "h::pa": "150/90" },
    expect: "Encaminho paciente para avaliação em cardiologia por: dislipidemia (colesterol total 250 mg/dL; PA 150/90 mmHg). Solicito avaliação.",
  },
];

let failures = 0;
for (const c of cases) {
  const set = new Set(c.checked);
  const expectedText = generateJustification(data, set, c.values ?? {}, c.dates ?? {});
  const gotText = ext.generateJustification(data, set, c.values ?? {}, c.dates ?? {});
  const expectedRisk = computeRisk(data.tree, set);
  const gotRisk = ext.computeRisk(data.tree, set);
  const ok =
    expectedText === gotText && expectedRisk === gotRisk && (!c.expect || c.expect === expectedText);
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${c.name}`);
  if (!ok) {
    console.log("   site:     ", JSON.stringify(expectedText), expectedRisk);
    console.log("   extensão: ", JSON.stringify(gotText), gotRisk);
    if (c.expect) console.log("   esperado: ", JSON.stringify(c.expect));
  }
}

if (failures) {
  console.error(`\n${failures} caso(s) divergente(s).`);
  process.exit(1);
}
console.log("\nExtensão e site geram o mesmo motivo e o mesmo risco.");
