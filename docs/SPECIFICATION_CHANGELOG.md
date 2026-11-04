# Updated Project Description — Change Log

**Received:** 2026-11-04  
**Source:** `Official_Project_Specification.pdf` (yellow-highlighted changes)

This file summarizes implementation-relevant changes identified by comparing the updated PDF with the earlier project description. It is a navigation aid, not a replacement for reading the complete official PDF.

## Changes to apply

1. Airport reference data includes each airport's IANA time zone in `Airports.csv`. Use this data rather than hard-coded UTC offsets.
2. Supported currencies are the currency codes listed in `Countries.csv`.
3. Administrator API now includes provider deactivation/reactivation endpoints for hotels and airlines. Provider deactivation is separate from moderator-account suspension. A deactivated provider is hidden from search and cannot be booked; existing Confirmed bookings remain valid; affected parties receive an in-app notification.
4. Authentication API mappings were corrected: registration is `ACC-01`; `/api/auth/me` maps to `ACC-04, ACC-19`; admin-assisted reset is `/api/admin/users/:id/reset-password` (`ACC-07a`).
5. `GET /api/airports` maps to `FLT-02`.
6. Hotel policy update maps to `HTL-09, HTL-10`.
7. Itinerary hotel listing maps to `ITN-25`.
8. Blog list and tag-list endpoint mappings were corrected: `/api/posts` maps to `BLG-02, BLG-09`; `/api/tags/:tag/posts` maps to `BLG-08`.

## Scope reminder

Milestone 1 remains the NestJS backend and MongoDB data layer, with REST APIs, validation, authorization, booking/payment logic, Swagger documentation, README setup instructions, AI prompt log, and meaningful Git history. The requirements workbook remains the authority for detailed functional acceptance criteria.

## Team action

Before implementation, each owner should compare their assigned requirement IDs and endpoint mappings against the updated PDF and this log. Update shared DTOs/contracts if airport time-zone or currency assumptions affect their module. Member 1 and affected provider-module owners should coordinate the provider deactivation workflow and notification contract.
