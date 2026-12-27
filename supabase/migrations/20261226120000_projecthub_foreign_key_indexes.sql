-- Foreign-key indexes for ProjectHub list/detail queries.
create index if not exists idx_project_members_project_id on public.project_members(project_id);
create index if not exists idx_project_members_user_id on public.project_members(user_id);

create index if not exists idx_project_invitations_project_id on public.project_invitations(project_id);
create index if not exists idx_project_invitations_invited_email on public.project_invitations(invited_email);

create index if not exists idx_boards_project_id on public.boards(project_id);
create index if not exists idx_columns_project_id on public.columns(project_id);
create index if not exists idx_columns_board_id on public.columns(board_id);

create index if not exists idx_tasks_project_id on public.tasks(project_id);
create index if not exists idx_tasks_board_id on public.tasks(board_id);
create index if not exists idx_tasks_column_id on public.tasks(column_id);
create index if not exists idx_tasks_creator_id on public.tasks(creator_id);
create index if not exists idx_tasks_assignee_id on public.tasks(assignee_id);

create index if not exists idx_comments_project_id on public.comments(project_id);
create index if not exists idx_comments_task_id on public.comments(task_id);
create index if not exists idx_comments_author_id on public.comments(author_id);

create index if not exists idx_notifications_recipient_id on public.notifications(recipient_id);
create index if not exists idx_notifications_project_id on public.notifications(project_id);

create index if not exists idx_audit_logs_project_id on public.audit_logs(project_id);
create index if not exists idx_audit_logs_actor_id on public.audit_logs(actor_id);
