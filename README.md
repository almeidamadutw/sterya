# CEO Club CPE · STERYA

Sistema de controle de processos da esterilização da Casal Odonto. Acompanha peças de laboratório e reúne o catálogo de materiais por especialidade.

**Nome original preservado:** STERYA. **Nome comercial:** CEO Club CPE.

## Primeira entrega

- Login responsivo baseado na proposta aprovada, em azul e branco.
- Autenticação real no Supabase, sessão em cookies, saída da conta e páginas protegidas.
- Primeiro acesso com código de uso único, válido por 24 horas.
- Recuperação sem e-mail, com código gerado por suporte/gestão, válido por 15 minutos.
- Área de usuários para emitir códigos de ativação e recuperação.
- Perfis suporte, gestor, equipe e laboratório; isolamento por clínica e por laboratório.
- Painel com indicadores reais do banco, listas de peças/laboratórios e estados vazios.
- Estrutura de dados para PPF/lente, PT, protocolo, PPR, onlay e PSI.
- Beta aberta em `/beta`, com dados fictícios e simulação local de peças, histórico, filtros, perfis e pedidos de materiais.

O acesso de suporte solicitado é `suporte@cpe.ceoclub`. A senha é definida com o código entregue ao responsável; nenhum código de ativação ou senha é versionado.

## Operação de peças adicionada em 25/11/2026

- Banco com cinco laboratórios nomeados pela equipe e peças isoladas por clínica/laboratório.
- Cadastro manual real de peças via painel `/painel/pecas`, com paciente, procedimento, dente/arcada, unidade, laboratório, prioridade e próxima consulta.
- Movimentações persistentes: envio, confirmação no laboratório, início de produção, despacho, chegada física à clínica, entrega ao paciente, revisão, reenvio e cancelamento.
- Estorno auditado de recebimento e entrega equivocados, com justificativa obrigatória. Histórico com usuário, perfil, status anterior e novo, horário e observação.
- Página de detalhe de peça em `/painel/pecas/[id]` e etiqueta para impressão de 50 × 30 mm em `/etiquetas/[id]`, com três datas: envio, chegada à clínica e entrega ao paciente.
- Controle de permissões no banco: funções privilegiadas em schema privado, RPCs invocadoras e políticas RLS para leitura por laboratório.
- Migrações aplicadas ao Supabase STERYA e versionadas em `supabase/migrations/`.
- Pipeline `Verificar STERYA` no GitHub Actions para typecheck, lint, testes e build. Validação de fluxo no Supabase realizada dentro de transação com rollback, sem registros sintéticos remanescentes.

**Não concluído:** sincronização com Clinicorp, geração automática de ficha/OS, testes físicos da impressora, testes de navegador publicados e cadastro de usuários individuais dos laboratórios. A beta segue fictícia.

**Precificação permanece suspensa:** normalmente manual por etapa-peça, mas deve-se consultar a Ellis sobre a planilha de valores fixos antes de desenvolver qualquer cálculo ou campo financeiro.

## Catálogo de materiais adicionado em 25/11/2026

- 139 materiais cadastrados na clínica, organizados em oito grupos a partir das 127 descrições do PDF fornecido pela equipe.
- Tela real em `/painel/materiais`, com pesquisa por nome, tamanho, versão ou código, filtro por grupo e paginação.
- Tamanhos e versões explícitos separados em cadastros próprios; descrição original preservada para conferência.
- Importação rastreável, sem duplicações, com uma especificação de medida sinalizada para revisão.
- Consulta restrita à equipe, gestão e suporte da própria clínica; catálogo indisponível aos laboratórios externos.
- Quantidades, saldos, preços e unidades de compra permanecem sem preenchimento, pois não constam na lista. O painel aceita cadastro e edição de itens, saldo e movimentações por unidade, pedidos com aprovação da gestão, registro da compra e recebimentos parciais ou totais.

Os dados completos do PDF ficam no banco da clínica, fora do repositório público. Consulte [Catálogo de materiais](docs/materiais.md).

## Desenvolvimento

Requisitos: Node.js 24 e npm.

```bash
npm ci
cp .env.example .env.local
# Preencha somente a URL e a chave publicável do seu projeto Supabase.
npm run dev
```

Variáveis usadas:

| Variável | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL pública do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave publicável do projeto, limitada pelas permissões/RLS |

A chave privilegiada não é necessária no Next.js. A função `cpe-access` utiliza a credencial disponibilizada pelo próprio ambiente de Edge Functions. Nunca a copie para variáveis `NEXT_PUBLIC_`, arquivos versionados ou mensagens de log.

## Verificações

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

As migrações ficam em `supabase/migrations/`. O código do backend de acessos fica em `supabase/functions/cpe-access/`. Consulte a versão instalada da CLI com `--help` antes de aplicar migrações ou publicar funções. Use a mesma versão major da CLI da equipe; a v3 diferencia operações locais e remotas.

## Publicação

Importe este repositório na Vercel como Next.js e use Node.js 24. A primeira prévia já inclui a URL e a chave publicável do Supabase STERYA em `next.config.ts`, então pode ser publicada diretamente pela importação Git. São configurações públicas; a proteção dos dados continua aplicada no banco. Para outro ambiente/projeto, configure as duas variáveis acima para substituir esses valores. Nunca utilize uma chave privilegiada nessa configuração.

O projeto já está conectado à Vercel pela integração Git. Mudanças posteriores devem manter o mesmo projeto e a conexão existente. O status de cada commit no GitHub informa o resultado da publicação; os testes de interface e da impressora continuam separados da verificação de build.

## Documentação

- [Arquitetura e segurança](docs/arquitetura.md)
- [Como entrar e administrar usuários](docs/acessos.md)
- [Requisitos e próximas etapas](docs/requisitos.md)
- [Controle protético e laboratórios: fluxo, etiquetas e custos](docs/laboratorios-e-pecas.md)
- [Catálogo de materiais por especialidade](docs/materiais.md)
- [Identidade e nomes originais](docs/identidade.md)
- [Validação da primeira entrega](docs/validacao.md)

## Acesso pelo CEO Club Hub

O Hub chama `/api/hub/start`. O aplicativo cria o desafio PKCE e valida o retorno em `/api/hub/callback`. O vínculo corresponde ao UUID do perfil local. O servidor consulta o Hub a cada operação e usa a sessão do usuário local nas políticas RLS. O navegador recebe somente cookies criptografados, HttpOnly, Secure e particionados.

Na Vercel do aplicativo, configure `CEO_HUB_ORIGIN` com a origem HTTPS do Hub, `CEO_HUB_CLIENT_SECRET` com o mesmo segredo de aplicativo do registro central (ao menos 32 caracteres) e `SUPABASE_SERVICE_ROLE_KEY` do projeto local. Os valores privilegiados são exclusivos do servidor. Cadastre as duas URLs HTTPS exatas no registro do Hub.

A migração `hub_native_session_gate` passa a exigir que as sessões autenticadas do PostgREST estejam registradas pelo servidor após a conferência do vínculo. Aplique a migração e as Edge Functions correspondentes em homologação antes da virada. O hook consulta os parâmetros do `authenticator` e interrompe a aplicação se outro hook já estiver configurado ali. Ao usar configuração externa do PostgREST, confirme o hook efetivo. Teste um acesso liberado, outro revogado, uma sessão antiga e o retorno no navegador utilizado pela equipe.

O identificador do CPE no Hub é `sterya`. As permissões locais continuam vinculadas ao perfil, ao laboratório e à clínica. Informe todas as unidades desse tenant no Hub, por nome ou UUID. O banco do CPE atualmente autoriza a clínica inteira, portanto um vínculo mais estreito é recusado. As páginas antigas de ativação, recuperação e gestão de usuários direcionam para a Central de Suporte ou Área de acesso. O painel e a consulta Clinicorp continuam usando a base de dados do CPE.

No chamado aprovado, selecione um perfil existente ou **Novo perfil no aplicativo**. Na opção de vínculo, a Central usa `POST /api/hub/profile-directory` no servidor para pesquisar por nome e unidade. O resultado contém somente nome, papel, identificadores e escopo.

Na opção de perfil novo, o Hub reserva um UUID. Na primeira entrada com o código de ativação do Hub já confirmado, o aplicativo usa esse UUID para criar a identidade técnica e o perfil numa só transação local. O banco aceita esses atributos somente pela API administrativa. Um conflito de usuário exige conferir o vínculo na Central. Uma repetição aceita apenas a mesma identidade técnica associada ao mesmo usuário do Hub. A pessoa continua com o login `@ceoclubhub` e com a senha definida no Hub.

Instale também as migrações `hub_profile_provision` e `hub_profile_directory` em homologação antes de habilitar o cadastro. A busca requer o segredo específico do aplicativo e não aceita requisições de navegadores com origem.

Para o CPE, o chamado aponta a clínica autorizada pelo seu UUID. No perfil Laboratório, selecione o laboratório ativo da mesma clínica. O suporte pode consultar os vínculos existentes pelo nome e pela unidade. A resposta contém também o identificador da clínica e o do laboratório, quando aplicável.
