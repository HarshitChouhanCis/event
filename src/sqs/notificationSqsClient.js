const { sendMessage } = require('../utils/sqs');
const logger = require('../utils/logger');
const { NOTIFICATION_QUEUE } = require('../utils/constants');

/**
 * Send an email notification message to the Notification Service via SQS
 * @param {Object} data - Email payload
 * @param {string} data.to - Recipient email
 * @param {string} data.subject - Email subject
 * @param {string} data.template - Template name (e.g., 'booking_confirmation')
 * @param {Object} data.data - Dynamic data for template rendering
 * @param {string|number} data.bookingId - For unique message ID generation
 * @returns {Promise<Object>} - SQS send result
 */
const sendEmailNotification = async ({ to, subject, template, data, bookingId }) => {
    try {
        const msgId = `email-booking-${bookingId}`;

        const message = {
            msgId,
            action: 'send_email',
            timestamp: new Date().toISOString(),
            payload: {
                to,
                subject,
                template,
                data
            },
            callbackQueue: NOTIFICATION_QUEUE
        };

        const result = await sendMessage(NOTIFICATION_QUEUE, message);
        logger.info(`Email notification queued for bookingId: ${bookingId}`);
        return result;
    } catch (error) {
        logger.error(`Error sending email notification: ${error.message}`, { stack: error.stack });
        throw error;
    }
};

module.exports = {
    sendEmailNotification
};
