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
  room renters and stock buyers client-side, matching people by the last 9 phone digits, else by name; it shows and searches each person's 单号 (crm_leads.bill_numbers + service_bookings.booking_code).
- Admin home (`AdminDashboard.tsx`): shortcut chips, pending actions, `TodayBoard`, money cards, recent students/activity. Today's classes appear only in TodayBoard.
- Staff how-to guide: `docs/STAFF_GUIDE.md` (+ `.pdf`, Chinese `docs/STAFF_GUIDE.zh.md`/`.zh.pdf` is a click-by-click beginner guide with numbered red boxes in `docs/guide-images/zh-steps/`; English screenshots in `docs/guide-images/`; never write the JEP account password in it (public repo); keep it in step when a flow changes).
- Notifications (`components/notifications/NotificationCenter.tsx`): one list grouped by day, "To do" = WhatsApp to send + failed. The bell counts rows newer than `notificationsSeenAt:<userId>` in localStorage (`utils/notificationSeen.ts`).
- Notification switches (Settings -> Notifications) save to `notification_preferences` (migration `20261217000000_notification_preferences.sql`, one row per academy + kind); `services/notificationPreferences.ts` `isChannelEnabled()` is checked before sending in `notificationService.ts` and `unifiedNotificationService.ts`.
- Pop-ups use the `.modal-overlay` class (`styles/glass.css`) so tall forms scroll on small screens; use it for new modals instead of `flex items-center justify-center`, and spread `closeOnBackdrop(close)` (`utils/closeOnBackdrop.ts`) on the overlay so clicking outside closes it.
- Teacher home (`components/dashboard/TeacherDashboard.tsx`) is one "My Day" board: a "waiting for you" row
  (confirm classes, work to review, reschedule requests, availability) plus `TodayBoard teacherId=` (own jobs,
  own classes via `classesSlot`). The day planner starts teachers on "Only me" (`?who=me|all`).
- Google Drive: `supabase/migrations/20261216000000_google_drive_ready.sql` adds `integration_settings`
  (one Drive folder per area: student_work, customers, makeup_jobs, stock, documents) and `external_links`
  (link any record to a Drive file). Settings -> Google Drive edits them. `supabase/functions/drive-sync`
  is the source of the deployed function; it reads the student_work folder from settings (falls back to the
  `DRIVE_ROOT_FOLDER_ID` secret) and answers `{ action: 'status' }` without changing anything.
