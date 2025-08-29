// Import dependencies
const prisma = require('../../config/db');
const { AppError } = require('../../utils/errorHandler');
// const s3Helper = require('../../utils/s3Helper');
// const mockServiceData = require('../../utils/mockServiceData');
const userQueryRepository = require('../../repository/userQueryRepository');
const businessQueryRepo = require('../../repository/businessQueryRepo');
const categoryQueryRepo = require('../../repository/categoryQueryRepo');
// const redisCacheService = require('../../utils/redisCacheService');
const { log } = require('console');
const platformQueryRepo = require('../../repository/platformQueryRepo');
const ticketsQueryRepo = require('../../repository/ticketsQueryRepo');
const eventManagementRepository = require('./eventManagement.repository');
const { dateStringToDate, timeStringToDate, getWhereClauseForTab, parseDurationToMinutes } = require('../../utils/utils');
const { sendPaymentRequest, receivePaymentResponse } = require('../../sqs/paymentSqsClient');
const { sendEmailNotification } = require('../../sqs/notificationSqsClient');
const { v4: uuidv4 } = require('uuid');
const slugify = require('slugify');

// Define custom error classes using AppError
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

class ConflictError extends AppError {
    constructor(message = 'Conflict occurred') {
        super(message, 409, 'CONFLICT');
    }
}

class EventManagementService {
    // === GET ALL EVENTS BASED ON FILTERS AND SEARCH ===
    async getEventsForDashboard({
        userId,
        includeBusinessLabel,
        pagination,
        filters,
        sort
    }) {
        const {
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
            status
        } = filters;

        const { skip, take } = pagination;
        const now = new Date();

        // Base WHERE filters
        const baseWhere = {
            ...(businessId && { businessId: Number(businessId) }),
            ...(category && { categoryId: Number(category) }),
            ...(subcategory && { subcategoryId: Number(subcategory) }),
            ...(platform && { platformId: Number(platform) }),
            ...(search && {
                OR: [
                    { title: { contains: search, mode: 'insensitive' } },
                    { description: { contains: search, mode: 'insensitive' } }
                ]
            }),
            ...(startDate && { startDate: { gte: new Date(startDate) } }),
            ...(endDate && { endDate: { lte: new Date(endDate) } }),
            ...(minPrice || maxPrice ? {
                tickets: {
                    some: {
                        ...(minPrice && { pricePerTicket: { gte: parseFloat(minPrice) } }),
                        ...(maxPrice && { pricePerTicket: { lte: parseFloat(maxPrice) } })
                    }
                }
            } : {}),
            ...(speaker && {
                speakers: {
                    some: {
                        id: Number(speaker)  // Make sure to convert to number if coming as string
                    }
                }
            }),
            ...(userId && {
                businessProfile: { userId: userId }
            })
        };

        // Handle platform filter based on sort.platform
        if (sort?.platform && sort.platform !== 'both') {
            const platformId = sort.platform === 'vietlist' ? 1 : 2;
            baseWhere.platformId = platformId;
        }

        // Status filters
        let statusFilters = [];
        if (status) {
            const statusArray = Array.isArray(status) ? status : [status];

            for (const statusValue of statusArray) {
                switch (statusValue.toLowerCase()) {
                    case 'all':
                        statusFilters.push({ isBanned: false });
                        break;

                    case 'published':
                        statusFilters.push({
                            status: 'published',
                            isBanned: false
                        });
                        break;

                    case 'upcoming':
                        statusFilters.push({
                            status: 'published',
                            startDate: { gt: now },
                            isBanned: false
                        });
                        break;

                    case 'ongoing':
                        statusFilters.push({
                            status: 'published',
                            startDate: { lte: now },
                            endDate: { gte: now },
                            isBanned: false
                        });
                        break;

                    case 'completed':
                        statusFilters.push({
                            status: 'published',
                            endDate: { lt: now },
                            isBanned: false
                        });
                        break;

                    case 'draft':
                        statusFilters.push({
                            status: 'draft',
                            isBanned: false
                        });
                        break;

                    case 'sold out':
                        statusFilters.push({
                            status: 'published',
                            isBanned: false,
                            tickets: {
                                some: {
                                    totalTickets: { gt: 0 },
                                    bookings: { some: { status: 'confirmed' } }
                                }
                            },
                            NOT: {
                                tickets: {
                                    some: {
                                        totalTickets: { gt: 0 },
                                        bookings: { none: { status: 'confirmed' } }
                                    }
                                }
                            }
                        });
                        break;

                    case 'ticket sale closed':
                    case 'ticketsaleclosed':
                        statusFilters.push({
                            status: 'published',
                            isBanned: false,
                            OR: [
                                { endDate: { lt: now } },
                                {
                                    tickets: {
                                        every: {
                                            OR: [
                                                { saleEndDate: { lt: now } },
                                                { saleEndDate: null }
                                            ]
                                        }
                                    }
                                }
                            ]
                        });
                        break;

                    case 'boosted':
                        statusFilters.push({
                            status: 'published',
                            isBanned: false,
                            EventBoost: {
                                some: {
                                    boostEnd: { gte: now },
                                    status: 'active'
                                }
                            }
                        });
                        break;

                    case 'banned':
                        statusFilters.push({ isBanned: true });
                        break;

                    default:
                        statusFilters.push({
                            status: statusValue,
                            isBanned: false
                        });
                        break;
                }
            }
        }

        const finalWhere = statusFilters.length
            ? { AND: [baseWhere, { OR: statusFilters }] }
            : { ...baseWhere, status: 'published', isBanned: false };

        // --------- ORDER BY logic ---------
        let orderBy = {};

        // Sort by Event Name
        if (sort?.eventName && sort.eventName !== 'none') {
            orderBy.title = sort.eventName === 'asc' ? 'asc' : 'desc';
        }

        // Sort by Date Added
        if (sort?.dateAdded && sort.dateAdded !== 'none') {
            orderBy.createdAt = sort.dateAdded === 'asc' ? 'asc' : 'desc';
        }

        // Default order if no sorting provided
        if (Object.keys(orderBy).length === 0) {
            orderBy = { createdAt: 'desc' };
        }

        // Fetch events from DB
        const allEvents = await prisma.event.findMany({
            where: finalWhere,
            orderBy,
            include: {
                category: true,
                subCategory: true,
                businessProfile: includeBusinessLabel ? { select: { businessName: true } } : false,
                platformSource: true,
                EventBoost: {
                    where: { boostEnd: { gte: now }, status: 'active' },
                    orderBy: { boostEnd: 'asc' },
                    take: 1
                },
                eventMedia: {
                    where: { isPrimary: true },
                    take: 1
                },
                tickets: true,
                _count: {
                    select: {
                        tickets: {
                            where: {
                                bookings: { some: { status: 'confirmed' } }
                            }
                        }
                    }
                }
            }
        });

        // Helper to parse durations to minutes
        function parseDurationToMinutes(str) {
            if (!str) return null;
            const s = str.trim().toLowerCase();
            if (s.endsWith('hrs') || s.endsWith('hr')) return parseFloat(s) * 60;
            if (s.endsWith('mins') || s.endsWith('min')) return parseFloat(s);
            return parseFloat(s);
        }

        const minDurMin = parseDurationToMinutes(minDuration);
        const maxDurMin = parseDurationToMinutes(maxDuration);

        // Filter events by duration range
        let filteredEvents = allEvents.filter(event => {
            const startDateTime = new Date(event.startDate);
            const endDateTime = new Date(event.endDate);

            if (event.startTime instanceof Date) {
                startDateTime.setHours(event.startTime.getHours(), event.startTime.getMinutes(), 0, 0);
            }

            if (event.endTime instanceof Date) {
                endDateTime.setHours(event.endTime.getHours(), event.endTime.getMinutes(), 0, 0);
            }

            const durationInMinutes = Math.round((endDateTime - startDateTime) / 60000);
            if (minDurMin && durationInMinutes < minDurMin) return false;
            if (maxDurMin && durationInMinutes > maxDurMin) return false;

            return true;
        });

        // Calculate duration for each event
        filteredEvents = filteredEvents.map(event => {
            const startDateTime = new Date(event.startDate);
            const endDateTime = new Date(event.endDate);

            if (event.startTime instanceof Date) {
                startDateTime.setHours(event.startTime.getHours(), event.startTime.getMinutes(), 0, 0);
            }

            if (event.endTime instanceof Date) {
                endDateTime.setHours(event.endTime.getHours(), event.endTime.getMinutes(), 0, 0);
            }

            const durationInMinutes = Math.round((endDateTime - startDateTime) / 60000);

            return {
                ...event,
                durationInMinutes
            };
        });

        // Apply duration sorting if needed
        if (sort?.duration && sort.duration !== 'none') {
            filteredEvents.sort((a, b) => {
                return sort.duration === 'asc'
                    ? a.durationInMinutes - b.durationInMinutes
                    : b.durationInMinutes - a.durationInMinutes;
            });
        }

        // --------- PAGINATION ---------
        const total = filteredEvents.length;
        const paginatedEvents = filteredEvents.slice(skip, skip + take);

        // --------- MAP data for response ---------
        const mappedData = paginatedEvents.map(event => {
            const now = new Date();
            const boost = event.EventBoost?.[0];
            const boostEndDate = boost?.boostEnd ? new Date(boost.boostEnd) : null;

            let boostEnding = null;
            if (boostEndDate) {
                const diffMs = boostEndDate.getTime() - now.getTime();
                if (diffMs > 0) {
                    const diffSeconds = Math.floor(diffMs / 1000);
                    const hours = Math.floor(diffSeconds / 3600);
                    const minutes = Math.floor((diffSeconds % 3600) / 60);
                    const seconds = diffSeconds % 60;

                    let parts = [];
                    if (hours > 0) parts.push(`${hours} hr${hours > 1 ? 's' : ''}`);
                    if (minutes > 0) parts.push(`${minutes} min`);
                    if (hours === 0 && minutes === 0) parts.push(`${seconds} sec${seconds > 1 ? 's' : ''}`);

                    boostEnding = `Boost Ending in ${parts.join(' ')}`;
                }
            }

            const totalTickets = event.tickets?.reduce((sum, t) => sum + (t.totalTickets || 0), 0) || 0;
            const bookedTickets = event._count?.tickets || 0;

            const ticketPrices = event.tickets?.map(t => parseFloat(t.pricePerTicket)).filter(p => !isNaN(p)) || [];
            const minTicketPrice = ticketPrices.length > 0 ? Math.min(...ticketPrices) : null;

            return {
                id: event.id,
                title: event.title,
                coverImage: event.eventMedia?.[0]?.thumbnailUrl || event.eventMedia?.[0]?.url || null,
                startDate: event.startDate,
                endDate: event.endDate,
                startTime: event.startTime,
                endTime: event.endTime,
                categoryName: event.category?.categoryName,
                subcategoryName: event.subCategory?.subcategoryName,
                platformSource: event.platformSource?.source,
                platformId: event.platformId,
                publicationSource: event.platformSource?.source === 'vietlist'
                    ? 'Published on Vietlist'
                    : 'Published on my store front',
                businessName: includeBusinessLabel ? event.businessProfile?.businessName : undefined,
                bookedTickets,
                totalTickets,
                venue: event.location,
                isFree: minTicketPrice === 0,
                ticketPrice: minTicketPrice === 0
                    ? 'Free'
                    : minTicketPrice != null
                        ? `$${minTicketPrice.toFixed(2)}`
                        : 'N/A',
                tags: event.tags || [],
                isBanned: event.isBanned,
                banReason: event.banReason,
                hasIssue: event.hasIssue,
                issueMessage: event.issueMessage,
                boostEnd: boostEndDate,
                boostEnding,
                boostAction: boost ? 'Extend Boost' : 'Boost Event',
                canEdit: !event.isBanned,
                duration: event.durationInMinutes,
                status: event.status,
                isSoldOut: totalTickets > 0 && bookedTickets >= totalTickets
            };
        });

        // Pagination summary
        let startItem = skip + 1;
        let endItem = Math.min(skip + take, total);
        let pageSummary = total === 0
            ? 'No items to display'
            : `Showing ${startItem}–${endItem} of ${total} items`;

        return {
            data: mappedData,
            pagination: {
                total,
                page: Math.floor(skip / take) + 1,
                limit: take,
                totalPages: Math.ceil(total / take),
                startItem,
                endItem,
                pageSummary
            }
        };
    }

    // === GET SPEAKER NAMES BY USER ID ===
    async getSpeakerNamesByUserId(userId) {
        return await eventManagementRepository.getSpeakerNamesByBusinessUser(userId);
    }

    // === GET BUSINESS NAMES BY USER ID ===
    async getBusinessNames(userId) {
        return await eventManagementRepository.getBusinessProfilesByUserId(userId);
    }

    // === GET CATEGORIES BY USER ID ===
    async getCategoriesWithSubcategoriesByUser(userId) {
        return await eventManagementRepository.getCategoriesWithSubcategoriesByUser(userId);
    }

    // === GET EVENT PARTICIPANTS ===
    async getEventParticipants(eventId, page = 1, limit = 10) {
        return await eventManagementRepository.getEventParticipants(eventId, page, limit);
    }

    // === GET WAITING PARTICIPANTS ===
    async getWaitingParticipants(eventId, page = 1, limit = 10) {
        return await eventManagementRepository.getWaitingParticipants(eventId, page, limit);
    }

    // === GET EVENT REVIEWS ===
    async getEventReviews(eventId, page = 1, limit = 10) {
        return await eventManagementRepository.getEventReviews(eventId, page, limit);
    }

    // === GET REPORTED REVIEWS ===
    async getReportedEvents(eventId, page = 1, limit = 10) {
        return await eventManagementRepository.getReportedEventReports(eventId, page, limit);
    }

    // === GET BUSINESS ID BY USER ID ===
    async getBusinessIdsByUserId(userId) {
        try {
            const businessProfiles = await businessQueryRepo.getBusinessProfilesByUserId(userId);

            if (!Array.isArray(businessProfiles) || businessProfiles.length === 0) {
                console.log(`No business profiles found for user ID: ${userId}`);
                return [];
            }

            const businessIds = businessProfiles.map(profile => profile.id);
            console.log(`Found business IDs for user ID ${userId}:`, businessIds);
            return businessIds;
        } catch (error) {
            console.error('Error in createEvent:', error);
            if (error instanceof AppError) {
                throw error;  // re-throw known custom errors as-is
            }
            throw new InternalServerError('Internal server error', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    // === GET EVENT BY ID ===
    async getEventById(eventId) {
        try {
            // Ensure eventId is a number
            const id = Number(eventId);
            if (isNaN(id)) {
                throw new NotFoundError('Invalid event ID');
            }

            const event = await eventManagementRepository.getEventById(id);

            if (!event) {
                throw new NotFoundError('Event not found');
            }

            return event;
        } catch (error) {
            console.error('Error in getEventById service:', error);
            if (error instanceof NotFoundError) {
                throw error;
            }
            throw new InternalServerError('Internal server error while fetching event', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    // === BOOST AN EVENT WITH SLOT ===
    async boostEventWithSlot({ eventId, createdBy, durationHours, boostStart, boostSlotId }) {
        if (!eventId || !createdBy || !durationHours || !boostStart || !boostSlotId) {
            throw new BadRequestError("Missing required boost parameters");
        }

        const boostStartDate = new Date(boostStart);
        if (isNaN(boostStartDate.getTime())) {
            throw new BadRequestError("Invalid boostStart date");
        }

        try {
            const boostSlot = await eventManagementRepository.getBoostSlotById(boostSlotId);
            if (!boostSlot) {
                throw new BadRequestError("Invalid boost slot selected");
            }


            const boostEndDate = new Date(boostStartDate.getTime() + durationHours * 60 * 60 * 1000);

            const boostRecord = await eventManagementRepository.createBoost({
                eventId,
                createdBy,
                boostSlotId,
                durationHours,
                boostStart: boostStartDate,
                boostEnd: boostEndDate,
                creditDeducted: boostSlot.creditCost,
                status: 'scheduled',
                createdAt: new Date(),
                updatedAt: new Date(),
            });

            return boostRecord;

        } catch (error) {
            console.error("Error in boostEventWithSlot service:", error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError("Internal server error", 500, "INTERNAL_SERVER_ERROR", error);
        }
    };

    // === GET ACTIVE BOOST BY EVENT ID ===
    async getExistingOrUpcomingBoostByEventId(eventId) {
        try {
            return await eventManagementRepository.getExistingOrUpcomingBoostByEventId(eventId);
        } catch (error) {
            throw new InternalServerError('Failed to fetch boost', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    // === UPDATE BOOST DURATION ===
    async updateBoostDuration(boostId, updatedDurationHours) {
        try {
            if (!boostId) {
                throw new BadRequestError("Boost ID is required");
            }
            if (typeof updatedDurationHours !== "number" || updatedDurationHours <= 0) {
                throw new BadRequestError("Updated duration must be a positive number");
            }

            const updatedBoost = await eventManagementRepository.updateBoostDuration(boostId, updatedDurationHours);
            return updatedBoost;
        } catch (error) {
            console.error("Error updating boost duration:", error);
            if (error instanceof AppError) {
                throw error;
            }
            throw new InternalServerError('Internal server error while updating boost duration', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    // === GET EVENT AGGREGATE BY ID ===
    async getEventAggregateById(eventId) {
        try {
            // Ensure eventId is a number
            const id = Number(eventId);
            if (isNaN(id)) {
                throw new NotFoundError('Invalid event ID');
            }

            const event = await eventManagementRepository.getEventAggregateById(id);

            if (!event) {
                throw new NotFoundError('Event not found');
            }

            return event;
        } catch (error) {
            console.error('Error in getEventById service:', error);
            if (error instanceof NotFoundError) {
                throw error;
            }
            throw new InternalServerError('Internal server error while fetching event', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    // === GET USER CREDITS ===
    async getUserCredits(userId) {
        try {
            return await eventManagementRepository.getUserCredits(userId);
        } catch (error) {
            console.error('Error in getUserCredits service:', error);
            throw new InternalServerError('Internal server error while fetching user credits', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    // === DEDUCT USER CREDITS ===
    async deductUserCredits(userId, amount, context = {}) {
        try {
            return await eventManagementRepository.deductUserCredits(userId, amount, context);
        } catch (error) {
            console.error('Error in deductUserCredits service:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while deducting user credits', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    }

    async getEventOwnerBusinessId(eventId) {
        try {
            return await eventManagementRepository.getEventOwnerBusinessId(eventId)
        } catch (error) {
            console.error('Error in getting event owner business id:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Internal server error while getting event owner business id', 500, 'INTERNAL_SERVER_ERROR', error);
        }

    }


    // === UPSERT SPEAKERS ===
    async upsertSpeaker(speakerData) {
        try {
            return await eventManagementRepository.upsertSpeaker(speakerData);
        } catch (error) {
            console.error('Error in upsertSpeaker service:', error);
            throw new InternalServerError('Internal server while upserting speaker', 500, 'INTERNAL_SERVER_ERROR', error);
        }
    };

    // === UPSERT TICKETS ===
    async upsertTicket(eventId, ticket) {
        const ticketData = {
            ...ticket,
            eventId,
            startDate: dateStringToDate(ticket.startDate),
            startTime: timeStringToDate(ticket.startTime),
            endDate: dateStringToDate(ticket.endDate),
            endTime: timeStringToDate(ticket.endTime),
        };
        return await eventManagementRepository.upsertTicket(ticketData);
    };

    // === GET CREDIT COST BY ACTION ===
    async getCreditCostByAction(action) {
        return await eventManagementRepository.getCreditCostByAction(action);
    }

    // === UPSERT EVENTS ===
    async upsertEvent(eventId, updateData) {
        try {
            // Upsert the event itself
            const event = await eventManagementRepository.upsertEvent(eventId, updateData);

            // After event upsert, handle event_sessions
            const { isSingleDay, startDate, endDate, startTime, endTime } = updateData;

            // Prepare sessions array
            const sessions = [];

            if (isSingleDay) {
                // Single session for single day event
                sessions.push({
                    eventId: event.id,
                    sessionDate: new Date(startDate),
                    sessionStartTime: startTime || null,
                    sessionEndTime: endTime || null,
                });
            } else {
                // Multiple days: loop from startDate to endDate and create a session for each day
                let currentDate = new Date(startDate);
                const lastDate = new Date(endDate);

                while (currentDate <= lastDate) {
                    sessions.push({
                        eventId: event.id,
                        sessionDate: new Date(currentDate),
                        sessionStartTime: startTime || null,
                        sessionEndTime: endTime || null,
                    });

                    // Increment date by 1 day
                    currentDate.setDate(currentDate.getDate() + 1);
                }
            }

            // Upsert sessions (delete old sessions and insert new ones for simplicity)
            await eventManagementRepository.upsertEventSessions(event.id, sessions);

            return event;
        } catch (error) {
            console.error('Error updating event and sessions:', error);
            throw new InternalServerError('Error updating event and sessions', 500, 'EVENT_UPDATE_FAILED', error);
        }
    }

    // === UPDATE EVENT STATUS AND SCHEDULE EVENTS ===
    async updateEventStatusAndSchedule(eventId, updateData) {
        try {
            const updatedEvent = await eventManagementRepository.updateEventStatusAndSchedule(eventId, updateData);
            return updatedEvent;
        } catch (error) {
            console.error('Error updating event by ID:', error);
            if (error instanceof AppError) throw error;
            throw new InternalServerError('Error updating event by ID', 500, 'EVENT_UPDATE_FAILED', error);
        }
    };

    // === GET BOOST SLOTS ===
    async getBoostSlots() {
        try {
            return await eventManagementRepository.getBoostSlots();
        } catch (error) {
            console.error('Service error fetching boost slots:', error);
            throw error;
        }
    }


    // === GET BOOST SLOTS BY ID ===
    async getBoostSlotById(boostSlotId) {
        try {
            const boostSlot = await eventManagementRepository.getBoostSlotById(boostSlotId);
            return boostSlot;
        } catch (error) {
            console.error('Error fetching boost slot by ID:', error);
            throw new InternalServerError('Error fetching boost slot', 500, 'BOOST_SLOT_FETCH_FAILED', error);
        }
    };

    // === GET ACTIVE ADS BY FILTERS ===
    async getActiveAds(filters = {}) {
        try {
            const ads = await eventManagementRepository.getActiveAds(filters);
            return ads;
        } catch (error) {
            console.error('Error in getActiveAds service:', error);
            throw new InternalServerError(
                'Internal server error while fetching ads',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    }

    async getDashboardMetrics(userId, businessId) {
        const businessProfile = await eventManagementRepository.getBusinessProfileFirst(userId, businessId);

        if (!businessProfile) throw new ForbiddenError('Access denied');

        const eventIds = await prisma.event.findMany({
            where: { businessId: businessProfile.id },
            select: { id: true },
        });

        const eventIdList = eventIds.map(e => e.id);
        if (eventIdList.length === 0) {
            return {
                registrationStatistics: [],
                attendanceStatistics: { registered: 0, checkedIn: 0, notCheckedIn: 0 },
                popularEventsStatistics: [],
                ticketSalesStatistics: { elite: 0, general: 0, totalTickets: 0, earlyBird: 0 },
            };
        }

        const [registrationChartData, attendanceMetrics, popularEvents, ticketSales] = await Promise.all([
            eventManagementRepository.getMonthlyRegistrationStats(eventIdList),
            eventManagementRepository.getAttendanceMetrics(eventIdList),
            eventManagementRepository.getPopularEvents(eventIdList),
            eventManagementRepository.getTicketSalesByUserType(eventIdList),
        ]);

        return {
            registrationStatistics: registrationChartData,
            attendanceStatistics: attendanceMetrics,
            popularEventsStatistics: popularEvents,
            ticketSalesStatistics: ticketSales,
        };
    }

    async getEventDetailsById(eventId) {
        const event = await eventManagementRepository.getEventWithRelations(eventId);
        const ticketIds = event.tickets.map(t => t.id);
        const bookings = await eventManagementRepository.getConfirmedBookings(ticketIds);

        const ticketsSold = bookings.reduce((sum, b) => sum + b.quantity, 0);
        const revenue = bookings.reduce((sum, b) => sum + b.quantity * Number(b.ticket.pricePerTicket), 0);
        const totalTickets = event.tickets.reduce((sum, t) => sum + t.totalTickets, 0);
        const availableTickets = totalTickets - ticketsSold;

        return {
            eventId: event.id,
            title: event.title,
            description: event.description,
            startingFrom: Math.min(...event.tickets.map(t => Number(t.price))),
            startDate: event.startDate,
            endDate: event.endDate,
            startTime: event.startTime,
            endTime: event.endTime,
            location: event.location,
            salesMetrics: {
                totalTickets,
                ticketSold: ticketsSold,
                availableTickets,
                revenue
            },
            speakers: event.speakers.map(s => ({
                eventId: s.eventId,
                name: s.speakerName,
                speakerBio: s.speakerBio,
                speakerTitle: s.speakerTitle,
                sessionStartTime: s.sessionStartTime,
                sessionEndTime: s.sessionEndTime
            })),
            platformSource: {
                platFormSourceName: event.platformSource?.sourceName || null,
                platFormSlug: event.platformSource?.slug || null,
            },
            businessProfile: {
                businessName: event.businessProfile?.businessName || null,
                address: event.businessProfile?.businessName || null,
                fax: event.businessProfile?.fax || null,
                businessSize: event.businessProfile?.businessSize || null,
                revenueReport: event.businessProfile?.revenueReport || null,
                categoryId: event.businessProfile?.categoryId || null,
                subCategoryId: event.businessProfile?.subCategoryId || null,
                createdAt: event.businessProfile?.createdAt || null,
                updatedAt: event.businessProfile?.updatedAt || null,
            },
            eventMedia: event.eventMedia.map(m => ({
                id: m.id,
                eventId: m.eventId,
                mediaType: m.mediaType,
                url: m.url,
                thumbnailUrl: m.thumbnailUrl,
                isPrimary: m.isPrimary,
                altText: m.altText
            }))
        };
    };

    async postReview({ userId, eventId, content }) {
        try {
            const eventExists = await eventManagementRepository.checkEventExists(eventId);
            if (!eventExists) {
                throw new NotFoundError('Event not found');
            }

            return await eventManagementRepository.postReview({ userId, eventId, content });
        } catch (error) {
            console.log('Error while creating review: ', error);
            if (error instanceof AppError) {
                throw error;
            }

            // Handle all unknown errors as internal server errors
            throw new InternalServerError('Internal server while creating review', 500, 'INTERNAL_SERVER_ERROR', error);

        }
    }

    async softDeleteReviewById(id) {
        try {
            const review = await eventManagementRepository.softDeleteReviewById(id);
            if (!review) {
                throw new NotFoundError('Review not found');
            }
            return review;
        } catch (error) {
            console.error('Error while soft-deleting review: ', error);
            if (error instanceof AppError) {
                throw error;
            }
            throw new InternalServerError(
                'Internal server error while soft-deleting review',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    };

    async postReviewReply(reviewId, businessId, userId, comment) {
        return await eventManagementRepository.postReviewReply(
            reviewId,
            businessId,
            userId,
            comment
        );

    }

    async reportReview({ reviewId, userId, reason, additionalNote }) {
        return await eventManagementRepository.reportReview({
            reviewId,
            userId,
            reason,
            additionalNote
        });
    }

    async createEventMediaService(data) {
        try {
            return await eventManagementRepository.createEventMediaService(data);
        } catch (error) {
            throw new InternalServerError(
                'Internal server error while getting creating event media service',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    };

    async fetchEventAndRelatedTicket(eventId) {
        try {
            return await eventManagementRepository.fetchEventAndRelatedTicket(eventId)

        } catch (error) {
            throw new InternalServerError(
                'Internal server error while fetching event and related ticket',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    }

    async checkIfExistingWaiting(userId, eventId) {
        try {
            return await eventManagementRepository.checkIfExistingWaiting(userId, eventId)
        } catch (error) {
            throw new InternalServerError(
                'Internal server error while checking if existing waiting',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    }

    async insertUserIntoWaitingList(data) {
        try {
            return await eventManagementRepository.insertUserIntoWaitingList(data)
        } catch (error) {
            throw new InternalServerError(
                'Internal server error while inserting into waiting list',
                500,
                'INTERNAL_SERVER_ERROR',
                error
            );
        }
    }

    async processBooking({
        userId,
        ticketId,
        quantity,
        redeemPoints,
        paymentMethod,
        cardDetails,
        couponCode,
        giftCardCode,
        serviceId
    }) {
        // Step 1: Fetch the selected ticket
        const ticket = await eventManagementRepository.findUniqueTicket(ticketId);
        if (!ticket) throw new BadRequestError('Ticket not found');

        // Step:2 Fetch user (needed for gift card, email notification, etc.)
        const user = await eventManagementRepository.getUserById(userId);
        if (!user) throw new BadRequestError('User not found');

        // Step 3: Check ticket availability
        const totalBooked = await eventManagementRepository.getTotalBookedTicketsForTicket(ticketId);
        if (ticket.totalCapacity !== null && (totalBooked + quantity > ticket.totalCapacity)) {
            throw new BadRequestError('Not enough available tickets for this event.');
        }

        // Step 4: Prevent 'free' payment method for paid tickets
        if (ticket.pricePerTicket > 0 && paymentMethod === 'free') {
            throw new BadRequestError('Invalid payment method: cannot use "free" for a paid ticket.');
        }

        // Step 5: Calculate the base total before discounts
        let baseAmount = ticket.pricePerTicket * quantity;
        let discount = 0;
        let loyaltyUsed = 0;
        const now = new Date();

        // Step 6: Apply first-time booking discount if eligible
        const previousBooking = await eventManagementRepository.checkIfPreviousBooking(userId);
        if (!previousBooking && ticket.isFirstTimeDiscountEnabled) {
            if (ticket.firstTimeDiscountType === 'flat') {
                discount += ticket.firstTimeDiscountValue;
            } else if (ticket.firstTimeDiscountType === 'percentage') {
                discount += (ticket.firstTimeDiscountValue / 100) * baseAmount;
            }
        }

        // Step 7: Apply flash sale discount if currently active
        if (
            ticket.isFlashSaleEnabled &&
            now >= ticket.flashSaleStartDateTime &&
            now <= ticket.flashSaleEndDateTime
        ) {
            if (ticket.flashSaleDiscountType === 'flat') {
                discount += ticket.flashSaleDiscountValue;
            } else if (ticket.flashSaleDiscountType === 'percentage') {
                discount += (ticket.flashSaleDiscountValue / 100) * baseAmount;
            }
        }

        // Step 8: Redeem loyalty points if allowed and valid
        if (redeemPoints && ticket.minPointsToRedeem && redeemPoints >= ticket.minPointsToRedeem) {
            const userPoints = await eventManagementRepository.fetchUsersAvailableLoyaltyPoints(userId);
            loyaltyUsed = Math.min(redeemPoints, userPoints?.availablePoints || 0);

            if (ticket.pointConversionRate) {
                const redeemDiscount = loyaltyUsed * ticket.pointConversionRate;
                discount += parseFloat(redeemDiscount.toFixed(2));

                // Deduct loyalty points from user's balance
                await eventManagementRepository.redeemPoints(userId, loyaltyUsed, ticket.eventId, 'booking');
            }
        }

        // Step 9: Apply coupon code if provided
        if (couponCode) {
            // Fetch the coupon by code
            const coupon = await eventManagementRepository.findValidCouponByCode(couponCode);

            // Validate coupon existence
            if (!coupon) {
                throw new BadRequestError('Invalid or expired coupon code');
            }

            // Ensure the coupon is active and published
            if (
                coupon.status !== 'PUBLISHED' ||
                (coupon.scheduledAt && now < coupon.scheduledAt) ||
                (coupon.expiredAt && now > coupon.expiredAt)
            ) {
                throw new BadRequestError('Coupon is not active');
            }

            // Check if coupon is elite-only and user is not elite
            if (coupon.isForEliteUser) {
                const isElite = await eventManagementRepository.checkIfUserIsElite(userId);
                if (!isElite) {
                    throw new BadRequestError('This coupon is only available to elite users');
                }
            }

            // Check if coupon usage limit has been reached
            if (coupon.usageLimit && coupon.redeemedCount >= coupon.usageLimit) {
                throw new BadRequestError('Coupon usage limit has been reached');
            }

            // Optional: Check if the user has already used this coupon
            const userAlreadyUsedCoupon = await eventManagementRepository.hasUserUsedCoupon(userId, coupon.id);
            if (userAlreadyUsedCoupon) {
                throw new BadRequestError('You have already used this coupon');
            }

            // Apply the coupon discount
            if (coupon.discountType === 'flat') {
                discount += coupon.discountValue;
            } else if (coupon.discountType === 'percentage') {
                discount += (coupon.discountValue / 100) * baseAmount;
            }

            // Track coupon usage
            await eventManagementRepository.incrementCouponRedemption(coupon.id, userId);
        }

        // Step 10: Apply gift card balance if provided
        if (giftCardCode) {
            const userEmail = user.email;

            // Get businessId from the ticket or event if available
            const businessId = ticket.businessId || null;
            const giftCardDiscount = await this.applyGiftCardDiscount({
                userId,
                giftCardCode,
                baseAmount,
                currentDiscount: discount,
                userEmail,
                businessId,
                serviceId
            });
            discount += giftCardDiscount;
        }

        // Step 11: Final amount to pay after all discounts
        const finalAmount = Math.max(0, baseAmount - discount);
        const isFree = finalAmount === 0;

        // Step 12: Handle payment and booking creation
        let booking;

        if (!isFree) {
            // Paid ticket flow
            if (paymentMethod === 'card') {
                // Validate card details
                if (!cardDetails?.cardNumber || !cardDetails?.expiryMonth || !cardDetails?.expiryYear || !cardDetails?.cvv) {
                    throw new BadRequestError('Card details are incomplete');
                }

                // Create a pending booking first
                booking = await eventManagementRepository.createBooking({
                    userId,
                    ticketId,
                    quantity,
                    amountPaid: finalAmount,
                    status: 'pending',
                    paymentMethod,
                    bookedAt: new Date(),
                    updatedAt: new Date()
                });


                // Send payment request to payment microservice via SQS
                await sendPaymentRequest({
                    userId,
                    amount: finalAmount,
                    cardDetails,
                    bookingId: booking.id,
                    ticketId,
                    quantity
                });

                // Wait for payment response synchronously
                const paymentResponse = await receivePaymentResponse(booking.id);

                if (paymentResponse?.status === 'success') {
                    // Update booking to confirmed
                    await prisma.bookings.update({
                        where: { id: booking.id },
                        data: { status: 'confirmed', updatedAt: new Date() }
                    });

                    // Award loyalty points if enabled
                    if (ticket.isCreditPointsEnabled && ticket.pointsEarnedPerTicket) {
                        const points = ticket.pointsEarnedPerTicket * quantity;
                        await eventManagementRepository.awardPoints({
                            userId,
                            eventId: ticket.eventId,
                            points,
                            source: 'booking',
                            remarks: `Points for booking ticket ${ticketId}`
                        });
                    }

                    booking.status = 'confirmed';
                } else {
                    // Update booking to payment_failed
                    await prisma.bookings.update({
                        where: { id: booking.id },
                        data: { status: 'payment_failed', updatedAt: new Date() }
                    });

                    booking.status = 'payment_failed';
                }

                // Return booking info with updated status
                return {
                    booking,
                    finalAmount,
                    discount,
                    loyaltyUsed,
                    isFree,
                    paymentMethod
                };

            } else if (paymentMethod === 'venue') {
                // No online payment required — mark as confirmed
                booking = await eventManagementRepository.createBooking({
                    userId,
                    ticketId,
                    quantity,
                    amountPaid: finalAmount,
                    status: 'confirmed',
                    paymentMethod,
                    bookedAt: new Date(),
                    updatedAt: new Date()
                });

            } else {
                throw new BadRequestError('Invalid payment method');
            }

        } else {
            // Free ticket flow
            paymentMethod = 'free';
            booking = await eventManagementRepository.createBooking({
                userId,
                ticketId,
                quantity,
                amountPaid: 0,
                status: 'confirmed',
                paymentMethod,
                bookedAt: new Date(),
                updatedAt: new Date()
            });

            // Send confirmation email
        }

        // Step 13: Award loyalty points if enabled (for venue and free)
        if (ticket.isCreditPointsEnabled && ticket.pointsEarnedPerTicket) {
            const points = ticket.pointsEarnedPerTicket * quantity;
            await eventManagementRepository.awardPoints({
                userId,
                eventId: ticket.eventId,
                points,
                source: 'booking',
                remarks: `Points for booking ticket ${ticketId}`
            });
        }

        // Step 14: Return complete booking summary
        return {
            booking,
            finalAmount,
            discount,
            loyaltyUsed,
            isFree,
            paymentMethod
        };
    }

    async applyGiftCardDiscount({ userId, giftCardCode, baseAmount, currentDiscount, userEmail, businessId = null, serviceId = null }) {
        const giftCard = await eventManagementRepository.getValidGiftCardForUser({
            userId,
            code: giftCardCode
        });

        if (!giftCard) throw new BadRequestError('Invalid or expired gift card');

        if (giftCard.expiredAt && new Date() > giftCard.expiredAt) {
            throw new BadRequestError('Gift card expired');
        }

        const giftCardValue = giftCard.value;
        const applicableDiscount = Math.min(giftCardValue, baseAmount - currentDiscount);

        // Deduct or mark as used
        if (applicableDiscount < giftCardValue) {
            await eventManagementRepository.updateGiftCardValue(giftCard.id, giftCardValue - applicableDiscount);
        } else {
            await eventManagementRepository.markGiftCardAsUsed(giftCard.id);
        }

        // Track gift card usage
        await eventManagementRepository.createGiftCardUsage({
            userGiftCardId: giftCard.id,
            usedByEmail: userEmail,
            amountUsed: applicableDiscount,
            businessId,
            serviceId // need to know from which table is this associated with
        });

        return applicableDiscount;
    }

    async sendBookingConfirmation(user, ticket, quantity, finalAmount, booking) {
        await sendEmailNotification({
            to: user.email,
            subject: 'Booking Confirmed',
            template: 'booking_confirmation',
            data: {
                name: user.name,
                eventTitle: ticket.title,
                quantity,
                amountPaid: finalAmount,
                bookingId: booking.id
            },
            bookingId: booking.id
        });
    }

    async createOrUpdateEventRating({ eventId, userId, rating }) {
        // Check if rating exists
        const existing = await eventManagementRepository.findEventRatingByUser(eventId, userId);

        if (existing) {
            // Update rating
            return eventManagementRepository.updateEventRating(existing.id, rating);
        } else {
            // Create new rating
            return eventManagementRepository.createEventRating({ eventId, userId, rating });
        }
    }

    async addEventToWishlist(userId, eventId) {
        if (!userId || !eventId) {
            throw new BadRequestError('User ID and Event ID are required.');
        }

        const alreadyExists = await eventManagementRepository.checkIfAlreadyWished(userId, eventId);
        if (alreadyExists) {
            throw new ConflictError('Event already in wishlist.');
        }

        return await eventManagementRepository.addEventToWishlist(userId, eventId);
    }

    async getFilteredAndSortedEvents(filters, sort, pagination, trendingOptions, userId) {
        return await eventManagementRepository.fetchTrendingAndFlashSaleEvents(
            filters,
            sort,
            pagination,
            trendingOptions,
            userId
        );
    }

    async reportEvent({ eventId, userId, reason, additionalNote }) {
        // Check if already reported
        const existingReport = await eventManagementRepository.findByEventAndUser(eventId, userId);
        if (existingReport) {
            throw new ConflictError('You have already reported this event.');
        }

        // Create new report
        return eventManagementRepository.createReport({ eventId, userId, reason, additionalNote });
    }

    async getSpecificEventDetailsById(eventId, userId) {
        return await eventManagementRepository.getSpecificEventDetailsById(eventId, userId);
    }

    async uploadSpeakers(eventId, speakersData) {
        if (!eventId || !Array.isArray(speakersData)) {
            throw new BadRequestError('Invalid upload data');
        }

        return await eventManagementRepository.bulkInsertSpeakers(eventId, speakersData);
    }

    async generateShareLink(eventId) {
        // Fetch event with platform data
        const event = await eventManagementRepository.getEventByIdWithPlatform(eventId);
        if (!event) throw new NotFoundError('Event not found');
        if (!event.platformId) throw new NotFoundError('Platform not found for this event');

        const platformSlug = event.platformSource.slug; // only one slug

        // Slugify event title
        const slugTitle = slugify(event.title, {
            lower: true,
            strict: true,
            trim: true,
        });

        // Get or create share code
        const existing = await eventManagementRepository.getShareByEventId(eventId);
        let shareCode;

        if (existing) {
            shareCode = existing.shareCode;
        } else {
            const shortUUID = () => uuidv4().split('-')[0]; // short, unique
            shareCode = shortUUID();
            await eventManagementRepository.insertShareCode(eventId, shareCode);
        }

        // Build final URL using platform slug as subdomain
        const baseUrl = `https://${platformSlug}.${process.env.ROOT_DOMAIN}`; // e.g., vietlist.yourdomain.com

        return `${baseUrl}/events/${slugTitle}-${eventId}/${shareCode}`;
    }

    async createCampaignWithAssets(userId, payload) {
        const {
            businessId,
            title,
            description = null,
            status = 'draft',
            assets
        } = payload;

        if (!assets || !Array.isArray(assets) || assets.length === 0) {
            throw new BadRequestError('At least one asset is required to create a campaign.');
        }

        // 1. Get unique slot IDs
        const slotIds = [...new Set(assets.map(asset => asset.slotId))];

        // 2. Fetch slot details from DB
        const slotDetailsArray = await eventManagementRepository.getSlotDetailsByIds(slotIds);

        if (!slotDetailsArray || slotDetailsArray.length === 0) {
            throw new BadRequestError('No valid asset slots found for the provided slot IDs.');
        }

        const slotDetailsMap = {};
        for (const [slotId, slot] of Object.entries(slotDetailsArray)) {
            slotDetailsMap[slotId] = slot;
        }

        // 3. Attach credit cost and duration to each asset
        for (const asset of assets) {
            const slotInfo = slotDetailsMap[asset.slotId];

            if (!slotInfo) {
                throw new BadRequestError(`Invalid slot ID: ${asset.slotId}`);
            }

            const creditCost = Number(slotInfo.creditCost);
            const duration = Number(slotInfo.duration); // in minutes

            if (!Number.isFinite(creditCost) || creditCost <= 0 || !Number.isFinite(duration) || duration <= 0) {
                throw new BadRequestError(`Slot ${asset.slotId} has invalid credit cost or duration.`);
            }

            asset.creditCost = creditCost;
            asset.duration = duration;
        }

        // 4. Calculate total credit cost
        const totalCost = assets.reduce((sum, asset) => sum + asset.creditCost, 0);

        // 5. Deduct credits from user
        const assetTypes = [...new Set(assets.map(asset => asset.assetType))];
        await eventManagementRepository.deductUserCredits(userId, totalCost, {
            action: 'createCampaign',
            description: `Deducted ${totalCost} credits for campaign assets (types: ${assetTypes.join(', ')})`,
            businessId,
            referenceType: 'campaign',
            isSystemGenerated: false,
        });

        // 6. Calculate independent durationStart and durationEnd for each asset
        const now = new Date();
        for (const asset of assets) {
            const start = asset.durationStart ? new Date(asset.durationStart) : new Date(now);
            const end = new Date(start.getTime() + asset.duration * 60 * 1000);

            asset.durationStart = start;
            asset.durationEnd = end;
        }

        // 7. Create the campaign (startedAt and completedAt explicitly set to null)
        const campaign = await prisma.campaign.create({
            data: {
                businessId,
                title,
                description,
                status,
                startedAt: null,
                completedAt: null,
                totalCost,
                createdBy: userId,
                updatedBy: userId,
                createdAt: new Date(),
                updatedAt: new Date()
            }
        });

        const campaignId = campaign.id;

        // 8. Enrich and insert all assets
        const enrichedAssets = assets.map(asset => ({
            campaignId,
            platformId: asset.platformId,
            adSpaceId: asset.adSpaceId,
            slotId: asset.slotId,
            assetType: asset.assetType,
            mediaType: asset.mediaType,
            creditUsed: asset.creditCost,
            durationStart: asset.durationStart,
            durationEnd: asset.durationEnd,
            ctaLink: asset.ctaLink ?? null,
            tags: asset.tags ?? [],
            mediaDesktop: asset.mediaDesktop ?? null,
            mediaTablet: asset.mediaTablet ?? null,
            mediaMobile: asset.mediaMobile ?? null,
            mediaVideo: asset.mediaVideo ?? null,
            createdAt: new Date(),
            updatedAt: new Date(),
        }));

        const insertedAssets = await prisma.asset.createMany({
            data: enrichedAssets
        });

        // 9. Return result
        return {
            campaign,
            creditsDeducted: totalCost,
            assetsCount: insertedAssets.count
        };
    }

    async getActiveAssetSlots() {
        return await eventManagementRepository.findActiveSlots();
    }

    async getActivePlatforms() {
        return await eventManagementRepository.findActivePlatforms();
    }

    async getActiveAdSpacesByPlatform(platformId) {
        if (!platformId || isNaN(platformId)) {
            throw new BadRequestError('Valid platformId is required.');
        }

        return eventManagementRepository.findActiveAdSpacesByPlatform(platformId);
    }

}



const eventService = new EventManagementService();

module.exports = {
    boostEventWithSlot: eventService.boostEventWithSlot.bind(eventService),
    getEventsForDashboard: eventService.getEventsForDashboard.bind(eventService),
    getBusinessIdsByUserId: eventService.getBusinessIdsByUserId.bind(eventService),
    getEventById: eventService.getEventById.bind(eventService),
    getEventAggregateById: eventService.getEventAggregateById.bind(eventService),
    upsertSpeaker: eventService.upsertSpeaker.bind(eventService),
    upsertTicket: eventService.upsertTicket.bind(eventService),
    upsertEvent: eventService.upsertEvent.bind(eventService),
    getUserCredits: eventService.getUserCredits.bind(eventService),
    deductUserCredits: eventService.deductUserCredits.bind(eventService),
    updateEventStatusAndSchedule: eventService.updateEventStatusAndSchedule.bind(eventService),
    getBoostSlotById: eventService.getBoostSlotById.bind(eventService),
    getExistingOrUpcomingBoostByEventId: eventService.getExistingOrUpcomingBoostByEventId.bind(eventService),
    updateBoostDuration: eventService.updateBoostDuration.bind(eventService),
    getActiveAds: eventService.getActiveAds.bind(eventService),
    getDashboardMetrics: eventService.getDashboardMetrics.bind(eventService),
    getEventDetailsById: eventService.getEventDetailsById.bind(eventService),
    postReview: eventService.postReview.bind(eventService),
    softDeleteReviewById: eventService.softDeleteReviewById.bind(eventService),
    postReviewReply: eventService.postReviewReply.bind(eventService),
    reportReview: eventService.reportReview.bind(eventService),
    createEventMediaService: eventService.createEventMediaService.bind(eventService),
    fetchEventAndRelatedTicket: eventService.fetchEventAndRelatedTicket.bind(eventService),
    checkIfExistingWaiting: eventService.checkIfExistingWaiting.bind(eventService),
    insertUserIntoWaitingList: eventService.insertUserIntoWaitingList.bind(eventService),
    processBooking: eventService.processBooking.bind(eventService),
    getCreditCostByAction: eventService.getCreditCostByAction.bind(eventService),
    getSpeakerNamesByUserId: eventService.getSpeakerNamesByUserId.bind(eventService),
    getBusinessNames: eventService.getBusinessNames.bind(eventService),
    getCategoriesWithSubcategoriesByUser: eventService.getCategoriesWithSubcategoriesByUser.bind(eventService),
    getEventParticipants: eventService.getEventParticipants.bind(eventService),
    getWaitingParticipants: eventService.getWaitingParticipants.bind(eventService),
    getEventReviews: eventService.getEventReviews.bind(eventService),
    getReportedEvents: eventService.getReportedEvents.bind(eventService),
    getBoostSlots: eventService.getBoostSlots.bind(eventService),
    getEventOwnerBusinessId: eventService.getEventOwnerBusinessId.bind(eventService),
    createOrUpdateEventRating: eventService.createOrUpdateEventRating.bind(eventService),
    addEventToWishlist: eventService.addEventToWishlist.bind(eventService),
    getFilteredAndSortedEvents: eventService.getFilteredAndSortedEvents.bind(eventService),
    reportEvent: eventService.reportEvent.bind(eventService),
    getSpecificEventDetailsById: eventService.getSpecificEventDetailsById.bind(eventService),
    uploadSpeakers: eventService.uploadSpeakers.bind(eventService),
    generateShareLink: eventService.generateShareLink.bind(eventService),
    createCampaignWithAssets: eventService.createCampaignWithAssets.bind(eventService),
    getActiveAssetSlots: eventService.getActiveAssetSlots.bind(eventService),
    getActivePlatforms: eventService.getActivePlatforms.bind(eventService),
    getActiveAdSpacesByPlatform:eventService.getActiveAdSpacesByPlatform.bind(eventService),
};