const { Pool } = require('pg');
const prisma = require('../config/db');

// Create a connection pool using environment variables
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

/**
 * Execute a PostgreSQL stored procedure with named parameters
 * @param {string} procedureName - Name of the procedure to execute
 * @param {Object} namedParams - Object with named parameters for the procedure
 * @returns {Promise<any>} - Result of the procedure
 */
const executeStoredProcedureWithNamedParams = async function executeStoredProcedureWithNamedParams(procedureName, namedParams = {}) {
  console.log('procedureName: ', procedureName);
  try {
    // Use the callStoredProcedure implementation instead of Prisma
    // This avoids the RETURNING clause issues
    return await callStoredProcedure(procedureName, namedParams);
  } catch (error) {
    console.error(`Error executing stored procedure ${procedureName} with named params:`, error);
    console.error('Named parameters:', namedParams);
    throw error;
  }
}

/**
 * Executes a stored procedure that doesn't return results
 * @param {string} procedureName - Name of the procedure to execute
 * @param {Array} params - Array of parameters for the procedure
 * @returns {Promise<void>}
 */
const executeNonQueryStoredProcedure = async function executeNonQueryStoredProcedure(procedureName, params = []) {
  // Convert the params array to a comma-separated string for the SQL query
  const paramPlaceholders = params.map((_, index) => `$${index + 1}`).join(', ');

  try {
    // Format the SQL query to call the procedure
    const sql = `CALL ${procedureName}(${paramPlaceholders})`;

    // Execute the raw query with parameters
    await prisma.$executeRawUnsafe(sql, ...params);
  } catch (error) {
    console.error(`Error executing stored procedure ${procedureName}:`, error);
    throw error;
  }
}

/**
 * Runs a SQL script to create or update stored procedures
 * @param {string} sqlScript - The SQL script containing procedure definitions
 * @returns {Promise<void>}
 */
const deployStoredProcedures = async function deployStoredProcedures(sqlScript) {
  try {
    // Execute the SQL script directly
    await prisma.$executeRawUnsafe(sqlScript);
    console.log('Stored procedures deployed successfully');
  } catch (error) {
    console.error('Error deploying stored procedures:', error);
    throw error;
  }
}

/**
 * Call a stored procedure with named parameters using direct pg connection
 * @param {string} procedureName - Name of the procedure to execute
 * @param {Object} namedParams - Object with named parameters for the procedure
 * @param {Object} options - Additional options
 * @param {boolean} [options.logging=true] - Whether to log queries and results
 * @returns {Promise<Array>} - Result of the procedure
 */
async function callStoredProcedure(procedureName, namedParams = {}, options = {}) {
  const { logging = true } = options;

  if (logging) {
    console.log(`Calling stored procedure: ${procedureName} with params:`, namedParams);
  }

  // Get a client from the pool
  const client = await pool.connect();

  try {
    // For PostgreSQL stored procedures, use direct SQL query instead
    // This bypasses the stored procedure completely and runs equivalent SQL
    if (procedureName === 'get_user_by_id') {
      // Direct SQL for get_user_by_id with SELECT *
      const query = `
        SELECT * FROM users
        WHERE id = $1
          AND status = 'active'
          AND "isDeleted" = false
        LIMIT 1
      `;
      const result = await client.query(query, [namedParams.p_user_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_users') {
      // Direct SQL for get_users
      const conditions = ["status = $1"];
      const params = [namedParams.p_status || 'active'];
      let paramIndex = 2;

      if (!namedParams.p_include_deleted) {
        conditions.push(`"isDeleted" = false`);
      }

      if (namedParams.p_user_id) {
        conditions.push(`id = $${paramIndex}`);
        params.push(namedParams.p_user_id);
        paramIndex++;
      }

      if (namedParams.p_email) {
        conditions.push(`email = $${paramIndex}`);
        params.push(namedParams.p_email);
        paramIndex++;
      }

      if (namedParams.p_user_type) {
        conditions.push(`user_type = $${paramIndex}`);
        params.push(namedParams.p_user_type);
        paramIndex++;
      }

      const whereClause = `WHERE ${conditions.join(' AND ')}`;

      // Count total
      const countQuery = `SELECT COUNT(*) as total_count FROM users ${whereClause}`;
      const countResult = await client.query(countQuery, params);
      const totalCount = parseInt(countResult.rows[0].total_count);

      // Get data with pagination - using SELECT *
      const query = `
        SELECT * FROM users
        ${whereClause}
        ORDER BY "createdAt" DESC
        LIMIT ${namedParams.p_page_size || 10} OFFSET ${((namedParams.p_page || 1) - 1) * (namedParams.p_page_size || 10)}
      `;

      const result = await client.query(query, params);

      // Add total_count to each row
      result.rows.forEach(row => {
        row.total_count = totalCount;
      });

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }

      return result.rows;
    }
    else if (procedureName === 'get_subscription_plan_by_id') {
      // Direct SQL for get_subscription_plan_by_id with SELECT *
      const query = `
        SELECT * FROM "SubscriptionPlan"
        WHERE id = $1
      `;
      const result = await client.query(query, [namedParams.p_plan_id]);

      // Add total_count property
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_subscription_plans') {
      // Direct SQL for get_subscription_plans
      const conditions = [];
      const params = [];
      let paramIndex = 1;

      if (namedParams.p_status) {
        conditions.push(`status = $${paramIndex}`);
        params.push(namedParams.p_status);
        paramIndex++;
      }

      if (namedParams.p_plan_type) {
        conditions.push(`"planType" = $${paramIndex}`);
        params.push(namedParams.p_plan_type);
        paramIndex++;
      }

      if (namedParams.p_user_type) {
        conditions.push(`"userType" = $${paramIndex}`);
        params.push(namedParams.p_user_type);
        paramIndex++;
      }

      if (namedParams.p_is_active !== undefined) {
        conditions.push(`"isActive" = $${paramIndex}`);
        params.push(namedParams.p_is_active);
        paramIndex++;
      } else {
        conditions.push(`"isActive" = true`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      // Count total
      const countQuery = `SELECT COUNT(*) as total_count FROM "SubscriptionPlan" ${whereClause}`;
      const countResult = await client.query(countQuery, params);
      const totalCount = parseInt(countResult.rows[0].total_count);

      // Get data with pagination - using SELECT *
      const query = `
        SELECT * FROM "SubscriptionPlan"
        ${whereClause}
        ORDER BY id DESC
        LIMIT ${namedParams.p_page_size || 10} OFFSET ${((namedParams.p_page || 1) - 1) * (namedParams.p_page_size || 10)}
      `;

      const result = await client.query(query, params);

      // Add total_count to each row
      result.rows.forEach(row => {
        row.total_count = totalCount;
      });

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }

      return result.rows;
    }
    else if (procedureName === 'get_active_subscription') {
      // Direct SQL for get_active_subscription with SELECT *
      const query = `
        SELECT 
          s.*,
          p.*,
          (
            SELECT row_to_json(plan_data) FROM (
              SELECT * FROM "SubscriptionPlan" WHERE id = s."planId"
            ) plan_data
          ) as plan
        FROM "Subscription" s
        JOIN "SubscriptionPlan" p ON s."planId" = p.id
        WHERE s."userId" = $1
          AND s.status = 'active'
          AND s."endDate" >= CURRENT_DATE
        ORDER BY s."createdAt" DESC
        LIMIT 1
      `;

      const result = await client.query(query, [namedParams.p_user_id]);

      // Add total_count property
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_subscription_history') {
      // Direct SQL for get_subscription_history
      // Count total
      const countQuery = `
        SELECT COUNT(*) as total_count 
        FROM "Subscription" 
        WHERE "userId" = $1
      `;
      const countResult = await client.query(countQuery, [namedParams.p_user_id]);
      const totalCount = parseInt(countResult.rows[0].total_count);

      // Get data with pagination - using SELECT *
      const offset = ((namedParams.p_page || 1) - 1) * (namedParams.p_page_size || 10);
      const query = `
        SELECT 
          s.*,
          p.*
        FROM "Subscription" s
        JOIN "SubscriptionPlan" p ON s."planId" = p.id
        WHERE s."userId" = $1
        ORDER BY s."createdAt" DESC
        LIMIT $2 OFFSET $3
      `;

      const result = await client.query(query, [
        namedParams.p_user_id,
        namedParams.p_page_size || 10,
        offset
      ]);

      // Add total_count to each row
      result.rows.forEach(row => {
        row.total_count = totalCount;
      });

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }

      return result.rows;
    }
    else if (procedureName === 'check_user_plan_access') {
      // Direct SQL for check_user_plan_access
      const query = `
        SELECT CASE 
          WHEN EXISTS (
            SELECT 1 FROM "Subscription" 
            WHERE "userId" = $1 
              AND "planId" = $2 
              AND status = 'active'
              AND "endDate" >= CURRENT_DATE
          ) THEN TRUE
          ELSE FALSE
        END as "hasAccess"
      `;

      const result = await client.query(query, [namedParams.p_user_id, namedParams.p_plan_id]);

      // Add total_count property
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_business_details_by_id') {
      // Direct SQL for get_business_details_by_id
      const query = `
        SELECT
          bp.id,
          bp."userId"           AS user_id,
          bp."businessName"     AS business_name,
          bp.address,
          bp.fax,
          bp."categoryId"       AS category_id,
          bp."subCategoryId"    AS sub_category_id,
          bp."businessSize"     AS business_size,
          bp."revenueReport"    AS revenue_report,
          bp."isVietnamese"     AS is_vietnamese,
          bp.status::VARCHAR,
          bp."warnedAt"         AS warned_at,
          bp."bannedAt"         AS banned_at,
          bp."warningReason"    AS warning_reason,
          bp."banReason"        AS ban_reason,
          bp."createdAt"        AS created_at,
          bp."updatedAt"        AS updated_at,
          -- Business Asset fields
          ba."businessDescription" AS business_description,
          ba."profilePicture"      AS profile_picture,
          -- Social Media Links
          sm.facebook,
          sm.linkedin,
          sm.twitter,
          sm.instagram,
          -- Business Other Info
          boi."serviceAreas"      AS service_areas,
          boi."credentialsUpload" AS credentials_upload,
          boi."termsOfService"    AS terms_of_service,
          boi."businessPolicy"    AS business_policy,
          boi."subdomainCreation" AS subdomain_creation,
          boi."customDomain"      AS custom_domain,
          boi."operatingSince"    AS operating_since,
          boi."customerSupport"   AS customer_support,
          -- Profile completion
          bpc."basicInfo"          AS is_basic_info_complete,
          bpc."advancedInfo"       AS is_advanced_info_complete,
          bpc.payment              AS is_payment_complete,
          bpc."isBusinessVerified" AS is_business_verified
        FROM "business_profiles" bp
        LEFT JOIN "business_assets" ba ON bp.id = ba."businessId"
        LEFT JOIN "social_media_links" sm ON bp.id = sm."businessId"
        LEFT JOIN "business_other_info" boi ON bp.id = boi."businessId"
        LEFT JOIN "business_profile_completion" bpc ON bp.id = bpc."businessId"
        WHERE bp.id = $1
      `;

      const result = await client.query(query, [namedParams.p_business_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_business_operating_hours') {
      // Direct SQL for get_business_operating_hours
      const query = `
        SELECT
          dh.day,
          dh."isOpen"    AS is_open,
          dh."openTime"  AS open_time,
          dh."closeTime" AS close_time
        FROM "operating_hours" oh
        JOIN "day_hours" dh ON oh.id = dh."operatingId"
        WHERE oh."businessId" = $1
        ORDER BY 
          CASE 
            WHEN dh.day = 'Monday' THEN 1
            WHEN dh.day = 'Tuesday' THEN 2
            WHEN dh.day = 'Wednesday' THEN 3
            WHEN dh.day = 'Thursday' THEN 4
            WHEN dh.day = 'Friday' THEN 5
            WHEN dh.day = 'Saturday' THEN 6
            WHEN dh.day = 'Sunday' THEN 7
          END
      `;

      const result = await client.query(query, [namedParams.p_business_id]);

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_category_by_id') {
      // Direct SQL for get_category_by_id with updated CamelCase column names
      const query = `
        SELECT
          c."id"                          AS id,
          c."categoryName"                AS category_name,
          c."categoryType"::TEXT          AS category_type,
          c."descriptionUrl"              AS description_url,
          c."communityGuidelinesUrl"      AS community_guidelines_url,
          c."createdBy"                   AS created_by,
          c."lastEdited"                  AS last_edited,
          c."status"::TEXT                AS status,
          c."scheduledPublishAt"          AS scheduled_publish_at,
          c."engagementCount"             AS engagement_count,
          c."createdAt"                   AS created_at,
          c."updatedAt"                   AS updated_at
        FROM 
          categories c
        WHERE 
          c."id" = $1
          AND c."isDeleted" = FALSE
      `;

      const result = await client.query(query, [namedParams.p_category_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_subcategory_by_id') {
      // Direct SQL for get_subcategory_by_id with updated CamelCase column names
      const query = `
        SELECT 
          s."id"                          AS id,
          s."subcategoryName"             AS subcategory_name,
          s."descriptionUrl"              AS description_url,
          s."status"::TEXT                AS status,
          s."scheduledPublishAt"          AS scheduled_publish_at,
          s."engagementCount"             AS engagement_count,
          s."categoryId"                  AS category_id,
          s."createdAt"                   AS created_at,
          s."updatedAt"                   AS updated_at
        FROM 
          subcategories s
        WHERE 
          s."id" = $1
          AND s."isDeleted" = FALSE
      `;

      const result = await client.query(query, [namedParams.p_subcategory_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_subcategories_by_category_id') {
      // Direct SQL for get_subcategories_by_category_id with updated CamelCase column names
      const query = `
        SELECT 
          s."id"                          AS id,
          s."subcategoryName"             AS subcategory_name,
          s."descriptionUrl"              AS description_url,
          s."status"::TEXT                AS status,
          s."scheduledPublishAt"          AS scheduled_publish_at,
          s."engagementCount"             AS engagement_count,
          s."categoryId"                  AS category_id,
          s."createdAt"                   AS created_at,
          s."updatedAt"                   AS updated_at
        FROM 
          subcategories s
        WHERE 
          s."categoryId" = $1
          AND s."isDeleted" = FALSE
      `;

      const result = await client.query(query, [namedParams.p_category_id]);

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    }
    else if (procedureName === 'get_category_with_subcategories') {
      // Direct SQL for get_category_with_subcategories with updated CamelCase column names
      const query = `
        SELECT 
          c."id"                           AS category_id,
          c."categoryName"                 AS category_name,
          c."categoryType"::TEXT           AS category_type,
          c."status"::TEXT                 AS category_status,
          (
            SELECT COALESCE(
              json_agg(
                json_build_object(
                  'id',               s."id",
                  'subcategoryName',  s."subcategoryName",
                  'status',           s."status"::TEXT
                )
              ), '[]'::json
            )
            FROM subcategories s
            WHERE s."categoryId" = c."id"
              AND s."isDeleted" = FALSE
          ) AS subcategories
        FROM 
          categories c
        WHERE 
          c."id" = $1
          AND c."isDeleted" = FALSE
      `;

      const result = await client.query(query, [namedParams.p_category_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
      return result.rows;
    } else if (procedureName === 'get_platform_details_by_id') {
      const query = `SELECT * FROM platform_sources WHERE id = $1`;

      const result = await client.query(query, [namedParams.p_platform_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }

      return result.rows;
    } else if (procedureName === 'get_ticket_details_by_event_id') {
      const query = `
      SELECT 
      t.*, 
      COALESCE(CAST(COUNT(eb."ticketId") AS INTEGER), 0) AS "totalBookedCount"
      FROM tickets t
      LEFT JOIN event_bookings eb ON t."id" = eb."ticketId"
      WHERE t."eventId" = $1
      GROUP BY t."id"
    `;


      const result = await client.query(query, [namedParams.p_event_id]);

      // Add total_count property to results
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }

      return result.rows;
    } else if (procedureName === 'get_business_profiles_by_user_id') {
      const query = `
        SELECT *
        FROM business_profiles
        WHERE "userId" = $1
      `;
    
      const result = await client.query(query, [namedParams.p_user_id]);
      console.log('result: ', result);
    
      // Optional: Add total_count if needed
      if (result.rows.length > 0) {
        result.rows[0].total_count = result.rows.length;
      }
    
      if (logging) {
        console.log(`Executed direct SQL instead of ${procedureName}`);
        console.log(`Result rows: ${result.rows?.length || 0}`);
      }
    
      return result.rows;
    }
     else {
      // Fallback to trying the stored procedure call (not recommended)
      console.warn(`No direct SQL implementation for ${procedureName}, attempting stored procedure call`);

      // Convert named params to array for positional parameters
      const params = Object.values(namedParams);

      // Build param string for log
      const paramStr = Object.entries(namedParams)
        .map(([key, value]) => `${key}=${value}`)
        .join(', ');

      const query = `SELECT * FROM ${procedureName}(${params.map((_, i) => `$${i + 1}`).join(', ')})`;

      if (logging) {
        console.log(`SQL query: ${query}`);
        console.log(`Params: ${paramStr}`);
      }

      const result = await client.query(query, params);

      // Add total_count property to maintain consistent response format
      if (result.rows.length > 0) {
        result.rows[0].total_count = 1;
      }

      return result.rows;
    }
  } catch (error) {
    console.error(`Error calling stored procedure ${procedureName}:`, error);
    throw error;
  } finally {
    // Release the client back to the pool
    client.release();
  }
}

// Export the functions
module.exports = {
  executeStoredProcedureWithNamedParams,
  executeNonQueryStoredProcedure,
  deployStoredProcedures,
  callStoredProcedure
};