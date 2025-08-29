const express = require("express");
const router = express.Router();
const { authenticate } = require("../../middlewares/auth/authMiddleware");
const checkRole = require("../../middlewares/auth/checkRole");
const { authenticateService } = require("../../middlewares/auth/serviceAuthMiddleware");
const controller = require("./eventManagement.controller");
const { asyncHandler } = require("../../utils/errorHandler");
const multer = require('multer');
const storage = multer.memoryStorage();
const upload = multer({ storage });


// Routes accessible only to authenticated business users authenticate
router.get('/business/events', authenticate, asyncHandler(controller.getBusinessEvents));
router.get('/business/speakers', authenticate, asyncHandler(controller.getSpeakerNamesForUser));
router.get('/business/names', authenticate, asyncHandler(controller.getBusinessNames));
router.get('/business/categories/detailed', authenticate, asyncHandler(controller.getCategoriesWithSubcategoriesByUser));
router.get('/business/events/:eventId/audience', authenticate, asyncHandler(controller.getAudiences));
router.get('/business/events/:eventId/details', authenticate, asyncHandler(controller.getEventDetailsById)); // VERIFY IT
router.get('/events/:eventId/expanded', authenticate, asyncHandler(controller.getEventAggregateById));// VERIFY IT
router.get('/business/:businessId/metrics', authenticate, asyncHandler(controller.getDashboardMetrics));
router.get('/business/boost-options', authenticate, asyncHandler(controller.getBoostSlots));
router.get('/business/:platformId/ad-space', authenticate, asyncHandler(controller.getActiveAdSpacesByPlatform)); // NEW
router.get('/business/asset-slots', authenticate, asyncHandler(controller.getActiveAssetSlots)); // NEW
router.get('/business/platform', authenticate, asyncHandler(controller.getActivePlatforms)) //NEW
router.post('/business/review/replies', authenticate, asyncHandler(controller.postReviewReply));
router.post('/business/events', authenticate, asyncHandler(controller.createOrUpdateEvent));
router.post('/business/speakers', authenticate, asyncHandler(controller.createOrUpdateSpeaker));
router.post('/business/reviews/report/reasons', authenticate, asyncHandler(controller.reportReview));
router.post('/business/events/publish-options', authenticate, asyncHandler(controller.saveAndPublishOrSchedule));
router.post('/business/events/boost', authenticate, asyncHandler(controller.boostEventWithSlot));
router.post('/event/medias', authenticate, asyncHandler(controller.createEventMedia));// VERIFY IT
router.post('/upload/files', authenticate, upload.array('file', 10), asyncHandler(controller.uploadMultipleFiles));// VERIFY IT
router.post('/business/:eventId/speaker/upload', authenticate, upload.single('file'), asyncHandler(controller.uploadSpeakers));
router.post('/business/ads', authenticate, asyncHandler(controller.createCampaignWithAssets)); // NEW


//Routes accessible only to authenticated general users
router.get('/user/ads', authenticate, asyncHandler(controller.getActiveAds));
router.get('/user/events/discover', authenticate, asyncHandler(controller.getFilteredAndSortedEvents));
router.get('/user/events/:eventId/details', authenticate, asyncHandler(controller.getSpecificEventDetailsById));
router.post('/user/review', authenticate, asyncHandler(controller.postReview));
router.post('/user/events/waiting-list', authenticate, asyncHandler(controller.joinWaitingList));
router.post('/user/bookings', authenticate, asyncHandler(controller.createBooking)); // VERIFY IT
router.post('/user/event-rating', authenticate, asyncHandler(controller.createEventRating));
router.post('/user/wishlist', authenticate, asyncHandler(controller.addEventToWishlist));
router.post('/user/events/report', authenticate, asyncHandler(controller.reportEvent));
router.post('/user/events/:eventId/share', authenticate, asyncHandler(controller.shareEventLink));


//Routes accessible only to admin
router.delete('/admin/review/:id', authenticate, asyncHandler(controller.softDeleteReviewById)); // DONE COMPLETELY



module.exports = router;