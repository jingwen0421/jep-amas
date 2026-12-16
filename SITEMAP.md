# JEP Image Makeup Academy - System Sitemap

Source of truth: `src/app/routes.tsx` (routes) and `src/app/utils/permissions.ts` (role access).

## Application Structure

The sidebar follows the daily job, not the database. Each group's pages also show as tabs along the top.

```
JEP Image Makeup Academy
│
├── Public (no login)
│   ├── Login                      /
│   ├── Student Registration       /student-registration
│   ├── Forgot / Reset Password    /forgot-password, /reset-password
│   └── Event Sign-up              /register/:occurrenceId
│
└── App (/app, login required)
    ├── GENERAL
    │   ├── Today (teachers: My Day)       /app/dashboard
    │   └── Notifications                  /app/notifications
    ├── DAILY WORK
    │   ├── Customers: All Customers, Student List, Enquiries & Sales (CRM), Approval, Progress
    │   ├── Schedule:  Day Planner, Calendar, Makeup Bookings (teachers: My Makeup Jobs), Rooms, Events
    │   ├── Classes:   Class Schedule, Daily Attendance, Make-up Classes, Reschedule Requests,
    │   │              Availability (teachers: My Availability), Attendance Reports
    │   ├── Money:     Outstanding Balances, Installments, Payment Plans, Receipts
    │   ├── Stock
    │   ├── Student Work: Gallery, Submissions, Feedback (teachers: Review Work first),
    │   │                 Completion and Attendance Certificates
    │   └── Messages:  WhatsApp, Email, Broadcast, Templates
    └── SETUP
        ├── Courses: Courses, Class Batches, Course Modules, Categories
        ├── Reports, Documents, Survey & Feedback
        ├── User Management, Audit Logs
        └── Settings (notifications, message templates, Google Drive, about)
```

## URL Routes

### Public

| Route | Page |
|-------|------|
| `/` | Login |
| `/student-registration` | Student Registration (public form) |
| `/forgot-password` | Forgot Password |
| `/reset-password` | Reset Password |
| `/register/:occurrenceId` | Public event sign-up |

### Authenticated (`/app/...`)

| Module | Route | Page |
|--------|-------|------|
| **Dashboard** | `/app/dashboard` | Role-based dashboard (admin: Today; teacher: My Day) |
| | `/app/notifications` | Notification Center |
| | `/app/access-denied` | Shown when a role lacks access |
| **Students** | `/app/students/list` | Student List |
| | `/app/students/registration` | Student Registration |
| | `/app/students/approval` | Registration Approval |
| | `/app/students/profile/:id` | Student Profile |
| | `/app/students/progress` | Student Progress |
| **Courses** | `/app/courses/categories` | Course Categories |
| | `/app/courses/list` | Courses |
| | `/app/courses/batches` | Class Batches |
| | `/app/courses/lessons` | Lessons |
| **Daily work** | `/app/schedule` | Day Planner (`?date=`, `?by=staff\|room`, `?who=me\|all`) |
| | `/app/makeup-bookings` | Makeup Bookings (`?new=1&date=&time=&staff=`) |
| | `/app/customers` | All Customers |
| | `/app/stock` | Stock |
| **Calendar** | `/app/calendar` | Unified Calendar |
| | `/app/reschedule-requests` | Reschedule Requests |
| **Classes** | `/app/classes/scheduling` | Class Scheduling |
| | `/app/classes/allocation` | Classroom Allocation |
| | `/app/appointments/availability` | Teacher Availability |
| **Events** | `/app/events` | Event Management |
| **Attendance** | `/app/attendance/daily` | Daily Attendance |
| | `/app/attendance/makeup` | Makeup Classes |
| | `/app/attendance/reports` | Attendance Reports |
| **Payments** | `/app/payments/plans` | Payment Plans |
| | `/app/payments/installments` | Installments |
| | `/app/payments/receipts` | Receipts |
| | `/app/payments/outstanding` | Outstanding Balances |
| **Portfolio** | `/app/portfolio/gallery` | Student Gallery |
| | `/app/portfolio/submissions` | Assignment Submission |
| | `/app/portfolio/feedback` | Teacher Feedback |
| **Certificates** | `/app/certificates/completion` | Completion Certificates |
| | `/app/certificates/attendance` | Attendance Certificates |
| **Communications** | `/app/communications/whatsapp` | WhatsApp |
| | `/app/communications/email` | Email |
| | `/app/communications/broadcast` | Broadcast Messages |
| | `/app/communications/templates` | Message Templates |
| **CRM** | `/app/crm` | CRM |
| **Other** | `/app/survey` | Survey & Feedback |
| | `/app/reports` | Reports |
| | `/app/documents` | Document Center |
| | `/app/users` | User Management |
| | `/app/audit` | Audit Logs |
| | `/app/settings` | Settings |

> Teacher booking and the appointment calendar were replaced by **Events** (`/app/events`). `TeacherBooking.tsx` and `AppointmentCalendar.tsx` still exist in `src/app/pages/appointments/` but are not routed.

## Role Access

Access is checked by path prefix in `ROLE_ACCESS` (`src/app/utils/permissions.ts`); Supabase RLS enforces it again on the data. Row-level RLS can be narrower than the route access below (for example a student only sees their own records).

| Role | Accessible route prefixes |
|------|---------------------------|
| **Super Admin** | Everything (`*`), including `/app/settings` |
| **Admin** | dashboard, notifications, students, courses, calendar, reschedule-requests, classes, attendance, appointments/availability, events, payments, portfolio, certificates, communications, survey, reports, documents, users, audit, crm |
| **Owner** | dashboard, notifications, reports, payments, documents, users, audit, crm |
| **Teacher** | dashboard, notifications, calendar, reschedule-requests, classes, attendance, appointments/availability, events, portfolio, certificates, documents |
| **Assistant Teacher** | dashboard, notifications, calendar, reschedule-requests, attendance/daily, appointments/availability, events, portfolio/gallery, portfolio/submissions, documents |
| **Student** | dashboard, notifications, calendar, reschedule-requests, events, portfolio/submissions, certificates (completion, attendance), payments (outstanding, plans, installments, receipts) |
| **Finance** | dashboard, notifications, students/list, payments, reports, documents |
| **Internal Sales** | dashboard, notifications, students/list, payments/outstanding, reports, crm |
| **External Sales** | dashboard, notifications, students/list, payments/outstanding, crm |
| **Parent / Guardian** | dashboard, notifications, certificates (completion, attendance), payments/outstanding |

Notes:
- `/app/settings` is reachable only by Super Admin.
- Dashboards: Admin, Owner, Teacher, Student, Parent, Finance and Sales each get their own view.

## Technical Details

- **Framework**: React 18 + TypeScript, Vite
- **Routing**: React Router v7 (data router)
- **Backend**: Supabase (Postgres, Auth, RLS)
- **Styling**: Tailwind CSS v4
- **i18n**: English / Mandarin (`src/app/i18n`)

## Brand Colors

- Primary: `#284342` (Deep Green)
- Accent: `#e9da95` (Gold)
- Background: `#f8f8f6` (Off-white)
- Secondary text: `#6b6b6b` (Gray)

---

*Last Updated: December 2026*
