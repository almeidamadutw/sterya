# Catálogo de materiais

Implantado em 25/11/2026 em `/painel/materiais`, no Supabase da clínica. O cadastro foi solicitado a partir do PDF de materiais por especialidade fornecido pela equipe.

## Conteúdo importado

Foram preservadas as 127 descrições originais. A separação de tamanhos e versões explícitos resultou em 139 cadastros:

| Especialidade / grupo | Cadastros |
| --- | ---: |
| Dentística | 23 |
| Endodontia | 16 |
| Ortodontia | 6 |
| Todas as especialidades | 33 |
| Farmácia/Internet | 10 |
| Periodontia | 4 |
| Cirurgia | 15 |
| Prótese | 32 |
| **Total** | **139** |

Cada material tem código interno, nome, tamanho/versão quando informado e grupo. A redação original permanece em `source_label`, além da referência à importação. Correções de acentuação não substituem esse registro de origem. Não foram inferidas marcas, dosagens, quantidades, saldos, preços ou unidades de compra.

As versões claras, como tamanhos de luvas, fio retrator com zeros à esquerda e larguras do grau para esterilização, foram separadas. Uma medida de placa de silicone está ambígua no PDF e recebeu `review_note`; aparece sinalizada na interface para conferência, sem correção presumida.

## Uso e permissões

A pesquisa aceita nome, tamanho, versão ou código, sem diferenciar acentos ou maiúsculas. O filtro por grupo pode ser combinado com a busca. Os grupos aparecem de A a Z no filtro e nos formulários de materiais e compras. A listagem mostra até 40 itens por página.

Suporte, gestão e equipe consultam o catálogo da própria clínica. Laboratórios externos não têm acesso. As três tabelas têm RLS; clientes autenticados recebem apenas leitura, sem escrita direta. A equipe registra entradas, baixas e pedidos nas unidades autorizadas. Com uma só unidade disponível, o formulário de pedido já a seleciona. O catálogo é compartilhado pela clínica. A edição geral exige acesso interno a todas as unidades.

Uma pessoa da equipe com autorização individual de cadastro na unidade pode criar produtos com unidade de medida e preencher uma medida que ainda esteja em branco. A autorização não permite alterar nome, versão, grupo, observações ou uma medida já preenchida. O banco verifica a sessão, a unidade e a autorização em cada gravação. A aprovação de pedidos continua exclusiva da gestão.

O vínculo em `private.material_creators` associa o perfil à unidade da clínica. Ele só vale quando essa unidade integra a sessão ativa do perfil. O suporte pode revogar a permissão removendo o vínculo. Para testar, use o [cenário local de autorização](../tests/run-hub-units.mjs).

## Estrutura e importação

- `material_categories`: grupos da clínica e ordem de exibição.
- `material_imports`: nome e SHA-256 do documento, contagens, autoria da solicitação e horário da importação.
- `materials`: cadastro, variante, origem e eventual observação de conferência.

Chaves compostas mantêm material, categoria e importação na mesma clínica. A unicidade usa clínica, grupo, nome e variante normalizados; reenviar a mesma carga não cria duplicações. O hash do documento impede uma segunda importação independente da mesma fonte. Não há endpoint de importação aberto ao cliente.

O PDF e sua carga completa não são versionados no repositório público. O banco mantém o catálogo operacional e sua origem; o Git guarda a migração do esquema, a interface e a documentação técnica.

## Estoque e compras

1. Em Materiais, cadastre a unidade de medida de cada item (por exemplo, caixa). A unidade de medida é fixa após o uso em estoque ou em um pedido.
2. Em Estoque e edição, selecione a unidade da clínica e lance o saldo inicial, entrada avulsa ou baixa. Cada lançamento guarda motivo, responsável, horário e saldo. O estoque não aceita baixa acima do saldo.
3. Em Pedidos de compra, selecione uma unidade, inclua os itens com quantidade e escolha a prioridade (Normal, Alta ou Urgente). Os pedidos pendentes aparecem primeiro, com os urgentes acima dos demais. O perfil Gestão aprova ou recusa o pedido. A equipe registra o código da compra e confirma as quantidades entregues.
4. Cada recebimento soma ao estoque da unidade indicada no pedido. Entregas parciais deixam o pedido aberto até completar todos os itens. O histórico registra os responsáveis e as observações por etapa.

O catálogo importado não tinha saldos ou unidades de medida. Eles são informados pela equipe a partir da contagem real. Para a Ana aprovar, o acesso dela deve estar ativo com perfil Gestão.

O botão **Cadastrar produto** na aba de compras abre o mesmo cadastro disponível durante a montagem de um pedido. Use os grupos **Essenciais** e **Outras compras** para itens como papel higiênico. O item salvo fica no catálogo e pode ser usado na lista atual sem perder as informações já preenchidas.

Para usar um produto que já existe, abra **Novo pedido → Preencher medida**. Escolha o produto, informe como é comprado e confira a medida antes de salvar. Ele entra na lista atual. Em **Materiais → Preencher medida**, a mesma operação libera o lançamento do saldo inicial e das movimentações. A quantidade em estoque é independente por unidade.

## Painel de compras e compra assistida

Abra **Compras e estoque** no menu. Os atalhos levam ao catálogo com saldos, à lista de pedidos e aos pedidos que aguardam recebimento. A fila mostra a próxima ação de cada pedido. O filtro de unidade acompanha a paginação e é levado aos atalhos e ao formulário de novo pedido.

Quando a gestão aprovar um pedido, abra **Comprar pelo iFood** no detalhe dele e selecione **Copiar lista aprovada**. A lista inclui nome, variante, quantidade e unidade de medida do pedido. Se a cópia automática estiver bloqueada pelo navegador, a tela exibe o texto para cópia manual.

Cole o link de compartilhamento do mercado para abri-lo em outra aba ou use **Buscar mercado no iFood**. Confira o endereço da unidade, os produtos, os preços e o frete no iFood e finalize a compra por lá. Volte ao STERYA para registrar o código e, quando a entrega chegar, confirme as quantidades recebidas.

## Relatórios de estoque e pedidos

Na lista de **Materiais**, aplique a pesquisa, o grupo e a unidade desejados. **Baixar PDF do estoque** inclui todas as páginas do catálogo filtrado, com código, material, versão, grupo e saldo das unidades exibidas. Um saldo ainda não lançado aparece por extenso. Zero representa um saldo registrado.

Em **Compras e estoque**, selecione a unidade, a situação e a prioridade, clique em **Filtrar** e depois em **Baixar PDF dos pedidos**. No atalho **Recebimentos**, o PDF usa a mesma seleção de pedidos que aguardam entrega. Cada pedido traz os seus itens, as quantidades pedidas, recebidas e pendentes, o solicitante, a próxima ação e a data. Suporte, gestão e equipe têm acesso aos dois relatórios.

## Compras para conferência no LYVRA

Depois de **Registrar compra**, o LYVRA pode consultar o pedido para conciliar com uma despesa da unidade. Escreva apenas o protocolo da compra no campo de código. Use letras sem acento, números, ponto, sublinhado, barra ou hífen. Guarde observações no campo próprio. Se o código estiver vazio ou fora desse formato, o LYVRA ainda poderá localizar o pedido pelo identificador interno.

- A data corresponde à primeira ação de compra no horário de São Paulo. A confirmação de entregas parciais ou totais mantém essa data e o mesmo identificador.
- Só entram pedidos em **Comprado** ou **Recebido** com registro da compra. A aprovação sozinha mantém o pedido fora da consulta.
- O STERYA informa o código, o protocolo permitido, o identificador do pedido, a data e a situação. Os nomes da equipe, as observações e os itens permanecem no STERYA.
- O recebimento de material atualiza o estoque. O Financeiro confere fornecedor, valor, vencimento e quitação na fonte financeira. A consulta por si só não lança uma despesa.

Veja a [configuração da consulta e do acesso entre servidores](arquitetura.md#consulta-de-compras-pelo-lyvra).

## Conferência no Métricas do Hub

Em **Métricas**, selecione **STERYA**, o período, a unidade e a colaboradora. Os registros operacionais são agrupados por dia no horário de São Paulo. Consulte a área e o tipo de ação para distinguir o trabalho de cada pessoa.

| Área | O que entra na contagem |
| --- | --- |
| Catálogo | Produto cadastrado ou editado, primeira medida preenchida ou conferência concluída |
| Pedidos | Solicitação com prioridade normal, alta ou urgente, aprovação, recusa e cancelamento |
| Compras | Compra registrada e cada recebimento parcial ou completo |
| Estoque | Saldo inicial, entrada avulsa e baixa |
| Peças | Cadastro, envio, reenvio, prioridade, revisão ou cancelamento |
| Laboratório | Recebimento no laboratório, início de produção e despacho |
| Entregas | Recebimento na clínica, entrega ao paciente e estornos |

Um recebimento de pedido conta uma vez, mesmo quando dá entrada em vários materiais. O código de prioridade vale para a solicitação inicial. O último recebimento que conclui o pedido fica identificado como completo quando o histórico permite distingui-lo. A mudança de status posterior de uma peça preserva o resultado de cada etapa anterior.

O catálogo comum passou a manter autoria e data a partir da migração de 28/12/2026. Só entra no total de uma unidade quando a sessão da autora permite identificar uma única unidade. Edições compartilhadas ficam preservadas no histórico privado sem atribuição a uma unidade. A importação inicial, salvamentos sem mudança e atividades do modo beta ficam de fora. Os históricos anteriores de peças, pedidos e estoque continuam disponíveis de acordo com os vínculos ativos no Hub.
