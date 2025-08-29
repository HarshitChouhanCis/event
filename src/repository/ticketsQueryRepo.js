const { executeStoredProcedureWithNamedParams } = require('../utils/storedProcedure');


class TicketsQueryRepository {
  /**
   * Get business details by ID
   * @param {number} eventId - The business ID to look up
   * @returns {Promise<Object|null>} - Business data or null if not found
   */
  async getTicketDetailsByEventId(eventId) {
    try {
      console.log(`Getting tickets details by event ID: ${eventId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_ticket_details_by_event_id', {
        p_event_id: eventId
      });
      
      if (result && result.length > 0) {
        console.log(`Tickets found: ${JSON.stringify(result[0])}`);
        return result[0];
      }
      
      console.log(`No Tickets found with ID: ${eventId}`);
      return null;
    } catch (error) {
      console.error(`Error getting tickets details by ID: ${error.message}`);
      throw error;
    }
  }
};

module.exports = new TicketsQueryRepository(); 