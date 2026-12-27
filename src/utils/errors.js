class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function errorHandler(error, req, res, next) {
  const status = error.statusCode || 500;
  const publicMessage = status >= 500 ? 'An unexpected error occurred' : error.message;
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error('Request failed:', {
      method: req.method,
      path: req.path,
      code: typeof error.code === 'string' ? error.code : 'INTERNAL_ERROR',
    });
  }
  res.status(status).json({
    success: false,
    error: { code: error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'), message: publicMessage },
  });
}

module.exports = { AppError, asyncRoute, errorHandler };
