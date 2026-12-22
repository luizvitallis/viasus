# Extensão ViaSus para o e-SUS PEC

Abre o protocolo do ViaSus dentro do PEC. Conforme o profissional marca os
itens, a extensão preenche o **Motivo do encaminhamento** e marca a
**Classificação de risco** com o maior risco entre os itens marcados — ou,
na **Solicitação de exames**, preenche a **Justificativa do procedimento**
(500 caracteres) com a classificação de prioridade no fim, já que essa tela
do PEC não tem campo de prioridade.

Funciona no Chrome e no Edge, no PEC de produção de Caucaia
(`https://esus.caucaia.ce.gov.br`) e no PEC de treinamento instalado na
máquina (`http://localhost:8080`). O pacote da loja sai só com o de produção.

## Instalar

Pela Chrome Web Store (link distribuído pela SMS). Publicação e novas
versões: ver `versoes-extensao/LEIAME.md`.

## Instalar para desenvolvimento (sem loja)

1. Abra `chrome://extensions` (no Edge: `edge://extensions`).
2. Ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha esta pasta `extension/`.
4. Clique no ícone da extensão e confira o endereço do ViaSus e o município
   (`caucaia-ce`). A lista mostra quais especialidades já têm protocolo.

Depois de alterar arquivos desta pasta, clique em **Recarregar** na
extensão e recarregue a aba do PEC.

## Para um protocolo aparecer no PEC

No editor do ViaSus, no protocolo de encaminhamento:

1. Preencha **Especialidade no e-SUS PEC** (ex.: `CONSULTA EM CARDIOLOGIA`).
2. Defina o **risco** de cada item (Eletivo/Azul, Prioritário/Verde,
   Urgência/Amarelo, Emergência/Vermelho).
3. **Publique**. A extensão usa sempre a versão publicada.

## Como se comporta

- Escolheu a especialidade no encaminhamento → abre o painel.
- Escolheu na Solicitação de exames um exame que está em "Exames no e-SUS PEC"
  de algum protocolo (nome ou código SIGTAP, ex.: `COLONOSCOPIA`,
  `0209010029`) → abre o painel desse protocolo.
- Marcou itens → motivo e risco atualizados no formulário do PEC.
- Editou o motivo ou trocou o risco à mão → a extensão para de sobrescrever
  aquele campo e oferece voltar ao gerado.
- Risco Emergência → alerta para encaminhar à UPA / SAMU 192.
- Sem internet → usa a última cópia baixada dos protocolos.
- Campos de resultado do protocolo (ex.: colesterol total, HbA1c) vêm
  preenchidos só com o número do resultado de exame do prontuário: primeiro o
  do atendimento atual (tela + cópia do formulário em andamento que o PEC mantém
  no localStorage, só a do atendimento aberto), depois o mais recente
  do histórico (consulta `resultadosExame` na API do próprio PEC, com a sessão
  do profissional). Campo digitado à mão não é sobrescrito. Datas ficam com o
  profissional. O console mostra quantos resultados foram achados (sem valores).
- No motivo, os resultados vindos do PEC saem agrupados pela data de
  realização do exame, do mais recente ao mais antigo:
  `dislipidemia (em 06/12/2026: colesterol total 250 mg/dL, LDL 60 mg/dL; em 16/09/2026: triglicerídeos 200 mg/dL)`.
  Valor digitado à mão fica sem data, antes dos blocos.
- A extensão lê só a Especialidade e os resultados de exames que batem com
  campos do protocolo; **não guarda nem envia** dado do cidadão. Escreve só no
  motivo e no risco.

## Arquivos

| Arquivo | Papel |
|---|---|
| `pec.js` | Tudo que depende do HTML do PEC (seletores dos campos). Atualização do PEC quebrou? É aqui. |
| `exams.js` | Liga resultado de exame do PEC ao campo do protocolo (sinônimos: HbA1c = hemoglobina glicosilada etc.). |
| `referral.js` | Gerador do motivo e do risco — cópia de `lib/referral.ts`. Mudou um, mude o outro e rode `pnpm test:extension`. |
| `panel.js` | Painel lateral (Shadow DOM). |
| `content.js` | Orquestra: detecta especialidade, sincroniza com o PEC. |
| `background.js` | Busca `/api/public/[tenant]/encaminhamentos` e guarda cópia offline. |
| `options.*` | Tela de configuração (endereço do ViaSus e município). |
| `icon-*.png` | Ícones (gerados a partir de `app/icon.png`). |

Endereços do PEC: a lista fica em `host_permissions` e
`content_scripts.matches` do `manifest.json` e em `PEC_URLS` do
`background.js`, sempre na mesma linha e na mesma ordem — o
`versoes-extensao/empacotar.ps1` procura essa linha para tirar os
endereços locais do pacote da loja.
