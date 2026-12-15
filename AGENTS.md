# Project notes for AI agents

This is a **Vite + React 18 + React Router 7** app (not Next.js), backed by Supabase.

- Routes: `src/app/routes.tsx`. Sidebar + module tabs: `src/app/components/Layout.tsx`.
- Role access: `src/app/utils/permissions.ts` (`ROLE_ACCESS`, `canAccessPath`).
- UI text lives in `src/app/i18n/en.ts` and `zh.ts`; `npm run build` fails unless both have the same keys.
- Pages that hand off to each other use query params (e.g. `/app/attendance/daily?date=&lesson=`,
  `/app/payments/installments?student=`) instead of making the user search again.
- Daily-management pages: `/app/schedule` (day planner, `pages/calendar/DayPlanner.tsx`),
  `/app/makeup-bookings` (`service_bookings`), `/app/stock` (`stock_products` + `stock_movements`),
  and the Today board on the admin/teacher dashboards (`components/dashboard/TodayBoard.tsx`).
  They need `supabase/migrations/20261215000000_daily_management.sql` applied.
- Day planner drag/resize updates the *source* row (lessons, service_bookings, room_rentals,
  makeup_classes, event_occurrences — see `DRAG_RULES`), never `calendar_events`; DB triggers sync it.
- `/app/customers` (`pages/customers/AllCustomers.tsx`) merges students, crm_leads, makeup clients,
  room renters and stock buyers client-side, matching people by the last 9 phone digits, else by name.
