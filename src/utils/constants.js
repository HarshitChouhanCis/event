const QUEUE_URL = process.env.QUEUE_URL || 'http://localhost:4566';
const MEMBERSHIP_QUEUE = process.env.MEMBERSHIP_QUEUE || 'MEMBERSHIP_QUEUE.fifo';
const DLQ_QUEUE = process.env.DLQ_QUEUE || 'MEMBERSHIP_DEAD_LETTER_QUEUE.fifo';
const AUTH_QUEUE = process.env.AUTH_QUEUE || 'AUTH_QUEUE.fifo';
const PAYMENT_QUEUE = process.env.PAYMENT_QUEUE || 'PAYMENT_QUEUE.fifo';

module.exports = {
    QUEUE_URL,
    MEMBERSHIP_QUEUE,
    DLQ_QUEUE,
    AUTH_QUEUE,
    PAYMENT_QUEUE
};