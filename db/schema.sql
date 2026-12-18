-- LopeX Desk · esquema do banco (Neon / PostgreSQL)
-- Rode com o usuário DONO do banco (npm run instalar). Pode ser executado novamente.
-- Leitura: protegida por RLS. Escrita: somente pelas funções abaixo.

create schema if not exists priv;

create table if not exists usuarios (
  id           uuid primary key default gen_random_uuid(),
  nome         text not null check (length(nome) between 1 and 60),
  sobrenome    text not null check (length(sobrenome) between 1 and 80),
  ramal        text not null check (ramal ~ '^[0-9]{2,6}$'),
  setor        text not null,
  filial       text not null check (filial in ('Marília', 'São Paulo')),
  perfil       text not null default 'COLABORADOR' check (perfil in ('COLABORADOR', 'ADMIN')),
  ativo        boolean not null default true,
  trocar_senha boolean not null default false,
  criado_em    timestamptz not null default now(),
  excluido_em  timestamptz
);
create unique index if not exists usuarios_ramal_unico on usuarios (ramal) where excluido_em is null;

-- Nome de usuário (login). Quem foi criado antes desta coluna passa a entrar com o número do ramal.
alter table usuarios add column if not exists usuario text;
update usuarios set usuario = lpad(ramal, greatest(length(ramal), 3), '0') where usuario is null;
alter table usuarios alter column usuario set not null;
alter table usuarios drop constraint if exists usuarios_usuario_formato;
alter table usuarios add constraint usuarios_usuario_formato check (usuario ~ '^[a-z0-9._-]{3,30}$');
create unique index if not exists usuarios_usuario_unico on usuarios (usuario) where excluido_em is null;

-- E-mail. Fica nulo só para contas antigas, que informam no próximo acesso.
alter table usuarios add column if not exists email text;
alter table usuarios drop constraint if exists usuarios_email_formato;
alter table usuarios add constraint usuarios_email_formato
  check (email ~ '^[^@[:space:]<>,;]+@[^@[:space:]<>,;]+[.][^@[:space:]<>,;]+$');

-- assinaturas antigas das funções que mudaram
drop function if exists email_reservar();
drop function if exists auth_cadastrar(text, text, text, text, text, text, text);
drop function if exists admin_criar_usuario(text, text, text, text, text, text, text, text);
drop function if exists admin_editar_usuario(uuid, text, text, text, text, text, text, text, boolean);
drop function if exists auth_cadastrar(text, text, text, text, text, text);
drop function if exists auth_tentativa(text);
drop function if exists admin_criar_usuario(text, text, text, text, text, text, text);
drop function if exists admin_editar_usuario(uuid, text, text, text, text, text, text, boolean);

create table if not exists priv.credenciais (
  usuario_id    uuid primary key references usuarios (id) on delete cascade,
  senha_hash    text not null,
  tentativas    int not null default 0,
  bloqueado_ate timestamptz
);

create table if not exists priv.sessoes (
  token_hash text primary key,
  usuario_id uuid not null references usuarios (id) on delete cascade,
  expira_em  timestamptz not null
);

create table if not exists chamados (
  id            bigint generated always as identity primary key,
  autor_id      uuid not null references usuarios (id),
  titulo        text not null check (length(titulo) between 3 and 120),
  descricao     text not null check (length(descricao) between 3 and 4000),
  categoria     text not null,
  status        text not null default 'ABERTO'
                check (status in ('ABERTO', 'EM_ANDAMENTO', 'AGUARDANDO', 'RESOLVIDO', 'CANCELADO')),
  filial        text not null,  -- copiados na abertura: o histórico não muda
  setor         text not null,  -- se o colaborador for transferido
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists chamados_autor on chamados (autor_id);

create table if not exists atualizacoes (
  id         bigint generated always as identity primary key,
  chamado_id bigint not null references chamados (id),
  autor_id   uuid not null references usuarios (id),
  autor_nome text not null,
  texto      text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists atualizacoes_chamado on atualizacoes (chamado_id);

create table if not exists notificacoes (
  id         bigint generated always as identity primary key,
  usuario_id uuid not null references usuarios (id) on delete cascade,
  chamado_id bigint not null references chamados (id),
  texto      text not null,
  lida       boolean not null default false,
  criado_em  timestamptz not null default now()
);
create index if not exists notificacoes_usuario on notificacoes (usuario_id, lida);

-- Fila de e-mails: avisos já existentes não são enviados; os novos nascem pendentes.
alter table notificacoes add column if not exists detalhe text;
alter table notificacoes add column if not exists email_pendente boolean not null default false;
alter table notificacoes alter column email_pendente set default true;
alter table notificacoes add column if not exists email_tentativas int not null default 0;
alter table notificacoes add column if not exists email_reservado_ate timestamptz;

-- Avisos push no celular: um por notificação (colaborador: atualização do próprio chamado; admin: chamado novo).
-- Avisos já existentes não são enviados; os novos nascem pendentes. O e-mail continua sendo o aviso garantido.
alter table notificacoes add column if not exists push_pendente boolean not null default false;
alter table notificacoes alter column push_pendente set default true;
create table if not exists push_inscricoes (
  id         bigint generated always as identity primary key,
  usuario_id uuid not null references usuarios (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists push_inscricoes_usuario on push_inscricoes (usuario_id);
alter table push_inscricoes enable row level security;  -- sem política: a aplicação só usa as funções

-- Fila do e-mail central da equipe de TI (EMAIL_TI): recebe todos os chamados e atualizações.
create table if not exists fila_email_ti (
  id            bigint generated always as identity primary key,
  chamado_id    bigint not null references chamados (id),
  assunto       text not null,
  detalhe       text,
  pendente      boolean not null default true,
  tentativas    int not null default 0,
  reservado_ate timestamptz,
  criado_em     timestamptz not null default now()
);
alter table fila_email_ti enable row level security;  -- sem política: a aplicação só usa as funções

create table if not exists auditoria_admin (
  id         bigint generated always as identity primary key,
  admin_id   uuid not null references usuarios (id),
  admin_nome text not null,
  acao       text not null,
  alvo       text not null,
  detalhes   jsonb,
  criado_em  timestamptz not null default now()
);

---------------------------------------------------------------- identidade
-- A API informa apenas o hash do cookie de sessão. O banco descobre quem é.
create or replace function app_usuario_id() returns uuid
language sql stable security definer set search_path = public, priv, pg_temp as $$
  select u.id from priv.sessoes s join usuarios u on u.id = s.usuario_id
  where s.token_hash = current_setting('app.sessao', true)
    and s.expira_em > now() and u.ativo and u.excluido_em is null
$$;

-- Igual ao anterior, mas nulo enquanto a pessoa estiver com senha temporária.
create or replace function app_liberado_id() returns uuid
language sql stable security definer set search_path = public, priv, pg_temp as $$
  select id from usuarios where id = app_usuario_id() and not trocar_senha
$$;

create or replace function app_admin() returns boolean
language sql stable security definer set search_path = public, priv, pg_temp as $$
  select exists (select 1 from usuarios where id = app_liberado_id() and perfil = 'ADMIN')
$$;

create or replace function priv.exigir_login() returns usuarios
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios;
begin
  select * into u from usuarios where id = app_liberado_id();
  if not found then raise exception 'Acesso negado.' using errcode = 'LX403'; end if;
  return u;
end $$;

create or replace function priv.exigir_admin() returns usuarios
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios;
begin
  -- serializa ações administrativas (evita dois admins se rebaixarem ao mesmo tempo)
  perform pg_advisory_xact_lock(7001);
  u := priv.exigir_login();
  if u.perfil <> 'ADMIN' then raise exception 'Acesso negado.' using errcode = 'LX403'; end if;
  return u;
end $$;

---------------------------------------------------------------- autenticação
create or replace function auth_cadastrar(p_nome text, p_sobrenome text, p_ramal text,
  p_setor text, p_filial text, p_usuario text, p_email text, p_hash text) returns uuid
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare novo uuid;
begin
  -- perfil fixo: o cadastro público nunca cria administrador
  insert into usuarios (nome, sobrenome, ramal, setor, filial, usuario, email, perfil)
  values (p_nome, p_sobrenome, p_ramal, p_setor, p_filial, p_usuario, p_email, 'COLABORADOR') returning id into novo;
  insert into priv.credenciais (usuario_id, senha_hash) values (novo, p_hash);
  return novo;
end $$;

-- Conta a tentativa ANTES de conferir a senha: 5 erros bloqueiam por 15 minutos.
create or replace function auth_tentativa(p_usuario text)
returns table (usuario_id uuid, senha_hash text, bloqueado boolean)
language plpgsql security definer set search_path = public, priv, pg_temp as $$
#variable_conflict use_column
declare c priv.credenciais;
begin
  select cr.* into c from priv.credenciais cr join usuarios u on u.id = cr.usuario_id
  where u.usuario = p_usuario and u.ativo and u.excluido_em is null for update of cr;
  if not found then return; end if;
  if c.bloqueado_ate > now() then
    return query select c.usuario_id, c.senha_hash, true; return;
  end if;
  update priv.credenciais set
    tentativas    = case when tentativas >= 4 then 0 else tentativas + 1 end,
    bloqueado_ate = case when tentativas >= 4 then now() + interval '15 minutes' end
  where usuario_id = c.usuario_id;
  return query select c.usuario_id, c.senha_hash, false;
end $$;

create or replace function auth_abrir_sessao(p_usuario uuid, p_token_hash text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
begin
  update priv.credenciais set tentativas = 0, bloqueado_ate = null where usuario_id = p_usuario;
  delete from priv.sessoes where expira_em < now();
  insert into priv.sessoes values (p_token_hash, p_usuario, now() + interval '12 hours');
end $$;

create or replace function auth_sair() returns void
language sql security definer set search_path = public, priv, pg_temp as $$
  delete from priv.sessoes where token_hash = current_setting('app.sessao', true)
$$;

create or replace function auth_meu_hash() returns text
language sql security definer set search_path = public, priv, pg_temp as $$
  select senha_hash from priv.credenciais where usuario_id = app_usuario_id()
$$;

create or replace function auth_trocar_senha(p_hash text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare eu uuid := app_usuario_id();
begin
  if eu is null then raise exception 'Acesso negado.' using errcode = 'LX403'; end if;
  update priv.credenciais set senha_hash = p_hash where usuario_id = eu;
  update usuarios set trocar_senha = false where id = eu;
  delete from priv.sessoes where usuario_id = eu and token_hash <> current_setting('app.sessao', true);
end $$;

---------------------------------------------------------------- chamados
alter table chamados add column if not exists detalhes jsonb;  -- escolhas estruturadas (ex.: categoria Sankhya)
drop function if exists chamado_abrir(text, text, text);
create or replace function chamado_abrir(p_titulo text, p_descricao text, p_categoria text, p_detalhes jsonb default null) returns bigint
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios := priv.exigir_login(); novo bigint;
begin
  insert into chamados (autor_id, titulo, descricao, categoria, filial, setor, detalhes)
  values (u.id, p_titulo, p_descricao, p_categoria, u.filial, u.setor, p_detalhes) returning id into novo;
  insert into atualizacoes (chamado_id, autor_id, autor_nome, texto)
  values (novo, u.id, u.nome || ' ' || u.sobrenome, 'Chamado aberto.');
  insert into fila_email_ti (chamado_id, assunto, detalhe)
  values (novo, format('Novo chamado #%s de %s %s: %s', novo, u.nome, u.sobrenome, p_titulo),
          format(E'Colaborador: %s %s (usuário %s, e-mail %s)\nSetor: %s - %s - ramal %s\nCategoria: %s\n\n%s',
                 u.nome, u.sobrenome, u.usuario, u.email, u.setor, u.filial, u.ramal, p_categoria, p_descricao));
  insert into notificacoes (usuario_id, chamado_id, texto, detalhe)
  select id, novo, format('Novo chamado #%s de %s: %s', novo, u.nome, p_titulo),
         format(E'Setor: %s - %s - ramal %s\nCategoria: %s\n\n%s', u.setor, u.filial, u.ramal, p_categoria, p_descricao)
  from usuarios where perfil = 'ADMIN' and ativo and excluido_em is null and id <> u.id;
  return novo;
end $$;

create or replace function chamado_atualizar(p_id bigint, p_status text, p_categoria text, p_texto text)
returns void language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios := priv.exigir_admin(); c chamados; partes text[] := '{}';
begin
  select * into c from chamados where id = p_id for update;
  if not found then raise exception 'Chamado não encontrado.' using errcode = 'LX404'; end if;
  if p_status <> c.status then partes := partes || format('Status: %s → %s', c.status, p_status); end if;
  if p_categoria <> c.categoria then partes := partes || format('Categoria: %s → %s', c.categoria, p_categoria); end if;
  if coalesce(p_texto, '') <> '' then partes := partes || p_texto; end if;
  if cardinality(partes) = 0 then raise exception 'Nada para atualizar.' using errcode = 'LX400'; end if;

  update chamados set status = p_status, categoria = p_categoria, atualizado_em = now() where id = p_id;
  insert into atualizacoes (chamado_id, autor_id, autor_nome, texto)
  values (p_id, u.id, u.nome || ' ' || u.sobrenome, array_to_string(partes, E'\n'));
  insert into fila_email_ti (chamado_id, assunto, detalhe)
  select p_id, format('Chamado #%s atualizado por %s: %s', p_id, u.nome, c.titulo),
         format(E'Colaborador: %s %s (setor %s - %s)\n\n%s', a.nome, a.sobrenome, c.setor, c.filial,
                array_to_string(partes, E'\n'))
  from usuarios a where a.id = c.autor_id;
  if c.autor_id <> u.id then
    insert into notificacoes (usuario_id, chamado_id, texto, detalhe)
    values (c.autor_id, p_id, format('O TI atualizou o chamado #%s: %s', p_id, c.titulo),
            array_to_string(partes, E'\n'));
  end if;
end $$;

create or replace function notificacoes_marcar_lidas() returns void
language sql security definer set search_path = public, priv, pg_temp as $$
  update notificacoes set lida = true where usuario_id = app_liberado_id() and not lida
$$;

---------------------------------------------------------------- e-mail
create or replace function auth_definir_email(p_email text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
begin
  -- só preenche quando está vazio; depois disso, quem altera é o TI
  update usuarios set email = p_email where id = app_liberado_id() and email is null;
  if not found then raise exception 'Peça ao TI para alterar seu e-mail.' using errcode = 'LX403'; end if;
end $$;

-- Reserva os avisos a enviar (evita envio duplicado). Falhas são tentadas de novo, até 5 vezes em 24h.
create or replace function email_reservar(p_sem_admins boolean)
returns table (id bigint, chamado_id bigint, email text, nome text, assunto text, detalhe text)
language sql security definer set search_path = public, priv, pg_temp as $$
  with fila as (
    select n.id from notificacoes n join usuarios u on u.id = n.usuario_id
    where n.email_pendente and n.email_tentativas < 5 and n.criado_em > now() - interval '24 hours'
      and (n.email_reservado_ate is null or n.email_reservado_ate < now())
      and u.ativo and u.excluido_em is null and u.email is not null
      and not (p_sem_admins and u.perfil = 'ADMIN')
    order by n.id limit 20 for update of n skip locked
  ), reservados as (
    update notificacoes n set email_tentativas = email_tentativas + 1,
      email_reservado_ate = now() + interval '2 minutes'
    from fila where n.id = fila.id returning n.*
  )
  select r.id, r.chamado_id, u.email, u.nome, r.texto, r.detalhe
  from reservados r join usuarios u on u.id = r.usuario_id order by r.id
$$;

create or replace function email_reservar_ti()
returns table (id bigint, chamado_id bigint, assunto text, detalhe text)
language plpgsql security definer set search_path = public, priv, pg_temp as $$
begin
  delete from fila_email_ti where criado_em < now() - interval '7 days';
  return query
  with fila as (
    select f.id from fila_email_ti f
    where f.pendente and f.tentativas < 5 and f.criado_em > now() - interval '24 hours'
      and (f.reservado_ate is null or f.reservado_ate < now())
    order by f.id limit 20 for update skip locked
  ), reservados as (
    update fila_email_ti f set tentativas = f.tentativas + 1, reservado_ate = now() + interval '2 minutes'
    from fila where f.id = fila.id returning f.*
  )
  select r.id, r.chamado_id, r.assunto, r.detalhe from reservados r order by r.id;
end $$;

create or replace function email_enviado_ti(p_id bigint) returns void
language sql security definer set search_path = public, priv, pg_temp as $$
  update fila_email_ti set pendente = false where id = p_id
$$;

create or replace function email_enviado(p_id bigint) returns void
language sql security definer set search_path = public, priv, pg_temp as $$
  update notificacoes set email_pendente = false where id = p_id
$$;

-- Inscrição de um aparelho nos avisos push. Se o aparelho já era de outra pessoa, passa a ser de quem entrou agora.
create or replace function push_inscrever(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios := priv.exigir_login();
begin
  insert into push_inscricoes (usuario_id, endpoint, p256dh, auth) values (u.id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- no máximo 10 aparelhos por pessoa: os mais antigos saem
  delete from push_inscricoes where usuario_id = u.id and id not in (
    select id from push_inscricoes where usuario_id = u.id order by id desc limit 10);
end $$;

create or replace function push_remover(p_endpoint text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios := priv.exigir_login();
begin
  delete from push_inscricoes where endpoint = p_endpoint and usuario_id = u.id;
end $$;

-- Reserva os avisos recentes (até 10 min) e devolve um registro por aparelho inscrito. Cada aviso sai uma única vez.
create or replace function push_reservar()
returns table (id bigint, chamado_id bigint, texto text, detalhe text, inscricao_id bigint, endpoint text, p256dh text, auth text)
language sql security definer set search_path = public, priv, pg_temp as $$
  with fila as (
    select n.id from notificacoes n join usuarios u on u.id = n.usuario_id
    where n.push_pendente and n.criado_em > now() - interval '10 minutes'
      and u.ativo and u.excluido_em is null
    order by n.id limit 20 for update of n skip locked
  ), reservados as (
    update notificacoes n set push_pendente = false from fila where n.id = fila.id returning n.*
  )
  select r.id, r.chamado_id, r.texto, r.detalhe, s.id, s.endpoint, s.p256dh, s.auth
  from reservados r join push_inscricoes s on s.usuario_id = r.usuario_id order by r.id
$$;

-- Aparelho que o serviço de push informou não existir mais
create or replace function push_expirada(p_id bigint) returns void
language sql security definer set search_path = public, priv, pg_temp as $$
  delete from push_inscricoes where id = p_id
$$;

---------------------------------------------------------------- administração
create or replace function priv.auditar(a usuarios, p_acao text, alvo usuarios, p_detalhes jsonb default null)
returns void language sql security definer set search_path = public, priv, pg_temp as $$
  insert into auditoria_admin (admin_id, admin_nome, acao, alvo, detalhes)
  values (a.id, a.nome || ' ' || a.sobrenome, p_acao,
          alvo.nome || ' ' || alvo.sobrenome || ' (ramal ' || alvo.ramal || ')', p_detalhes)
$$;

create or replace function admin_criar_usuario(p_nome text, p_sobrenome text, p_ramal text,
  p_setor text, p_filial text, p_usuario text, p_email text, p_perfil text, p_hash text) returns uuid
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare a usuarios := priv.exigir_admin(); n usuarios;
begin
  insert into usuarios (nome, sobrenome, ramal, setor, filial, usuario, email, perfil, trocar_senha)
  values (p_nome, p_sobrenome, p_ramal, p_setor, p_filial, p_usuario, p_email, p_perfil, true) returning * into n;
  insert into priv.credenciais (usuario_id, senha_hash) values (n.id, p_hash);
  perform priv.auditar(a, 'CRIAR', n, jsonb_build_object('perfil', p_perfil));
  return n.id;
end $$;

create or replace function admin_editar_usuario(p_id uuid, p_nome text, p_sobrenome text, p_ramal text,
  p_setor text, p_filial text, p_usuario text, p_email text, p_perfil text, p_ativo boolean) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare a usuarios := priv.exigir_admin(); antes usuarios; depois usuarios;
begin
  select * into antes from usuarios where id = p_id and excluido_em is null for update;
  if not found then raise exception 'Usuário não encontrado.' using errcode = 'LX404'; end if;
  if p_id = a.id and (p_perfil <> 'ADMIN' or not p_ativo) then
    raise exception 'Você não pode rebaixar nem desativar a própria conta.' using errcode = 'LX400';
  end if;
  update usuarios set nome = p_nome, sobrenome = p_sobrenome, ramal = p_ramal, setor = p_setor,
    filial = p_filial, usuario = p_usuario, email = p_email, perfil = p_perfil, ativo = p_ativo
  where id = p_id returning * into depois;
  if not p_ativo then delete from priv.sessoes where usuario_id = p_id; end if;
  perform priv.auditar(a, 'EDITAR', depois,
    jsonb_build_object('antes', to_jsonb(antes), 'depois', to_jsonb(depois)));
end $$;

create or replace function admin_redefinir_senha(p_id uuid, p_hash text) returns void
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare a usuarios := priv.exigir_admin(); alvo usuarios;
begin
  if p_id = a.id then
    raise exception 'Para a própria conta, use "Alterar senha".' using errcode = 'LX400';
  end if;
  select * into alvo from usuarios where id = p_id and excluido_em is null;
  if not found then raise exception 'Usuário não encontrado.' using errcode = 'LX404'; end if;
  update priv.credenciais set senha_hash = p_hash, tentativas = 0, bloqueado_ate = null where usuario_id = p_id;
  update usuarios set trocar_senha = true where id = p_id;
  delete from priv.sessoes where usuario_id = p_id;
  perform priv.auditar(a, 'REDEFINIR_SENHA', alvo);
end $$;

-- Sem histórico: apaga de verdade. Com histórico: arquiva (o nome continua nos chamados).
create or replace function admin_excluir_usuario(p_id uuid) returns text
language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare a usuarios := priv.exigir_admin(); alvo usuarios; resultado text;
begin
  if p_id = a.id then raise exception 'Você não pode excluir a própria conta.' using errcode = 'LX400'; end if;
  select * into alvo from usuarios where id = p_id and excluido_em is null for update;
  if not found then raise exception 'Usuário não encontrado.' using errcode = 'LX404'; end if;
  if exists (select 1 from chamados where autor_id = p_id)
     or exists (select 1 from atualizacoes where autor_id = p_id)
     or exists (select 1 from auditoria_admin where admin_id = p_id) then
    update usuarios set ativo = false, excluido_em = now() where id = p_id;
    delete from priv.sessoes where usuario_id = p_id;
    delete from priv.credenciais where usuario_id = p_id;
    resultado := 'ARQUIVADO';
  else
    delete from usuarios where id = p_id;
    resultado := 'APAGADO';
  end if;
  perform priv.auditar(a, 'EXCLUIR', alvo, jsonb_build_object('resultado', resultado));
  return resultado;
end $$;

---------------------------------------------------------------- anexos (arquivos ficam no Vercel Blob; aqui só o registro)
create table if not exists anexos (
  id         bigint generated always as identity primary key,
  chamado_id bigint not null references chamados (id),
  autor_id   uuid not null references usuarios (id),
  autor_nome text not null,
  nome       text not null check (length(nome) between 1 and 120),
  tipo       text not null,
  tamanho    int  not null check (tamanho between 1 and 5242880),
  caminho    text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists anexos_chamado on anexos (chamado_id);

create or replace function anexo_registrar(p_chamado bigint, p_nome text, p_tipo text, p_tamanho int, p_caminho text)
returns bigint language plpgsql security definer set search_path = public, priv, pg_temp as $$
declare u usuarios := priv.exigir_login(); c chamados; novo bigint;
begin
  select * into c from chamados where id = p_chamado for update;
  if not found or (c.autor_id <> u.id and u.perfil <> 'ADMIN') then
    raise exception 'Chamado não encontrado.' using errcode = 'LX404';
  end if;
  if (select count(*) from anexos where chamado_id = p_chamado) >= 5 then
    raise exception 'Cada chamado aceita até 5 anexos.' using errcode = 'LX400';
  end if;
  insert into anexos (chamado_id, autor_id, autor_nome, nome, tipo, tamanho, caminho)
  values (p_chamado, u.id, u.nome || ' ' || u.sobrenome, p_nome, p_tipo, p_tamanho, p_caminho)
  returning id into novo;
  insert into atualizacoes (chamado_id, autor_id, autor_nome, texto)
  values (p_chamado, u.id, u.nome || ' ' || u.sobrenome, 'Anexou o arquivo: ' || p_nome);
  update chamados set atualizado_em = now() where id = p_chamado;
  return novo;
end $$;

---------------------------------------------------------------- RLS
alter table usuarios        enable row level security;
alter table chamados        enable row level security;
alter table atualizacoes    enable row level security;
alter table notificacoes    enable row level security;
alter table auditoria_admin enable row level security;
alter table anexos          enable row level security;

drop policy if exists ler on usuarios;
create policy ler on usuarios for select using (id = app_usuario_id() or app_admin());
drop policy if exists ler on chamados;
create policy ler on chamados for select using (autor_id = app_liberado_id() or app_admin());
drop policy if exists ler on atualizacoes;
create policy ler on atualizacoes for select
  using (exists (select 1 from chamados c where c.id = chamado_id));  -- herda a regra de chamados
drop policy if exists ler on anexos;
create policy ler on anexos for select
  using (exists (select 1 from chamados c where c.id = chamado_id));  -- herda a regra de chamados
drop policy if exists ler on notificacoes;
create policy ler on notificacoes for select using (usuario_id = app_liberado_id());
drop policy if exists ler on auditoria_admin;
create policy ler on auditoria_admin for select using (app_admin());

---------------------------------------------------------------- privilégios do usuário da aplicação
revoke all on schema priv from public;
revoke all on all functions in schema public from public;
revoke all on all functions in schema priv from public;
grant usage on schema public to lopex_app;
grant select on usuarios, chamados, atualizacoes, notificacoes, auditoria_admin, anexos to lopex_app;
grant execute on all functions in schema public to lopex_app;
