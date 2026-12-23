# Acesso e administração de usuários

## Entrada no navegador

A página inicial, o login e os favoritos do painel e das etiquetas levam a **Área de trabalho → STERYA**. O Hub pede a identificação quando necessário. A entrada descarta a consulta original e abre a página inicial do aplicativo. Recuperação e ativação abrem a respectiva opção central. Relatórios e a integração de sessão mantêm rotas próprias. O painel incorporado exige o cookie particionado e a validação de perfil pelo servidor.

Nos avisos de divergência, mostre o motivo confirmado pelo sistema ao passar o mouse, ao focar pelo teclado e ao tocar. Na ausência de um motivo registrado, indique o que precisa ser conferido sem presumir uma causa.

## Primeiro acesso

1. Abra o [STERYA no CEO Club Hub](https://cc-one-hub.vercel.app/espaco/?app=sterya). Para uma nova conta, selecione a ativação no Hub.
2. Informe o usuário e o código recebidos do suporte.
3. Escolha uma senha de 8 a 128 caracteres com letras e números e confirme a senha.
4. Depois de ativar, entre pelo login.

O código é de uso único e expira em 24 horas. O código é vinculado ao usuário informado. A confirmação da ativação não entra automaticamente: o login valida a senha escolhida em uma nova sessão.

## Criar acesso para outra pessoa

1. No CEO Club Hub, abra **Central de Suporte → Gerenciar acessos** e selecione o CPE.
2. Vincule um chamado de acesso aprovado. Informe nome, login e perfil. Para laboratório, selecione um laboratório ativo da Casal Odonto.
3. Ao criar o acesso, copie o código de ativação e encaminhe pelo canal de acesso da pessoa. Ela escolhe a senha no Hub.
4. A conta aparece na lista após o uso do código.

O mesmo usuário não pode ser usado por duas pessoas. As contas locais anteriores abrangem as unidades da clínica. Para restringir a equipe por unidade, use o [acesso pelo Hub](#entrada-única-pelo-ceo-club-hub). A unidade selecionada contextualiza o chamado, e o vínculo de laboratório determina o escopo desse perfil. O suporte autorizado também pode alterar perfil e situação, com auditoria do ticket, autor da operação e data.

## Recuperar uma senha

1. O suporte abre **Gerenciar acessos** na Central e vincula um chamado aprovado de recuperação.
2. Seleciona a pessoa da clínica e gera o código.
3. A pessoa abre **Usar código** no login, informa usuário/código e escolhe a nova senha.
4. Ela entra novamente. As sessões anteriores perdem o acesso aos dados.

O código de recuperação dura 15 minutos. Um código de ativação não serve para recuperar senha. Reemitir um código revoga o anterior da mesma finalidade. Não é necessário e-mail real.

## Histórico do acesso local de suporte

A primeira conta precisa de um código inicial emitido pelo responsável técnico, fora do fluxo público. A pedido de Matteo, o acesso inicial será **suporte@cpe.ceoclub**, perfil **suporte**, clínica **Casal Odonto**. O identificador interno é `suporte`. O código inicial anteriormente reservado para `matteo` foi revogado antes do uso. A conta Auth e o perfil são criados quando o novo código é resgatado. O código não é versionado; será entregue diretamente a Matteo. Se expirar, o responsável técnico emite um novo hash com a mesma finalidade no ambiente administrativo do banco.

O login aceita o formato `usuario@cpe.ceoclub` e também o identificador simples. O sufixo anterior `@ceoclubcpe` continua aceito para compatibilidade. Este identificador não é uma caixa postal real.

## Testar sem conta

O endereço `/beta` continua disponível para demonstrações. Esse ambiente contém somente dados fictícios, mantidos em memória no navegador. Permite navegar, simular movimentações de peças, consultar o histórico e testar pedidos/aprovações de materiais. Os perfis simulados podem ser trocados na tela. Recarregar a página ou clicar em **Reiniciar teste** restaura o cenário inicial. Não há login, consultas ao Supabase ou importação de pacientes nesse ambiente. A beta não altera as permissões dos acessos reais.

## Dificuldades de acesso

Abra a **Central de Suporte** na barra do Hub ou use o atalho de recuperação no login para registrar um chamado do CPE. As telas de ativação e recuperação também têm atalho para solicitar um código. Entregue o código por canal individual após a aprovação e registre a execução no histórico do chamado.

- Código inválido/expirado/usado: conferir o usuário, colar o código completo ou solicitar outro código.
- Muitas tentativas: aguardar a janela de 15 minutos.
- Conta indisponível: procurar o suporte para verificar perfil e situação.
- Usuário/senha incorretos: conferir as informações ou pedir recuperação.

Nunca compartilhe a senha. A equipe que gera o código não escolhe nem precisa conhecer a senha da pessoa.

## Integração Clinicorp

Em **Central de Suporte → Integrações**, selecione CPE e a unidade. O formulário valida o assinante e o identificador da unidade no Clinicorp antes de atualizar. O token, o usuário da API e o identificador do assinante ficam no Vault da instância CPE, e a tela exibe somente se cada campo está configurado. Os campos de credencial em branco preservam os valores que já foram cadastrados no Vault. Na primeira configuração pela Central, preencha o conjunto completo. A consulta de peças preserva o uso da configuração anterior por unidade até existir uma configuração validada no Vault.

## Publicação coordenada

Configure a credencial dedicada no Vault do Hub e o hash SHA-256 correspondente no Vault do CPE, com o nome `cpe_hub_support_token_sha256`. O Hub chama a função Edge `cpe-hub-support` de servidor a servidor. Aplique as migrações de contas e Clinicorp antes de atualizar o conector e `cpe-clinicorp-lookup`. Valide a emissão pelo Hub e o resgate normal do código antes de publicar a retirada da tela anterior e aposentar o emissor legado em `cpe-access`.

## Entrada única pelo CEO Club Hub

O botão STERYA na área de trabalho do Hub inicia o fluxo em
`https://sterya.vercel.app/hub/start`. O Hub valida a conta e o vínculo e devolve
um código de uso único ao callback `https://sterya.vercel.app/hub/callback`.
O CPE abre o painel normal com o mesmo perfil, a clínica e, para laboratórios,
o laboratório vinculado.

Com o STERYA aberto dentro do Hub, use a barra do Hub para voltar à área de
trabalho, abrir a Central de Suporte ou sair da conta. O painel do STERYA
mantém a identificação da pessoa, o perfil e os menus operacionais. Em
sessões independentes, quando disponíveis, o painel conserva os atalhos
**Abrir chamado no Hub**, **Voltar ao Hub** e **Sair da conta**.

O primeiro acesso a um perfil criado pelo Hub usa o UUID reservado, sem senha local.
Para o perfil **Equipe** em **Esterilização / Protético**, selecione somente as
unidades autorizadas na clínica conectada. Uma pessoa de Salto, por exemplo, vê
peças, etiquetas, pedidos, estoque e relatórios de Salto. Para mudar as unidades,
ajuste o vínculo no Hub e abra novamente o CPE. A nova sessão com unidades
diferentes invalida as sessões anteriores desse perfil.

O banco confere o vínculo da conta com a clínica e as unidades. Uma unidade
estranha ou uma lista vazia impede a entrada. O diretório de perfis anteriores
omite identidades gerenciadas pelo Hub. O catálogo de materiais e o cadastro de
laboratórios continuam comuns à clínica. A [permissão individual de cadastro](materiais.md#uso-e-permissões)
permite criar produtos e preencher a primeira medida na unidade autorizada.
A edição geral e a leitura de peças antigas sem unidade exigem acesso interno
a todas as unidades. O laboratório mantém a consulta de suas próprias peças.

Contas locais anteriores conservam o UUID e a abrangência da clínica. Perfis
de suporte, gestão e laboratório continuam exigindo o conjunto completo de
unidades no vínculo. O perfil de laboratório só opera no laboratório atribuído.

### Publicar e testar a entrada única

1. Aplique `supabase/migrations/20261207182500_cpe_hub_session.sql` no projeto
   Supabase do STERYA (`kxhawonmgcsqkdthakci`). A chave de corte inicia desligada.
   Aplique também a migração `cpe_hub_team_units` antes de publicar a interface
   e habilitar vínculos de equipe por unidade. Na instalação posterior do diretório,
   use a versão do Hub que filtra perfis gerenciados. Confira os [testes de escopo](validacao.md#unidades-da-equipe-no-hub).
2. Publique `cpe-hub-auth`, `cpe-hub-support` e `cpe-access` no mesmo projeto.
   A função de autenticação usa a credencial de serviço automática do Supabase.
   O Hub precisa confiar na identidade OIDC de produção de `cczone/sterya`.
   Para um ambiente sem OIDC, configure `HUB_APP_SECRET` no Next e o mesmo segredo
   dedicado no Hub. Em uma prévia com Hub próprio, configure `HUB_ORIGIN` no Next
   e `STERYA_HUB_ORIGIN` na função Edge.
3. Publique o app e configure o Hub para iniciar e retornar nas URLs acima.
   Valide o painel com uma conta vinculada existente, o provisionamento de uma
   conta nova, um perfil de laboratório, um escopo divergente e o encerramento
   da sessão central. Abra também uma peça e a busca do Clinicorp pela sessão do
   Hub para conferir o acesso aos dados reais.
4. Com a entrada central verificada, aplique
   `supabase/cutover/require_hub_session.sql`. As rotas antigas de login,
   ativação e recuperação redirecionam para o Hub, os códigos locais são
   aposentados e as sessões locais perdem acesso ao banco pela RLS.
   A navegação web já passa pelo Hub independentemente dessa mudança no banco.

O token enviado ao navegador é opaco. A função Edge confirma a sessão do Hub
em cada requisição protegida e entrega o token nativo apenas ao servidor do
STERYA. Os conectores de suporte e Clinicorp continuam usando suas credenciais
dedicadas.
