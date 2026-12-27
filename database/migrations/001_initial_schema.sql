create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  avatar_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  description text check (description is null or char_length(description) <= 2000),
  owner_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.project_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  invited_email text not null,
  token_hash text not null unique check (char_length(token_hash) = 64),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (accepted_at is null or accepted_by is not null)
);

create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80), position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  unique (id, project_id)
);

create table if not exists public.columns (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  board_id uuid not null references public.boards(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80), position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  unique (board_id, position),
  foreign key (board_id, project_id) references public.boards(id, project_id) deferrable initially deferred,
  unique (id, project_id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  board_id uuid not null references public.boards(id) on delete cascade,
  column_id uuid not null references public.columns(id) on delete restrict,
  creator_id uuid not null references auth.users(id), assignee_id uuid,
  title text not null check (char_length(title) between 1 and 200), description text check (description is null or char_length(description) <= 5000),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')), status text not null default 'todo' check (status in ('todo','in_progress','completed')),
  due_date timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (project_id, assignee_id) references public.project_members(project_id, user_id) on delete set null (assignee_id) deferrable initially deferred,
  foreign key (board_id, project_id) references public.boards(id, project_id) deferrable initially deferred,
  foreign key (column_id, project_id) references public.columns(id, project_id) deferrable initially deferred,
  unique (id, project_id)
);

alter table public.tasks drop constraint if exists tasks_project_id_assignee_id_fkey;
alter table public.tasks drop constraint if exists tasks_project_assignee_fkey;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_project_assignee_fkey'
      and conrelid = 'public.tasks'::regclass
  ) then
    alter table public.tasks
      add constraint tasks_project_assignee_fkey
      foreign key (project_id, assignee_id)
      references public.project_members(project_id, user_id)
      on delete set null (assignee_id)
      deferrable initially deferred;
  end if;
end $$;

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade, author_id uuid not null references auth.users(id),
  content text not null check (char_length(content) between 1 and 5000), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (task_id, project_id) references public.tasks(id, project_id) deferrable initially deferred
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(), recipient_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade, title text not null, body text, read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references auth.users(id), project_id uuid references public.projects(id) on delete set null,
  action text not null, target_type text not null, target_id text, created_at timestamptz not null default now()
);

create unique index if not exists boards_id_project_unique on public.boards(id, project_id);
create unique index if not exists columns_id_project_unique on public.columns(id, project_id);
create unique index if not exists tasks_id_project_unique on public.tasks(id, project_id);
create unique index if not exists projects_one_owner_per_project on public.project_members(project_id) where role = 'owner';
create index if not exists project_members_user_idx on public.project_members(user_id);
create index if not exists tasks_project_created_idx on public.tasks(project_id, created_at desc);
create index if not exists tasks_column_idx on public.tasks(column_id);
create index if not exists comments_task_created_idx on public.comments(task_id, created_at);
create index if not exists invitations_hash_idx on public.project_invitations(token_hash);
create index if not exists notifications_recipient_idx on public.notifications(recipient_id, created_at desc);

alter table public.boards add column if not exists position integer not null default 0;
alter table public.boards drop constraint if exists boards_project_position_unique;
create unique index if not exists boards_project_position_unique on public.boards(project_id, position);

create or replace function public.is_project_member(p_project_id uuid)
returns boolean language sql security definer set search_path='' as $$
  select exists(
    select 1 from public.project_members
    where project_id=p_project_id and user_id=auth.uid()
  );
$$;

create or replace function public.project_role(p_project_id uuid)
returns text language sql security definer set search_path='' as $$
  select role from public.project_members
  where project_id=p_project_id and user_id=auth.uid();
$$;

create or replace function public.create_project(p_name text, p_description text default null)
returns public.projects language plpgsql security definer set search_path='' as $$
declare v_project public.projects; v_board uuid;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end;
  if char_length(p_name) not between 2 and 120 then raise exception 'INVALID_PROJECT_NAME'; end;
  if p_description is not null and char_length(p_description) > 2000 then raise exception 'INVALID_PROJECT_DESCRIPTION'; end;
  insert into public.projects(name,description,owner_id) values(p_name,p_description,auth.uid()) returning * into v_project;
  insert into public.project_members(project_id,user_id,role) values(v_project.id,auth.uid(),'owner');
  insert into public.boards(project_id,name,position) values(v_project.id,'Main Board',0) returning id into v_board;
  insert into public.columns(project_id,board_id,name,position) values
    (v_project.id,v_board,'To Do',0),(v_project.id,v_board,'In Progress',1),(v_project.id,v_board,'Completed',2);
  return v_project;
end;
$$;

create or replace function public.accept_project_invitation_by_hash(p_token_hash text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_inv public.project_invitations;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end;
  select * into v_inv from public.project_invitations
    where token_hash=p_token_hash and accepted_at is null and expires_at > now()
    for update;
  if v_inv.id is null then raise exception 'INVALID_INVITATION'; end;
  if lower(v_inv.invited_email) <> lower((select email from auth.users where id=auth.uid())) then raise exception 'INVITATION_ACCOUNT_MISMATCH'; end;
  insert into public.project_members(project_id,user_id,role) values(v_inv.project_id,auth.uid(),'member') on conflict do nothing;
  update public.project_invitations set accepted_at=now(), accepted_by=auth.uid() where id=v_inv.id;
  return v_inv.project_id;
end;
$$;

create or replace function public.accept_project_invitation(p_invitation_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_inv public.project_invitations;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end;
  select * into v_inv from public.project_invitations where id=p_invitation_id for update;
  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.expires_at <= now() then raise exception 'INVALID_INVITATION'; end;
  if lower(v_inv.invited_email) <> lower((select email from auth.users where id=auth.uid())) then raise exception 'INVITATION_ACCOUNT_MISMATCH'; end;
  insert into public.project_members(project_id,user_id,role) values(v_inv.project_id,auth.uid(),'member') on conflict do nothing;
  update public.project_invitations set accepted_at=now(), accepted_by=auth.uid() where id=p_invitation_id;
  return v_inv.project_id;
end;
$$;

create or replace function public.enforce_project_owner()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='INSERT' and auth.uid() is not null and new.owner_id <> auth.uid() then
    raise exception 'INVALID_PROJECT_OWNER';
  end if;
  if tg_op='UPDATE' and new.owner_id is distinct from old.owner_id then
    raise exception 'PROJECT_OWNER_CHANGE_REQUIRES_TRANSFER';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_project_owner_trigger on public.projects;
create trigger enforce_project_owner_trigger
before insert or update on public.projects
for each row execute function public.enforce_project_owner();

create or replace function public.enforce_project_membership_owner()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.role='owner' and new.role is distinct from 'owner' then
      raise exception 'PROJECT_OWNER_MEMBERSHIP_CANNOT_BE_DEMOTED';
    end if;
    if new.role='owner' and old.role is distinct from 'owner' then
      raise exception 'OWNER_ROLE_REQUIRES_TRANSFER';
    end if;
  elsif tg_op='DELETE' then
    if old.role='owner' then raise exception 'PROJECT_OWNER_MEMBERSHIP_CANNOT_BE_REMOVED'; end if;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists enforce_project_membership_owner_trigger on public.project_members;
create trigger enforce_project_membership_owner_trigger
before update or delete on public.project_members
for each row execute function public.enforce_project_membership_owner();

create or replace function public.enforce_task_update_permissions()
returns trigger language plpgsql security invoker set search_path='' as $$
declare v_role text;
begin
  if new.id is distinct from old.id
     or new.project_id is distinct from old.project_id
     or new.board_id is distinct from old.board_id
     or new.creator_id is distinct from old.creator_id then
    raise exception 'TASK_RELATIONSHIPS_AND_CREATOR_ARE_IMMUTABLE';
  end if;
  if not exists (
    select 1 from public.columns c
    where c.id=new.column_id
      and c.project_id=new.project_id
      and c.board_id=new.board_id
  ) then
    raise exception 'INVALID_TASK_COLUMN';
  end if;

  select role into v_role from public.project_members
  where project_id=new.project_id and user_id=auth.uid();

  if v_role='member' then
    if old.assignee_id is distinct from auth.uid() then
      raise exception 'MEMBERS_CAN_ONLY_UPDATE_ASSIGNED_TASKS';
    end if;
    if new.assignee_id is distinct from old.assignee_id then
      raise exception 'MEMBERS_CANNOT_REASSIGN_TASKS';
    end if;
  elsif v_role not in ('owner','admin') then
    raise exception 'TASK_UPDATE_NOT_AUTHORIZED';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_task_update_permissions_trigger on public.tasks;
create trigger enforce_task_update_permissions_trigger
before update on public.tasks
for each row execute function public.enforce_task_update_permissions();

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invitations enable row level security;
alter table public.boards enable row level security;
alter table public.columns enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_select_project_members" on public.profiles;
drop policy if exists "projects_select_member" on public.projects;
drop policy if exists "projects_insert_owner" on public.projects;
drop policy if exists "projects_update_admin" on public.projects;
drop policy if exists "projects_delete_owner" on public.projects;
drop policy if exists "members_select_member" on public.project_members;
drop policy if exists "members_insert_owner_admin" on public.project_members;
drop policy if exists "members_update_owner" on public.project_members;
drop policy if exists "members_delete_authorized" on public.project_members;
drop policy if exists "invitations_select_admin" on public.project_invitations;
drop policy if exists "invitations_insert_admin" on public.project_invitations;
drop policy if exists "invitations_update_admin" on public.project_invitations;
drop policy if exists "invitations_delete_admin" on public.project_invitations;
drop policy if exists "boards_select_member" on public.boards;
drop policy if exists "boards_manage_admin" on public.boards;
drop policy if exists "columns_select_member" on public.columns;
drop policy if exists "columns_manage_admin" on public.columns;
drop policy if exists "tasks_select_member" on public.tasks;
drop policy if exists "tasks_insert_member" on public.tasks;
drop policy if exists "tasks_update_authorized" on public.tasks;
drop policy if exists "tasks_delete_authorized" on public.tasks;
drop policy if exists "comments_select_member" on public.comments;
drop policy if exists "comments_insert_member" on public.comments;
drop policy if exists "comments_update_author" on public.comments;
drop policy if exists "comments_delete_authorized" on public.comments;
drop policy if exists "notifications_own" on public.notifications;
drop policy if exists "notifications_select_own" on public.notifications;
drop policy if exists "notifications_update_read_own" on public.notifications;
drop policy if exists "audit_read_member" on public.audit_logs;

create policy "profiles_select_own" on public.profiles for select using (id=auth.uid());
create policy "profiles_select_project_members" on public.profiles for select using (
  exists (
    select 1
    from public.project_members own_member
    join public.project_members target_member using (project_id)
    where own_member.user_id=auth.uid()
      and target_member.user_id=profiles.id
  )
);
create policy "profiles_insert_own" on public.profiles for insert with check (id=auth.uid());
create policy "profiles_update_own" on public.profiles for update using (id=auth.uid()) with check (id=auth.uid());

create policy "projects_select_member" on public.projects for select using (is_project_member(id));
create policy "projects_insert_owner" on public.projects for insert with check (false);
create policy "projects_update_admin" on public.projects for update using (project_role(id) in ('owner','admin'));
create policy "projects_delete_owner" on public.projects for delete using (project_role(id)='owner');

create policy "members_select_member" on public.project_members for select using (is_project_member(project_id));
create policy "members_insert_owner_admin" on public.project_members for insert with check (
  role != 'owner'
  and project_role(project_id) in ('owner','admin')
);
create policy "members_update_owner" on public.project_members for update using (
  project_role(project_id)='owner'
  and role!='owner'
) with check (
  project_role(project_id)='owner'
  and role!='owner'
);
create policy "members_delete_authorized" on public.project_members for delete using (
  role!='owner'
  and (project_role(project_id)='owner' or
       (project_role(project_id)='admin' and role='member'))
);

create policy "invitations_select_admin" on public.project_invitations for select using (project_role(project_id) in ('owner','admin'));
create policy "invitations_insert_admin" on public.project_invitations for insert with check (project_role(project_id) in ('owner','admin'));
create policy "invitations_update_admin" on public.project_invitations for update using (project_role(project_id) in ('owner','admin'));
create policy "invitations_delete_admin" on public.project_invitations for delete using (project_role(project_id) in ('owner','admin'));

create policy "boards_select_member" on public.boards for select using (is_project_member(project_id));
create policy "boards_manage_admin" on public.boards for all using (project_role(project_id) in ('owner','admin')) with check (project_role(project_id) in ('owner','admin'));
create policy "columns_select_member" on public.columns for select using (is_project_member(project_id));
create policy "columns_manage_admin" on public.columns for all using (project_role(project_id) in ('owner','admin')) with check (project_role(project_id) in ('owner','admin'));
create policy "tasks_select_member" on public.tasks for select using (is_project_member(project_id));
create policy "tasks_insert_member" on public.tasks for insert with check (
  is_project_member(project_id) and creator_id=auth.uid()
);
create policy "tasks_update_authorized" on public.tasks for update using (
  project_role(project_id) in ('owner','admin')
  or assignee_id=auth.uid()
) with check (
  project_role(project_id) in ('owner','admin')
  or assignee_id=auth.uid()
);
create policy "tasks_delete_authorized" on public.tasks for delete using (
  project_role(project_id) in ('owner','admin')
);
create policy "comments_select_member" on public.comments for select using (is_project_member(project_id));
create policy "comments_insert_member" on public.comments for insert with check (is_project_member(project_id) and author_id=auth.uid());
create policy "comments_update_author" on public.comments for update using (
  author_id=auth.uid() and is_project_member(project_id)
) with check (
  author_id=auth.uid()
  and is_project_member(project_id)
  and exists (
    select 1 from public.tasks t
    where t.id=comments.task_id and t.project_id=comments.project_id
  )
);
create policy "comments_delete_authorized" on public.comments for delete using (author_id=auth.uid() or project_role(project_id) in ('owner','admin'));
create policy "notifications_select_own" on public.notifications for select using (recipient_id=auth.uid());
create policy "notifications_update_read_own" on public.notifications for update
  using (recipient_id=auth.uid()) with check (recipient_id=auth.uid());
create policy "audit_read_member" on public.audit_logs for select using (is_project_member(project_id));

revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.profiles to service_role;

revoke all on public.projects from anon, authenticated;
grant select, update, delete on public.projects to authenticated;

revoke all on public.project_members from anon, authenticated;
grant select, insert, update, delete on public.project_members to authenticated;

revoke all on public.project_invitations from anon, authenticated;
grant select, insert, update, delete on public.project_invitations to authenticated;

revoke all on public.boards from anon, authenticated;
grant select, insert, update, delete on public.boards to authenticated;

revoke all on public.columns from anon, authenticated;
grant select, insert, update, delete on public.columns to authenticated;

revoke all on public.tasks from anon, authenticated;
grant select, insert, update, delete on public.tasks to authenticated;

revoke all on public.comments from anon, authenticated;
grant select, insert, update, delete on public.comments to authenticated;

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke update, delete, truncate on public.notifications from service_role;
grant select, insert on public.notifications to service_role;

revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;
revoke update, delete, truncate on public.audit_logs from service_role;
grant insert on public.audit_logs to service_role;

revoke all on function public.is_project_member(uuid) from public, anon;
grant execute on function public.is_project_member(uuid) to authenticated;

revoke all on function public.project_role(uuid) from public, anon;
grant execute on function public.project_role(uuid) to authenticated;

revoke all on function public.create_project(text, text) from public, anon;
grant execute on function public.create_project(text, text) to authenticated;

revoke all on function public.accept_project_invitation_by_hash(text) from public, anon;
grant execute on function public.accept_project_invitation_by_hash(text) to authenticated;

revoke all on function public.accept_project_invitation(uuid) from public, anon, authenticated;

revoke all on function public.enforce_project_owner() from public, anon, authenticated;
revoke all on function public.enforce_project_membership_owner() from public, anon, authenticated;
revoke all on function public.enforce_task_update_permissions() from public, anon, authenticated;
