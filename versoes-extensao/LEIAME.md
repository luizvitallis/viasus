# Versões da extensão ViaSus PEC

Cada versão da extensão fica guardada aqui, em duas formas:

| Pasta | Para quê | Onde funciona |
|---|---|---|
| `loja/<versão>/viasus-pec-<versão>.zip` | Enviar à Chrome Web Store | Só no PEC de produção (`esus.caucaia.ce.gov.br`) |
| `pec/<versão>/` | Instalar direto no navegador ("Carregar sem compactação"), para testar e treinar | No PEC local de treinamento (`localhost:8080`) **e** no de produção |

As duas têm o mesmo código. A pasta `extension/` do projeto (a que se
carrega para desenvolver) funciona no PEC local e no de produção; o script
tira os endereços locais só no pacote da loja. A cópia da pasta `pec`
aparece no navegador com o nome "(local + produção)", para não confundir
com a instalada pela loja.

Material de publicação na loja (textos, imagens, passo a passo):
`loja/PUBLICAR.md`.

## Histórico

| Versão | Data | O que mudou | Testada no PEC |
|---|---|---|---|
| 1.0.0 | 06/11/2026 | Primeira versão para a loja: PEC de produção, ícones, preenchimento do motivo sem derrubar o PEC, ativação em abas já abertas, risco pelo emoji do rótulo. | Produção (versão anterior à 5.6). Análise de compatibilidade com a 5.6 em 10/11/2026: nada quebrou (ver abaixo). |
| 1.1.0 | 07/12/2026 | Campos de resultado do protocolo vêm preenchidos com os resultados de exames do prontuário (atendimento atual primeiro, depois os anteriores do cartão lateral); campo digitado à mão não é sobrescrito. Política de privacidade e textos da loja atualizados (a extensão passa a ler resultados de exames na tela). | Teste num atendimento real (07/12/2026): **falhou** — não puxou o atendimento atual e só alguns exames anteriores (o cartão lateral mostra só os 3 últimos). Substituída pela 1.1.1. |
| 1.1.1 | 07/12/2026 | Resultados vêm da API do próprio PEC (mesma consulta do "Histórico de resultados de exames" + rascunho do atendimento em andamento), além da tela: histórico completo e o atendimento atual. Só o número do resultado entra no campo (a unidade já vem do protocolo). Console mostra quantos resultados foram achados. | Teste num atendimento real (07/12/2026): trouxe o histórico completo, mas os exames lançados no atendimento (07/12) perderam para os de 16/09 — o rascunho do servidor fica vazio durante o atendimento. Substituída pela 1.1.2. |
| 1.1.2 | 07/12/2026 | Resultados do atendimento em andamento lidos da cópia do formulário que o PEC mantém no navegador (localStorage), só a do atendimento aberto — passam na frente do histórico e acompanham as mudanças na hora. | Teste num atendimento real (07/12/2026): funcionou — exames do dia e de 16/09 nos campos certos. Pedido de ajuste: mostrar as datas no motivo. Achado: VLDL recebia o valor do LDL. |
| 1.1.3 | 07/12/2026 | Motivo agrupa os resultados vindos do PEC pela data de realização ("em 06/12/2026: …; em 16/09/2026: …"), do mais recente ao mais antigo; o painel mostra a data também no atendimento atual. VLDL e colesterol não-HDL deixam de casar com LDL/HDL. Gerador do site (`lib/referral.ts`) aceita as datas sem mudar o texto quando não há data. | Testada num atendimento real no PEC de treinamento 5.6.5 (07/12/2026): **funcionou** — exames do dia e de 16/09 nos campos certos, motivo com as datas em bloco. |
| 1.2.0 | 22/12/2026 | Painel também na **Solicitação de exames**: o exame escolhido (nome ou código SIGTAP em "Exames no e-SUS PEC" do protocolo) abre o protocolo e a extensão preenche a "Justificativa do procedimento" (500 caracteres), com a classificação de prioridade no fim. Primeiros protocolos: Endoscopia Digestiva Alta e Colonoscopia. Popup conta protocolos ligados por especialidade ou exame. | Estrutura do modal mapeada pelo código do PEC 5.6.5 e testada em página que a reproduz (textarea controlado por React). Teste num atendimento real (22/12/2026): o painel abriu, mas **não aceitava cliques** — o modal do PEC prende o foco (focus-trap) e cancelava tudo fora dele. Substituída pela 1.2.1. |
| 1.2.1 | 22/12/2026 | No modal de exames, o painel fica dentro da área presa do modal, então cliques e digitação funcionam. Sem indicação marcada, a justificativa fica vazia (não escreve só abertura e fechamento). | Testada em página que reproduz o modal com a mesma trava de foco do PEC (a 1.2.0 falha nesse teste, a 1.2.1 passa). Falta teste num atendimento real. |

## Compatibilidade com versões do e-SUS PEC

**PEC 5.6 (analisado em 10/11/2026, no PEC local de treinamento):** o
código do PEC foi comparado com o da versão em produção em tudo que a
extensão usa:

- campo Especialidade (`especialidadeSisreg`): igual;
- botões de Classificação de risco (`classificacaoRiscoEncaminhamento`,
  valores ELETIVO, PRIORITARIO, URGENCIA, EMERGENCIA): iguais;
- editor do Motivo do encaminhamento (Draft.js, rótulo, limite de 1000
  caracteres, tratamento de "colar"): igual.

A única mudança é o momento em que o PEC copia o texto do editor para o
formulário: antes era quando o editor perdia o foco (`blur`), agora é
quando o foco sai da área do editor (`focusout`). Testado com os dois
jeitos: o motivo escrito pela extensão chega ao formulário ao escrever,
trocar e apagar. **A versão 1.0.0 continua valendo para o PEC 5.6.**

Quando o PEC atualizar de novo, o que olhar primeiro é `extension/pec.js`:
é o único arquivo que depende do HTML do PEC.

## Gerar uma versão nova

1. Faça a mudança em `extension/` e aumente `version` em
   `extension/manifest.json` (ex.: `1.0.0` → `1.0.1`).
2. Na raiz do projeto, rode:
   `powershell -ExecutionPolicy Bypass -File versoes-extensao\empacotar.ps1`
3. O script cria `loja\<versão>\` e `pec\<versão>\`. Ele não sobrescreve
   uma versão já guardada.
4. Acrescente uma linha no **Histórico** acima.
5. Envie o `.zip` da pasta `loja` à Chrome Web Store (ver
   `loja/PUBLICAR.md`).

## Cuidado: uma versão por navegador

Não deixe a versão da loja e a da pasta `pec` ativas ao mesmo tempo no
mesmo navegador. No PEC de produção as duas abririam o painel e as duas
escreveriam no formulário. Em `chrome://extensions`, deixe só uma ligada.
