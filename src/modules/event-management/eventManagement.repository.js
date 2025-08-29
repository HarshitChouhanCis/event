const prisma = require("../../config/db");
const { AppError } = require('../../utils/errorHandler');
const { generateDescription, getReferenceType, getSortOrder, applyRawSort } = require("../../utils/utils");

class InternalServerError extends AppError {
  constructor(message) {
    super(message, 500, 'INTERNAL_SERVER_ERROR');
  }
}

class NotFoundError extends AppError {
  constructor(message) {
    super(message, 404, 'NOT_FOUND');
  }
}

class BadRequestError extends AppError {
  constructor(message) {
    super(message, 400, 'BAD_REQUEST');
  }
}

class EventManagementRepository {

  // --- GET EVENT AGGREGATE BY ID ---
  async getEventById(eventId) {
    try {
      console.log(`Getting event details by ID: ${eventId}`);

      const event = await prisma.event.findUnique({
        where: { id: eventId },
        include: {
          category: true,
          subCategory: true,          // Corrected field name
          businessProfile: true,
          speakers: true,
          platformSource: {
            select: {
              id: true,
              sourceName: true,
              slug: true,
            },
          },
          EventBoost: true,
          tickets: true,
          eventMedia: true,           // If it exists in schema
        },
      });

      return event;
    } catch (error) {
      console.error('Error getting event details by ID:', error);
      throw new InternalServerError('Internal server error while fetching event', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  // --- GET EVENT AGGREGATE BY ID ---
  async getEventAggregateById(eventId) {
    try {
      console.log(`Getting event aggregate by ID: ${eventId}`);

      const event = await prisma.event.findUnique({
        where: { id: Number(eventId) },
        include: {
          speakers: true,
          eventMedia: true,
          tickets: true,
        },
      });

      if (!event) {
        console.log(`No event found with ID: ${eventId}`);
        return null;
      }

      // Convert speakers and tickets from arrays to single objects
      const formattedEvent = {
        ...event,
        speaker: event.speakers?.[0] || {},
        ticket: event.tickets?.[0] || {},
        eventMedia: event.eventMedia?.[0] || {},
      };

      delete formattedEvent.speakers;
      delete formattedEvent.tickets;

      console.log(`Formatted event: ${JSON.stringify(formattedEvent)}`);
      return formattedEvent;

    } catch (error) {
      console.error(`Error getting event details by ID: ${error.message}`);
      throw new InternalServerError('Internal server error while fetching aggregate events by id', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  // --- GET USER BY ID ---
  async getUserById(userId) {
    try {
      return await prisma.user.findUnique({ where: { id: userId } });
    } catch (error) {
      console.log('error: ', error);
      throw new InternalServerError('Internal server error while fetching event', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  // --- UPDATE USER CREDITS ---
  async updateUserCredits(userId, newCredits) {
    try {
      return await prisma.user.update({
        where: { id: userId },
        data: { creditBalance: newCredits }
      });
    } catch (error) {
      console.log('error: ', error);
      throw new InternalServerError('Internal server error while updating user credits', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  // --- FIND EXISTING ACTIVE/SCHEDULED BOOST FOR EVENT ---
  async findExistingBoost(eventId) {
    try {
      return await prisma.eventBoost.findFirst({
        where: {
          eventId,
          status: { in: ["scheduled", "active"] }
        },
        orderBy: { boostEnd: "desc" }
      });
    } catch (error) {
      console.log('Error while finding existing boost: ', error);
      throw new InternalServerError('Internal server error while finding existing boost', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  // --- UPDATE EXISTING BOOST ---
  async updateBoost(boostId, data) {
    try {
      return await prisma.eventBoost.update({
        where: { id: boostId },
        data
      });
    } catch (error) {
      console.log('Error while updating existing boost: ', error);
      throw new InternalServerError('Internal server error while updating existing boost', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  // --- CREAT BOOST ---
  async createBoost(data) {
    try {
      return await prisma.eventBoost.create({ data });
    } catch (error) {
      console.log('Error while creating Boost: ', error);
      throw new InternalServerError('Internal server error while creating boost', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  // --- SPEAKER UPSERT ---
  async upsertSpeaker(speakerData) {
    try {
      return await prisma.speaker.upsert({
        where: { id: speakerData.id ?? 0 }, // If ID is undefined, it tries to create
        update: speakerData,
        create: speakerData,
      });
    } catch (error) {
      console.log('Error while upsert speaker: ', error);

    }
  }

  // --- TICKET UPSERT ---
  async upsertTicket(ticketData) {
    return await prisma.ticket.upsert({
      where: { id: ticketData.id ?? 0 },
      update: ticketData,
      create: ticketData,
    });
  }

  // --- EVENT UPSERT ---
  async upsertEvent(eventId, eventData) {
    try {
      if (eventId) {
        const existingEvent = await prisma.event.findUnique({
          where: { id: Number(eventId) }
        });

        if (existingEvent) {
          // Perform update
          return await prisma.event.update({
            where: { id: Number(eventId) },
            data: eventData
          });
        }
      }

      // If no eventId provided or not found, create new event
      return await prisma.event.create({
        data: eventData
      });

    } catch (error) {
      console.error('Error in upsertEvent:', error);
      throw new InternalServerError('Internal server error while upserting event', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }
  // --- EVENT SESSIONS UPSERT ---
  async upsertEventSessions(eventId, sessions) {
    try {
      // Step 1: Delete existing sessions for the event
      await prisma.eventSession.deleteMany({
        where: {
          eventId: Number(eventId),
        },
      });

      // Step 2: Insert new sessions if available
      if (sessions && sessions.length > 0) {
        await prisma.eventSession.createMany({
          data: sessions.map((session) => ({
            eventId: Number(session.eventId),
            sessionDate: new Date(session.sessionDate), // Ensure it's Date object
            sessionStartTime: session.sessionStartTime
              ? new Date(session.sessionStartTime)
              : null,
            sessionEndTime: session.sessionEndTime
              ? new Date(session.sessionEndTime)
              : null,
          })),
          skipDuplicates: true, // avoid crashing on accidental duplicates
        });
      }
    } catch (error) {
      console.error('Error in upsertEventSessions:', error);
      throw new InternalServerError(
        'Failed to upsert event sessions',
        500,
        'EVENT_SESSION_UPSERT_FAILED',
        error
      );
    }
  }

  // --- GET CREDIT COST BY ACTION ---
  async getCreditCostByAction(action) {
    return prisma.eventCreditCost.findFirst({
      where: {
        action,
        isActive: true,
        isDeleted: false
      }
    });
  }

  // --- FETCH USER CREDITS ---
  async getUserCredits(userId) {
    try {
      const userIdInt = parseInt(userId);
      const record = await prisma.userCredits.findUnique({
        where: { userId: userIdInt } // fix here too
      });
      return record?.creditBalance ?? 0; // corrected field name
    } catch (error) {
      console.log('Error while getting user credits: ', error);
      throw new InternalServerError('Internal server error while upserting event', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  // --- DEDUCT USER CREDITS ---
  async deductUserCredits(userId, amount, context = {}) {
    const userIdInt = parseInt(userId);

    // Step 1: Fetch the user's credit balance and ID
    const userCredit = await prisma.userCredits.findUnique({
      where: { userId: userIdInt },
      select: { id: true, creditBalance: true }
    });

    if (!userCredit || userCredit.creditBalance < amount) {
      throw new ForbiddenError('Not enough credits');
    }

    const action = context.action;
    if (!action) {
      throw new BadRequestError('Action type is required for logging credit usage.');
    }

    // Optional: Validate businessId if provided
    if (context.businessId) {
      const business = await prisma.businessProfile.findUnique({
        where: { id: context.businessId },
        select: { id: true }
      });

      if (!business) {
        throw new BadRequestError(`Business with ID ${context.businessId} does not exist.`);
      }
    }

    const logData = {
      userCreditId: userCredit.id,
      userId: userIdInt,
      businessId: context.businessId || null,
      action,
      description: context.description || generateDescription(action, amount),
      creditDeducted: amount,
      eventId: context.eventId || null,
      referenceType: context.referenceType || getReferenceType(action),
      isSystemGenerated: context.isSystemGenerated || false,
      createdAt: new Date()
    };

    // Step 2: Perform credit deduction and log creation in a transaction
    await prisma.$transaction([
      prisma.userCredits.update({
        where: { userId: userIdInt },
        data: {
          creditBalance: { decrement: amount },
          totalCreditsSpent: { increment: amount },
          lastUpdated: new Date()
        }
      }),
      prisma.userCreditLog.create({ data: logData })
    ]);

    return true;
  }


  async getEventOwnerBusinessId(eventId) {
    const eventIdInt = parseInt(eventId);

    const event = await prisma.event.findUnique({
      where: { id: eventIdInt },
      select: { businessId: true }
    });

    return event.businessId;
  }

  // --- UPDATE EVENT STATUS AND SCHEDULE ---
  async updateEventStatusAndSchedule(eventId, updateData) {
    try {
      const updatedEvent = await prisma.event.update({
        where: { id: eventId },
        data: updateData,
      });
      return updatedEvent;
    } catch (error) {
      console.error('Error updating event status and schedule:', error);
      throw new InternalServerError('Failed to update event status and/or schedule', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  async getBoostSlots() {
    try {
      const boostSlots = await prisma.boostSlot.findMany({
        where: {
          isDeleted: false,
          isActive: true
        },
        orderBy: {
          duration: 'asc'
        },
        select: {
          id: true,
          duration: true,
          creditCost: true
        }
      });
      return boostSlots;
    } catch (error) {
      console.error('DB error fetching boost slots:', error);
      throw new InternalServerError('Error fetching boost slots from DB', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  // --- GET BOOST SLOTS ---
  async getBoostSlotById(boostSlotId) {
    try {
      const boostSlot = await prisma.boostSlot.findUnique({
        where: { id: boostSlotId }
      });
      return boostSlot;
    } catch (error) {
      console.error('Error fetching boost slot from DB:', error);
      throw new InternalServerError('Error fetching boost slot from DB:', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  async getExistingOrUpcomingBoostByEventId(eventId) {
    const now = new Date();

    const boosts = await prisma.eventBoost.findMany({
      where: { eventId },
      orderBy: { boostStart: 'desc' },
    });
    console.log('boosts: ', boosts);

    return boosts.find(boost => {
      const start = new Date(boost.boostStart);
      const end = new Date(boost.boostEnd);  // Use stored boostEnd directly
      // Use UTC hours to avoid timezone shift issues
      end.setUTCHours(end.getUTCHours() + boost.durationHours);

      console.log("Boost Start:", start.toISOString());
      console.log("Boost End:", end.toISOString());
      console.log("Now:", now.toISOString());
      console.log("Condition 1 (upcoming):", start > now);
      console.log("Condition 2 (active):", end > now);
      console.log("Condition 3 (recently expired):", now - end <= 3600000);

      return start > now || end > now || (now - end <= 3600000);
    }) || null;
  }

  async updateBoostDuration(boostId, updatedDurationHours) {
    return await prisma.eventBoost.update({
      where: { id: boostId },
      data: { durationHours: updatedDurationHours },
    });
  }

  // --- GET ACTIVE ADS ---
  async getActiveAds(filters = {}) {
    try {
      const today = new Date().toISOString();

      const where = {
        status: 'active',
        startDate: { lte: today },
        endDate: { gte: today },
        event: {
          status: 'published', // ✅ Only show ads linked to published events
        },
      };

      if (filters.type) where.type = filters.type;
      if (filters.location) where.location = filters.location;

      const ads = await prisma.ads.findMany({
        where,
        orderBy: [
          { slotNumber: 'asc' },
          { updatedAt: 'desc' },
        ],
        take: 15,
        select: {
          id: true,
          eventId: true,
          type: true,
          location: true,
          startDate: true,
          endDate: true,
          imageUrl: true,
          imageAltText: true,
          description: true,
          slotNumber: true,
          event: {
            select: {
              title: true,
              location: true,
              startDate: true,
              endDate: true,
              status: true,
            },
          },
        },
      });

      const uniqueAdsBySlot = [];
      const slotsSeen = new Set();

      for (const ad of ads) {
        if (!slotsSeen.has(ad.slotNumber)) {
          uniqueAdsBySlot.push(ad);
          slotsSeen.add(ad.slotNumber);
        }
        if (uniqueAdsBySlot.length === 5) break;
      }

      return uniqueAdsBySlot;

    } catch (error) {
      console.error('Error fetching active ads:', error);
      throw new InternalServerError(
        'Failed to fetch active ads from DB',
        500,
        'INTERNAL_SERVER_ERROR',
        error
      );
    }
  }

  async getAdsByBusinessInRange(businessId, startDate, endDate) {
    try {
      return await prisma.ads.findMany({
        where: {
          createdBy: businessId,                 // Filter by business who created the ad
          startDate: { lte: new Date(endDate) }, // Ad starts on or before the range end
          endDate: { gte: new Date(startDate) }, // Ad ends on or after the range start
        },
        select: {
          slotNumber: true,                      // Only fetch slotNumber to check slot usage
        }
      });
    } catch (error) {
      console.error('Error fetching ads by business in date range:', error);
      // Throw a custom internal server error with code and original error attached
      throw new InternalServerError(
        'Failed to fetch ads in the given date range',
        500,
        'FETCH_ADS_DATE_RANGE_ERROR',
        error
      );
    }
  }

  // ---- DASHBOARD METRICS STARTS HERE
  async getBusinessProfileFirst(userId, businessId) {
    return await prisma.businessProfile.findFirst({
      where: {
        id: businessId,
        userId: userId, // security check
      },
    });
  }

  async getMonthlyRegistrationStats(eventIdList) {
    if (eventIdList.length === 0) return [];

    const result = await prisma.$queryRaw`
        SELECT
            TO_CHAR(b."bookedAt" AT TIME ZONE 'UTC', 'Mon') AS "month",
            EXTRACT(MONTH FROM b."bookedAt" AT TIME ZONE 'UTC') AS "monthNumber",
            COUNT(b.id)::int AS "registrationCount"
        FROM event_bookings b
        INNER JOIN tickets t ON t.id = b."ticketId"
        WHERE t."eventId" = ANY(${eventIdList})
        GROUP BY TO_CHAR(b."bookedAt" AT TIME ZONE 'UTC', 'Mon'), EXTRACT(MONTH FROM b."bookedAt" AT TIME ZONE 'UTC')
        ORDER BY EXTRACT(MONTH FROM b."bookedAt" AT TIME ZONE 'UTC');
    `;
    return result;
  }

  async getAttendanceMetrics(eventIdList) {
    const elitePlanName = 'Elite';

    const registeredCount = await prisma.bookings.count({
      where: {
        ticket: { eventId: { in: eventIdList } },
        user: {
          userSubscriptions: {
            some: {
              subscriptionPlan: { planName: elitePlanName },
              status: 'Active',
            },
          },
        },
      },
    });
    console.log('registeredCount: ', registeredCount);

    const checkedInCount = await prisma.eventAttendance.count({
      where: {
        eventId: { in: eventIdList },
        user: {
          userSubscriptions: {
            some: {
              subscriptionPlan: { planName: elitePlanName },
              status: 'Active',
            },
          },
        },
      },
    });

    return {
      registered: registeredCount,
      checkedIn: checkedInCount,
      notCheckedIn: registeredCount - checkedInCount,
    };
  }

  async getPopularEvents(eventIdList, limit = 5) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const events = await prisma.event.findMany({
      where: {
        id: { in: eventIdList },
        status: 'published',
        isBanned: false,
        pendingPayment: false,
      },
      include: {
        tickets: {
          include: {
            bookings: {
              where: { bookedAt: { gte: thirtyDaysAgo } },
              select: { id: true },
            },
          },
        },
        attendances: { select: { id: true } },
      },
    });

    const scored = events.map((event) => {
      const bookingIds = event.tickets.flatMap(t => t.bookings.map(b => b.id));
      const uniqueBookingCount = new Set(bookingIds).size;
      const attendanceCount = event.attendances.length;
      const popularityScore = uniqueBookingCount * 2 + attendanceCount * 3;

      return {
        id: event.id,
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate,
        bookingCount: uniqueBookingCount,
        attendanceCount,
        popularityScore,
      };
    });

    return scored.sort((a, b) => b.popularityScore - a.popularityScore).slice(0, limit);
  }

  async getTicketSalesByUserType(eventIdList) {
    const bookings = await prisma.bookings.findMany({
      where: {
        ticket: {
          eventId: { in: eventIdList },
        },
      },
      select: {
        userId: true,
        bookedAt: true,
        user: {
          select: {
            id: true,
            userType: true,
          },
        },
        ticket: {
          select: {
            startDate: true,
          },
        },
      },
    });

    const totalTickets = bookings.length;
    const validGeneralUsers = bookings
      .filter(b => b.user?.userType === 'general')
      .map(b => Number(b.userId));

    const uniqueUserIds = [...new Set(validGeneralUsers)];

    const userSubscriptions = await prisma.userSubscription.findMany({
      where: {
        userId: { in: uniqueUserIds },
        status: 'Active',
        startDate: { lte: new Date() },
        OR: [
          { endDate: null },
          { endDate: { gte: new Date() } },
        ],
      },
      orderBy: { startDate: 'desc' },
      distinct: ['userId'],
      select: {
        userId: true,
        subscriptionPlan: {
          select: { planName: true },
        },
      },
    });

    const eliteUserMap = new Map(
      userSubscriptions.map(sub => [sub.userId, sub.subscriptionPlan.planName === 'Elite'])
    );

    let elite = 0;
    let general = 0;
    let earlyBird = 0;
    const earlyBirdThresholdDays = 7;

    for (const booking of bookings) {
      const user = booking.user;
      const userId = Number(booking.userId);
      if (!user || user.userType !== 'general') continue;

      const isElite = eliteUserMap.get(userId) || false;
      if (isElite) elite++;
      else general++;

      const ticketStartDate = booking.ticket?.startDate;
      if (ticketStartDate) {
        const earlyBirdCutoff = new Date(ticketStartDate);
        earlyBirdCutoff.setDate(earlyBirdCutoff.getDate() - earlyBirdThresholdDays);
        if (booking.bookedAt < earlyBirdCutoff) {
          earlyBird++;
        }
      }
    }

    return {
      elite,
      general,
      totalTickets,
      earlyBird,
    };
  }

  async getEventWithRelations(eventId) {
    return await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        speakers: true,
        platformSource: true,
        businessProfile: true,
        tickets: true,
        eventMedia: true
      }
    });
  };

  async getConfirmedBookings(ticketIds) {
    return await prisma.bookings.findMany({
      where: {
        ticketId: { in: ticketIds },
        status: 'confirmed'
      },
      select: {
        quantity: true,
        ticket: {
          select: {
            pricePerTicket: true
          }
        }
      }
    });
  }

  async postReview({ userId, eventId, content }) {
    return await prisma.review.create({
      data: {
        userId,
        eventId,
        content,
      },
    });
  }

  async checkEventExists(eventId) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true }
    });
    return !!event;
  }

  async softDeleteReviewById(id) {
    return await prisma.review.update({
      where: { id: Number(id) },
      data: { isDeleted: true }
    });
  };

  async postReviewReply(reviewId, businessId, userId, comment) {
    try {
      // Ensure the review exists
      const reviewExists = await prisma.review.findUnique({
        where: { id: Number(reviewId) },
      });

      if (!reviewExists) {
        throw new NotFoundError(`Review with ID ${reviewId} not found`);
      }

      // Proceed to create reply
      return await prisma.reviewComment.create({
        data: {
          reviewId: Number(reviewId),
          userId: Number(userId),
          businessId: Number(businessId),
          comment,
        },
      });
    } catch (error) {
      console.log('Error while creating a review reply: ', error);
      if (error instanceof AppError) {
        throw error;
      }

      // Handle all unknown errors as internal server errors
      throw new InternalServerError('Internal server while creating review replies', 500, 'INTERNAL_SERVER_ERROR', error);
    }

  }

  async reportReview({ reviewId, userId, reason, additionalNote }) {
    try {
      // Check if review exists
      const review = await prisma.review.findUnique({
        where: { id: reviewId }
      });
      if (!review) {
        throw new NotFoundError(`Review with ID ${reviewId} not found`);
      }

      // Prevent duplicate report
      const existingReport = await prisma.reviewReport.findUnique({
        where: {
          reviewId_userId: {
            reviewId,
            userId
          }
        }
      });
      if (existingReport) {
        throw new BadRequestError('You have already reported this review');
      }

      // Create report
      const report = await prisma.reviewReport.create({
        data: {
          reviewId,
          userId,
          reason,
          additionalNote
        }
      });

      // Update review to mark as flagged
      await prisma.review.update({
        where: { id: reviewId },
        data: {
          isFlagged: true,
          flaggedAt: new Date()
        }
      });

      return report;

    } catch (error) {
      console.log('Error while creating review report: ', error);
      if (error instanceof AppError) {
        throw error;
      }
      throw new InternalServerError('Internal server error while reporting review', 500, 'INTERNAL_SERVER_ERROR', error);
    }
  }

  async createEventMediaService(data) {
    try {
      return await prisma.eventMedia.createMany({
        data,
        skipDuplicates: true,
      });
    } catch (error) {
      throw new InternalServerError(
        'Internal server error while getting creating event media service',
        500,
        'INTERNAL_SERVER_ERROR',
        error
      );
    }
  };

  async getEventMediaByEventId(eventId) {
    try {
      return await prisma.eventMedia.findMany({
        where: { eventId: eventId },
        select: {
          id: true,
          eventId: true,
          url: true,
          mediaType: true,
          thumbnailUrl: true,
          altText: true,
          isPrimary: true,
          isVideo: true,
          createdAt: true,
        }
      })
    } catch (error) {
      throw new InternalServerError(
        'Internal server error while getting creating event media service',
        500,
        'INTERNAL_SERVER_ERROR',
        error
      );
    }

  }

  async fetchEventAndRelatedTicket(eventId) {
    return await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        tickets: true
      }
    });
  }

  async checkIfExistingWaiting(userId, eventId) {
    return await prisma.waitingList.findFirst({
      where: { userId, eventId }
    });
  }

  async insertUserIntoWaitingList(data) {
    return await prisma.waitingList.create({
      data: {
        userId: data.userId,
        eventId: data.eventId,
        joinedAt: data.joinedAt,
        status: data.status
      }
    });
  }

  async findUniqueTicket(ticketId) {
    return await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { event: true }
    });
  }

  async checkIfPreviousBooking(userId) {
    return await prisma.bookings.findFirst({
      where: { userId }
    });
  }

  async getValidGiftCardForUser({ userId, code }) {
    return prisma.userGiftCard.findFirst({
      where: {
        userId: Number(userId),
        uniqueId: code,
        expiredAt: {
          gte: new Date()
        },
        value: {
          gt: 0
        }
      }
    });
  }

  async updateGiftCardValue(id, newValue) {
    return prisma.userGiftCard.update({
      where: { id },
      data: { value: newValue }
    });
  }

  async markGiftCardAsUsed(id) {
    return prisma.userGiftCard.update({
      where: { id },
      data: { value: 0 }
    });
  }

  async createGiftCardUsage({ userGiftCardId, usedByEmail, amountUsed, businessId = null, serviceId = null }) {
    return prisma.userGiftCardUsage.create({
      data: {
        userGiftCardId,
        usedByEmail,
        amountUsed,
        businessId,
        serviceId
      }
    });
  }

  async fetchUsersAvailableLoyaltyPoints(userId) {
    return await prisma.loyaltyPoints.findUnique({
      where: { userId }
    });
  }

  async awardPoints({ userId, eventId, points, source, remarks }) {
    // 1. Create a transaction record
    await prisma.loyaltyTransactions.create({
      data: {
        userId,
        eventId,
        points,
        action: 'earn',
        source,
        remarks,
        earnedAt: new Date(),
        // Optional: set expiresAt if there's an expiry policy
      }
    });

    // 2. Update or create loyalty points record
    const existing = await prisma.loyaltyPoints.findUnique({ where: { userId } });

    if (existing) {
      await prisma.loyaltyPoints.update({
        where: { userId },
        data: {
          totalPoints: existing.totalPoints + points,
          availablePoints: existing.availablePoints + points,
          lastUpdated: new Date()
        }
      });
    } else {
      await prisma.loyaltyPoints.create({
        data: {
          userId,
          totalPoints: points,
          availablePoints: points
        }
      });
    }
  }

  async redeemPoints(userId, pointsToRedeem, eventId, source) {
    // Get the user's current loyalty points record
    const loyalty = await prisma.loyaltyPoints.findUnique({
      where: { userId }
    });

    if (!loyalty || loyalty.availablePoints < pointsToRedeem) {
      throw new Error('Insufficient loyalty points');
    }

    // 1. Create a transaction record for redemption
    await prisma.loyaltyTransactions.create({
      data: {
        userId,
        eventId,
        points: pointsToRedeem,
        action: 'redeem',
        source,
        remarks: `Redeemed ${pointsToRedeem} points for event ${eventId}`,
        earnedAt: new Date()
      }
    });

    // 2. Update the availablePoints in the main balance
    await prisma.loyaltyPoints.update({
      where: { userId },
      data: {
        availablePoints: loyalty.availablePoints - pointsToRedeem,
        lastUpdated: new Date()
      }
    });
  }

  async findValidCouponByCode(couponCode) {
    const now = new Date();

    // fetch coupons that match all criteria except redeemedCount < usageLimit
    const coupon = await prisma.coupon.findFirst({
      where: {
        couponId: couponCode,
        status: 'PUBLISHED',
        publicVisibility: true,
        scheduledAt: { lte: now },
        expiredAt: { gte: now }
      }
    });

    if (!coupon) return null;

    // If usageLimit is set, check redeemedCount < usageLimit in code
    if (coupon.usageLimit !== null && coupon.redeemedCount >= coupon.usageLimit) {
      return null;  // coupon usage limit exceeded
    }

    return coupon;
  }

  async checkIfUserIsElite(userId) {
    // Get the current date and time
    const now = new Date();

    // Query the user_subscriptions table to find if the user has an active subscription
    // that is currently valid (startDate <= now and endDate is either null or in the future),
    // and the linked subscription plan has a planType of 'elite'
    const eliteSubscription = await prisma.userSubscription.findFirst({
      where: {
        userId: Number(userId),         // Match the user ID
        status: 'active',               // Subscription must be active
        startDate: { lte: now },        // Subscription must have started on or before now
        OR: [
          { endDate: null },            // Subscription with no end date (ongoing)
          { endDate: { gte: now } }    // Or subscription ending in the future (still valid)
        ],
        subscriptionPlan: {
          planType: 'Elite'             // The subscription plan must be of type 'elite'
        }
      },
      include: {
        subscriptionPlan: true,        // Include subscription_plan details in the result
      }
    });

    // Return true if an elite subscription was found, false otherwise
    return eliteSubscription !== null;
  }

  async createBooking({
    userId,
    ticketId,
    quantity,
    amountPaid,
    status,
    paymentMethod,
    bookedAt,
    updatedAt
  }) {
    return prisma.bookings.create({
      data: {
        userId: Number(userId),
        ticketId,
        quantity,
        amountPaid: Number(amountPaid),
        status,
        paymentMethod,
        bookedAt,
        updatedAt
      }
    });
  }

  async hasUserUsedCoupon(userId, couponId) {
    const usage = await prisma.userCouponUsage.findFirst({
      where: {
        userId: Number(userId),
        couponId: Number(couponId),
      },
    });

    return usage !== null;
  }

  async incrementCouponRedemption(
    couponId,
    userId,
    {
      businessId = null,
      serviceId = null,
      originalPrice = 0,
      discountPercent = 0,
      discountAmount = 0,
      finalPrice = 0,
      bookingId = null
    } = {}
  ) {
    // Use a transaction to ensure both operations below (increment + usage log) happen atomically
    return prisma.$transaction([
      // Step 1: Increment the redeemedCount field on the Coupon table
      prisma.coupon.update({
        where: { id: couponId },
        data: {
          redeemedCount: { increment: 1 } // increment by 1
        }
      }),

      // Step 2: Log this usage in the UserCouponUsage table
      prisma.userCouponUsage.create({
        data: {
          couponId,          // the coupon being redeemed
          userId,            // the user who redeemed it
          businessId,        // optional business (if linked to booking context)
          serviceId,         // optional service (if linked to coupon scope)
          originalPrice,     // original price before discount
          discountPercent,   // discount percentage applied
          discountAmount,    // discount amount in value
          finalPrice,        // price after applying discount
          bookingId          // optional booking reference
        }
      })
    ]);
  }

  async getTotalBookedTicketsForTicket(ticketId) {
    // Sum the quantity of all bookings for this ticketId where booking is confirmed
    const result = await prisma.bookings.aggregate({
      _sum: {
        quantity: true,
      },
      where: {
        ticketId,
        status: 'confirmed', // count only confirmed bookings, adjust as needed
      }
    });

    // result._sum.quantity can be null if no bookings found, so default to 0
    return result._sum.quantity ?? 0;
  }

  async getSpeakerNamesByBusinessUser(userId) {
    // Step 1: Get business profile IDs for that user
    const businessProfiles = await prisma.businessProfile.findMany({
      where: {
        userId: userId
      },
      select: {
        id: true
      }
    });

    const businessIds = businessProfiles.map(profile => profile.id);

    // Step 2: Get speakers for events created by those business profiles
    const speakers = await prisma.speaker.findMany({
      where: {
        event: {
          businessId: { in: businessIds }
        }
      },
      select: {
        id: true,
        speakerName: true
      },
      distinct: ['speakerName'] // optional, avoids duplicate speaker names
    });

    return speakers;
  }

  async getBusinessProfilesByUserId(userId) {
    return await prisma.businessProfile.findMany({
      where: { userId },
      select: {
        id: true,
        businessName: true
      }
    });
  }

  async getCategoriesWithSubcategoriesByUser(userId) {
    return await prisma.category.findMany({
      where: {
        createdBy: userId,
        isDeleted: false,
        status: 'Published',
      },
      select: {
        id: true,
        categoryName: true,
        subcategories: {
          select: {
            id: true,
            subcategoryName: true
          }
        }
      }
    });
  }

  async getEventParticipants(eventId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    // Step 1: Fetch booked and attended users (without profile picture for now)
    const [booked, attended] = await Promise.all([
      prisma.bookings.findMany({
        where: {
          status: 'confirmed',
          ticket: { eventId },
        },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              userName: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.eventAttendance.findMany({
        where: {
          eventId,
          status: 'YES',
        },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              userName: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    // Step 2: Fetch user subscriptions
    const userPlans = await prisma.userSubscription.findMany({
      select: {
        userId: true,
        subscriptionPlan: {
          select: {
            planType: true,
          },
        },
      },
    });

    const userPlanMap = new Map(
      userPlans.map((u) => [u.userId, u.subscriptionPlan.planType])
    );

    // Step 3: Normalize users and build participant map
    const participantMap = new Map();

    const normalizeAndAdd = (entries, source) => {
      for (const entry of entries) {
        const u = entry.user;
        if (!participantMap.has(u.id)) {
          const badge = userPlanMap.get(u.id) || 'New';

          participantMap.set(u.id, {
            id: u.id,
            firstName: u.firstName,
            lastName: u.lastName,
            joinedOn: u.createdAt,
            badge,
            profilePicture: null, // To be filled later
            source,
          });
        }
      }
    };

    normalizeAndAdd(booked, 'booked');
    normalizeAndAdd(attended, 'attended');

    const allUserIds = Array.from(participantMap.keys());

    // Step 4: Fetch latest user profile picture per user
    const profiles = await Promise.all(
      allUserIds.map((userId) =>
        prisma.userProfile.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: { profilePicture: true },
        }).then((profile) => [userId, profile?.profilePicture || null])
      )
    );

    for (const [userId, profilePicture] of profiles) {
      if (participantMap.has(userId)) {
        participantMap.get(userId).profilePicture = profilePicture;
      }
    }

    // Step 5: Apply pagination
    const allParticipants = Array.from(participantMap.values());
    const total = allParticipants.length;
    const paginatedData = allParticipants.slice(offset, offset + limit);

    return {
      participants: paginatedData,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getWaitingParticipants(eventId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    // Step 1: Fetch users on the waiting list (basic user info only)
    const waitingList = await prisma.waitingList.findMany({
      where: {
        eventId,
        status: 'waiting',
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            userName: true,
            createdAt: true,
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });

    // Step 2: Fetch latest profile pictures in parallel
    const userIds = waitingList.map((entry) => entry.user.id);
    const profiles = await Promise.all(
      userIds.map((userId) =>
        prisma.userProfile.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: { profilePicture: true },
        }).then((profile) => [userId, profile?.profilePicture || null])
      )
    );

    const profileMap = new Map(profiles);

    // Step 3: Format response
    const formatted = waitingList.map((entry) => {
      const u = entry.user;
      const profilePicture = profileMap.get(u.id) || null;

      return {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        joinedOn: entry.joinedAt,
        profilePicture,
      };
    });

    // Step 4: Pagination
    const total = formatted.length;
    const paginated = formatted.slice(offset, offset + limit);

    return {
      waitingParticipants: paginated,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getEventReviews(eventId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    // Step 1: Fetch reviews (without nested take/orderBy)
    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where: {
          eventId,
          isDeleted: false,
        },
        orderBy: {
          createdAt: 'desc',
        },
        skip: offset,
        take: limit,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              createdAt: true,
            },
          },
          replies: {
            select: {
              id: true,
              comment: true,
              createdAt: true,
              updatedAt: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                },
              },
              attachments: {
                select: {
                  id: true,
                  fileName: true,
                  originalName: true,
                  fileUrl: true,
                  fileType: true,
                  fileSize: true,
                  createdAt: true,
                },
              },
            },
          },
        },
      }),
      prisma.review.count({
        where: {
          eventId,
          isDeleted: false,
        },
      }),
    ]);

    // Step 2: Fetch ratings
    const userIds = reviews.map((r) => r.userId);
    const ratings = await prisma.eventRating.findMany({
      where: {
        eventId,
        userId: { in: userIds },
      },
      select: {
        userId: true,
        rating: true,
      },
    });

    const ratingMap = new Map(ratings.map((r) => [r.userId, r.rating]));

    // Step 3: Fetch latest profile for each user
    const profiles = await Promise.all(
      userIds.map((userId) =>
        prisma.userProfile.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: { profilePicture: true, isVerified: true },
        }).then((profile) => [userId, profile])
      )
    );

    const profileMap = new Map(profiles);

    // Step 4: Merge rating and profile data into review
    const reviewsWithExtras = reviews.map((review) => {
      const rating = ratingMap.get(review.userId) ?? null;
      const profile = profileMap.get(review.userId) ?? {};
      return {
        ...review,
        rating,
        user: {
          ...review.user,
          profilePicture: profile?.profilePicture || null,
          isVerified: profile?.isVerified || false,
        },
      };
    });

    return {
      reviews: reviewsWithExtras,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getReportedEventReports(eventId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    const [reports, total] = await Promise.all([
      prisma.eventReports.findMany({
        where: { eventId },
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              userProfile: {
                select: {
                  profilePicture: true,
                  isVerified: true
                }
              }
            }
          },
          event: {
            select: {
              id: true,
              title: true
            }
          }
        }
      }),
      prisma.eventReports.count({
        where: { eventId }
      })
    ]);


    const formatted = reports.map((report) => ({

      id: report.id,
      reason: report.reason,
      additionalNote: report.additionalNote,
      createdAt: report.createdAt,
      reporter: {
        id: report.user.id,
        firstName: report.user.firstName,
        lastName: report.user.lastName,
        profilePicture: report.user.userProfile?.profilePicture || null,
        isVerified: report.user.userProfile?.isVerified || false,

      },
      event: {
        id: report.event.id,
        title: report.event.title,
      },
    }));

    return {
      reportedEvents: formatted,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findEventRatingByUser(eventId, userId) {
    return prisma.eventRating.findUnique({
      where: {
        eventId_userId: { eventId, userId }
      }
    });
  }

  async createEventRating({ eventId, userId, rating }) {
    return prisma.eventRating.create({
      data: {
        eventId,
        userId,
        rating,
      }
    });
  }

  async updateEventRating(id, rating) {
    return prisma.eventRating.update({
      where: { id },
      data: { rating }
    });
  }

  async checkIfAlreadyWished(userId, eventId) {
    return await prisma.wishList.findUnique({
      where: {
        userId_eventId: { userId, eventId },
      },
    });
  }

  async addEventToWishlist(userId, eventId) {
    return await prisma.wishList.create({
      data: {
        userId,
        eventId,
      },
    });
  }

  async fetchTrendingAndFlashSaleEvents(filters, sort, pagination, trendingOptions, userId) {
    const {
      trendingPage = 1, trendingLimit = 5,
      flashSalePage = 1, flashSaleLimit = 5,
      morePage = 1, moreLimit = 6
    } = pagination;

    const trendingOffset = (trendingPage - 1) * trendingLimit;
    const flashSaleOffset = (flashSalePage - 1) * flashSaleLimit;
    const moreOffset = (morePage - 1) * moreLimit;

    const { basedOn, days } = trendingOptions;
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - days);

    let ticketPriceFilter = undefined;
    if (filters.priceType === 'free') {
      ticketPriceFilter = { pricePerTicket: 0 };
    } else if (filters.priceType === 'paid') {
      ticketPriceFilter = { pricePerTicket: { gt: 0 } };
    } else if (filters.priceType === 'all') {
      const priceConditions = {};
      if (Number.isFinite(filters.minPrice)) priceConditions.gte = filters.minPrice;
      if (Number.isFinite(filters.maxPrice)) priceConditions.lte = filters.maxPrice;
      if (Object.keys(priceConditions).length > 0) {
        ticketPriceFilter = { pricePerTicket: priceConditions };
      }
    }

    const baseWhere = {
      status: 'published',
      ...(filters.categoryIds && { categoryId: { in: filters.categoryIds } }),
      ...(filters.subcategoryIds && { subcategoryId: { in: filters.subcategoryIds } }),
      ...(filters.status && filters.status !== 'all' && { status: filters.status }),
      ...(filters.date && getDateRangeFilter(filters.date)),
      ...(Number.isFinite(filters.minDuration) && { durationInMinutes: { gte: filters.minDuration } }),
      ...(Number.isFinite(filters.maxDuration) && { durationInMinutes: { lte: filters.maxDuration } }),
      ...(ticketPriceFilter && { tickets: { some: ticketPriceFilter } }),
      ...(filters.search && {
        OR: [
          { title: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { location: { contains: filters.search, mode: 'insensitive' } },
          { businessProfile: { businessName: { contains: filters.search, mode: 'insensitive' } } },
          { platformSource: { sourceName: { contains: filters.search, mode: 'insensitive' } } }
        ]
      })
    };

    const selectFields = {
      id: true,
      title: true,
      description: true,
      timeZone: true,
      isSingleDay: true,
      startDate: true,
      endDate: true,
      startTime: true,
      endTime: true,
      createdAt: true,
      location: true,
      eventMedia: {
        where: { isPrimary: true },
        select: { thumbnailUrl: true, url: true, altText: true },
        take: 1
      },
      tickets: {
        select: { pricePerTicket: true, isFlashSaleEnabled: true },
        take: 1,
        orderBy: { pricePerTicket: 'asc' }
      },
      category: { select: { categoryName: true } },
      subCategory: { select: { subcategoryName: true } },
      platformSource: { select: { sourceName: true, slug: true } },
      businessProfile: {
        select: {
          businessName: true,
          status: true,
          companyId: true,
          company: { select: { allFileValidationsSuccess: true } }
        }
      },
      _count: {
        select: {
          eventRatings: true,
          eventFollowers: true,
          reviews: true
        }
      }
    };

    let trendingEventIds = [];

    if (basedOn === 'bookings') {
      const bookings = await prisma.bookings.findMany({
        where: { bookedAt: { gte: fromDate }, status: 'confirmed' },
        select: { ticketId: true }
      });

      const ticketIds = [...new Set(bookings.map(b => b.ticketId))];

      const tickets = await prisma.ticket.findMany({
        where: { id: { in: ticketIds } },
        select: { eventId: true }
      });

      trendingEventIds = [...new Set(tickets.map(t => t.eventId))];
    } else {
      const ratings = await prisma.eventRating.groupBy({
        by: ['eventId'],
        where: { createdAt: { gte: fromDate } },
        _count: { eventId: true }
      });

      trendingEventIds = ratings
        .sort((a, b) => b._count.eventId - a._count.eventId)
        .map(r => r.eventId);
    }

    trendingEventIds = trendingEventIds.slice(0, 100);

    const trendingWhere = {
      ...baseWhere,
      ...(trendingEventIds.length > 0 ? { id: { in: trendingEventIds } } : { id: -1 })
    };

    const flashSaleWhere = {
      ...baseWhere,
      ...(trendingEventIds.length > 0 ? { id: { notIn: trendingEventIds } } : {}),
      tickets: { some: { isFlashSaleEnabled: true } }
    };

    const moreWhere = {
      status: 'published',
      ...(filters.locationKeyword && {
        location: { contains: filters.locationKeyword, mode: 'insensitive' }
      }),
      ...(filters.search && {
        OR: [
          { title: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { location: { contains: filters.search, mode: 'insensitive' } },
          { businessProfile: { businessName: { contains: filters.search, mode: 'insensitive' } } },
          { platformSource: { sourceName: { contains: filters.search, mode: 'insensitive' } } }
        ]
      }),
      ...(trendingEventIds.length > 0 ? { id: { notIn: trendingEventIds } } : {})
    };

    const [trendingRaw, flashSaleRaw, moreRaw] = await Promise.all([
      prisma.event.findMany({ where: trendingWhere, select: selectFields }),
      prisma.event.findMany({ where: flashSaleWhere, select: selectFields }),
      prisma.event.findMany({ where: moreWhere, select: selectFields })
    ]);

    const allEventIds = [...trendingRaw, ...flashSaleRaw, ...moreRaw].map(e => e.id);

    const [avgRatings, wishlisted] = await Promise.all([
      prisma.eventRating.groupBy({
        by: ['eventId'],
        where: { eventId: { in: allEventIds } },
        _avg: { rating: true }
      }),
      userId
        ? prisma.wishList.findMany({
          where: { userId, eventId: { in: allEventIds } },
          select: { eventId: true }
        })
        : []
    ]);

    const ratingMap = new Map(avgRatings.map(r => [r.eventId, r._avg.rating ?? 0]));
    const wishlistSet = new Set(wishlisted.map(w => w.eventId));

    const formatEvent = (event, isPromoted = false) => {
      const price = event.tickets?.[0]?.pricePerTicket ?? null;
      return {
        id: event.id,
        title: event.title,
        description: event.description,
        timeZone: event.timeZone,
        isSingleDay: event.isSingleDay,
        startDate: event.startDate,
        endDate: event.endDate,
        startTime: event.startTime,
        endTime: event.endTime,
        createdAt: event.createdAt,
        location: event.location,
        thumbnailUrl: event.eventMedia?.[0]?.thumbnailUrl ?? null,
        imageUrl: event.eventMedia?.[0]?.url ?? null,
        altText: event.eventMedia?.[0]?.altText ?? null,
        startingPrice: price !== Infinity ? price : null,
        priceLabel: price === 0 ? 'Join for Free' : price ? `Starting from $${price}` : null,
        priceType: price === 0 ? 'free' : price ? 'paid' : null,
        isFlashSale: event.tickets?.[0]?.isFlashSaleEnabled ?? false,
        totalReviews: event._count?.reviews ?? 0,
        totalFollowers: event._count?.eventFollowers ?? 0,
        averageRating: ratingMap.get(event.id) ?? 0,
        categoryName: event.category?.categoryName ?? null,
        subcategoryName: event.subCategory?.subcategoryName ?? null,
        platformName: event.platformSource?.sourceName ?? null,
        platformSlug: event.platformSource?.slug ?? null,
        companyName: event.businessProfile?.businessName ?? null,
        isCompanyVerified:
          (event.businessProfile?.companyId === userId &&
            event.businessProfile?.company?.allFileValidationsSuccess) || false,
        businessStatus: event.businessProfile?.status ?? null,
        isPromoted,
        isWishlisted: wishlistSet.has(event.id)
      };
    };

    const filterByPriceRange = (events) => {
      if (!Number.isFinite(filters.minPrice) && !Number.isFinite(filters.maxPrice)) return events;

      return events.filter(e => {
        const ticket = e.tickets?.[0];
        let price = ticket?.pricePerTicket;

        // Convert Prisma Decimal to number if needed
        if (price != null && typeof price === 'object' && typeof price.toNumber === 'function') {
          price = price.toNumber();
        }

        if (price == null) return false;

        return (!Number.isFinite(filters.minPrice) || price >= filters.minPrice) &&
          (!Number.isFinite(filters.maxPrice) || price <= filters.maxPrice);
      });
    };

    const processEvents = (rawEvents) =>
      filterByPriceRange(rawEvents).map(e => {
        const ticket = Array.isArray(e.tickets) && e.tickets.length > 0 ? e.tickets[0] : null;
        let price = ticket?.pricePerTicket ?? null;
        if (price && typeof price === 'object' && typeof price.toNumber === 'function') {
          price = price.toNumber();
        }
        return {
          ...e,
          averageRating: ratingMap.get(e.id) ?? 0,
          totalReviews: e._count?.reviews ?? 0,
          startingPrice: typeof price === 'number' ? price : null
        };
      });

    const { rawSort } = sort;

    const trendingEvents = (rawSort
      ? applyRawSort(processEvents(trendingRaw), rawSort)
      : processEvents(trendingRaw)
    ).slice(trendingOffset, trendingOffset + trendingLimit);

    const flashSaleEvents = (rawSort
      ? applyRawSort(processEvents(flashSaleRaw), rawSort)
      : processEvents(flashSaleRaw)
    ).slice(flashSaleOffset, flashSaleOffset + flashSaleLimit);

    const moreEvents = (rawSort
      ? applyRawSort(processEvents(moreRaw), rawSort)
      : processEvents(moreRaw)
    ).slice(moreOffset, moreOffset + moreLimit);

    return {
      trendingEvents: trendingEvents.map(e => formatEvent(e, true)),
      trendingPagination: { page: trendingPage, limit: trendingLimit, total: trendingRaw.length },
      flashSaleEvents: flashSaleEvents.map(e => formatEvent(e)),
      flashSalePagination: { page: flashSalePage, limit: flashSaleLimit, total: flashSaleRaw.length },
      moreLocationEvents: moreEvents.map(e => formatEvent(e)),
      morePagination: { page: morePage, limit: moreLimit, total: moreRaw.length }
    };
  }

  async findByEventAndUser(eventId, userId) {
    return prisma.eventReports.findUnique({
      where: {
        eventId_userId: {
          eventId,
          userId
        }
      }
    });
  }

  async createReport({ eventId, userId, reason, additionalNote }) {
    return prisma.eventReports.create({
      data: {
        eventId,
        userId,
        reason,
        additionalNote
      }
    });
  }

  async getSpecificEventDetailsById(eventId, userId) {
    const eventIdInt = Number(eventId);

    const eventPromise = prisma.event.findUnique({
      where: { id: eventIdInt },
      select: {
        id: true,
        title: true,
        description: true,
        timeZone: true,
        isSingleDay: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
        tags: true,
        location: true,
        category: { select: { categoryName: true } },
        subCategory: { select: { subcategoryName: true } },
        platformSource: { select: { sourceName: true, slug: true } },
        businessProfile: {
          select: {
            businessName: true,
            companyId: true,
            status: true,
            company: { select: { allFileValidationsSuccess: true } }
          }
        },
        eventMedia: {
          orderBy: { isPrimary: 'desc' },
          select: { url: true, altText: true, isPrimary: true, thumbnailUrl: true }
        },
        tickets: {
          orderBy: { pricePerTicket: 'asc' },
          select: {
            pricePerTicket: true,
            totalTickets: true,
            isFlashSaleEnabled: true,
            pointsEarnedPerTicket: true,
            pointConversionRate: true
          }
        },
        speakers: {
          select: {
            speakerName: true,
            sessionDate: true,
            sessionStartTime: true,
            sessionEndTime: true
          }
        },
        ads: {
          where: { type: 'sponsored_event' },
          take: 1,
          select: { id: true }
        },
        _count: {
          select: { eventFollowers: true }
        }
      }
    });

    const [event, avgRating, totalReviews, isWishlisted, bookingSum] = await Promise.all([
      eventPromise,
      prisma.eventRating.aggregate({
        where: { eventId: eventIdInt },
        _avg: { rating: true }
      }),
      prisma.review.count({ where: { eventId: eventIdInt } }),
      userId
        ? prisma.wishList.findUnique({
          where: {
            eventId_userId: {
              eventId: eventIdInt,
              userId
            }
          }
        })
        : null,
      prisma.bookings.aggregate({
        where: {
          ticket: { eventId: eventIdInt },
          status: 'confirmed'
        },
        _sum: { quantity: true }
      })
    ]);

    if (!event) return null;

    const primaryTicket = event.tickets?.[0];
    const totalTickets = primaryTicket?.totalTickets ?? 0;
    const totalBooked = bookingSum._sum.quantity ?? 0;
    const availableCount = Math.max(totalTickets - totalBooked, 0);
    const price = primaryTicket?.pricePerTicket ?? null;
    const primaryImage = event.eventMedia.find(media => media.isPrimary);

    const galleryImages = event.eventMedia
      .filter(media => !media.isPrimary)
      .map(media => ({
        url: media.url,
        thumbnailUrl: media.thumbnailUrl,
        altText: media.altText
      }));

    const speakerSessions = event.speakers?.map(speaker => ({
      speakerName: speaker.speakerName,
      sessionDate: speaker.sessionDate,
      sessionStartTime: speaker.sessionStartTime,
      sessionEndTime: speaker.sessionEndTime
    })) ?? [];

    return {
      id: event.id,
      title: event.title,
      description: event.description,
      timeZone: event.timeZone,
      isSingleDay: event.isSingleDay,
      startDate: event.startDate,
      endDate: event.endDate,
      startTime: event.startTime,
      endTime: event.endTime,
      tags: event.tags,
      location: event.location,
      primaryImageUrl: primaryImage?.url ?? null,
      primaryAltText: primaryImage?.altText ?? null,
      galleryImages,
      startingPrice: price,
      priceLabel: price === 0 ? 'Join for Free' : price ? `Starting from $${price}` : null,
      priceType: price === 0 ? 'free' : price ? 'paid' : null,
      isFlashSale: primaryTicket?.isFlashSaleEnabled ?? false,
      availableCount,
      totalTickets,
      isFillingFast: totalTickets > 0 && availableCount / totalTickets < 0.2,
      totalReviews,
      totalFollowers: event._count?.eventFollowers ?? 0,
      averageRating: avgRating._avg.rating ?? 0,
      categoryName: event.category?.categoryName ?? null,
      subcategoryName: event.subCategory?.subcategoryName ?? null,
      platformName: event.platformSource?.sourceName ?? null,
      platformSlug: event.platformSource?.slug ?? null,
      companyName: event.businessProfile?.businessName ?? null,
      isCompanyVerified:
        (event.businessProfile?.companyId === userId &&
          event.businessProfile?.company?.allFileValidationsSuccess) || false,
      businessStatus: event.businessProfile?.status ?? null,
      isPromoted: false,
      isSponsored: event.ads && event.ads.length > 0,
      isWishlisted: !!isWishlisted,
      speakerSessions,
      pointsEarnedPerTicket: primaryTicket?.pointsEarnedPerTicket ?? 0,
      pointConversionRate: parseFloat(primaryTicket?.pointConversionRate ?? 0),
    };
  }

  async bulkInsertSpeakers(eventId, speakers) {
    const formattedSpeakers = speakers.map(speaker => ({
      eventId: Number(eventId),
      speakerName: speaker.speakerName,
      speakerBio: speaker.speakerBio ?? null,
      speakerTitle: speaker.speakerTitle ?? null,
      sessionDate: speaker.sessionDate ? new Date(speaker.sessionDate) : null,
      sessionStartTime: speaker.sessionStartTime ? new Date(speaker.sessionStartTime) : null,
      sessionEndTime: speaker.sessionEndTime ? new Date(speaker.sessionEndTime) : null,
    }));

    return await prisma.speaker.createMany({
      data: formattedSpeakers,
      skipDuplicates: true,
    });
  }

  async getEventById(eventId) {
    return prisma.event.findUnique({
      where: { id: Number(eventId) },
    });
  };

  async getShareByEventId(eventId) {
    return prisma.eventShare.findFirst({
      where: {
        eventId: Number(eventId),
      },
    });
  }

  async insertShareCode(eventId, shareCode) {
    return prisma.eventShare.create({
      data: {
        eventId: Number(eventId),
        shareCode,
      },
    });
  };

  async getEventByIdWithPlatform(eventId) {
    return prisma.event.findUnique({
      where: { id: Number(eventId) },
      include: {
        platformSource: true, // assumes relation field is named `platform`
      },
    });
  }

  async createCampaign(data) {
    const business = await prisma.businessProfile.findUnique({
      where: { id: data.businessId },
      select: { id: true }
    });

    if (!business) {
      throw new BadRequestError(`Business with ID ${data.businessId} does not exist.`);
    }

    return await prisma.campaign.create({
      data: {
        businessId: data.businessId,
        title: data.title,
        description: data.description ?? null,
        status: data.status || 'draft',
        startedAt: data.startedAt ?? null,
        completedAt: data.completedAt ?? null,
        totalCost: data.totalCost ?? 0,
        createdAt: data.createdAt ?? new Date(),
        updatedAt: data.updatedAt ?? new Date(),
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      },
    });
  }

  async getSlotDetailsByIds(slotIds) {
    if (!slotIds || slotIds.length === 0) return {};

    const numericSlotIds = slotIds.map(Number);

    const slotRecords = await prisma.assetSlot.findMany({
      where: {
        id: { in: numericSlotIds },
      },
      select: {
        id: true,
        creditCost: true,
        duration: true,
      },
    });

    const slotMap = {};
    for (const slot of slotRecords) {
      const slotId = Number(slot.id); // ensure key is number
      if (slot.creditCost != null && slot.duration != null) {
        slotMap[slotId] = {
          creditCost: slot.creditCost,
          duration: slot.duration,
        };
      }
    }

    return slotMap;
  }

  async createAssets(assets) {
    if (!assets || !Array.isArray(assets) || assets.length === 0) {
      throw new BadRequestError('No valid assets provided for insertion.');
    }

    // Step 1: Extract unique adSpaceIds from input
    const adSpaceIds = [...new Set(assets.map(a => Number(a.adSpaceId)))];

    // Step 2: Validate existence of those adSpaceIds
    const existingAdSpaces = await prisma.adSpace.findMany({
      where: { id: { in: adSpaceIds } },
      select: { id: true }
    });

    const validAdSpaceIdSet = new Set(existingAdSpaces.map(a => a.id));

    // Step 3: Filter out valid and invalid assets
    const validAssets = assets.filter(a => validAdSpaceIdSet.has(Number(a.adSpaceId)));
    console.log('validAssets: ', validAssets);
    const invalidAssets = assets.filter(a => !validAdSpaceIdSet.has(Number(a.adSpaceId)));

    if (validAssets.length === 0) {
      throw new BadRequestError('All provided assets have invalid adSpaceId(s).');
    }

    if (invalidAssets.length > 0) {
      const invalidIds = [...new Set(invalidAssets.map(a => a.adSpaceId))].join(', ');
      throw new BadRequestError(`Invalid adSpaceId(s) detected: ${invalidIds}`);
    }

    // Step 4: Insert valid assets with enforced numeric adSpaceId
    return await prisma.asset.createMany({
      data: validAssets.map(asset => ({
        ...asset,
        adSpaceId: Number(asset.adSpaceId)  // force to number to match FK column
      })),
      skipDuplicates: true
    });
  }

  async findActiveSlots() {
    return prisma.assetSlot.findMany({
      where: {
        isDeleted: false,
        isActive: true
      },
      orderBy: {
        duration: 'asc'
      }
    });
  }

  async findActivePlatforms() {
    return prisma.platformSource.findMany({
      select: {
        id: true,
        slug: true,
        sourceName: true
      }
    });
  }

  async findActiveAdSpacesByPlatform(platformId) {
    return prisma.adSpace.findMany({
      where: {
        isActive: true,
        platformId
      },
      select: {
        id: true,
        name: true
      }
    });
  }

}

module.exports = new EventManagementRepository();