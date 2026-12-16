# Login DP6 e acompanhamento por tutor

O resumo é recalculado no clique de compartilhar. Ao voltar de um simulado, apenas a parte local é atualizada, preservando sessão e rascunhos de orientação. A consulta automática continua a cada 20 segundos enquanto Minha Tutoria está visível e online, e ao recuperar o foco; ela não substitui o formulário durante a digitação.

O painel do tutor mostra percentual e amostra (`acertos/questões`) junto da rosquinha e das barras. Zero acertos com amostra é um resultado válido. Um tema fora da amostra aparece como **Não avaliado neste envio**, sem zero ou barra inventados; um resumo legado/incompleto sem detalhamento aparece como ausência, sem percentual. A janela voluntária usa somente os simulados disponíveis no histórico local de até 30 tentativas, dentro dos 15 dias: não é um histórico central completo de todos os dispositivos.

Resultados das provas solicitadas têm cartão próprio, a partir de `learning_exam_requests.result`, com os mesmos gráficos e amostras para o tutor vinculado. Esses resultados não sobrescrevem o resumo voluntário nem entram novamente em sua janela de 15 dias. As sugestões continuam restritas ao tutor, que decide se envia uma orientação. O aviso antes da prova, o envio automático ao concluir e o recibo idempotente são preservados.

Esta correção não precisa de outra migração ou de alteração no Control. A prova continua indisponível quando a API não anuncia `capabilities.assignedExam`, dependente da tabela da migração `0004`. Nenhuma migração remota é executada pelo frontend ou pelos testes.

O TagLab mantém os laboratórios públicos e acrescenta login opcional em **Minha tutoria · DP6**. A conta permite consultar o tutor, compartilhar um resumo de estudo e receber orientações. Tutores veem apenas seus alunos atribuídos. A administração dos vínculos fica no TagLab Control.

## Ativação

Esta alteração funciona com a tutoria do repositório [TagLab.Control](https://github.com/GiovanniDEVazevedo/TagLab.Control). A central permanece separada. A integração de catálogo do PR #3 antigo não é um pré-requisito para o login.

Na central, aplique a migração `0003_tutoring.sql` no banco do ambiente testado. Siga o [guia de tutoria da central](https://github.com/GiovanniDEVazevedo/TagLab.Control/blob/feat-tutoria-login/TUTORIA.md) para proteger `/auth/taglab` com Access, permitir acesso à API `/api/learning/*` e manter as rotas administrativas protegidas. A API de tutoria valida a sessão por conta própria; não depende do cookie de terceiros do Access.

Na Vercel, mantenha a raiz do projeto em `taglab-vercel` e adicione variáveis de servidor:

```env
TAGLAB_CONTROL_URL=https://taglab-control.giovanniazevedo065.workers.dev
TAGLAB_APP_ORIGIN=https://simuladorgtm-taglab-vercel.vercel.app
```

Use origens HTTPS exatas, sem caminhos. Para Preview, use as URLs efetivas dos dois Previews. A origem da Vercel precisa constar de `TAGLAB_ORIGINS` na central correspondente. O callback aceito é sempre `/api/learning/callback`.

Faça o deploy do ambiente depois de configurar as variáveis. `api/learning.js` é uma Vercel Node Function sem dependências de runtime novas. `vercel.json` encaminha `/api/learning/:action` para ela. Não coloque tokens no JavaScript público.

Abrir os arquivos diretamente ou servir somente `public` continua suficiente para praticar, mas não executa a Function de login. A área informa a indisponibilidade e mantém o laboratório utilizável.

## Fluxo do piloto

1. Na central, **Tutores e alunos** permite cadastrar participantes DP6, habilitar tutores e definir um tutor por aluno.
2. Uma pessoa autorizada no Access entra como aluno no primeiro login; o administrador também pode cadastrá-la antes disso. Ser tutor não concede acesso editorial.
3. No TagLab, entre em **Minha tutoria · DP6**, confira o responsável e escolha **Compartilhar meu resumo com o tutor** após praticar.
4. O tutor consulta **Meus alunos** e registra uma orientação. O aluno atualiza a área para ler as orientações recentes.
5. Reatribuir o aluno retira a consulta e o envio de orientações do tutor anterior. Desativar um participante revoga suas sessões.

O envio manual contém apenas versão do banco, contagens de questões, acertos/respostas e quantidade de atividades marcadas. Não envia respostas individuais, payloads de UPD/EC, identificadores, relatórios de missões ou evidências. O formulário local de preparação da revisão continua separado.

O progresso anônimo de um navegador compartilhado pode pertencer a outra pessoa: confira antes de compartilhar. Contagens são autodeclaradas e editáveis; não são nota certificada, aprovação de competência ou comprovação de coleta no GA4. Não há sincronização automática do progresso local entre dispositivos.

## Sessão

O callback troca um código de uso único com PKCE e cria um cookie HttpOnly, Secure e SameSite=Lax. A Function faz os pedidos privados pelo servidor. O código não chega à página com tags e nenhum token fica no localStorage ou dataLayer.

A sessão dura até oito horas. Sair da conta revoga a sessão no D1, mas o SSO do Cloudflare pode continuar ativo. Scripts de terceiros no mesmo domínio ainda podem ler a interface e fazer pedidos em nome do usuário; use containers controlados pelo time com contas reais. Isolar o acompanhamento em uma origem sem tags é a próxima evolução recomendada.

## Testes

```bash
npm test
npm run test:browser
```

Os testes de Node cobrem estado/PKCE, callback, cookie HttpOnly, proxy, origem de escrita, logout, falhas da central e interface de aluno/tutor com dados sintéticos. Login DP6 real e políticas do Cloudflare/Vercel precisam ser testados no Preview pelo proprietário. A implementação não publicou produção nem alterou as configurações dessas contas.
