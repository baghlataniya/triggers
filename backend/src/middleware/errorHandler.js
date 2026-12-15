/**
 * Centralized Express error-handling middleware.
 * Formats errors into a unified TriggerX API response structure.
 * Never exposes stack traces in production responses.
 */
export function errorHandler(err, req, res, next) {
  // If response has already started streaming, delegate to default Express handler
  if (res.headersSent) {
    return next(err);
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const explicitStatus = Number(err.statusCode || err.status);
  let statusCode = res.statusCode !== 200
    ? res.statusCode
    : (Number.isInteger(explicitStatus) && explicitStatus >= 400 && explicitStatus < 600 ? explicitStatus : 500);
  let code = 'INTERNAL_SERVER_ERROR';
  let message = err.message || 'An unexpected server error occurred.';

  let details = undefined;

  // Handle Mongoose / MongoDB CastError (invalid ObjectId)
  if (err.name === 'CastError' && err.kind === 'ObjectId') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = `Invalid ID parameter "${err.value}": Must be a 24-character hexadecimal ObjectId string.`;
  }

  // Handle Mongoose ValidationError
  else if (err.name === 'ValidationError') {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    const fieldMessages = Object.values(err.errors).map((e) => e.message);
    message = fieldMessages.join('; ') || 'Validation failed for submitted data.';
    details = Object.keys(err.errors).map((key) => ({
      field: key,
      message: err.errors[key].message
    }));
  }

  // Handle JSON parse error (SyntaxError from express.json)
  else if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    code = 'MALFORMED_JSON';
    message = 'Malformed JSON payload in request body.';
  }

  // Handle custom AppError if attached
  else if (err.code && typeof err.code === 'string') {
    code = err.code;
  }

  // Log error safely (redact stack traces in production response; structured JSON log in prod)
  if (!isProduction) {
    console.error(`[API Error] [${req.method} ${req.originalUrl}] Status: ${statusCode} Code: ${code} - ${err.message}`);
    if (err.stack) {
      console.error(err.stack);
    }
  } else {
    console.error(JSON.stringify({
      level: 'error',
      at: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      statusCode,
      code,
      message: String(message).slice(0, 300)
    }));
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {})
    }
  });
}
