/**
 * Tipos de domínio derivados dos tipos gerados do banco.
 *
 * Sempre que possível, ancorar os tipos de domínio em
 * `Database['public']['Tables']['…']` para que mudanças no schema
 * propaguem automaticamente.
 */

import type { Database } from "./supabase";

export type ProtocolRow = Database["public"]["Tables"]["protocols"]["Row"];
export type ProtocolInsert = Database["public"]["Tables"]["protocols"]["Insert"];

export type NodeRow = Database["public"]["Tables"]["nodes"]["Row"];
export type NodeInsert = Database["public"]["Tables"]["nodes"]["Insert"];
export type NodeUpdate = Database["public"]["Tables"]["nodes"]["Update"];

export type EdgeRow = Database["public"]["Tables"]["edges"]["Row"];
export type EdgeInsert = Database["public"]["Tables"]["edges"]["Insert"];
export type EdgeUpdate = Database["public"]["Tables"]["edges"]["Update"];

export type NodeType = Database["public"]["Enums"]["node_type"];
export type EdgeStyle = Database["public"]["Enums"]["edge_style"];
export type ProtocolType = Database["public"]["Enums"]["protocol_type"];
export type ProtocolStatus = Database["public"]["Enums"]["protocol_status"];
export type UserRole = Database["public"]["Enums"]["user_role"];

/**
 * TipTap document JSON. Mantemos como `unknown` no banco e
 * validamos por contrato ao ler/escrever.
 */
export type TipTapDoc = {
  type: "doc";
  content: unknown[];
};

/**
 * Link estruturado de referência associado a um nó. Lista live em
 * `nodes.links` (jsonb). Renderizado no viewer como card <a> nativo
 * clicável, abaixo do conteúdo TipTap.
 */
export interface NodeLink {
  id: string;
  label: string;
  url: string;
}

/**
 * Protocolos de Encaminhamento — árvore hierárquica de condições/achados
 * com gerador de texto. Salva em `protocols.referral_data` (JSONB).
 */
export type ReferralCategory =
  | "condicao"
  | "sinal"
  | "sintoma"
  | "exame"
  | "achado";

/**
 * Campo de preenchimento associado a um item do checklist (ex.: resultado de
 * exame). O profissional preenche no visualizador e o valor entra na frase
 * da justificativa pelo marcador `{chave}` — ou, se o marcador não existir
 * no texto, anexado ao fim entre parênteses.
 */
export type ReferralFieldType = "texto" | "numero" | "data";

export interface ReferralField {
  id: string;
  /** Chave usada no marcador `{chave}` dentro de `text_when_checked`. */
  key: string;
  /** Rótulo exibido ao profissional no painel da justificativa. */
  label: string;
  unit?: string | null;
  type?: ReferralFieldType;
  placeholder?: string | null;
}

/**
 * Classificação de risco do item — espelha os 4 valores do campo
 * "Classificação de risco" do encaminhamento no e-SUS PEC e as cores dos
 * protocolos (azul / verde / amarelo / vermelho). O encaminhamento herda o
 * MAIOR risco entre os itens marcados.
 */
export type ReferralRisk = "eletivo" | "prioritario" | "urgencia" | "emergencia";

export const REFERRAL_RISKS: ReferralRisk[] = [
  "eletivo",
  "prioritario",
  "urgencia",
  "emergencia",
];

export const REFERRAL_RISK_LABEL: Record<ReferralRisk, string> = {
  eletivo: "Eletivo",
  prioritario: "Prioritário",
  urgencia: "Urgência",
  emergencia: "Emergência",
};

/** Cor do protocolo impresso, usada como apoio visual ao rótulo. */
export const REFERRAL_RISK_COLOR: Record<ReferralRisk, string> = {
  eletivo: "Azul",
  prioritario: "Verde",
  urgencia: "Amarelo",
  emergencia: "Vermelho",
};

export interface ReferralNode {
  id: string;
  label: string;
  text_when_checked?: string;
  category?: ReferralCategory | null;
  risk?: ReferralRisk | null;
  fields?: ReferralField[];
  children?: ReferralNode[];
}

/**
 * Valores preenchidos pelo profissional no visualizador.
 * Chave: `${nodeId}::${fieldId}`.
 */
export type ReferralValues = Record<string, string>;

/**
 * Data do exame de onde veio cada valor (chave igual à de ReferralValues,
 * `dd/mm/aaaa`). Só a extensão do PEC preenche; o motivo agrupa por data.
 */
export type ReferralValueDates = Record<string, string>;

export const REFERRAL_FIELD_TYPE_LABEL: Record<ReferralFieldType, string> = {
  texto: "Texto",
  numero: "Número",
  data: "Data",
};

export interface ReferralData {
  /**
   * Especialidade como aparece no campo "Especialidade" do e-SUS PEC
   * (ex.: "CONSULTA EM CARDIOLOGIA"). A extensão do PEC usa isso para abrir
   * o protocolo certo.
   */
  especialidade_sisreg?: string | null;
  /**
   * Protocolos de solicitação de exame: termos que identificam o exame na tela
   * "Solicitação de exames" do e-SUS PEC — nome ou código SIGTAP (ex.:
   * "COLONOSCOPIA", "0209010029"). A extensão abre o protocolo quando um dos
   * exames escolhidos contém algum desses termos.
   */
  exames_pec?: string[] | null;
  introduction?: string;
  closing?: string;
  tree: ReferralNode[];
}

export const REFERRAL_CATEGORY_LABEL: Record<ReferralCategory, string> = {
  condicao: "Condição",
  sinal: "Sinal",
  sintoma: "Sintoma",
  exame: "Exame",
  achado: "Achado",
};

/**
 * Fluxos Administrativos (type='pop') no formato ficha. Salva em
 * `protocols.admin_data` (JSONB, migration 0015).
 *
 * - `requisitos`: o que levar/anexar para ser encaminhado, em blocos
 *   (documentos do paciente, impressos, exames…).
 * - `etapas`: passos do atendimento numerados, com responsável e
 *   desvios condicionais ("se … → etapa N").
 */
export type AdminSheetLayout = "requisitos" | "etapas";

export type AdminItemAction = "levar" | "levar_no_dia" | "anexar_e_levar" | "apenas_anexar";

export const ADMIN_ITEM_ACTIONS: AdminItemAction[] = [
  "levar",
  "levar_no_dia",
  "anexar_e_levar",
  "apenas_anexar",
];

export const ADMIN_ITEM_ACTION_LABEL: Record<AdminItemAction, string> = {
  levar: "Levar",
  levar_no_dia: "Levar no dia da consulta",
  anexar_e_levar: "Anexar e levar",
  apenas_anexar: "Anexar",
};

/** Desvio de uma etapa para outra (ex.: "Reagente" → etapa 9). */
export interface AdminBranch {
  id: string;
  /** Condição, pode ficar vazia ("segue para"). */
  label: string;
  /** id do AdminItem de destino. */
  target_id: string;
}

export interface AdminItem {
  id: string;
  label: string;
  /** Observação curta em cinza ao lado do item. */
  note?: string | null;
  action?: AdminItemAction | null;
  /** Código SIGTAP, quando houver. */
  code?: string | null;
  /** Etapas: quem executa. */
  responsible?: string | null;
  branches?: AdminBranch[];
}

export interface AdminSection {
  id: string;
  title: string;
  items: AdminItem[];
}

export interface AdminSheet {
  layout: AdminSheetLayout;
  /** Complemento do cabeçalho ("Consulta especializada", "Atendimento SAE"). */
  kicker?: string | null;
  /** Frase curta à direita do título. */
  subtitle?: string | null;
  /** Etiqueta em destaque (ex.: "Regulação · SISREG"). */
  tag?: string | null;
  /** Quem pode encaminhar/solicitar. */
  who?: string | null;
  sections: AdminSection[];
  /** Orientação geral (barra verde). */
  note?: string | null;
  /** Atenção / quando não encaminhar (quadro vermelho). */
  alert?: string | null;
  /** Referência normativa e ano. */
  reference?: string | null;
}

export const ADMIN_SHEET_LAYOUT_LABEL: Record<AdminSheetLayout, string> = {
  requisitos: "Documentos e exames",
  etapas: "Etapas do atendimento",
};

// `documento` ainda não está no enum gerado de NodeType até a migration 0007
// ser aplicada e os tipos regenerados. Cast preserva o array como NodeType[].
export const NODE_TYPES: NodeType[] = [
  "ponto_atencao",
  "decisao",
  "conduta_intermediaria",
  "conduta_terminal",
  "encaminhamento",
  "calculadora",
  "documento" as NodeType,
  "profissional" as NodeType,
];

export type DocumentoCategoria =
  | "exame"
  | "impresso"
  | "formulario"
  | "preparo"
  | "outro";

export type DocumentoAcao =
  | "apenas_anexar"
  | "anexar_e_levar"
  | "apenas_levar";

export const DOCUMENTO_CATEGORIA_LABEL: Record<DocumentoCategoria, string> = {
  exame: "Exame",
  impresso: "Impresso",
  formulario: "Formulário",
  preparo: "Preparo",
  outro: "Outro",
};

export const DOCUMENTO_ACAO_LABEL: Record<DocumentoAcao, string> = {
  apenas_anexar: "Apenas anexar",
  anexar_e_levar: "Anexar + levar no dia",
  apenas_levar: "Levar no dia",
};

export const EDGE_STYLES: EdgeStyle[] = ["normal", "urgente", "condicional"];

// Record<string, ...> em vez de Record<NodeType, ...> pra acomodar 'documento'
// até a migration 0007 ser aplicada e os tipos regenerados.
export const NODE_TYPE_LABEL: Record<string, string> = {
  ponto_atencao: "Ponto de atenção",
  decisao: "Decisão",
  conduta_intermediaria: "Conduta intermediária",
  conduta_terminal: "Conduta terminal",
  encaminhamento: "Encaminhamento",
  calculadora: "Calculadora",
  documento: "Documento",
  profissional: "Profissional",
};

export const PROTOCOL_TYPE_LABEL: Record<ProtocolType, string> = {
  linha_cuidado: "Linha de Cuidado",
  pcdt: "PCDT",
  encaminhamento: "Encaminhamento Regulado",
  pop: "Fluxo administrativo",
  diretriz: "Diretriz",
};

export const PROTOCOL_STATUS_LABEL: Record<ProtocolStatus, string> = {
  draft: "Rascunho",
  published: "Publicado",
  archived: "Arquivado",
};
