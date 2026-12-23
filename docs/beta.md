# Beta de demonstração

Abra `/beta` diretamente ou clique em **Explorar versão beta** no login. O teste não exige conta. O aviso BETA e a indicação de dados fictícios permanecem visíveis.

## Roteiro de teste

1. Em Visão geral, abra um indicador ou selecione Peças.
2. Pesquise por Paciente demo 01: há duas peças independentes desse mesmo paciente.
3. Envie a peça DEMO-001 ao laboratório, confirme o recebimento físico e registre a entrega. A DEMO-006 continua com o próprio status.
4. Na peça DEMO-003, que já foi recebida, solicite revisão e preencha um motivo; confira o histórico e simule o reenvio.
5. Crie uma Nova peça de teste com nome fictício e escolha um dos seis procedimentos.
6. Troque o perfil para Laboratório Demo A. Essa visão apresenta somente as peças desse laboratório e não confirma recebimento ou entrega pela clínica.
7. Volte para Equipe e abra Materiais. Crie um pedido fictício.
8. Troque para Gestão e aprove o pedido. Depois registre a compra com um protocolo fictício.
9. Clique em Reiniciar teste ou recarregue a página para restaurar os exemplos.

## Limites

Todos os registros e alterações são mantidos somente na memória do navegador. A beta não chama o Supabase nem o Clinicorp, não cria contas, não compra materiais e não cancela consultas. Os fluxos são protótipos para avaliação da equipe; sua aprovação orientará a implementação operacional com banco, histórico, permissões e integrações reais. O login e o painel reais continuam protegidos.

## Suporte pelo HUB

Na tela do STERYA, clique em **Modo beta**. O HUB confirma o suporte e o perfil ativo no servidor. Essa tela inicia como Gestão, com as cinco abas disponíveis. Também é possível simular Equipe e Laboratório.

Em **Materiais**, cadastre um produto fictício. Em **Compras e estoque**, faça um pedido, aprove, registre a compra e confirme o recebimento. Volte a **Materiais** para validar o saldo. Reiniciar o teste descarta todo o cenário. A opção **Sair do modo beta** volta ao perfil original. As simulações não alimentam Métricas.

O relatório de produção usa os eventos de peças, pedidos e movimentações manuais. A entrada gerada automaticamente por um recebimento não é contada novamente. O catálogo compartilhado não gera produção por unidade.
