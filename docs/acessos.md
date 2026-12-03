# Acesso e administração de usuários

## Primeiro acesso

1. Abra a tela de login e selecione **Ativar com código**.
2. Informe o usuário e o código recebidos do suporte.
3. Escolha uma senha de 8 a 128 caracteres com letras e números e confirme a senha.
4. Depois de ativar, entre pelo login.

O código é de uso único e expira em 24 horas. O código é vinculado ao usuário informado. A confirmação da ativação não entra automaticamente: o login valida a senha escolhida em uma nova sessão.

## Criar acesso para outra pessoa

1. No CEO Club One, abra **Central de Suporte → Gerenciar acessos** e selecione o CPE.
2. Vincule um chamado de acesso aprovado. Informe nome, login e perfil. Para laboratório, selecione um laboratório ativo da Casal Odonto.
3. Ao criar o acesso, copie o código de ativação e encaminhe pelo canal de acesso da pessoa. Ela escolhe a senha no CPE.
4. A conta aparece na lista após o uso do código.

O mesmo usuário não pode ser usado por duas pessoas. As contas CPE são compartilhadas pelas unidades da clínica. A unidade selecionada contextualiza o chamado, e o vínculo de laboratório determina o escopo desse perfil. O suporte autorizado também pode alterar perfil e situação, com auditoria do ticket, autor da operação e data.

## Recuperar uma senha

1. O suporte abre **Gerenciar acessos** na Central e vincula um chamado aprovado de recuperação.
2. Seleciona a pessoa da clínica e gera o código.
3. A pessoa abre **Usar código** no login, informa usuário/código e escolhe a nova senha.
4. Ela entra novamente. As sessões anteriores perdem o acesso aos dados.

O código de recuperação dura 15 minutos. Um código de ativação não serve para recuperar senha. Reemitir um código revoga o anterior da mesma finalidade. Não é necessário e-mail real.

## Primeira conta de suporte

A primeira conta precisa de um código inicial emitido pelo responsável técnico, fora do fluxo público. A pedido de Matteo, o acesso inicial será **suporte@cpe.ceoclub**, perfil **suporte**, clínica **Casal Odonto**. O identificador interno é `suporte`. O código inicial anteriormente reservado para `matteo` foi revogado antes do uso. A conta Auth e o perfil são criados quando o novo código é resgatado. O código não é versionado; será entregue diretamente a Matteo. Se expirar, o responsável técnico emite um novo hash com a mesma finalidade no ambiente administrativo do banco.

O login aceita o formato `usuario@cpe.ceoclub` e também o identificador simples. O sufixo anterior `@ceoclubcpe` continua aceito para compatibilidade. Este identificador não é uma caixa postal real.

## Testar sem conta

No login, **Explorar versão beta** abre `/beta`. Esse ambiente contém somente dados fictícios, mantidos em memória no navegador. Permite navegar, simular movimentações de peças, consultar o histórico e testar pedidos/aprovações de materiais. Os perfis simulados podem ser trocados na tela. Recarregar a página ou clicar em **Reiniciar teste** restaura o cenário inicial. Não há login, consultas ao Supabase ou importação de pacientes nesse ambiente. A beta não altera as permissões dos acessos reais.

## Dificuldades de acesso

Abra **Central de suporte** no menu ou use o atalho de recuperação no login para registrar um chamado do CPE no CEO Club One. As telas de ativação e recuperação também têm atalho para solicitar um código. Entregue o código por canal individual após a aprovação e registre a execução no histórico do chamado.

- Código inválido/expirado/usado: conferir o usuário, colar o código completo ou solicitar outro código.
- Muitas tentativas: aguardar a janela de 15 minutos.
- Conta indisponível: procurar o suporte para verificar perfil e situação.
- Usuário/senha incorretos: conferir as informações ou pedir recuperação.

Nunca compartilhe a senha. A equipe que gera o código não escolhe nem precisa conhecer a senha da pessoa.

## Integração Clinicorp

Em **Central de Suporte → Integrações**, selecione CPE e a unidade. O formulário valida o assinante e o identificador da unidade no Clinicorp antes de atualizar. O token, o usuário da API e o identificador do assinante ficam no Vault da instância CPE, e a tela exibe somente se cada campo está configurado. Os campos de credencial em branco preservam os valores que já foram cadastrados no Vault. Na primeira configuração pela Central, preencha o conjunto completo. A consulta de peças preserva o uso da configuração anterior por unidade até existir uma configuração validada no Vault.

## Publicação coordenada

Use uma credencial de serviço do Supabase CPE no servidor e um `CENTRAL_SUPPORT_BRIDGE_SECRET` exclusivo compartilhado apenas com o servidor do CEO Club One. A Central envia a assinatura para `POST /api/central-suporte/administracao`. Aplique as migrações de contas e Clinicorp antes de disponibilizar o adaptador. Publique a Central e valide as operações em ambiente isolado antes de desativar a ação de emissão antiga em `cpe-access` e aplicar `20261202153900_cpe_retire_local_code_issuance.sql`. A função `cpe-clinicorp-lookup` atualizada depende da migração de Clinicorp.
