-- Add position column to tasks for persisted card ordering within lists
alter table public.tasks
  add column if not exists position integer not null default 0 check (position >= 0);

create index if not exists idx_tasks_column_position
  on public.tasks (column_id, position, created_at);
