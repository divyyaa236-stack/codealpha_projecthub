# API

All JSON responses use `{ "success": boolean, "data": ..., "error": ... }`. Protected endpoints require `Authorization: Bearer <Supabase access token>`.

## Authentication
- `POST /api/auth/register` — create account; body: `{ email, password, display_name? }`
- `POST /api/auth/login` — body: `{ email, password }`
- `POST /api/auth/logout` — revoke current session
- `GET /api/auth/session` — verify session
- `POST /api/auth/password-recovery` — body: `{ email }`
- `GET/PATCH /api/auth/profile` — view/update own profile

## Projects
- `GET/POST /api/projects`
- `GET/PATCH/DELETE /api/projects/:projectId`

## Members and invitations
- `GET /api/projects/:projectId/members`
- `PATCH /api/projects/:projectId/members/:targetId/role` — owner only
- `DELETE /api/projects/:projectId/members/:targetId`
- `POST /api/projects/:projectId/invitations` — owner/admin
- `POST /api/projects/invitations/accept` — body: `{ token }`

## Boards and tasks
- `GET /api/projects/:projectId/boards`
- `POST /api/projects/:projectId/columns` — owner/admin
- `GET/POST /api/projects/:projectId/tasks`
- `PATCH/DELETE /api/projects/:projectId/tasks/:taskId`

## Comments
- `GET/POST /api/projects/:projectId/tasks/:taskId/comments`
- `PATCH/DELETE /api/projects/:projectId/comments/:commentId`

## WebSocket

Connect to `/ws?token=<access-token>`. Send `{ "type":"subscribe", "projectId":"<uuid>" }`, or `unsubscribe`. Origin and project membership are enforced. Messages are JSON, size limited, and rate limited.
