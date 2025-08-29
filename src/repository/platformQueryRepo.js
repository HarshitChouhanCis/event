const { executeStoredProcedureWithNamedParams } = require('../utils/storedProcedure');


class PlatformQueryRepository {
  /**
   * Get business details by ID
   * @param {number} businessId - The business ID to look up
   * @returns {Promise<Object|null>} - Business data or null if not found
   */
  async getPlatFormDetailsById(platformId) {
    try {
      console.log(`Getting platform details by ID: ${platformId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_platform_details_by_id', {
        p_platform_id: platformId
      });
      
      if (result && result.length > 0) {
        console.log(`Platform found: ${JSON.stringify(result[0])}`);
        return result[0];
      }
      
      console.log(`No Platform found with ID: ${platformId}`);
      return null;
    } catch (error) {
      console.error(`Error getting platform details by ID: ${error.message}`);
      throw error;
    }
  }
};

module.exports = new PlatformQueryRepository(); 