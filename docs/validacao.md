# Validação da primeira entrega

Data: 19/11/2026.

## Verificações automatizadas

- Tipagem TypeScript, lint e build de produção.
- Normalização de usuário: sufixo permitido, rejeição de domínios não previstos e entradas inválidas.
- Código: preservação do comprimento/alfabeto e aceitação de colagem com separadores.
- Senha: tamanho mínimo/máximo e composição exigida.
- Beta: entrega independente de uma peça do mesmo paciente, necessidade de recebimento antes da entrega, justificativa para revisão e visão limitada ao laboratório de demonstração.
- Formato de usuário: `suporte@cpe.ceoclub`, identificador simples e compatibilidade com o sufixo anterior.

## Integração no Supabase

Dados sintéticos de duas clínicas, equipe e laboratório foram usados para testar:

- Bloqueio de acesso anônimo a dados e rotinas privilegiadas.
- Ativação e login reais; resgate concorrente de código permite somente um sucesso.
- Separação entre clínicas e entre laboratório e peças não atribuídas.
- Bloqueio de promoção do próprio perfil pela API.
- Bloqueio de geração de códigos por equipe e recuperação de conta de outra clínica.
- Rejeição de código expirado, reutilizado e de finalidade incorreta.
- Recuperação de senha por código e bloqueio das sessões anteriores.
- Ativação real com o novo sufixo `@cpe.ceoclub`, seguida de login e leitura do perfil protegido, usando conta sintética removida após a validação.

## Navegador — pendente após publicação

Ainda precisam ser executados na interface publicada: login, erro de credenciais, persistência após recarregar, sair, redirecionamento de páginas privadas, bloqueio direto da área de usuários para equipe, navegação de ativação/recuperação e ausência de transbordamento horizontal em celular. O navegador local não pôde iniciar por restrição de sockets do ambiente e a publicação Vercel foi bloqueada por permissão. Build e testes reais do backend passaram; esses resultados não substituem a inspeção da interface.

## Configuração do Supabase

Foram corrigidas as permissões de execução da função interna de ativação automática de RLS. Os avisos informativos de RLS sem políticas nas três tabelas privadas são intencionais: elas não têm acesso para os clientes. O painel ainda informa que a proteção contra senhas vazadas está desativada; habilitá-la em Auth é uma recomendação antes do uso operacional: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

Os dados sintéticos e contas de teste são removidos antes da entrega. As telas operacionais ainda em preparação não são consideradas funcionalidades concluídas.

## Catálogo de materiais — 25/11/2026

- Importação conferida com o PDF: 127 descrições de origem, 139 materiais e oito grupos, com uma medida sinalizada para revisão.
- Reexecução da mesma carga manteve os mesmos IDs e uma única importação, sem duplicações. Nenhuma unidade de compra, quantidade ou preço foi presumido.
- RLS ativa nas três tabelas; leitura anônima e inserção direta pelo perfil autenticado bloqueadas nas permissões. Leitura limitada a suporte, gestor e equipe da mesma clínica pelas políticas.
- Typecheck, lint, nove testes e build de produção concluídos. Os novos testes cobrem normalização de busca, zeros à esquerda em versões, caracteres literais de pesquisa e paginação inválida.
- O catálogo usa dados reais em `/painel/materiais`; a beta permanece uma simulação. Esta validação não inclui inspeção visual autenticada no navegador publicado.

## Administração central — 02/12/2026

- TypeScript, ESLint, build Next.js e 31 testes. Verificação de tipos Deno nas duas funções Edge atualizadas.
- Teste HTTP local com provedor simulado para assinatura, listagem por clínica, emissão de código, campos de integração protegidos e redirecionamento da antiga página de usuários.
- PostgreSQL isolado com substituto local do Vault para restrições por clínica, repetição de operações, revogação de códigos, validação de perfis e proteção de leitura das credenciais. A homologação do adaptador, da redenção e da configuração no Clinicorp exige o ambiente de teste com os serviços reais.

## Unidades da equipe no Hub

Validação de 18/12/2026 com dados fictícios. O [teste local de banco](../tests/run-hub-units.mjs) usa as migrações do CPE com PostgreSQL isolado em PGlite. Execute `node --test tests/run-hub-units.mjs` com `@electric-sql/pglite` instalado ou `PGLITE_MODULE` apontando para o módulo `dist/index.js`. Para incluir a consulta de perfis anteriores, defina `STERYA_HUB_DIRECTORY_SQL` com o caminho do arquivo `supabase/legacy-directory/sterya.sql` do Hub.

A regressão cobre unidades válidas e inválidas, acesso a peças e eventos, pedidos, itens, saldos, movimentações, catálogo, perfis com acesso integral, laboratório, revogação e mudança de lotação. No teste de integração pelo Hub, use uma conta de equipe de uma unidade. Confira a lista de unidades, os relatórios, a busca do Clinicorp e a recusa de acesso a uma peça ou pedido de outra unidade. Repita após trocar a unidade no Hub.

## Métricas por área em 28/12/2026

O [teste PostgreSQL de unidades](../tests/run-hub-units.mjs) aplica a [migração de detalhamento](../supabase/migrations/20261228133700_sterya_team_activity_details.sql) duas vezes com perfis fictícios. Os cenários conferem escopo por unidade e autora, sigilo do catálogo, atividade do laboratório, despacho, entrega, revisão, preenchimento de medida, prioridade do pedido, recebimentos parciais e finais e exclusão de movimentos automáticos de estoque. A suíte usa uma tabela de credenciais de teste quando o diretório do Hub não está disponível. Execute também com a variável de integração indicada acima para testar o diretório real em ambiente isolado.
