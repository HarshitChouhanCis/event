const eventService = require('./eventManagement.service')
const { AppError } = require('../../utils/errorHandler');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const ajv = new Ajv({ allErrors: true });
const multer = require('multer');
const stream = require('stream');
const csv = require('csv-parser');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSortOrder } = require('../../utils/utils');
addFormats(ajv);

// Define custom error class
class BadRequestError extends AppError {
    constructor(message) {
        super(message, 400, 'BAD_REQUEST');
    }
}

class NotFoundError extends AppError {
    constructor(message) {
        super(message, 404, 'NOT_FOUND');
    }
}

class ForbiddenError extends AppError {
    constructor(message) {
        super(message, 403, 'FORBIDDEN');
    }
}

class InternalServerError extends AppError {
    constructor(message) {
        super(message, 500, 'INTERNAL_SERVER_ERROR');
    }
}
class Unauthorized extends AppError {
    constructor(message) {
        super(message, 401, 'UNAUTHORIZED');
    }
}

// Helper function to serialize BigInt values
const serializeBigInt = (data) => {
    return JSON.parse(
        JSON.stringify(data, (key, value) =>
            typeof value === 'bigint' ? value.toString() : value
        )
    );
};


// Validation Schemas
const createEventSchema = {
    type: 'object',
    required: [
        'businessId',
        'title',
        'description',
        'timeZone',
        'isSingleDay',
        'startDate',
        'endDate',
        'startTime',
        'endTime',
        'categoryId',
        'subcategoryId',
        'eventType'
    ],
    properties: {
        id: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        businessId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        title: { type: 'string', minLength: 1, maxLength: 255 },
        seoTitle: { type: ['string', 'null'], maxLength: 255 },
        description: { type: 'string', minLength: 1 },
        seoDescription: { type: ['string', 'null'] },
        timeZone: { type: 'string', minLength: 1 },
        isSingleDay: { type: 'boolean' },
        startDate: { type: 'string', format: 'date-time' },  // or 'date' if you want just date only
        endDate: { type: 'string', format: 'date-time' },
        startTime: { type: 'string', format: 'date-time' },
        endTime: { type: 'string', format: 'date-time' },
        categoryId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        subcategoryId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        capacity: {
            type: ['integer', 'null'],
            minimum: 1
        },
        eventType: {
            type: 'string',
            enum: ['Online', 'Offline', 'Hybrid'] // adjust to your actual enum values
        },
        location: { type: ['string', 'null'] },
        platformId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 },
                { type: 'null' }
            ]
        },
        tags: {
            type: 'array',
            items: { type: 'string' }
        },
        status: { type: 'string' }, // or enum if you have limited statuses
    },
    additionalProperties: false
};

const createSpeakerSchema = {
    type: 'object',
    required: [
        'eventId',
        'speakerName'
    ],
    properties: {
        id: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        eventId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        speakerName: {
            type: 'string',
            minLength: 1,
            maxLength: 255
        },
        speakerBio: {
            type: ['string', 'null']
        },
        speakerTitle: {
            type: ['string', 'null'],
            maxLength: 255
        },
        sessionDate: {
            type: ['string', 'null'],
            format: 'date' // e.g. "2025-05-26"
        },
        sessionStartTime: {
            type: ['string', 'null'],
            format: 'date-time' // e.g. "2025-05-26T10:00:00Z"
        },
        sessionEndTime: {
            type: ['string', 'null'],
            format: 'date-time'
        }
    },
    additionalProperties: false
};

const createTicketSchema = {
    type: 'object',
    properties: {
        id: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },

        // Ticket Details
        totalTickets: { type: 'integer', minimum: 1 },
        pricePerTicket: { type: 'number', minimum: 0 },

        // Ticket Availability
        startDate: {
            anyOf: [
                { type: 'string', format: 'date' },
                { type: 'null' }
            ]
        },
        startTime: {
            anyOf: [
                { type: 'string', pattern: '^([01]\\d|2[0-3]):([0-5]\\d)(:([0-5]\\d))?$' },
                { type: 'null' }
            ]
        },
        endDate: {
            anyOf: [
                { type: 'string', format: 'date' },
                { type: 'null' }
            ]
        },
        endTime: {
            anyOf: [
                { type: 'string', pattern: '^([01]\\d|2[0-3]):([0-5]\\d)(:([0-5]\\d))?$' },
                { type: 'null' }
            ]
        },

        // Credit Points
        isCreditPointsEnabled: { type: 'boolean' },
        pointConversionRate: { type: 'number', nullable: true },
        pointsEarnedPerTicket: { type: 'integer', nullable: true },
        minPointsToRedeem: { type: 'integer', nullable: true },

        // Waiting List
        isWaitingListEnabled: { type: 'boolean' },
        maxWaitingListCapacity: { type: 'integer', nullable: true },
        maxCredit: { type: 'number', nullable: true },
        waitingListTerms: { type: 'string', nullable: true },

        // First-Time Discount
        isFirstTimeDiscountEnabled: { type: 'boolean' },
        firstTimeDiscountType: { type: 'string', maxLength: 20, nullable: true },
        firstTimeDiscountValue: { type: 'number', nullable: true },

        // Flash Sale
        isFlashSaleEnabled: { type: 'boolean' },
        flashSaleDiscountType: { type: 'string', maxLength: 20, nullable: true },
        flashSaleDiscountValue: { type: 'number', nullable: true },
        flashSaleStartDateTime: { type: 'string', format: 'date-time', nullable: true },
        flashSaleEndDateTime: { type: 'string', format: 'date-time', nullable: true },
        flashSaleTicketLimit: { type: 'integer', nullable: true }
    },
    required: ['totalTickets', 'pricePerTicket'],
    additionalProperties: false
};

const createCampaignWithAssetsSchema = {
    type: 'object',
    required: ['businessId', 'title', 'description', 'status', 'assets'],
    properties: {
        businessId: {
            oneOf: [
                { type: 'string', pattern: '^[0-9]+$' },
                { type: 'number', minimum: 1 }
            ]
        },
        title: {
            type: 'string',
            minLength: 1,
            maxLength: 255
        },
        description: {
            type: 'string',
            minLength: 1
        },
        status: {
            type: 'string',
            minLength: 1,
            maxLength: 255
        },
        assets: {
            type: 'array',
            minItems: 1,
            items: {
                type: 'object',
                required: [
                    'platformId',
                    'adSpaceId',
                    'slotId',
                    'assetType',
                    'mediaType'
                ],
                properties: {
                    platformId: {
                        oneOf: [
                            { type: 'string', pattern: '^[0-9]+$' },
                            { type: 'number', minimum: 1 }
                        ]
                    },
                    adSpaceId: {
                        oneOf: [
                            { type: 'string', pattern: '^[0-9]+$' },
                            { type: 'number', minimum: 1 }
                        ]
                    },
                    slotId: {
                        oneOf: [
                            { type: 'string', pattern: '^[0-9]+$' },
                            { type: 'number', minimum: 1 }
                        ]
                    },
                    assetType: {
                        type: 'string',
                        enum: ['SERVICE', 'JOB', 'EVENT', 'BLOG', 'GIFT_CARD', 'COUPON', 'MEMBERSHIP']
                    },
                    mediaType: {
                        type: 'string',
                        enum: ['image', 'video']
                    },
                    ctaLink: {
                        type: ['string', 'null'],
                        format: 'uri'
                    },
                    tags: {
                        type: 'array',
                        items: { type: 'string' },
                        default: []
                    },
                    mediaDesktop: {
                        type: ['string', 'null'],
                        maxLength: 255
                    },
                    mediaTablet: {
                        type: ['string', 'null'],
                        maxLength: 255
                    },
                    mediaMobile: {
                        type: ['string', 'null'],
                        maxLength: 255
                    },
                    mediaVideo: {
                        type: ['string', 'null'],
                        maxLength: 255
                    }
                },
                additionalProperties: false
            }
        }
    },
    additionalProperties: false
};


// Compile schemas
const validateCreateEvent = ajv.compile(createEventSchema);
const validateCreateSpeaker = ajv.compile(createSpeakerSchema);
const validateCreateTicket = ajv.compile(createTicketSchema);
const validateCampaignWithAssets = ajv.compile(createCampaignWithAssetsSchema);


class EventManagementController {
    async getBusinessEvents(req, res) {
        try {
            const {
                page = 1,
                limit = 10,
                tab,          // status tabs filter (legacy)
                status,       // new status filter
                search,
                category,
                subcategory,
                businessId,
                startDate,
                endDate,
                minDuration,
                maxDuration,
                minPrice,
                maxPrice,
                speaker,
                platform,
                eventNameSort,
                platformSort,
                durationSort,
                dateAddedSort,
            } = req.query;

            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            // Combine tab and status filters into a single status filter array
            let statusFilter = [];
            if (tab) {
                statusFilter = statusFilter.concat(
                    tab.includes(',') ? tab.split(',').map(s => s.trim()) : [tab.trim()]
                );
            }
            if (status) {
                statusFilter = statusFilter.concat(
                    status.includes(',') ? status.split(',').map(s => s.trim()) : [status.trim()]
                );
            }

            // If no status filters are set, default to showing published events(ALL)
            if (statusFilter.length === 0) {
                statusFilter = ['published'];
            }

            const pagination = {
                skip: (parseInt(page) - 1) * parseInt(limit),
                take: parseInt(limit)
            };

            const filters = {
                businessId,
                category,
                subcategory,
                speaker,
                startDate,
                endDate,
                minPrice,
                maxPrice,
                minDuration,
                maxDuration,
                platform,
                search,
                status: statusFilter.length > 0 ? statusFilter : undefined
            };

            const sort = {
                eventName: eventNameSort,  // 'none', 'asc', 'desc'
                platform: platformSort,    // 'both', 'vietlist', 'mystorefront'
                duration: durationSort,    // 'none', 'asc', 'desc'
                dateAdded: dateAddedSort   // 'none', 'asc', 'desc'
            };

            const result = await eventService.getEventsForDashboard({
                userId,
                includeBusinessLabel: !businessId,
                pagination,
                filters,
                sort
            });

            return res.status(200).json({
                success: true,
                data: result.data,
                pagination: result.pagination
            });
        } catch (error) {
            console.error('Error in getBusinessEvents:', error);

            if (error instanceof AppError) {
                return res.status(error.statusCode).json({
                    success: false,
                    error: error.message,
                    code: error.code
                });
            }

            // Handle all other unknown errors as internal server error
            throw new InternalServerError('Internal server error fetching business events', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getSpeakerNamesForUser(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            const speakers = await eventService.getSpeakerNamesByUserId(userId);
            return res.status(200).json({
                success: true,
                data: serializeBigInt(speakers)
            });
        } catch (error) {
            console.error('Error fetching speaker names:', error);

            if (error instanceof AppError) {
                return res.status(error.statusCode).json({
                    success: false,
                    error: error.message,
                    code: error.code
                });
            }

            // Handle all other unknown errors as internal server error
            throw new InternalServerError('Internal server error fetching speaker names', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getBusinessNames(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            const businesses = await eventService.getBusinessNames(userId);

            return res.status(200).json({
                success: true,
                data: serializeBigInt(businesses)
            });
        } catch (error) {
            console.error('Error fetching business names:', error);
            if (error instanceof AppError) {
                return res.status(error.statusCode).json({
                    success: false,
                    error: error.message,
                    code: error.code
                });
            }

            // Handle all other unknown errors as internal server error
            throw new InternalServerError('Internal server error fetching business names', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getCategoriesWithSubcategoriesByUser(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            const categories = await eventService.getCategoriesWithSubcategoriesByUser(userId);

            return res.status(200).json({
                success: true,
                data: serializeBigInt(categories)
            });
        } catch (error) {
            console.error('Error fetching categories:', error);
            if (error instanceof AppError) {
                return res.status(error.statusCode).json({
                    success: false,
                    error: error.message,
                    code: error.code
                });
            }

            // Handle all other unknown errors as internal server error
            throw new InternalServerError('Internal server error fetching categories', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getAudiences(req, res) {
        try {
            const eventId = parseInt(req.params.eventId, 10);
            const page = parseInt(req.query.page, 10) || 1;
            const limit = parseInt(req.query.limit, 10) || 10;
            const type = req.query.type;

            if (isNaN(eventId)) {
                throw new NotFoundError('Invalid event ID');
            }

            if (!['participants', 'waiting', 'reviews', 'reports'].includes(type)) {
                throw new NotFoundError('Invalid type parameter');
            }

            let result;

            switch (type) {
                case 'participants':
                    result = await eventService.getEventParticipants(eventId, page, limit);
                    break;
                case 'waiting':
                    result = await eventService.getWaitingParticipants(eventId, page, limit);
                    break;
                case 'reviews':
                    result = await eventService.getEventReviews(eventId, page, limit);
                    break;
                case 'reports':
                    result = await eventService.getReportedEvents(eventId, page, limit)
                    break;
            }

            return res.status(200).json({
                success: true,
                data: serializeBigInt(result),
            });

        } catch (error) {
            console.error('Error fetching event data:', error);
            if (error instanceof AppError) {
                return res.status(error.statusCode).json({
                    success: false,
                    error: error.message,
                    code: error.code,
                });
            }

            throw new InternalServerError('Internal server error fetching event data', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getEventAggregateById(req, res) {
        try {
            // Step 1: Extract eventId from URL parameters
            const { eventId } = req.params;

            if (!eventId) {
                throw new BadRequestError('Access denied: Event id is missing or invalid')
            }

            // Step 2: Retrieve the user from the request context or use a mock user (for testing/dev)
            const user = req.user;
            console.log('user: ', user);

            // Step 3: Ensure that only business users can access this endpoint
            console.log('user.subscription.plan.userType: ', user.subscription.plan.userType);
            if (!user || user.subscription.plan.userType !== 'business') {
                throw new ForbiddenError('Only business users can access this event');
            }

            // Step 4: Retrieve aggregated event details by eventId
            const event = await eventService.getEventAggregateById(eventId);

            // Step 5: If the event doesn't exist, return a 404 Not Found response
            if (!event) {
                return res.status(404).json({ success: false, message: 'Event not found' });
            }

            // Step 6: Get the list of business profile IDs that the user is allowed to access
            const allowedBusinessIds = await eventService.getBusinessIdsByUserId(user.userId);
            console.log('allowedBusinessIds: ', allowedBusinessIds);

            // Step 7: Ensure the event's businessId is within the user's authorized business profiles
            if (!allowedBusinessIds.includes(event.businessId)) {
                throw new ForbiddenError('You are not authorized to access this event');
            }

            // Step 8: Return the event data in a success response, ensuring BigInt fields are serialized
            return res.status(200).json({ success: true, data: serializeBigInt(event) });

        } catch (error) {
            // Step 9: Log any unexpected errors for debugging purposes
            console.error('Error in getEventById:', error);

            // Step 10: Rethrow known application-specific errors
            if (error instanceof AppError) {
                throw error;
            }

            // Step 11: Handle all other errors as generic internal server errors
            throw new InternalServerError('Internal server error', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async boostEventWithSlot(req, res, next) {
        try {
            const { eventId, createdBy, boostSlotId } = req.body;

            // Validate required params
            if (!eventId || !createdBy || !boostSlotId) {
                throw new BadRequestError("Missing required boost parameters");
            }

            const now = new Date(); // Current UTC time
            const boostStartDate = new Date(now.toISOString()); // Force UTC instance

            // Fetch the event to get businessId
            const businessId = await eventService.getEventOwnerBusinessId(eventId);

            if (!businessId) {
                throw new NotFoundError("Business id not found");
            }

            // Fetch boost slot for duration and cost
            const boostSlot = await eventService.getBoostSlotById(boostSlotId);
            if (!boostSlot) {
                throw new BadRequestError("Invalid boost slot");
            }
            const durationHours = boostSlot.duration;

            // Fetch existing active, upcoming, or recently expired boost for this event
            const existingBoost = await eventService.getExistingOrUpcomingBoostByEventId(eventId);

            if (existingBoost) {
                const existingBoostStart = new Date(existingBoost.boostStart); // UTC assumed
                const existingBoostEnd = new Date(existingBoostStart.getTime() + existingBoost.durationHours * 3600000);

                // CASE 1: Upcoming boost
                if (existingBoostStart > now) {
                    throw new BadRequestError("A future boost already exists for this event. Please wait until it starts or expires before scheduling another.");
                }

                // CASE 2: Active boost (within 30 mins of ending)
                if (existingBoostStart <= now && existingBoostEnd > now) {
                    const timeLeftMs = existingBoostEnd - now;

                    if (timeLeftMs > 1800000) {
                        throw new BadRequestError("Current boost is still active. Extension is only allowed within the last 30 minutes.");
                    }

                    const userCredits = await eventService.getUserCredits(createdBy);
                    if (userCredits < boostSlot.creditCost) {
                        throw new ForbiddenError("Insufficient credits to extend boost");
                    }

                    console.log('if Existing')

                    await eventService.deductUserCredits(createdBy, boostSlot.creditCost, {
                        action: 'extendBoostEvent',
                        businessId: businessId,
                        eventId,
                        referenceType: 'event'
                    });

                    const updatedDurationHours = existingBoost.durationHours + durationHours;
                    const updatedBoost = await eventService.updateBoostDuration(existingBoost.id, updatedDurationHours);
                    const updatedBoostEnd = new Date(existingBoostStart.getTime() + updatedDurationHours * 3600000);

                    return res.status(200).json({
                        success: true,
                        message: `You have successfully extended your Boost. Boost will now run till ${updatedBoostEnd.toUTCString()}.`,
                        data: serializeBigInt(updatedBoost)
                    });
                }

                // CASE 3: Expired recently (within 30-minute grace period)
                const timeSinceExpired = now.getTime() - existingBoostEnd.getTime();
                if (timeSinceExpired <= 1800000) {
                    const userCredits = await eventService.getUserCredits(createdBy);
                    if (userCredits < boostSlot.creditCost) {
                        throw new ForbiddenError("Insufficient credits to extend boost");
                    }

                    await eventService.deductUserCredits(createdBy, boostSlot.creditCost, {
                        action: 'extendBoostEvent',
                        businessId: businessId,
                        eventId,
                        referenceType: 'event'
                    });

                    const updatedDurationHours = existingBoost.durationHours + durationHours;
                    const updatedBoost = await eventService.updateBoostDuration(existingBoost.id, updatedDurationHours);
                    const updatedBoostEnd = new Date(existingBoostStart.getTime() + updatedDurationHours * 3600000);

                    return res.status(200).json({
                        success: true,
                        message: `You have successfully extended your Boost. Boost will now run till ${updatedBoostEnd.toUTCString()}.`,
                        data: serializeBigInt(updatedBoost)
                    });
                }
            }

            // CASE 4: No boost or expired beyond grace — allow new boost
            const userCredits = await eventService.getUserCredits(createdBy);
            if (userCredits < boostSlot.creditCost) {
                throw new ForbiddenError("Insufficient credits to boost event");
            }

            await eventService.deductUserCredits(createdBy, boostSlot.creditCost, {
                action: 'boostEvent',
                eventId,
                businessId,
                referenceType: 'event'
            });

            const boostRecord = await eventService.boostEventWithSlot({
                eventId,
                createdBy,
                durationHours,
                boostStart: boostStartDate,
                boostSlotId,
            });

            return res.status(201).json({
                success: true,
                message: "Event boosted successfully",
                data: serializeBigInt(boostRecord)
            });

        } catch (error) {
            console.error("Error boosting/extending boost event:", error);
            if (error instanceof AppError) {
                return next(error);
            }
            next(new InternalServerError('Internal server error while boosting/extending event', 500, 'INTERNAL_SERVER_ERROR', error));
        }
    }

    async getBoostSlots(req, res) {
        try {
            const boostSlots = await eventService.getBoostSlots();

            return res.status(200).json({
                success: true,
                data: serializeBigInt(boostSlots)
            });
        } catch (error) {
            console.error('Error fetching boost slots:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while fetching boost slots', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async createOrUpdateEvent(req, res) {
        try {
            // Destructure fields from the request body
            const {
                businessId,
                title,
                seoTitle,
                description,
                seoDescription,
                timeZone,
                isSingleDay,
                startDate,
                endDate,
                startTime,
                endTime,
                categoryId,
                subcategoryId,
                capacity,
                eventType,
                location,
                platformId,
                tags,
                status
            } = req.body;

            // Get eventId if updating an existing event
            const eventId = req.body.eventId || req.body.id;

            // Validate request body using predefined schema
            const valid = validateCreateEvent(req.body);
            if (!valid) {
                // Throw validation error with AJV-generated message
                throw new BadRequestError(ajv.errorsText(validateCreateEvent.errors));
            }

            // Retrieve user from request context (or mock user for development/testing)
            const user = req.user;
            const { role } = req.user;

            // Check if user is authorized (must be a business user)
            if (!user || role !== 'business') {
                throw new ForbiddenError('Only business users can create or update events');
            }

            // Get the list of business profile IDs the user is allowed to access
            const allowedBusinessIds = await eventService.getBusinessIdsByUserId(user.userId);

            // Ensure the provided businessId is among the allowed business profiles
            if (!allowedBusinessIds.includes(businessId)) {
                throw new ForbiddenError('You are not authorized to use this business profile');
            }

            // Validate isSingleDay consistency
            const start = new Date(startDate);
            const end = new Date(endDate);
            if (isSingleDay && (
                start.getUTCFullYear() !== end.getUTCFullYear() ||
                start.getUTCMonth() !== end.getUTCMonth() ||
                start.getUTCDate() !== end.getUTCDate()
            )) {
                throw new BadRequestError('Start date and end date must be the same for a single-day event.');
            }

            // Construct the event data object for creation or update
            const eventData = {
                businessId,
                title,
                seoTitle,
                description,
                seoDescription,
                timeZone,
                isSingleDay,
                startDate: new Date(startDate),
                endDate: new Date(endDate),
                startTime: new Date(startTime),
                endTime: new Date(endTime),
                categoryId,
                subcategoryId,
                capacity,
                eventType,
                location,
                platformId,
                tags,
                status
            };

            // Insert or update the event using the service layer
            const event = await eventService.upsertEvent(eventId, eventData);

            // Send success response with serialized data (handles BigInt if any)
            return res.status(200).json({
                success: true,
                data: serializeBigInt(event)
            });

        } catch (error) {
            // Log unexpected errors for debugging
            console.error('Error in createOrUpdateEvent:', error);

            // Rethrow known application errors
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all other unknown errors as internal server error
            throw new InternalServerError('Internal server error', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async createOrUpdateSpeaker(req, res) {
        try {
            // Extract relevant fields from request body
            const {
                eventId,
                speakerName,
                speakerBio,
                speakerTitle,
                sessionDate,
                sessionStartTime,
                sessionEndTime
            } = req.body;

            // Determine if we're updating an existing speaker or creating a new one
            const speakerId = req.body.speakerId || req.body.id;

            // Validate the incoming request data using the AJV validation schema
            const valid = validateCreateSpeaker(req.body);
            if (!valid) {
                // If validation fails, throw a BadRequestError with detailed messages
                throw new BadRequestError(ajv.errorsText(validateCreateSpeaker.errors));
            }

            // Retrieve user from request (fallback to mock user for testing/development)
            const user = req.user;
            const { role } = req.user;

            // Ensure only business users are allowed to add or update speakers
            if (!user || role !== 'business') {
                throw new ForbiddenError('Only business users can add or update speakers');
            }

            // Fetch the event to ensure it exists and retrieve its businessId
            const event = await eventService.getEventById(eventId);
            if (!event) {
                throw new NotFoundError('Event not found');
            }

            // Check if the current user is authorized to modify the event's business profile
            const allowedBusinessIds = await eventService.getBusinessIdsByUserId(user.userId);
            if (!allowedBusinessIds.includes(event.businessId)) {
                throw new ForbiddenError('You are not authorized to modify this event');
            }

            // Prepare the speaker data object
            const speakerData = {
                id: speakerId ? Number(speakerId) : undefined, // Include ID only if it's present (for update)
                eventId,
                speakerName,
                speakerBio,
                speakerTitle,
                sessionDate: sessionDate ? new Date(sessionDate) : undefined,
                sessionStartTime: sessionStartTime ? new Date(sessionStartTime) : undefined,
                sessionEndTime: sessionEndTime ? new Date(sessionEndTime) : undefined
            };

            // Call service layer to either insert or update the speaker
            const speaker = await eventService.upsertSpeaker(speakerData);

            // Return success response with speaker data (handle BigInt fields)
            return res.status(200).json({
                success: true,
                data: serializeBigInt(speaker)
            });

        } catch (error) {
            // Log unexpected errors for diagnostics
            console.error('Error in createOrUpdateSpeaker:', error);

            // Propagate known application-level errors
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all unknown errors as internal server errors
            throw new InternalServerError('Internal server while upserting speaker', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async saveAndPublishOrSchedule(req, res) {
        try {
            // Destructure fields from the request body
            const {
                eventId,
                tickets,
                publishAction, // Expected values: 'draft' | 'schedule' | 'publish'
                scheduledPublishTime
            } = req.body;

            // Step 1: Basic validation for required fields
            if (!eventId) {
                throw new BadRequestError('Event id is required');
            }

            // Step 2: If tickets are provided, validate them
            if (tickets && typeof tickets === 'object') {
                const valid = validateCreateTicket(tickets);
                if (!valid) {
                    throw new BadRequestError(ajv.errorsText(validateCreateTicket.errors));
                }
            }

            // Step 3: Validate the user's identity and role (only business users allowed)
            const user = req.user;
            const { role } = req.user;
            if (!user || role !== 'business') {
                throw new ForbiddenError('Only business users can modify events');
            }

            // Step 4: Verify event exists and the user owns the associated business profile
            const existingEvent = await eventService.getEventById(eventId);
            if (!existingEvent) {
                throw new NotFoundError('Event not found');
            }

            const allowedBusinessIds = await eventService.getBusinessIdsByUserId(user.userId);
            if (!allowedBusinessIds.includes(existingEvent.businessId)) {
                throw new ForbiddenError('Not authorized to modify this event');
            }

            // Step 5: If tickets are provided, upsert them to the event
            if (tickets) {
                await eventService.upsertTicket(eventId, tickets);
            }

            // Step 6: Determine new event status based on the action
            let newStatus;
            switch (publishAction) {
                case 'draft':
                    newStatus = 'draft';
                    break;
                case 'scheduled':
                    if (!scheduledPublishTime) {
                        throw new BadRequestError('scheduledPublishTime is required for scheduling');
                    }
                    newStatus = 'scheduled';
                    break;
                case 'published':
                    newStatus = 'published';
                    break;
                default:
                    throw new BadRequestError('Invalid publish action');
            }

            // Step 7: Fetch credit cost dynamically from DB for 'publish' or 'scheduled'
            let creditCost = 0;
            const shouldDeductCredits = ['published', 'scheduled'].includes(publishAction);

            if (shouldDeductCredits) {
                const creditCostRecord = await eventService.getCreditCostByAction(publishAction);
                if (!creditCostRecord) {
                    throw new InternalServerError(`Credit cost for action '${publishAction}' not configured.`);
                }
                creditCost = creditCostRecord.creditCost;

                // Step 8: Deduct credits from the user if action is 'published' or 'scheduled'
                const currentCredits = await eventService.getUserCredits(user.userId);
                if (currentCredits < creditCost) {
                    throw new ForbiddenError('Insufficient credits to perform this action');
                }

                // await eventService.deductUserCredits(user.userId, creditCost);
                await eventService.deductUserCredits(user.userId, creditCost, {
                    businessId: existingEvent.businessId,
                    userCreditId: null, // will be fetched inside service
                    eventId,
                    action: publishAction === 'scheduled' ? 'scheduleEvent' : 'publishEvent',
                    description: `Credits deducted for ${publishAction} event with ID ${eventId}`
                });
            }

            // Step 9: Update event with new status and optional schedule time
            const updateData = {
                status: newStatus,
                ...(newStatus === 'scheduled' && { scheduledPublishTime })
            };

            await eventService.updateEventStatusAndSchedule(eventId, updateData);

            // Step 10: Prepare custom message based on newStatus
            let message;
            if (newStatus === 'scheduled') {
                // Format scheduledPublishTime nicely
                const scheduledDate = new Date(scheduledPublishTime);
                const formattedDate = new Intl.DateTimeFormat('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: 'numeric',
                    hour12: true,
                }).format(scheduledDate);

                message = `Your event has been successfully scheduled for ${formattedDate}. You will be notified once it goes live. Thank you for using our platform!`;
            } else {
                // Default messages for draft or published
                message = `Event ${newStatus} successfully`;
            }

            return res.status(200).json({
                success: true,
                message,
                eventId,
                ...(shouldDeductCredits && { creditsDeducted: creditCost })
            });

        } catch (error) {
            // Log error for debugging
            console.error('Error in saveAndPublishOrSchedule:', error);

            // Rethrow application-specific errors
            if (error instanceof AppError) throw error;

            // Throw generic internal server error for all other issues
            throw new InternalServerError(
                'Internal server error while saving and publishing event',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    }

    async getActiveAds(req, res, next) {
        try {
            const { type, location } = req.query;

            const today = new Date().toISOString(); // UTC-safe for DB filtering
            const filters = {
                status: 'active',
                startDate: { lte: today },
                endDate: { gte: today },
            };

            if (type) filters.type = type;
            if (location) filters.location = location;

            const ads = await eventService.getActiveAds(filters);

            res.status(200).json({
                success: true,
                data: ads,
            });

        } catch (error) {
            console.error('Error in getActiveAds controller:', error);
            next(error);
        }
    }

    async getDashboardMetrics(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);
            const businessId = parseInt(req.params.businessId, 10);

            if (!businessId || isNaN(businessId)) {
                throw new BadRequestError(`Access denied: Business ID is missing or invalid.`)
            }

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            const metrics = await eventService.getDashboardMetrics(userId, businessId);

            return res.status(200).json({
                success: true,
                data: serializeBigInt(metrics)
            });
        } catch (error) {
            console.error('Dashboard metrics error:', error);
            if (error instanceof AppError) {
                throw error;
            }
            throw new InternalServerError('Internal server error fetching dashboard metrics', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getEventDetailsById(req, res) {
        try {
            const eventId = parseInt(req.params.eventId);
            const eventData = await eventService.getEventDetailsById(eventId);
            return res.status(200).json({
                success: true,
                data: serializeBigInt(eventData)
            });
        } catch (error) {
            console.error('Error fetching event details:', error);
            return res.status(500).json({ message: 'Failed to fetch event details' });
        }
    };

    async postReview(req, res) {
        try {
            const { eventId, content } = req.body;
            const userId = parseInt(req.user.userId, 10);

            if (!userId || !eventId || !content) {
                throw new BadRequestError('userId, eventId, and content are required');
            }

            const review = await eventService.postReview({ userId, eventId, content });
            return res.status(201).json({
                success: true,
                data: serializeBigInt(review)
            });
        } catch (error) {
            console.error('Error creating review:', error);
            // Propagate known application-level errors
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all unknown errors as internal server errors
            throw new InternalServerError('Internal server while creating review', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async softDeleteReviewById(req, res) {
        try {
            const { id } = req.params;
            const reviews = await eventService.softDeleteReviewById(id);
            return res.status(200).json({
                success: true,
                data: serializeBigInt(reviews)
            });
        } catch (error) {
            console.error('Error while deleting review by id:', error.message);
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all unknown errors as internal server errors
            throw new InternalServerError('Internal server while deleting review by id', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    async postReviewReply(req, res) {
        try {
            const { reviewId, comment, businessId } = req.body;
            const userId = parseInt(req.user.userId, 10);

            if (!businessId || isNaN(businessId)) {
                throw new BadRequestError(`Access denied: Business ID is missing or invalid.`)
            }

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            if (!comment) {
                throw new BadRequestError('Reply comment is required')
            }

            const reply = await eventService.postReviewReply(reviewId, businessId, userId, comment);
            return res.status(201).json({
                success: true,
                data: serializeBigInt(reply)
            });
        } catch (error) {
            console.log('Error while creating review replies: ', error);
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all unknown errors as internal server errors
            throw new InternalServerError('Internal server while creating review replies', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    async reportReview(req, res) {
        try {
            const { reviewId, reason, additionalNote } = req.body;
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            if (!reviewId) {
                return res.status(400).json({ success: false, message: 'Review ID is required' });
            }

            const report = await eventService.reportReview({
                reviewId: Number(reviewId),
                userId: Number(userId),
                reason,
                additionalNote
            });

            return res.status(201).json({
                success: true,
                data: serializeBigInt(report)
            });
        } catch (error) {
            console.log('Error while reporting review:', error);
            if (error instanceof AppError) {
                throw error;
            }
            throw new InternalServerError('Internal server error while reporting review', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async createEventMedia(req, res) {
        const validateMediaInput = (primaryImage, galleryImage, video) => {
            if (
                !Array.isArray(primaryImage) ||
                primaryImage.length === 0 ||
                !Array.isArray(galleryImage) ||
                galleryImage.length === 0 ||
                !Array.isArray(video) ||
                video.length === 0
            ) {
                return "Validation error: primaryImage, galleryImage, and video are required and must not be empty arrays.";
            }

            const allItems = [...primaryImage, ...galleryImage, ...video];

            for (const item of allItems) {
                if (!item.eventId || !item.url || !item.sourceType) {
                    return "Validation error: Each media item must include eventId, url, and sourceType.";
                }
                if (!["uploaded", "template"].includes(item.sourceType)) {
                    return 'Validation error: sourceType must be either "uploaded" or "template".';
                }
            }

            return null;
        };

        const formatData = (items, mediaType) =>
            items.map((item) => ({
                eventId: item.eventId,
                mediaType,
                sourceType: item.sourceType,
                url: item.url,
                thumbnailUrl: item.thumbnailUrl ?? null,
                mediaFormat: item.mediaFormat,
                altText: item.altText ?? null,
                isPrimary: item.isPrimary ?? false,
                isVideo: mediaType === "video",
            }));

        try {
            const { primaryImage, galleryImage, video } = req.body;


            // Ensure one isPrimary is true per array
            const ensureOnePrimary = (mediaArray) => {
                if (!mediaArray.some((item) => item.isPrimary === true)) {
                    mediaArray[0].isPrimary = true;
                }
            };

            ensureOnePrimary(primaryImage);
            ensureOnePrimary(galleryImage);
            ensureOnePrimary(video);

            const validationError = validateMediaInput(
                primaryImage,
                galleryImage,
                video
            );
            if (validationError) {
                return res.status(400).json({ status: 400, message: validationError });
            }

            const formattedMedia = [
                ...formatData(primaryImage, "primary_image"),
                ...formatData(galleryImage, "gallery_image"),
                ...formatData(video, "video"),
            ];

            const result = await eventService.createEventMediaService(formattedMedia);

            return res.json({
                status: 200,
                count: result.count,
                message: "Event media records created successfully",
            });
        } catch (error) {
            console.error("Error creating event media:", error);
            return res.status(500).json({
                status: 500,
                message: "Internal server error",
            });
        }
    }

    async uploadMultipleFiles(req, res) {
        const s3 = new S3Client({
            region: process.env.AWS_REGION,
            credentials: {
                accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            },
        });

        const files = req.files;
        if (!files || files.length === 0) return res.status(400).send('No files uploaded.');

        try {
            const uploadedFiles = [];
            const allowedMimeTypes = ['image/jpeg', 'image/png', 'video/mp4'];
            const maxSize = 2 * 1024 * 1024; // 2MB

            for (const file of files) {
                // Validate file type
                if (!allowedMimeTypes.includes(file.mimetype)) {
                    return res.status(400).json({
                        message: `Validation error: File ${file.originalname} must be JPG, PNG, or MP4.`,
                    });
                }

                // Validate file size
                if (file.size > maxSize) {
                    return res.status(400).json({
                        message: `Validation error: File ${file.originalname} exceeds 2MB size limit.`,
                    });
                }

                // Upload to S3
                const fileName = `${Date.now()}-${file.originalname}`;
                const uploadParams = {
                    Bucket: process.env.AWS_S3_BUCKET,
                    Key: `uploads/${fileName}`,
                    Body: file.buffer,
                    ContentType: file.mimetype,
                };

                await s3.send(new PutObjectCommand(uploadParams));

                const fileUrl = `https://${process.env.AWS_S3_BUCKET}.s3.${process.env.AWS_REGION}.amazonaws.com/uploads/${fileName}`;
                uploadedFiles.push(fileUrl);
            }

            res.json({ message: 'Multiple files uploaded successfully', files: uploadedFiles });
        } catch (err) {
            console.error('Upload error:', err);
            res.status(500).send('Upload failed.');
        }
    };

    async joinWaitingList(req, res) {
        try {
            // 1. Parse required inputs
            const userId = parseInt(req.user.userId, 10);
            const eventId = parseInt(req.body.eventId);

            if (!userId || isNaN(eventId)) {
                return res.status(400).json({ message: 'Invalid user or event ID' });
            }

            // 2. Fetch event and related ticket data

            const event = await eventService.fetchEventAndRelatedTicket(eventId)


            if (!event) {
                return res.status(404).json({ message: 'Event not found' });
            }

            // 3. Check if event is upcoming
            const now = new Date();
            if (event.endDate < now) {
                return res.status(400).json({ message: 'Event has already ended' });
            }

            // 4. Check valid event status
            if (!['published', 'scheduled'].includes(event.status)) {
                throw new NotFoundError('Event is not open for public access')
            }
            console.log('event: ', event);

            // 5. Check ticket availability
            if (!event.tickets || event.tickets.length === 0) {
                throw new BadRequestError('No ticket has been created for this event yet.');
            }
            const totalCapacity = event.capacity || 0;
            const totalIssued = event.tickets.reduce((sum, t) => sum + t.totalTickets, 0);

            if (totalIssued < totalCapacity) {
                throw new NotFoundError('Tickets are still available. You cannot join the waiting list.')
            }

            // 6. Check if already on waiting list
            const existing = await eventService.checkIfExistingWaiting(userId, eventId)

            if (existing) {
                return res.status(409).json({ message: 'You are already on the waiting list for this event.' });
            }

            // 7. Prepare payload for inserting the her into waiting list
            const data = {
                userId,
                eventId,
                joinedAt: new Date(),
                status: 'waiting'
            }

            // 8. Insert user into waiting list
            const entry = await eventService.insertUserIntoWaitingList(data);

            return res.status(200).json({
                success: true,
                message: 'You have successfully joined the waiting list.',
                data: serializeBigInt(entry)
            });

        } catch (error) {
            console.log('Error joining waiting list:', error);
            if (error instanceof AppError) {
                throw error;
            }
            throw new InternalServerError('Internal server error joining waiting list', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async createBooking(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }
            const {
                ticketId,
                quantity,
                redeemPoints = 0,
                paymentMethod = 'free', // free | card | venue
                cardDetails,            // Optional, for card method
                couponCode,             // Optional
                giftCardCode,           // Optional
                serviceId               // Optional
            } = req.body;

            if (!userId || !ticketId || quantity <= 0) {
                throw new BadRequestError('Invalid input');
            }

            const result = await eventService.processBooking({
                userId,
                ticketId,
                quantity,
                redeemPoints,
                paymentMethod,
                cardDetails,
                couponCode,
                giftCardCode,
                serviceId
            });

            return res.status(201).json({
                success: true,
                message: result.isFree ? 'Reservation Done Successfully' : 'Tickets Bought Successfully',
                data: serializeBigInt(result)
            });

        } catch (error) {
            console.log('Error while booking event:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while booking event', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async createEventRating(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);
            const { eventId, rating } = req.body;

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            if (!userId || !eventId || typeof rating !== 'number') {
                throw new BadRequestError('Missing or invalid rating data');
            }

            const savedRating = await eventService.createOrUpdateEventRating({ eventId, userId, rating });

            return res.status(201).json({
                success: true,
                message: 'Rating submitted successfully',
                data: serializeBigInt(savedRating),
            });
        } catch (error) {
            console.error('Error in createEventRating:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Failed to rate event', 500, 'RATE_EVENT_ERROR', error);
        }
    }

    async addEventToWishlist(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);
            const eventId = parseInt(req.body.eventId);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }

            if (!userId || isNaN(eventId)) {
                throw new BadRequestError('Invalid user or event ID')
            }

            const wishlistEntry = await eventService.addEventToWishlist(userId, eventId);


            return res.status(201).json({
                success: true,
                message: 'Event added to wishlist successfully.',
                data: serializeBigInt(wishlistEntry),
            });

        } catch (error) {
            console.error('Add to wishlist error:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error to add to wishlist', 500, 'ADD_TO_WISHLIST', error);
        }
    }

    async getFilteredAndSortedEvents(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);

            if (!userId) {
                throw new Unauthorized('Access denied: User ID is missing or invalid.')
            }
            const filters = {
                categoryIds: req.query.categoryIds?.split(',').map(Number).filter(Boolean),
                subcategoryIds: req.query.subcategoryIds?.split(',').map(Number).filter(Boolean),
                date: req.query.date,
                minDuration: parseInt(req.query.minDuration),
                maxDuration: parseInt(req.query.maxDuration),
                minPrice: parseFloat(req.query.minPrice),
                maxPrice: parseFloat(req.query.maxPrice),
                status: req.query.status,
                priceType: req.query.priceType || 'all',
                locationKeyword: req.query.locationKeyword || null, // 🆕 Filter by city/country/state substring
                search: req.query.search?.trim() || null, //
            };

            // Determine sorting method
            const sortKey = req.query.sortField?.trim() || 'soonest_available';
            const sort = getSortOrder(sortKey);
            console.log('sort: ', sort);
            const pagination = {
                trendingPage: parseInt(req.query.trendingPage) || 1,
                trendingLimit: parseInt(req.query.trendingLimit) || 5,
                flashSalePage: parseInt(req.query.flashSalePage) || 1,
                flashSaleLimit: parseInt(req.query.flashSaleLimit) || 5,
            };

            const trendingOptions = {
                basedOn: req.query.trendingBasedOn === 'ratings' ? 'ratings' : 'bookings',
                days: parseInt(req.query.trendingDays) || 7,
            };
            console.log('trendingOptions: ', trendingOptions);

            const data = await eventService.getFilteredAndSortedEvents(filters, sort, pagination, trendingOptions, userId);


            return res.status(200).json({
                success: true,
                message: 'Events fetched successfully.',
                data: serializeBigInt(data),
            });
        } catch (error) {
            console.error('Error fetching filtered events:', error);
            return res.status(500).json({
                success: false,
                message: 'Internal server error fetching filtered events',
            });
        }
    }

    async reportEvent(req, res) {
        try {
            const userId = parseInt(req.user.userId, 10);
            const { eventId, reason, additionalNote } = req.body;

            if (!userId || !eventId || !reason) {
                throw new BadRequestError(`Missing required fields`);
            }

            const report = await eventService.reportEvent({ eventId, userId, reason, additionalNote });
            return res.status(201).json({
                success: true,
                message: 'Event reported successfully.',
                data: serializeBigInt(report),
            });
        } catch (error) {
            console.error('Error reporting event:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error to report an event', 500, 'REPORT_EVENT', error);
        }
    }

    async getSpecificEventDetailsById(req, res) {
        try {
            const { eventId } = req.params;

            if (!eventId) {
                throw new BadRequestError('Event ID is required')
            }

            const event = await eventService.getSpecificEventDetailsById(eventId);

            if (!event) {
                throw new NotFoundError('Event not found');
            }

            return res.status(200).json({
                success: true,
                message: 'Event details fetched successfully.',
                data: serializeBigInt(event),
            });
        } catch (error) {
            console.error('Error fetching event:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error fetching details of an event', 500, 'EVENTS_DETAILS_ERROR', error);
        }
    };

    async uploadSpeakers(req, res) {
        try {
            const { eventId } = req.params;

            if (!eventId) {
                throw new BadRequestError('Event ID is required');
            }

            if (!req.file) {
                throw new BadRequestError('No file uploaded. Please upload a JSON or CSV file.');
            }

            const mimeType = req.file.mimetype;
            let speakersData = [];

            if (mimeType === 'application/json') {
                const fileContent = req.file.buffer.toString('utf-8');
                const parsed = JSON.parse(fileContent);

                // Extract speakers from `speakers` key if present
                speakersData = Array.isArray(parsed) ? parsed : parsed.speakers;
            } else if (mimeType === 'text/csv') {
                const bufferStream = new stream.PassThrough();
                bufferStream.end(req.file.buffer);

                const results = [];

                await new Promise((resolve, reject) => {
                    bufferStream
                        .pipe(csv())
                        .on('data', data => results.push(data))
                        .on('end', resolve)
                        .on('error', reject);
                });

                speakersData = results;
            } else {
                throw new BadRequestError('Unsupported file type. Only JSON and CSV files are allowed.');
            }

            if (!Array.isArray(speakersData) || speakersData.length === 0) {
                throw new BadRequestError('Parsed file contains no speaker data.');
            }

            await eventService.uploadSpeakers(eventId, speakersData);

            return res.status(201).json({
                success: true,
                message: 'Speakers uploaded successfully'
            });

        } catch (error) {
            console.error('Speaker upload error:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Failed to upload speakers', 500, 'SPEAKER_UPLOAD_ERROR', error);
        }
    }

    async shareEventLink(req, res) {
        try {
            const { eventId } = req.params;

            const shareUrl = await eventService.generateShareLink(eventId);

            return res.status(201).json({
                success: true,
                message: 'Share link generated.',
                data: serializeBigInt(shareUrl),
            });
        } catch (error) {
            console.error('Error generating share link:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error generating share link', 500, 'SHARE_EVENT', error);
        }
    };

    async createCampaignWithAssets(req, res) {
        try {
            const { userId, role } = req.user;

            if (!userId) {
                throw new BadRequestError('User ID is missing from the request.');
            }

            if (role !== 'business') {
                throw new BadRequestError('Only business users are allowed to create campaigns.');
            }

            const valid = validateCampaignWithAssets(req.body);
            if (!valid) {
                throw new BadRequestError(ajv.errorsText(validateCampaignWithAssets.errors));
            }

            const campaignPayload = req.body;

            const result = await eventService.createCampaignWithAssets(userId, campaignPayload);

            return res.status(201).json({
                success: true,
                message: 'Campaign created successfully.',
                data: serializeBigInt(result),
            });
        } catch (error) {
            console.error('Error creating campaign:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while creating campaign', 500, 'CREATE_CAMPAIGN', error);
        }
    }

    async getActiveAssetSlots(req, res) {
        try {
            const assetSlots = await eventService.getActiveAssetSlots();
            return res.status(201).json({
                success: true,
                message: 'Asset slots fetched successfully.',
                data: serializeBigInt(assetSlots),
            });
        } catch (error) {
            console.error('Error fetching asset slots campaign:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while fetching asset slots', 500, 'FETCH_ASSET_SLOTS', error);
        }

    }

    async getActivePlatforms(req, res) {
        try {
            const platform = await eventService.getActivePlatforms();
            return res.status(201).json({
                success: true,
                message: 'Platform lists fetched successfully.',
                data: serializeBigInt(platform),
            });
        } catch (error) {
            console.error('Error fetching platform list:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while fetching platform list', 500, 'FETCH_PLATFORM_LIST', error);
        }
    }

    async getActiveAdSpacesByPlatform(req, res) {
        try {
            const platformId = Number(req.params.platformId);

            const adSpaces = await eventService.getActiveAdSpacesByPlatform(platformId);

            return res.status(200).json({
                success: true,
                message: 'Ad space list fetched successfully.',
                data: serializeBigInt(adSpaces),
            });
        } catch (error) {
            console.error('Error fetching ad spaces by platform Id:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while fetching ad spaces by platform Id', 500, 'FETCH_AD_SPACES', error);
        }

    }

}

module.exports = new EventManagementController();