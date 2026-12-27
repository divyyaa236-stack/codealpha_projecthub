const { z } = require('zod');

const uuid = z.string().uuid();
const projectCreate = z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(2000).optional() }).strict();
const projectUpdate = z.object({ name: z.string().trim().min(2).max(120).optional(), description: z.string().trim().max(2000).nullable().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required');
const profileUpdate = z.object({ display_name: z.string().trim().min(1).max(80).optional(), avatar_url: z.preprocess(value => value === '' ? null : value, z.string().url().max(2048).nullable().optional()) }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required');
const roleUpdate = z.object({ role: z.enum(['admin', 'member']) }).strict();
const invitationCreate = z.object({ email: z.string().trim().email().max(254) }).strict();
const invitationAccept = z.object({ token: z.string().trim().min(20).max(512) }).strict();
const columnCreate = z.object({ board_id: uuid.optional(), name: z.string().trim().min(1).max(80), position: z.number().int().min(0).max(1000).optional() }).strict();
const columnUpdate = z.object({ name: z.string().trim().min(1).max(80) }).strict();
const taskCreate = z.object({ column_id: uuid, title: z.string().trim().min(1).max(200), description: z.string().trim().max(5000).optional(), priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(), status: z.enum(['todo', 'in_progress', 'completed']).optional(), due_date: z.string().datetime().nullable().optional(), assignee_id: uuid.nullable().optional() }).strict();
const taskUpdate = z.object({ column_id: uuid.optional(), title: z.string().trim().min(1).max(200).optional(), description: z.string().trim().max(5000).nullable().optional(), priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(), status: z.enum(['todo', 'in_progress', 'completed']).optional(), due_date: z.string().datetime().nullable().optional(), assignee_id: uuid.nullable().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required');
const commentCreate = z.object({ content: z.string().trim().min(1).max(5000) }).strict();
const taskReorder = z.object({
  items: z.array(z.object({
    taskId: uuid,
    columnId: uuid,
    position: z.number().int().min(0).max(10000),
  }).strict()).min(1).max(200),
}).strict();
const columnReorder = z.object({
  items: z.array(z.object({
    columnId: uuid,
    position: z.number().int().min(0).max(1000),
  }).strict()).min(1).max(100),
}).strict();

function validateParams(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid route parameters', details: result.error.flatten() } });
    req.params = result.data;
    next();
  };
}

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid request data', details: result.error.flatten() } });
    req.body = result.data;
    next();
  };
}

module.exports = { uuid, projectCreate, projectUpdate, profileUpdate, roleUpdate, invitationCreate, invitationAccept, columnCreate, columnUpdate, taskCreate, taskUpdate, commentCreate, taskReorder, columnReorder, validate, validateParams };
