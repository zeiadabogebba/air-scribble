// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) console.error(err);
  if (res.headersSent) return res.end();
  const message = err.isOperational ? err.message : 'Something went wrong. Please try again.';
  return res.status(statusCode).render('error', { statusCode, message });
};

module.exports = errorHandler;
