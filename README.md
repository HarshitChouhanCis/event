# Event-Managementt
The Event Management System allows businesses to create, publish, and manage events with features like ticketing, speaker onboarding, media uploads, reviews, analytics, and user bookings, while providing admins tools for moderation, visibility control, and platform monitoring.


# Booking Amount Calculation Documentation

## Overview

The **final booking amount** is calculated based on:

- **Base Amount:** `ticket.pricePerTicket * quantity`
- **First-Time Discount** (if enabled and user is booking first time)
- **Flash Sale Discount** (if enabled and booking during flash sale period)
- **Loyalty Point Redemption** (if user opts in and has enough points)

---

## Calculation Steps

1. **Calculate Base Amount**  
   `baseAmount = pricePerTicket * quantity`

2. **Apply First-Time Discount (if applicable)**  
   - If user has **no previous bookings** and  
   - `ticket.isFirstTimeDiscountEnabled == true`  
   
   Then apply:  
   - If discount type = `"flat"`  
     `firstTimeDiscount = ticket.firstTimeDiscountValue`  
   - Else if discount type = `"percentage"`  
     `firstTimeDiscount = (ticket.firstTimeDiscountValue / 100) * baseAmount`

3. **Apply Flash Sale Discount (if applicable)**  
   - If current time is between `flashSaleStartDateTime` and `flashSaleEndDateTime` and  
   - `ticket.isFlashSaleEnabled == true`  
   
   Then apply:  
   - If discount type = `"flat"`  
     `flashSaleDiscount = ticket.flashSaleDiscountValue`  
   - Else if discount type = `"percentage"`  
     `flashSaleDiscount = (ticket.flashSaleDiscountValue / 100) * baseAmount`

4. **Calculate Total Discount**  
   `discount = firstTimeDiscount + flashSaleDiscount`

5. **Apply Loyalty Points Redemption (if applicable)**  
   - If `redeemPoints >= ticket.minPointsToRedeem` and user has enough points,  
   - Convert points to discount using conversion rate:  
     `redeemDiscount = redeemPoints * ticket.pointConversionRate`  
   - Add `redeemDiscount` to total discount.

6. **Calculate Final Amount**  
   `finalAmount = max(0, baseAmount - discount)`

---

## Notes

- Discounts are **additive**: first-time + flash sale + loyalty points.
- Final amount cannot be negative.
- Loyalty points redemption requires explicit user opt-in.
- All discount amounts are rounded to 2 decimal places.

---

## Test Cases

| Test Case | User Status       | Ticket Price | Quantity | First-time Discount      | Flash Sale Discount       | Redeem Points | Expected Final Amount | Explanation                                            |
|-----------|-------------------|--------------|----------|-------------------------|---------------------------|---------------|----------------------|--------------------------------------------------------|
| 1         | First-time buyer  | $30          | 1        | 10% (enabled)           | $5 flat (enabled, active) | 0             | $22                  | Base $30 - 3 (10%) - 5 (flash sale)                    |
| 2         | Returning buyer   | $30          | 1        | 10% (enabled)           | $5 flat (enabled, active) | 0             | $25                  | No first-time discount; $5 flash sale                   |
| 3         | First-time buyer  | $30          | 1        | 10% (enabled)           | $5 flat (enabled, expired)| 0             | $27                  | Flash sale expired, only 10% discount                   |
| 4         | First-time buyer  | $30          | 2        | 10% (enabled)           | 10% (enabled, active)     | 0             | $54                  | Base $60 - 6 (10%) - 6 (10%)                            |
| 5         | First-time buyer  | $30          | 1        | flat $3 (enabled)       | flat $5 (enabled, active) | 50            | $22.5                | Base $30 - 3 (first-time flat) - 5 (flash sale) - 2.5 (points redemption) |
| 6         | First-time buyer  | $30          | 1        | flat $3 (enabled)       | flat $5 (enabled, active) | 0             | $22                  | No loyalty points redeemed                              |
| 7         | First-time buyer  | $30          | 1        | 10% (enabled)           | flat $5 (enabled, active) | 100           | $22                  | Loyalty points redemption min 100 points, redeemed 100 points, discount $1 (100 * 0.01) |

---

## Example Calculation for Given Data

- **Ticket price:** $30  
- **Quantity:** 1  
- **First-time discount:** 10% (enabled)  
- **Flash sale discount:** $5 flat (enabled and active)  
- **Loyalty point conversion rate:** 0.01  
- **Points earned per ticket:** 50  
- **Min points to redeem:** 100  
- **User redeems:** 50 points (less than min points to redeem)

### Steps:

1. **Base Amount:**  
   $30 * 1 = $30

2. **First-time discount (10%):**  
   10% of 30 = $3

3. **Flash sale discount ($5 flat):**  
   $5

4. **Total discount before loyalty:**  
   3 + 5 = $8

5. **Loyalty redemption:**  
   User redeemed 50 points, but min points to redeem = 100 → **no loyalty discount applied**

6. **Final amount:**  
   30 - 8 = **$22**

---

If your paid amount was $27, it likely means:

- Flash sale period was **not active** or  
- Flash sale discount not applied, so only first-time 10% discount applied → $30 - $3 = $27

---
