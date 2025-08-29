const AWS = require('aws-sdk');
const { QUEUE_URL } = require('./constants');
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID || 'test';
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY || 'test';
const crypto = require('crypto');

const sqs = new AWS.SQS({
    endpoint: QUEUE_URL,
    region: AWS_REGION,
    credentials: {
        accessKeyId: AWS_ACCESS_KEY_ID,
        secretAccessKey: AWS_SECRET_ACCESS_KEY
    }
});
const queueUrlCache = {}; // ensureQueueExists frequently calls sqs.getQueueUrl

const sendMessage = async (queueUrlOrName, message) => {
    // Handle undefined queue URL/name
    if (!queueUrlOrName) {
        console.error('Queue URL or name is undefined');
        throw new Error('Queue URL or name is undefined');
    }
    
    let queueUrl = queueUrlOrName;
    
    // Check if the parameter is a queue name rather than a URL
    if (!queueUrlOrName.startsWith('http')) {
        // Ensure queue exists before sending message
        const resolvedQueueUrl = await createQueueIfNotExists(queueUrlOrName);
        if (resolvedQueueUrl) {
            queueUrl = resolvedQueueUrl;
        } else {
            queueUrl = `${QUEUE_URL}/${queueUrlOrName}`;
        }
    }
    
    const params = {
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(message)
    };

    // Add MessageGroupId and MessageDeduplicationId for FIFO queues
    if (queueUrl.endsWith('.fifo')) {
        const msgId = message.msgId || crypto.randomUUID();
        params.MessageGroupId = msgId;
        params.MessageDeduplicationId = msgId;
    }

    try {
        const result = await sqs.sendMessage(params).promise();
        console.log(`Send message to: ${queueUrl}`, message);

        return result;
    } catch (error) {
        console.error('Error sending message:', error);
        throw error;
    }
};

// Create a queue if it doesn't exist
const createQueueIfNotExists = async (queueName) => {
    try {
        // First check if queue exists
        try {
            const queueData = await sqs.getQueueUrl({ QueueName: queueName }).promise();
            queueUrlCache[queueName] = queueData.QueueUrl;
            return queueData.QueueUrl;
        } catch (error) {
            // Queue doesn't exist, create it
            if (error.code === 'AWS.SimpleQueueService.NonExistentQueue') {
                console.log(`Queue ${queueName} doesn't exist. Creating it...`);
                const createParams = {
                    QueueName: queueName,
                    Attributes: {
                        DelaySeconds: '0',
                        MessageRetentionPeriod: '86400', // 24 hours
                    }
                };
                
                const result = await sqs.createQueue(createParams).promise();
                queueUrlCache[queueName] = result.QueueUrl;
                console.log(`Created queue: ${result.QueueUrl}`);
                return result.QueueUrl;
            } else {
                throw error;
            }
        }
    } catch (error) {
        console.error(`Error creating queue ${queueName}:`, error);
        return null;
    }
};

const receiveMessage = async (queueUrlOrName) => {
    // Handle undefined queue URL/name
    if (!queueUrlOrName) {
        console.error('Queue URL or name is undefined');
        throw new Error('Queue URL or name is undefined');
    }
    
    let queueUrl = queueUrlOrName;
    
    // Check if the parameter is a queue name rather than a URL
    if (!queueUrlOrName.startsWith('http')) {
        queueUrl = `${QUEUE_URL}/${queueUrlOrName}`;
    }
    
    const params = {
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 20 
    };

    try {
        const result = await sqs.receiveMessage(params).promise();
        const msg = result.Messages ? result.Messages[0] : null;
        // We need to pass the original queueUrlOrName since it's what was used to call this function
        await handleQueueEvents(msg, queueUrlOrName);
        
        return msg; 
    } catch (error) {
        console.error(`Error receiving message from ${queueUrl}:`, error);
        throw error;
    }
};

const deleteMessage = async (queueUrlOrName, receiptHandle) => {
    // Handle undefined queue URL/name
    if (!queueUrlOrName) {
        console.error('Queue URL or name is undefined');
        throw new Error('Queue URL or name is undefined');
    }
    
    let queueUrl = queueUrlOrName;
    
    // Check if the parameter is a queue name rather than a URL
    if (!queueUrlOrName.startsWith('http')) {
        queueUrl = `${QUEUE_URL}/${queueUrlOrName}`;
    }
    
    const params = {
        QueueUrl: queueUrl,
        ReceiptHandle: receiptHandle
    };

    try {
        await sqs.deleteMessage(params).promise();
        console.log('Message deleted successfully');

    } catch (error) {
        console.error('Error deleting message:', error);
        throw error;
    }
};

const ensureQueueExists = async (queueName) => {
    if (queueUrlCache[queueName]) return queueUrlCache[queueName];

    try {
        const result = await sqs.getQueueUrl({ QueueName: queueName }).promise();
        queueUrlCache[queueName] = result.QueueUrl;
        return result.QueueUrl;
    } catch (error) {
        if (error.code === 'AWS.SimpleQueueService.NonExistentQueue') {
            console.warn(`Queue "${queueName}" does not exist.`);
            return null;
        }
        throw error;
    }
};

const startConsumeQueue = async (queueName) => {
    while (true) {
        try {
            const message = await receiveMessage(queueName);

            if (message) {
                console.log(`Processing message from ${queueName}:`, message);
            } else {
                console.log(`${queueName} - No new messages...`);
            }
        } catch (error) {
            console.error(`Error in consumer: ${queueName}`, error);
        }

        // Wait before polling again
        await new Promise(resolve => setTimeout(resolve, 500));
    }
};

const processDLQMessages = async (dlqName) => {
    console.log(`Monitoring DLQ: ${dlqName}`);

    while (true) {
        try {
            const msg = await receiveMessage(dlqName);
            if (msg) {
                console.log("DLQ Message:", msg.Body);
                console.log("Investigate why it failed.");
                
            } else {
                console.log("No messages in DLQ...");
            }
        } catch (error) {
            console.error("Error processing DLQ messages:".dlqName, error);
        }
        await new Promise(resolve => setTimeout(resolve, 500)); // Poll every 5 seconds
    }
};

const purgeOldMessages = async (queueUrlOrName, maxAgeSeconds = 50) => {
    // Handle undefined queue URL/name
    if (!queueUrlOrName) {
        console.error('Queue URL or name is undefined');
        throw new Error('Queue URL or name is undefined');
    }
    
    let queueUrl = queueUrlOrName;
    
    // Check if the parameter is a queue name rather than a URL
    if (!queueUrlOrName.startsWith('http')) {
        queueUrl = `${QUEUE_URL}/${queueUrlOrName}`;
    }
    
    try {
        // Receive messages to check their age
        const params = {
            QueueUrl: queueUrl,
            MaxNumberOfMessages: 10,
            WaitTimeSeconds: 0,
            AttributeNames: ['SentTimestamp']
        };

        const result = await sqs.receiveMessage(params).promise();
        
        if (result.Messages) {
            const currentTime = Date.now();
            
            for (const message of result.Messages) {
                // Check if message is older than maxAgeSeconds
                const sentTimestamp = parseInt(message.Attributes.SentTimestamp);
                const messageAge = (currentTime - sentTimestamp) / 1000; // convert to seconds
                
                if (messageAge > maxAgeSeconds) {
                    // Delete old messages
                    await deleteMessage(queueUrl, message.ReceiptHandle);
                    console.log(`Deleted message older than ${maxAgeSeconds} seconds`);
                } else {
                    // If message is not old, return it back to the queue
                    await sqs.changeMessageVisibility({
                        QueueUrl: queueUrl,
                        ReceiptHandle: message.ReceiptHandle,
                        VisibilityTimeout: 0
                    }).promise();
                }
            }
        }
    } catch (error) {
        console.error('Error purging old messages:', error);
        throw error;
    }
};

const handleQueueEvents = async (message, queueName) => {
    try {
        const queueUrl = await ensureQueueExists(queueName);
        if (!queueUrl) {
            console.warn(`Queue "${queueName}" does not exist. Skipping message.`);
            return;
        }

        if (!message) {
            console.log('No message received from queue');
            return;
        }

        // Parse the message body
        const { msgId, action, payload, callbackQueue } = JSON.parse(message.Body);

        // Process the message based on the operation type

    } catch (error) {
        console.error('Error handling queue event:', error);
    }
}

const handleReciveMessageFromNotificationQueue = async (message) => {

}

module.exports = {
    sendMessage,
    receiveMessage,
    deleteMessage,
    startConsumeQueue,
    processDLQMessages,
    purgeOldMessages,
    createQueueIfNotExists
};
