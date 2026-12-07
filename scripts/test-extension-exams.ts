/**
 * Correspondência entre resultados de exames do PEC e campos de resultado do
 * protocolo (extension/exams.js). Roda junto com `pnpm test:extension`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

type Result = { exame: string; valor: string; data?: string; origem: "atual" | "anterior" };
interface Exams {
  matches(field: string, exam: string): boolean;
  numericValue(v: string): string | null;
  findResult(field: string, results: Result[], fieldType?: string): (Result & { valor: string }) | null;
}

const sandbox: Record<string, unknown> = {};
sandbox.globalThis = sandbox;
runInNewContext(readFileSync(join(__dirname, "..", "extension", "exams.js"), "utf8"), sandbox);
const X = sandbox.ViaSusExams as Exams;

let failures = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n    esperado ${JSON.stringify(want)}\n    veio     ${JSON.stringify(got)}`}`);
};

// [rótulo do campo no protocolo, nome do exame no PEC, casa?]
const pairs: [string, string, boolean][] = [
  ["colesterol total", "Dosagem de colesterol total (mg/dL)", true],
  ["colesterol total", "Dosagem de colesterol HDL (mg/dL)", false],
  ["HDL", "Dosagem de colesterol HDL (mg/dL)", true],
  ["HDL", "Dosagem de colesterol LDL (mg/dL)", false],
  ["LDL", "Dosagem de colesterol LDL (mg/dL)", true],
  ["VLDL", "Dosagem de colesterol LDL (mg/dL)", false],
  ["LDL", "Dosagem de colesterol VLDL (mg/dL)", false],
  ["VLDL", "Dosagem de colesterol VLDL (mg/dL)", true],
  ["colesterol não-HDL", "Dosagem de colesterol HDL (mg/dL)", false],
  ["HbA1c", "Dosagem de hemoglobina glicosilada (%)", true],
  ["HbA1c", "Dosagem de glicose (mg/dL)", false],
  ["Glicemia de jejum", "Dosagem de glicose (mg/dL)", true],
  ["Creatinina", "Dosagem de creatinina (mg/dL)", true],
  ["Creatinina", "Dosagem de microalbumina na urina", false],
  ["Triglicerídeos", "Dosagem de triglicerídeos (mg/dL)", true],
  ["TSH", "Dosagem de hormônio tireoestimulante (TSH)", true],
  ["TSH", "Dosagem de tiroxina livre (T4 livre)", false],
  ["T4 livre", "Dosagem de tiroxina livre (T4 livre)", true],
  ["Potássio", "Dosagem de potássio", true],
  ["Ferritina", "Dosagem de ferritina", true],
  ["Hemograma", "Dosagem de colesterol total (mg/dL)", false],
];
for (const [field, exam, want] of pairs) check(`"${field}" × "${exam}"`, X.matches(field, exam), want);

const values: [string, string | null][] = [
  ["200,00", "200"], ["7,20", "7,2"], ["0,0", "0"], ["1,05", "1,05"], ["100", "100"],
  ["200 mg/dL", "200"], ["200mg/dL", "200"], ["7,2 %", "7,2"], ["HbA1c: 6.5%", "6,5"], ["NR", null], ["Normal", null],
];
for (const [raw, want] of values) check(`número de "${raw}"`, X.numericValue(raw), want);

const results: Result[] = [
  { exame: "Dosagem de colesterol total (mg/dL)", valor: "180,00", data: "07/10/2026", origem: "anterior" },
  { exame: "Dosagem de colesterol total (mg/dL)", valor: "200,00", data: "07/12/2026", origem: "atual" },
  { exame: "Dosagem de creatinina (mg/dL)", valor: "1,10", data: "01/03/2026", origem: "anterior" },
  { exame: "Dosagem de creatinina (mg/dL)", valor: "1,30", data: "02/09/2026", origem: "anterior" },
];
check("atendimento atual vence o anterior", X.findResult("colesterol total", results)?.valor, "200");
check("entre anteriores, o mais recente", X.findResult("creatinina", results)?.valor, "1,3");
check("sem exame correspondente", X.findResult("HbA1c", results), null);

const history: Result[] = [
  { exame: "DOSAGEM DE HEMOGLOBINA GLICOSILADA", valor: "8,1", data: "2026-03-02", origem: "anterior" },
  { exame: "DOSAGEM DE HEMOGLOBINA GLICOSILADA", valor: "7,4 %", data: "2026-09-16", origem: "anterior" },
  { exame: "DOSAGEM DE MICROALBUMINA NA URINA", valor: "NR", data: "2026-09-16", origem: "anterior" },
];
check("data ISO da API: o mais recente (16/09)", X.findResult("HbA1c", history, "numero")?.valor, "7,4");
check("campo numérico ignora resultado sem número", X.findResult("microalbuminúria", history, "numero"), null);
check("campo de texto aceita resultado sem número", X.findResult("microalbuminúria", history, "texto")?.valor, "NR");

if (failures) {
  console.error(`\n${failures} caso(s) falharam.`);
  process.exit(1);
}
console.log("\nResultados de exames: todos os casos passaram.");
