



const timeStringToDate = (timeStr) => {
  if (!timeStr) return null;
  const [hours, minutes, seconds] = timeStr.split(':').map(Number);
  const d = new Date(0); // epoch
  d.setUTCHours(hours, minutes, seconds, 0);
  return d;
}

const dateStringToDate = (dateStr) => {
  if (!dateStr) return null;
  return new Date(dateStr + 'T00:00:00Z');
}

const parseDurationToMinutes = (str) => {
  if (!str) return null;
  const s = str.trim().toLowerCase();
  console.log('s:', s);
  if (s.endsWith('hrs') || s.endsWith('hr')) return parseFloat(s) * 60;
  if (s.endsWith('mins') || s.endsWith('min')) return parseFloat(s);
  return parseFloat(s); // fallback
}

const generateDescription = (action, amount) => {
  switch (action) {
    case 'publishEvent':
      return `Deducted ${amount} credits for publishing event`;
    case 'scheduleEvent':
      return `Deducted ${amount} credits for scheduling event`;
    case 'boostEvent':
      return `Deducted ${amount} credits for boosting event`;
    case 'extendBoostEvent':
      return `Deducted ${amount} credits for extending boost`;
    case 'createAd':
      return `Deducted ${amount} credits for creating advertisement`;
    default:
      return `Deducted ${amount} credits`;
  }
};

const getReferenceType = (action) => {
  switch (action) {
    case 'createAd':
      return 'ad';
    default:
      return 'event'; // for publish, schedule, boost
  }
};

const getDateRangeFilter = (date) => {
  const now = new Date();
  let from = new Date(), to = new Date();

  switch (date) {
    case 'today':
      from.setHours(0, 0, 0, 0);
      to.setHours(23, 59, 59, 999);
      break;
    case 'tomorrow':
      from.setDate(from.getDate() + 1);
      to.setDate(to.getDate() + 1);
      from.setHours(0, 0, 0, 0);
      to.setHours(23, 59, 59, 999);
      break;
    case 'this_week':
      const day = now.getDay();
      from.setDate(now.getDate() - day);
      to.setDate(from.getDate() + 6);
      break;
    case 'this_month':
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      break;
    default:
      return null;
  }

  return { startDate: { gte: from, lte: to } };
}


const getSortOrder = (sort) => {
  switch (sort) {
    case 'price_low_to_high':
      return { rawSort: 'price_low_to_high' };
    case 'price_high_to_low':
      return { rawSort: 'price_high_to_low' };
    case 'highest_rated':
      return { rawSort: 'rating_high_to_low' }; // ✅ must match applyRawSort
    case 'most_reviews':
      return { rawSort: 'most_reviews' };
    case 'soonest_available':
      return { rawSort: 'soonest_available' };
    case 'newest_listings':
      return { rawSort: 'newest_listings' };
    default:
      return { orderBy: [{ startDate: 'asc' }] };
  }
};



const applyRawSort = (events, rawSortType) => {
  console.log('events: ', events);
  const parsePrice = (value, fallback) => {
    const num = parseFloat(value);
    return isNaN(num) ? fallback : num;
  };

  switch (rawSortType) {
    case 'price_low_to_high':
      return events.sort((a, b) =>
        parsePrice(a.startingPrice, Infinity) - parsePrice(b.startingPrice, Infinity)
      );

    case 'price_high_to_low':
      return events.sort((a, b) =>
        parsePrice(b.startingPrice, -1) - parsePrice(a.startingPrice, -1)
      );

    case 'rating_high_to_low':
      return events.sort((a, b) => (b.averageRating ?? 0) - (a.averageRating ?? 0));

    case 'most_reviews':
      return events.sort((a, b) => (b.totalReviews ?? 0) - (a.totalReviews ?? 0));

    case 'soonest_available':
      return events.sort((a, b) => {
        const aTimePart = new Date(a.startTime).toISOString().split('T')[1];
        const bTimePart = new Date(b.startTime).toISOString().split('T')[1];

        const aDateStr = new Date(a.startDate).toISOString().split('T')[0]; // "YYYY-MM-DD"
        const bDateStr = new Date(b.startDate).toISOString().split('T')[0];

        const aStart = new Date(`${aDateStr}T${aTimePart}`);
        const bStart = new Date(`${bDateStr}T${bTimePart}`);

        return aStart - bStart;
      });


    case 'newest_listings':
      return events.sort((a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt)
      );

    default:
      return events;
  }
};










module.exports = {
  timeStringToDate,
  dateStringToDate,
  parseDurationToMinutes,
  generateDescription,
  getReferenceType,
  getDateRangeFilter,
  getSortOrder,
  applyRawSort
};