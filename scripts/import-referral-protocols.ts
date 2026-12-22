/**
 * Importa protocolos de encaminhamento (type='encaminhamento') a partir de um
 * JSON [{ title, slug, specialty, summary, referral_data }] e os publica.
 *
 * Uso:
 *   pnpm tsx scripts/import-referral-protocols.ts arquivo.json           # valida
 *   pnpm tsx scripts/import-referral-protocols.ts arquivo.json --apply   # grava e publica
 *
 * Valida a estrutura com as mesmas regras do editor (saveReferralData) e gera
 * a justificativa com tudo marcado antes de gravar. Com --apply: cria o
 * protocolo, publica a versão 1 (snapshot com referral_data) e registra
 * `create` e `publish` na auditoria, em nome de OWNER_ID.
 */

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { generateJustification } from "../lib/referral";
import type { ReferralData, ReferralNode } from "../types/domain";

try {
  process.loadEnvFile(".env.local");
} catch {}

const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
const APPLY = process.argv.includes("--apply");
const TENANT_ID = "11111111-0000-0000-0000-000000000001"; // caucaia-ce
const OWNER_ID = "aa11e03b-cd7f-4c73-9410-f648c7e53f5e"; // gestor que publicou Cardiologia/Endocrinologia

interface Input {
  title: string;
  slug: string;
  specialty?: string | null;
  summary?: string | null;
  referral_data: ReferralData;
}

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CATEGORIES = new Set(["condicao", "sinal", "sintoma", "exame", "achado"]);
const RISKS = new Set(["eletivo", "prioritario", "urgencia", "emergencia"]);
const FIELD_TYPES = new Set(["texto", "numero", "data"]);

function validate(p: Input): string[] {
  const errors: string[] = [];
  if (!p.title?.trim() || p.title.length < 3) errors.push("título vazio");
  if (!/^[a-z0-9-]+$/.test(p.slug)) errors.push(`slug inválido: ${p.slug}`);
  const ids = new Set<string>();
  (function walk(nodes: ReferralNode[], path: string) {
    nodes.forEach((n, i) => {
      const at = `${path}[${i}] "${n.label?.slice(0, 40)}"`;
      if (!UUID.test(n.id) || ids.has(n.id)) errors.push(`${at}: id inválido ou repetido`);
      ids.add(n.id);
      if (!n.label?.trim()) errors.push(`${at}: sem rótulo`);
      if (!n.text_when_checked?.trim()) errors.push(`${at}: sem texto na justificativa`);
      if (n.category && !CATEGORIES.has(n.category)) errors.push(`${at}: categoria ${n.category}`);
      if (n.risk && !RISKS.has(n.risk)) errors.push(`${at}: risco ${n.risk}`);
      const keys = new Set<string>();
      for (const f of n.fields ?? []) {
        if (!UUID.test(f.id)) errors.push(`${at}: campo "${f.label}" com id inválido`);
        if (!f.key || keys.has(f.key)) errors.push(`${at}: chave de campo vazia ou repetida (${f.key})`);
        keys.add(f.key);
        if (f.type && !FIELD_TYPES.has(f.type)) errors.push(`${at}: tipo de campo ${f.type}`);
      }
      walk(n.children ?? [], `${at} >`);
    });
  })(p.referral_data.tree, "tree");
  return errors;
}

function allIds(nodes: ReferralNode[]): string[] {
  return nodes.flatMap((n) => [n.id, ...allIds(n.children ?? [])]);
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

async function main() {
  if (!file) throw new Error("Informe o arquivo JSON.");
  const protocols = JSON.parse(readFileSync(file, "utf8")) as Input[];
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let failed = false;
  for (const p of protocols) {
    const errors = validate(p);
    const text = generateJustification(p.referral_data, new Set(allIds(p.referral_data.tree)));
    const clash = must(
      await supabase.from("protocols").select("id").eq("tenant_id", TENANT_ID).eq("slug", p.slug),
      "checar slug",
    ) as { id: string }[];
    if (clash.length) errors.push(`slug já usado: ${p.slug}`);
    console.log(`\n## ${p.title} (/${p.slug}) — ${errors.length ? "ERROS" : "ok"}`);
    errors.forEach((e) => console.log("  ✗ " + e));
    console.log(`  motivo com tudo marcado: ${text.length} caracteres — "${text.slice(0, 160)}…"`);
    if (errors.length) failed = true;
  }
  if (failed) throw new Error("Corrija os erros antes de gravar.");
  if (!APPLY) {
    console.log("\nSimulação — nada gravado. Rode com --apply para publicar.");
    return;
  }

  for (const p of protocols) {
    const created = must(
      await supabase
        .from("protocols")
        .insert({
          tenant_id: TENANT_ID,
          type: "encaminhamento",
          title: p.title,
          slug: p.slug,
          specialty: p.specialty ?? null,
          summary: p.summary ?? null,
          referral_data: p.referral_data as never,
          status: "draft",
          owner_curator_id: OWNER_ID,
          created_by: OWNER_ID,
        })
        .select("id")
        .single(),
      `criar ${p.title}`,
    ) as { id: string };
    const version = must(
      await supabase
        .from("protocol_versions")
        .insert({
          protocol_id: created.id,
          tenant_id: TENANT_ID,
          version_number: 1,
          graph: { nodes: [], edges: [], referral_data: p.referral_data } as never,
          change_note: "Importado do PDF da SMS Caucaia (versão 001/2026).",
          published_by: OWNER_ID,
          is_current: true,
        })
        .select("id")
        .single(),
      `publicar ${p.title}`,
    ) as { id: string };
    must(
      await supabase.from("protocols").update({ status: "published", active_version_id: version.id }).eq("id", created.id),
      "ativar versão",
    );
    must(
      await supabase.from("protocol_audit").insert([
        { tenant_id: TENANT_ID, protocol_id: created.id, user_id: OWNER_ID, action: "create", payload: { via: "import-referral-protocols", title: p.title } },
        { tenant_id: TENANT_ID, protocol_id: created.id, user_id: OWNER_ID, action: "publish", payload: { version_number: 1, type: "encaminhamento", via: "import-referral-protocols" } },
      ]),
      "auditoria",
    );
    console.log(`Publicado: ${p.title} → /caucaia-ce/protocolos/${p.slug}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
