const { sendMessage, receiveMessage, deleteMessage } = require('../utils/sqs');
const logger = require('../utils/logger');
const { isUniqueIdValid } = require('../utils/redisServiceStore');
const { PAYMENT_QUEUE } = require('../utils/constants');

/**
 * Send a payment request event to the Payment service via SQS
 * @param {Object} data - Payment request details
 * @param {number} data.userId
 * @param {number} data.amount
 * @param {Object} data.cardDetails
 * @param {number} data.bookingId
 * @param {number} data.ticketId
 * @param {number} data.quantity
 * @returns {Promise<Object>} - SQS send result
 */
const sendPaymentRequest = async ({ userId, amount, cardDetails, bookingId, ticketId, quantity }) => {
    try {
        const msgId = `pay-${bookingId}`; // Unique message ID, e.g., pay-1234

        const message = {
            msgId,
            action: 'initiate_payment',
            timestamp: new Date().toISOString(),
            payload: {
                userId,
                amount,
                cardDetails,
                bookingId,
                ticketId,
                quantity
            },
            callbackQueue: PAYMENT_QUEUE
        };

        const result = await sendMessage(PAYMENT_QUEUE, message);
        logger.info(`Sent payment request for bookingId: ${bookingId}`);
        return result;
    } catch (error) {
        logger.error(`Error sending payment request: ${error.message}`, { stack: error.stack });
        throw error;
    }
};

/**
 * Poll for a response from the Payment service based on bookingId
 * @param {number|string} bookingId - Booking ID to match in the response
 * @param {number} timeoutMs - Max time to wait for a response (ms)
 * @returns {Promise<Object|null>} - Response payload or null on timeout
 */
const receivePaymentResponse = async (bookingId, timeoutMs = 30000) => {
    const msgId = `pay-${bookingId}`;
    const startTime = Date.now();

    while ((Date.now() - startTime) < timeoutMs) {
        try {
            if (!(await isUniqueIdValid(msgId))) {
                logger.warn(`Message ID ${msgId} is no longer valid, stopping polling`);
                return null;
            }

            const message = await receiveMessage(PAYMENT_QUEUE);
            if (message) {
                const messageBody = JSON.parse(message.Body);

                if (messageBody.payload?.bookingId === bookingId) {
                    await deleteMessage(PAYMENT_QUEUE, message.ReceiptHandle);
                    logger.info(`Received payment response for bookingId: ${bookingId}`);
                    return messageBody.payload;
                }
            }

            await new Promise(resolve => setTimeout(resolve, 500));
        } catch (error) {
            logger.error(`Error receiving payment response: ${error.message}`, { stack: error.stack });
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }

    logger.warn(`Timeout waiting for payment response for bookingId: ${bookingId}`);
    return null;
};

module.exports = {
    sendPaymentRequest,
    receivePaymentResponse
};
