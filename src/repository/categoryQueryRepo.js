const { executeStoredProcedureWithNamedParams } = require('../utils/storedProcedure');

/**
 * Repository for category and subcategory queries - intended for use by other services
 * to access category/subcategory data without going through the category service API
 */
class CategoryQueryRepository {
  /**
   * Get category details by ID
   * @param {number} categoryId - The category ID to look up
   * @returns {Promise<Object|null>} - Category data or null if not found
   */
  async getCategoryById(categoryId) {
    try {
      console.log(`Getting category details by ID: ${categoryId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_category_by_id', {
        p_category_id: categoryId
      });
      
      if (result && result.length > 0) {
        console.log(`Category found: ${JSON.stringify(result[0])}`);
        return result[0];
      }
      
      console.log(`No category found with ID: ${categoryId}`);
      return null;
    } catch (error) {
      console.error(`Error getting category details by ID: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Get subcategory details by ID
   * @param {number} subcategoryId - The subcategory ID to look up
   * @returns {Promise<Object|null>} - Subcategory data or null if not found
   */
  async getSubcategoryById(subcategoryId) {
    try {
      console.log(`Getting subcategory details by ID: ${subcategoryId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_subcategory_by_id', {
        p_subcategory_id: subcategoryId
      });
      
      if (result && result.length > 0) {
        console.log(`Subcategory found: ${JSON.stringify(result[0])}`);
        return result[0];
      }
      
      console.log(`No subcategory found with ID: ${subcategoryId}`);
      return null;
    } catch (error) {
      console.error(`Error getting subcategory details by ID: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Get all subcategories for a specific category
   * @param {number} categoryId - The category ID to get subcategories for
   * @returns {Promise<Array>} - Array of subcategories or empty array if none found
   */
  async getSubcategoriesByCategoryId(categoryId) {
    try {
      console.log(`Getting subcategories for category ID: ${categoryId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_subcategories_by_category_id', {
        p_category_id: categoryId
      });
      
      console.log(`Found ${result?.length || 0} subcategories for category ID ${categoryId}`);
      return result || [];
    } catch (error) {
      console.error(`Error getting subcategories for category ID: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Get category with its subcategories by ID
   * @param {number} categoryId - The category ID to look up
   * @returns {Promise<Object|null>} - Category data with subcategories or null if not found
   */
  async getCategoryWithSubcategories(categoryId) {
    try {
      console.log(`Getting category with subcategories for ID: ${categoryId}`);
      
      const result = await executeStoredProcedureWithNamedParams('get_category_with_subcategories', {
        p_category_id: categoryId
      });
      
      if (result && result.length > 0) {
        console.log(`Category with subcategories found for ID ${categoryId}`);
        return result[0];
      }
      
      console.log(`No category found with ID: ${categoryId}`);
      return null;
    } catch (error) {
      console.error(`Error getting category with subcategories: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Check if a category exists by ID
   * @param {number} categoryId - The category ID to check
   * @returns {Promise<boolean>} - True if category exists, false otherwise
   */
  async categoryExists(categoryId) {
    try {
      const category = await this.getCategoryById(categoryId);
      return category !== null;
    } catch (error) {
      console.error(`Error checking if category exists: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Check if a subcategory exists by ID
   * @param {number} subcategoryId - The subcategory ID to check
   * @returns {Promise<boolean>} - True if subcategory exists, false otherwise
   */
  async subcategoryExists(subcategoryId) {
    try {
      const subcategory = await this.getSubcategoryById(subcategoryId);
      return subcategory !== null;
    } catch (error) {
      console.error(`Error checking if subcategory exists: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Batch get category details for multiple IDs
   * @param {Array<number>} categoryIds - Array of category IDs
   * @returns {Promise<Object>} - Map of category IDs to category details
   */
  async getBatchCategoryDetails(categoryIds) {
    try {
      if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
        return {};
      }
      
      console.log(`Getting details for ${categoryIds.length} categories in batch`);
      
      // Remove duplicates
      const uniqueIds = [...new Set(categoryIds)];
      const categoryMap = {};
      
      // Process in batches of 10 to avoid too many concurrent DB calls
      const batchSize = 10;
      
      for (let i = 0; i < uniqueIds.length; i += batchSize) {
        const batchIds = uniqueIds.slice(i, i + batchSize);
        
        await Promise.all(batchIds.map(async (id) => {
          try {
            const details = await this.getCategoryById(id);
            
            if (details) {
              categoryMap[id] = details;
            }
          } catch (error) {
            console.error(`Error getting details for category ID ${id}:`, error.message);
            // Continue with other IDs even if one fails
          }
        }));
      }
      
      return categoryMap;
    } catch (error) {
      console.error(`Error batch getting category details: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Batch get subcategory details for multiple IDs
   * @param {Array<number>} subcategoryIds - Array of subcategory IDs
   * @returns {Promise<Object>} - Map of subcategory IDs to subcategory details
   */
  async getBatchSubcategoryDetails(subcategoryIds) {
    try {
      if (!Array.isArray(subcategoryIds) || subcategoryIds.length === 0) {
        return {};
      }
      
      console.log(`Getting details for ${subcategoryIds.length} subcategories in batch`);
      
      // Remove duplicates
      const uniqueIds = [...new Set(subcategoryIds)];
      const subcategoryMap = {};
      
      // Process in batches of 10 to avoid too many concurrent DB calls
      const batchSize = 10;
      
      for (let i = 0; i < uniqueIds.length; i += batchSize) {
        const batchIds = uniqueIds.slice(i, i + batchSize);
        
        await Promise.all(batchIds.map(async (id) => {
          try {
            const details = await this.getSubcategoryById(id);
            
            if (details) {
              subcategoryMap[id] = details;
            }
          } catch (error) {
            console.error(`Error getting details for subcategory ID ${id}:`, error.message);
            // Continue with other IDs even if one fails
          }
        }));
      }
      
      return subcategoryMap;
    } catch (error) {
      console.error(`Error batch getting subcategory details: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * Enrich a list of objects with category and subcategory details
   * @param {Array<Object>} items - List of items containing category/subcategory IDs
   * @param {Object} options - Options for enrichment
   * @param {string} options.categoryIdField - Name of the field containing the category ID (default: 'categoryId')
   * @param {string} options.subcategoryIdField - Name of the field containing the subcategory ID (default: 'subCategoryId')
   * @param {string} options.categoryTargetField - Name of the field to store category details (default: 'category')
   * @param {string} options.subcategoryTargetField - Name of the field to store subcategory details (default: 'subcategory')
   * @returns {Promise<Array<Object>>} - Enriched list with category and subcategory details
   */
  async enrichWithCategoryDetails(items, options = {}) {
    try {
      if (!Array.isArray(items) || items.length === 0) {
        return items;
      }

      const { 
        categoryIdField = 'categoryId',
        subcategoryIdField = 'subCategoryId',
        categoryTargetField = 'category',
        subcategoryTargetField = 'subcategory'
      } = options;
      
      console.log(`Enriching ${items.length} items with category and subcategory details`);
      
      // Get all unique category IDs
      const categoryIds = [...new Set(
        items.filter(item => item[categoryIdField])
             .map(item => String(item[categoryIdField]))
      )];
      
      // Get all unique subcategory IDs
      const subcategoryIds = [...new Set(
        items.filter(item => item[subcategoryIdField])
             .map(item => String(item[subcategoryIdField]))
      )];
      
      // Batch fetch category details
      const categoryMap = categoryIds.length > 0 
        ? await this.getBatchCategoryDetails(categoryIds)
        : {};
        
      // Batch fetch subcategory details
      const subcategoryMap = subcategoryIds.length > 0
        ? await this.getBatchSubcategoryDetails(subcategoryIds)
        : {};
      
      // Enrich items with category and subcategory details
      const enrichedItems = items.map(item => {
        const enrichedItem = { ...item };
        
        // Add category details if available
        if (item[categoryIdField] && categoryMap[item[categoryIdField]]) {
          enrichedItem[categoryTargetField] = categoryMap[item[categoryIdField]];
        }
        
        // Add subcategory details if available
        if (item[subcategoryIdField] && subcategoryMap[item[subcategoryIdField]]) {
          enrichedItem[subcategoryTargetField] = subcategoryMap[item[subcategoryIdField]];
        }
        
        return enrichedItem;
      });
      
      return enrichedItems;
    } catch (error) {
      console.error(`Error enriching items with category details: ${error.message}`);
      throw error;
    }
  }
}

module.exports = new CategoryQueryRepository(); 