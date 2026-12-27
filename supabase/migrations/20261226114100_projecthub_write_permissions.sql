-- ProjectHub write permissions; all policies remain scoped by auth.uid() or project membership.

alter table public.profiles enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;
alter table public.tasks enable row level security;
alter table public.columns enable row level security;
alter table public.boards enable row level security;
alter table public.project_invitations enable row level security;
alter table public.project_members enable row level security;
alter table public.audit_logs enable row level security;

-- Profile self-service writes used by registration and profile updates.
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Comments: members insert as themselves; authors update; authors or project admins delete.
drop policy if exists "comments_insert_member" on public.comments;
create policy "comments_insert_member" on public.comments
  for insert to authenticated
  with check (is_project_member(project_id) and author_id = auth.uid());

drop policy if exists "comments_update_author" on public.comments;
create policy "comments_update_author" on public.comments
  for update to authenticated
  using (author_id = auth.uid() and is_project_member(project_id))
  with check (author_id = auth.uid() and is_project_member(project_id));

drop policy if exists "comments_delete_authorized" on public.comments;
create policy "comments_delete_authorized" on public.comments
  for delete to authenticated
  using (author_id = auth.uid() or project_role(project_id) in ('owner','admin'));

-- Tasks: project members create; owners/admins or assignees update; owners/admins delete.
drop policy if exists "tasks_insert_member" on public.tasks;
create policy "tasks_insert_member" on public.tasks
  for insert to authenticated
  with check (is_project_member(project_id) and creator_id = auth.uid());

drop policy if exists "tasks_update_authorized" on public.tasks;
create policy "tasks_update_authorized" on public.tasks
  for update to authenticated
  using (project_role(project_id) in ('owner','admin') or assignee_id = auth.uid())
  with check (project_role(project_id) in ('owner','admin') or assignee_id = auth.uid());

drop policy if exists "tasks_delete_authorized" on public.tasks;
create policy "tasks_delete_authorized" on public.tasks
  for delete to authenticated
  using (project_role(project_id) in ('owner','admin'));

-- Columns: owners/admins manage all writes.
drop policy if exists "columns_manage_admin" on public.columns;
create policy "columns_manage_admin" on public.columns
  for all to authenticated
  using (project_role(project_id) in ('owner','admin'))
  with check (project_role(project_id) in ('owner','admin'));

-- Boards: owners/admins manage all writes.
drop policy if exists "boards_manage_admin" on public.boards;
create policy "boards_manage_admin" on public.boards
  for all to authenticated
  using (project_role(project_id) in ('owner','admin'))
  with check (project_role(project_id) in ('owner','admin'));

-- Project invitations: only owners/admins can manage invitations.
drop policy if exists "invitations_insert_admin" on public.project_invitations;
create policy "invitations_insert_admin" on public.project_invitations
  for insert to authenticated
  with check (project_role(project_id) in ('owner','admin'));

drop policy if exists "invitations_update_admin" on public.project_invitations;
create policy "invitations_update_admin" on public.project_invitations
  for update to authenticated
  using (project_role(project_id) in ('owner','admin'))
  with check (project_role(project_id) in ('owner','admin'));

drop policy if exists "invitations_delete_admin" on public.project_invitations;
create policy "invitations_delete_admin" on public.project_invitations
  for delete to authenticated
  using (project_role(project_id) in ('owner','admin'));

-- Project membership: owners/admins manage writes according to existing roles.
drop policy if exists "members_insert_owner_admin" on public.project_members;
create policy "members_insert_owner_admin" on public.project_members
  for insert to authenticated
  with check (role != 'owner' and project_role(project_id) in ('owner','admin'));

drop policy if exists "members_update_owner" on public.project_members;
create policy "members_update_owner" on public.project_members
  for update to authenticated
  using (project_role(project_id) = 'owner' and role != 'owner')
  with check (project_role(project_id) = 'owner' and role != 'owner');

drop policy if exists "members_delete_authorized" on public.project_members;
create policy "members_delete_authorized" on public.project_members
  for delete to authenticated
  using (role != 'owner' and (project_role(project_id) = 'owner' or
       (project_role(project_id) = 'admin' and role = 'member')));

-- Notifications: recipient-only updates; app/service-role inserts remain separate.
drop policy if exists "notifications_update_read_own" on public.notifications;
create policy "notifications_update_read_own" on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- Audit insert is scoped to the authenticated project member.
drop policy if exists "audit_insert_member" on public.audit_logs;
create policy "audit_insert_member" on public.audit_logs
  for insert to authenticated
  with check (is_project_member(project_id) and actor_id = auth.uid());

-- Grants required for profile and app user writes.
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.project_members to authenticated;
grant select, insert, update, delete on public.project_invitations to authenticated;
grant select, insert, update, delete on public.boards to authenticated;
grant select, insert, update, delete on public.columns to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.comments to authenticated;
grant select, update (read_at) on public.notifications to authenticated;

-- Service-role writes used for audit and notification delivery.
grant insert on public.audit_logs to service_role;
grant select, insert on public.notifications to service_role;
