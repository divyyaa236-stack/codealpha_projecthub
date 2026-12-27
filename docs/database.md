# Database schema

- `profiles`: one Supabase Auth user, selectable/updateable only by the owner
- `projects`: exactly one owner via `owner_id` and a unique owner membership
- `project_members`: composite project/user key and owner/admin/member role
- `project_invitations`: hashed token, expiry, acceptance fields
- `boards`: project boards
- `columns`: board and project columns with position
- `tasks`: project/board/column consistency and member-only assignees
- `comments`: task/project consistency and author
- `notifications`: intended recipient only
- `audit_logs`: append-only in application policy

Deletion uses project cascades for derived project data, while task deletion is restricted; users are cascade-linked only where appropriate. Composite foreign keys enforce task, column, board and comment project consistency. RLS is enabled on every table.
