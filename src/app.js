const dotenv = require("dotenv");
dotenv.config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
// const xssClean = require("xss-clean");
const morgan = require("morgan");
const eventManagementRoutes = require("./modules/event-management/eventManagement.route");
// const { startConsumeQueue, processDLQMessages, purgeOldMessages } = require("./utils/sqs");
// const { MEMBERSHIP_QUEUE, DLQ_QUEUE } = require("./utils/constants");
const { errorHandler } = require("./utils/errorHandler");
const { corsConfig } = require("./config/corsConfig");

const app = express();

// Start SQS Consumer
// startConsumeQueue(MEMBERSHIP_QUEUE);
// processDLQMessages(DLQ_QUEUE);
// purgeOldMessages(MEMBERSHIP_QUEUE);

// 🔹 Security Middleware
app.use(helmet()); // Sets security HTTP headers
app.use(cors({
  origin: corsConfig?.allowedOrigins || ['*'],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'stripe-signature'],
  credentials: true // Important for cookies/auth
}));

// Body parsing middleware for all other routes
app.use(express.json({ limit: '10mb' })); // Parses JSON request body
app.use(express.urlencoded({ extended: true, limit: '10mb' })); // Parses URL-encoded bodies

// app.use(xssClean()); // Prevents cross-site scripting (XSS) attacks
// app.use(mongoSanitize()); // Prevents NoSQL injection attacks
app.use(morgan("combined")); // Logs API requests

// ✅ Rate Limiting Middleware (Applies to All API Requests)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests, please try again later."
    }
  }
});

// Apply rate limiting to all routes
app.use(apiLimiter);

// Routes
app.use('/api/v1/event-management/', eventManagementRoutes);

// Error handling
app.use(errorHandler);

module.exports = app;
