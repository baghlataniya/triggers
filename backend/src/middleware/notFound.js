/**
 * Middleware for 404 Not Found handling.
 */
export function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `The requested endpoint does not exist: ${req.method} ${req.originalUrl}`
    }
  });
}
