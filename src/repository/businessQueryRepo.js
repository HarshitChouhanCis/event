const { executeStoredProcedureWithNamedParams } = require('../utils/storedProcedure');

/**
 * Repository for business queries - intended for use by other services
 * to access business data without going through the business service API
 */
class BusinessQueryRepository {
  /**
   * Get business details by ID
   * @param {number} businessId - The business ID to look up
   * @returns {Promise<Object|null>} - Business data or null if not found
   */
  async getBusinessDetailsById(businessId) {
    try {
      console.log(`Getting business details by ID: ${businessId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_business_details_by_id', {
        p_business_id: businessId
      });
      
      if (result && result.length > 0) {
        console.log(`Business found: ${JSON.stringify(result[0])}`);
        return result[0];
      }
      
      console.log(`No business found with ID: ${businessId}`);
      return null;
    } catch (error) {
      console.error(`Error getting business details by ID: ${error.message}`);
      throw error;
    }
  }

  // businessQueryRepo.js
async getBusinessProfilesByUserId(userId) {
  try {
    const result = await executeStoredProcedureWithNamedParams('get_business_profiles_by_user_id', {
      p_user_id: userId
    });

    if (result && result.length > 0) {
      console.log(`Found ${result.length} business profiles for user ID: ${userId}`);
      return result;
    }

    console.log(`No business profiles found for user ID: ${userId}`);
    return [];
  } catch (error) {
    console.error(`Error getting business profiles by user ID: ${error.message}`);
    throw error;
  }
}

  /**
   * Check if a business exists by ID
   * @param {number} businessId - The business ID to check
   * @returns {Promise<boolean>} - True if business exists, false otherwise
   */
  async businessExists(businessId) {
    try {
      const business = await this.getBusinessDetailsById(businessId);
      return business !== null;
    } catch (error) {
      console.error(`Error checking if business exists: ${error.message}`);
      throw error;
    }
  }

 
  

}

module.exports = new BusinessQueryRepository(); 