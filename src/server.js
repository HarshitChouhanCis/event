
const app = require("./app");
const logger = require("./utils/logger");
const { AppError } = require("./utils/errorHandler");

const PORT = process.env.PORT || 5001;


app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to the Events Management API",
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({
      success: true,
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
  });
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
    console.log('error: ', error);
  logger.error('UNCAUGHT EXCEPTION! 💥 Shutting down...', {
    message: error.message,
    stack: error.stack
  });
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (error) => {
    console.log('error: ', error);
  logger.error('UNHANDLED REJECTION! 💥 Shutting down...', {
    message: error.message,
    stack: error.stack
  });
  process.exit(1);
});


// Catch-all for 404 errors (Route not found)
app.use((req, res, next) => {
  logger.warn(`Route not found: ${req.method} ${req.originalUrl}`);
  const error = new AppError(`Route not found: ${req.originalUrl}`, 404, 'ROUTE_NOT_FOUND');
  next(error);
});

app.listen(PORT, async () => {
  logger.info(`Server is running on port ${PORT}`);
});
