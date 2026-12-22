/**
 * Nos Fluxos Administrativos, o que é para levar é levado no dia da consulta:
 * todo item com a ação "Levar" — e todo "Comprovante de agendamento", qualquer
 * que seja a ação — passa para `levar_no_dia` em todas as fichas.
 *
 * Uso:
 *   pnpm tsx scripts/fix-levar-no-dia.ts          # só mostra o que muda
 *   pnpm tsx scripts/fix-levar-no-dia.ts --apply  # grava
 *
 * Com --apply: atualiza admin_data e, se a ficha estiver publicada, publica uma
 * versão nova (mesmo snapshot da versão atual, com a ficha nova) e registra
 * `publish` na auditoria.
 */

import { createClient } from "@supabase/supabase-js";
import type { AdminSheet } from "../types/domain";

try {
  process.loadEnvFile(".env.local");
} catch {}

const APPLY = process.argv.includes("--apply");
const TARGET = /^comprovante de agendamento$/i;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

async function main() {
  const protocols = must(
    await supabase
      .from("protocols")
      .select("id, tenant_id, title, status, active_version_id, admin_data")
      .eq("type", "pop")
      .order("title"),
    "listar fluxos",
  ) as unknown as {
    id: string;
    tenant_id: string;
    title: string;
    status: string;
    active_version_id: string | null;
    admin_data: AdminSheet | null;
  }[];

  let changedSheets = 0;
  let changedItems = 0;
  for (const p of protocols) {
    if (!p.admin_data) continue;
    let changed = 0;
    const sheet: AdminSheet = {
      ...p.admin_data,
      sections: p.admin_data.sections.map((s) => ({
        ...s,
        items: s.items.map((it) => {
          if (it.action === "levar_no_dia") return it;
          if (it.action !== "levar" && !TARGET.test(it.label.trim())) return it;
          changed++;
          return { ...it, action: "levar_no_dia" };
        }),
      })),
    };
    if (!changed) continue;
    changedSheets++;
    changedItems += changed;
    console.log(`${p.status.padEnd(9)} ${p.title}: ${changed} item(ns)`);
    if (!APPLY) continue;

    must(await supabase.from("protocols").update({ admin_data: sheet } as never).eq("id", p.id), `gravar ${p.title}`);
    if (p.status !== "published" || !p.active_version_id) continue;

    const current = must(
      await supabase.from("protocol_versions").select("graph").eq("id", p.active_version_id).single(),
      "versão atual",
    ) as { graph: Record<string, unknown> };
    const latest = must(
      await supabase
        .from("protocol_versions")
        .select("version_number")
        .eq("protocol_id", p.id)
        .order("version_number", { ascending: false })
        .limit(1)
        .single(),
      "última versão",
    ) as { version_number: number };
    const next = latest.version_number + 1;
    must(
      await supabase.from("protocol_versions").update({ is_current: false }).eq("protocol_id", p.id).eq("is_current", true),
      "desmarcar versão corrente",
    );
    const version = must(
      await supabase
        .from("protocol_versions")
        .insert({
          protocol_id: p.id,
          tenant_id: p.tenant_id,
          version_number: next,
          graph: { ...current.graph, admin_data: sheet } as never,
          change_note: "Itens para levar: levar no dia da consulta.",
          published_by: null,
          is_current: true,
        })
        .select("id")
        .single(),
      `criar versão de ${p.title}`,
    ) as { id: string };
    must(await supabase.from("protocols").update({ active_version_id: version.id }).eq("id", p.id), "ativar versão");
    must(
      await supabase.from("protocol_audit").insert({
        tenant_id: p.tenant_id,
        protocol_id: p.id,
        user_id: null,
        action: "publish",
        payload: { version_number: next, via: "levar-no-dia-da-consulta", itens: changed },
      }),
      "auditoria",
    );
  }
  console.log(`\n${APPLY ? "Gravado" : "Simulação"}: ${changedItems} item(ns) em ${changedSheets} ficha(s).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
