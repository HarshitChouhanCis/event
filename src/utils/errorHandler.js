const logger = require('./logger');

/**
 * Custom application error class
 */
class AppError extends Error {
  /**
   * Create a new application error
   * @param {string} message - Error message
   * @param {number} statusCode - HTTP status code
   * @param {string} errorCode - Application error code
   * @param {Error} originalError - Original error object
   */
  constructor(message, statusCode = 500, errorCode = 'SERVER_ERROR', originalError = null) {
    super(message);
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.code = errorCode;
    this.originalError = originalError;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Function to log errors properly
 * @param {Error} err - Error object
 * @param {Object} req - Express request object (optional)
 */
const errorLogger = (err, req = null) => {
  const logContext = { 
    stack: err.stack,
    errorCode: err.code || err.errorCode || 'UNKNOWN_ERROR',
    statusCode: err.statusCode || 500
  };
  
  // Add request context if available
  if (req) {
    logContext.path = req.path;
    logContext.method = req.method;
    // Safely stringify body to avoid circular references
    try {
      logContext.body = JSON.stringify(req.body);
    } catch (e) {
      logContext.body = '[Could not stringify body]';
    }
  }
  
  // Log the error
  logger.error(`Error: ${err.message}`, logContext);
  
  // If there's an original error, log it too
  if (err.originalError) {
    logger.error(`Original error: ${err.originalError.message}`, {
      stack: err.originalError.stack,
      type: err.originalError.type,
      code: err.originalError.code
    });
  }
};

/**
 * Async handler wrapper to avoid try-catch blocks in route handlers
 * @param {Function} fn - Async function to wrap
 * @returns {Function} Express middleware function
 */
const asyncHandler = fn => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

/**
 * Global error handler middleware
 * @param {Error} err - Error object
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const errorHandler = (err, req, res, next) => {
  // Log error details
  errorLogger(err, req);

  // Default error values
  let statusCode = err.statusCode || 500;
  let errorCode = err.code || err.errorCode || 'SERVER_ERROR';
  let message = err.message || 'Something went wrong';
  
  // Handle different error types
  
  // Express validation errors
  if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    errorCode = 'INVALID_JSON';
    message = 'Invalid JSON in request body';
  }
  
  // Handle standard HTTP errors
  if (err.name === 'HttpError') {
    statusCode = err.statusCode || 500;
    errorCode = `HTTP_${statusCode}_ERROR`;
  }
  
  // Determine if this is a validation error
  const isValidationError = errorCode && (
    errorCode.includes('VALIDATION_ERROR') || 
    err.name === 'ValidationError'
  );
  
  // Handle validation errors
  if (isValidationError) {
    statusCode = 400;
    errorCode = errorCode || 'VALIDATION_ERROR';
  }
  
  // Handle not found errors
  if (errorCode && errorCode.includes('NOT_FOUND')) {
    statusCode = 404;
  }
  
  // Handle unauthorized errors
  if (errorCode && (errorCode.includes('UNAUTHORIZED') || errorCode.includes('UNAUTHENTICATED'))) {
    statusCode = 401;
  }
  
  // Handle forbidden errors
  if (errorCode && errorCode.includes('FORBIDDEN')) {
    statusCode = 403;
  }
  
  // Handle Prisma database errors
  if (err.name === 'PrismaClientKnownRequestError') {
    statusCode = 400;
    
    // Handle specific Prisma error codes
    switch (err.code) {
      case 'P2002':
        message = 'Unique constraint violation';
        errorCode = 'UNIQUE_CONSTRAINT_ERROR';
        break;
      case 'P2025':
        message = 'Record not found';
        errorCode = 'RECORD_NOT_FOUND';
        statusCode = 404;
        break;
      case 'P2023':
        message = 'Invalid ID format';
        errorCode = 'INVALID_ID_FORMAT';
        break;
      default:
        errorCode = 'DATABASE_ERROR';
    }
  }
  
  // Handle Stripe errors
  if (err.type && err.type.startsWith('Stripe')) {
    statusCode = err.statusCode || 400;
    message = err.message;
    
    // Add more specific error code based on stripe error type
    if (err.type === 'StripeCardError') {
      errorCode = 'STRIPE_CARD_ERROR';
    } else if (err.type === 'StripeInvalidRequestError') {
      errorCode = 'STRIPE_INVALID_REQUEST';
    } else if (err.type === 'StripeAPIError') {
      errorCode = 'STRIPE_API_ERROR';
      statusCode = 500; // This is a server error
    } else {
      errorCode = 'STRIPE_ERROR';
    }
  }
  
  // Format all error responses consistently
  const errorResponse = {
    success: false,
    error: {
      message: message,
      code: errorCode,
      status: statusCode
    }
  };

  // Add additional details in development environment
  if (process.env.NODE_ENV === 'development') {
    errorResponse.error.stack = err.stack;
    
    // Include details about the original error if available
    if (err.originalError) {
      errorResponse.error.details = {
        originalMessage: err.originalError.message,
        originalType: err.originalError.type,
        originalCode: err.originalError.code
      };
    }
  }

  // Set appropriate Content-Type for JSON responses
  res.setHeader('Content-Type', 'application/json');
  
  // Send error response with proper status code
  return res.status(statusCode).json(errorResponse);
};

module.exports = {
  AppError,
  asyncHandler,
  errorHandler,
  errorLogger
};
  