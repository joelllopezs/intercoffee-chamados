# LopeX Desk

Chamados internos para o TI. HTML/CSS/JS + função na Vercel + PostgreSQL no Neon.

## Instalação

Precisa do Node 22.

1. No Neon, crie um projeto (região São Paulo) e copie a *connection string* (com "pooling").
2. `npm install`
3. Copie `.env.example` para `.env` e preencha `DATABASE_URL_DONO`.
4. `npm run instalar` — cria o banco e o primeiro admin, e mostra a `DATABASE_URL`.
5. Cole essa `DATABASE_URL` no `.env`.
6. `npm run dev` e abra http://localhost:3000

## E-mails

- **Colaborador:** recebe no próprio e-mail (o cadastrado) cada atualização do TI nos seus chamados.
- **TI:** com `EMAIL_TI` preenchido (endereço central, como `ti@empresa.com.br`), esse endereço recebe
  **todos** os chamados novos e **todas** as atualizações, de todas as filiais.
  Sem `EMAIL_TI`, cada administrador recebe os chamados novos no próprio e-mail.
- O envio sai de **um** remetente fixo; os destinatários vêm do banco. Se um envio falhar, é tentado
  de novo na próxima atualização, por até 24 horas, e o motivo aparece no terminal (ou nos logs da Vercel).

### Enviar pelo Microsoft 365 (Graph API)

Faça uma vez, com um administrador do Microsoft 365:

1. Escolha ou crie a caixa remetente, por exemplo `chamados@empresa.com.br` (pode ser caixa compartilhada).
2. Em [entra.microsoft.com](https://entra.microsoft.com) → *Aplicativos → Registros de aplicativo → Novo registro*.
   Anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**.
3. *Certificados e segredos → Novo segredo do cliente*. Copie o **Valor** (aparece só agora). O segredo
   expira (no máximo em 24 meses): anote a data para renovar.
4. **Limite o aplicativo a essa caixa.** Sem isso, ele poderia enviar como qualquer pessoa da empresa.
   No PowerShell do Exchange Online (`Connect-ExchangeOnline`):

   ```powershell
   New-ManagementScope -Name "LopeX Desk" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'chamados@empresa.com.br'"
   New-ServicePrincipal -AppId <ID do aplicativo> -ObjectId <ID do objeto do aplicativo corporativo> -DisplayName "LopeX Desk"
   New-ManagementRoleAssignment -App "LopeX Desk" -Role "Application Mail.Send" -CustomResourceScope "LopeX Desk"
   Test-ServicePrincipalAuthorization -Identity "LopeX Desk" -Resource chamados@empresa.com.br
   ```

   O ID do objeto está em *Aplicativos empresariais* (não em *Registros de aplicativo*). **Não** conceda
   `Mail.Send` no Entra, pois isso libera todas as caixas. A permissão leva de 30 minutos a 2 horas para valer.
5. Preencha `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` e `MS_REMETENTE` no `.env` e na Vercel.

Não use SMTP com usuário e senha: o Microsoft 365 desativa esse método por padrão no fim de dezembro de 2026.

Para testar só o envio, sem abrir chamado: `npm run testar-email -- seu.email@intercoffee.com.br`.

### Enviar pelo Resend (alternativa)

Crie uma conta, verifique o domínio no DNS e preencha `RESEND_API_KEY` e `EMAIL_REMETENTE`. Sem domínio
verificado, só é possível enviar para o e-mail da própria conta Resend. Plano gratuito: 100 e-mails por dia.

## Atualizar uma instalação anterior

Copie os arquivos novos, mantendo o `.env`, e rode `npm run instalar` antes de iniciar.
Contas sem e-mail informam o endereço no próximo acesso.

### Se o login ainda era por ramal

Rode `npm run instalar` com a nova versão. Os dados são mantidos e quem já tinha conta
passa a entrar usando o número do ramal como usuário (ramal de 2 dígitos ganha um zero
à esquerda). O TI pode trocar o nome de usuário em *Usuários → Gerenciar*.

## Publicar na Vercel

1. Envie a pasta para um repositório Git (o `.gitignore` já exclui `.env`, `node_modules` e `.anexos`) e importe na Vercel (preset "Other").
2. Em *Settings → Environment Variables*, cadastre (Production):

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | a que o `npm run instalar` mostrou (usuário `lopex_app`). Use o host **com `-pooler`** do Neon |
   | `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_REMETENTE` | os do Microsoft 365 |
   | `EMAIL_TI` | e-mail(s) central(is) do TI |
   | `APP_URL` | endereço do sistema na Vercel (link do e-mail) |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | chaves dos avisos push no celular (`npm run chaves-push`) |
   | `CODIGO_EMPRESA` | opcional, só se o endereço for público |
   | `BLOB_READ_WRITE_TOKEN` | criada **sozinha** ao vincular o Blob (próximo item) |

3. **Não** cadastre `DATABASE_URL_DONO` na Vercel: ela ignora as proteções do banco.
4. Depois de cadastrar ou mudar variáveis, faça **Redeploy** (elas só valem em deploys novos).

### Anexos (Vercel Blob)

Os anexos (PNG, JPG, WebP e PDF; até 3 MB cada; até 5 por chamado) ficam no Vercel Blob, numa loja **privada**:
o arquivo nunca tem link público, só é entregue por `/api?r=anexo` depois de conferir quem está logado.

1. Na Vercel: *Storage* → loja Blob → deve estar com acesso **Private**. Se foi criada como *Public*, crie outra como *Private* (o tipo não muda depois).
2. Na loja, clique em **Connect Project** e escolha este projeto, marcando Production (e Preview, se usar). Isso cria `BLOB_READ_WRITE_TOKEN` nas variáveis.
3. Redeploy. Sem o vínculo, o envio de anexo responde "Armazenamento de anexos não configurado".

Rodando local (`npm run dev`) sem Blob, os anexos vão para a pasta `.anexos/`, só para teste.
Rode `npm run instalar` uma vez: ele cria a tabela `anexos`.

## Dia a dia

| Tarefa | Como |
|---|---|
| Mudar setores ou categorias | `lib/opcoes.js` |
| Aceitar só e-mails da empresa no cadastro | `DOMINIO_EMAIL=intercoffee.com.br` no `.env` e na Vercel (vários domínios: separe por vírgula) |
| Mudar as opções da categoria Sankhya (portais, módulos, empresas) | bloco `sankhya` em `lib/opcoes.js` |
| Admin único esqueceu a senha | `npm run senha -- <usuario>` |
| Atualizar o banco após mudar `db/schema.sql` | `npm run instalar` (funções e políticas; mudança de coluna exige `alter table`) |
| Gerar nova senha do usuário da aplicação | `npm run instalar -- --nova-senha-app` |
| Rodar os testes | `TESTE_DATABASE_URL_DONO=... npm test`, **em um projeto Neon vazio, separado** |

## Visual

- Foto de fundo das telas de acesso: `public/fundo-cafe.jpg`. Para trocar, substitua o arquivo (de preferência escura e com cerca de 1600 px de largura).
- Logo da Intercoffee (marrom, fundo transparente): `public/logo-intercoffee.png`.
- Rodapé: `public/index.html`. Cores: início de `public/estilo.css`.

## Segurança

- Senhas guardadas só como hash bcrypt; sessão em cookie `HttpOnly` de 12 horas.
- 5 senhas erradas bloqueiam a conta por 15 minutos (redefinir a senha desbloqueia).
- A aplicação conecta como `lopex_app`: só lê o que o RLS permite e grava apenas pelas funções do banco.
- Proteja a `DATABASE_URL`: quem a tiver consegue usar as funções de login diretamente.
- O cadastro é aberto. Se o endereço for público, defina `CODIGO_EMPRESA`.

## Regras de exclusão

Usuário sem histórico é apagado. Com histórico, é arquivado: perde o acesso, o nome
continua nos chamados e o ramal fica livre.

## Versão celular (app)

No celular o sistema funciona como um app: barra superior, abas embaixo (Chamados, Novo, Avisos, Conta), cartões tocáveis,
filtros recolhíveis, folhas que sobem de baixo e "puxar para atualizar" nas listas.
Também pode ser instalado na tela inicial (Android: menu do Chrome > "Instalar app"; iPhone: Compartilhar > "Adicionar à Tela de Início").
Os ícones e o `manifest.webmanifest` ficam em `public/`.

## Avisos push no celular

Complemento do e-mail (que continua sendo o aviso garantido). Quem recebe:

- **Colaborador:** só as atualizações dos chamados que ele abriu.
- **Admin (TI):** só a abertura de chamados novos.

Para ligar:

1. `npm install` e `npm run chaves-push`; copie as duas linhas (`VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY`) para o `.env` e para as variáveis da Vercel.
   Opcional: `VAPID_ASSUNTO=mailto:ti@empresa.com.br` (sem isso usa o `APP_URL` ou o primeiro `EMAIL_TI`). Não troque as chaves depois de em uso.
2. `npm run instalar` de novo, para criar a tabela dos aparelhos (não apaga nada nem cria outro admin).
3. Republique na Vercel.
4. Cada pessoa toca em **Ativar** no convite da tela inicial ou em **Conta > Avisos no celular**.

No iPhone (iOS 16.4 ou mais novo) só funciona com o sistema instalado na tela inicial. No Android funciona direto no Chrome.
Ao sair da conta, o aparelho deixa de receber os avisos de quem saiu. Sem as chaves, o recurso fica desligado e o resto do sistema não muda.
