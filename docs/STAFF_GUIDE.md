# JEP Image Makeup Academy: staff guide

How to do the everyday jobs in the system. Each job starts from the left-hand menu.
The pages inside each menu group also show as tabs along the top of the page, so you can move between them in one click.

- **Language:** switch between English and 中文 at the top right.
- **Search:** press **Ctrl K** (or click **Search**) to jump to any page by name.

---

## 1. Your home page

**Admins: Today** (top of the menu)

- **Shortcuts** under the title: new student, review applications, record payment, take attendance, review work, events, reports.
- **Pending actions**: registrations to approve, work to review, events, unpaid fees. Click one to open it.
- **Today**: today's classes (with **Take attendance**), makeup jobs and whether they are confirmed, which rooms are busy right now, enquiries to follow up, and low stock.
- **Money**: active students, money collected against what is expected, and what is still owed.

**Teachers: My Day**

- **Waiting for you**: classes you haven't confirmed, student work to review, reschedule requests for your classes, and your unavailable times. Each box opens the right page.
- **Today's Classes**: only your classes, with **Confirm** and **Take Attendance** on each one.
- **Makeup jobs**: only your own jobs. Also shows rooms now, low stock and your events.
- **Open day planner** at the top right.

---

## 2. Schedule

### See the day: Day Planner
**Schedule → Day Planner**

- One row per person (**By staff**) or per room (**By room**). Use the arrows or the date box to change day.
- Teachers start on **Only me**. Click **Everyone** to see the whole academy.
- **Needs action** at the top lists clashes (shown with a red outline), makeup jobs with no MUA and jobs not yet confirmed. Click **Fix** to open the job.
- **Move a booking:** drag it to another time or person. Drag its right edge to change the end time. Then click **Save change**, or **Undo**.
  - Admins can move classes, makeup jobs, room rentals, make-up classes and events.
  - Teachers can move makeup jobs.
- **Add from the planner:** click an empty time in a row, or use **+ Makeup job** / **+ Class** at the top right.

### Week or month: Calendar
**Schedule → Calendar.** Classes, makeup sessions, events and room rentals together. Use **Show** to filter by type.

### Book a makeup job
**Schedule → Makeup Bookings → New Makeup Booking** (teachers: **My Makeup Jobs**)

1. Fill in the customer name and WhatsApp number, service, date, start and end time.
2. Choose the MUA, or **Assign later**.
3. Add location, price, deposit and notes if you have them.
4. Leave **Also save this customer in Customers** ticked and choose **Where did they come from?** (Instagram, Xiaohongshu, walk-in…).
5. Save.

The list filters at the top show **Upcoming**, **Today**, **Needs MUA**, **Not confirmed** and **Done / cancelled**. The WhatsApp button on each row opens a ready-made reminder message.

### Rooms and room rentals
**Schedule → Rooms**

- The room cards show which rooms are **Available** or **Occupied** for the chosen date, and the bookings in each.
- **Book Rental**: renter, room, date and time, deposit (optional).
  - **Repeat weekly**: books the same time for several weeks.
  - **Also save the renter in Customers**: keeps the renter in the customer list.
- **Manage Rooms**: add, rename or remove a room. A room that still has bookings can't be removed.

### Events
**Schedule → Events**: workshops, open houses, trial classes and consultations, each with a public sign-up link.

---

## 3. Classes

| Job | Where |
|---|---|
| Plan a class and its students | **Classes → Class Schedule → Schedule Class** |
| Take attendance | **Classes → Daily Attendance**: pick the date and class, mark each student (or **Mark All Present**), then **Save Attendance**. The **Take attendance** button on Today / My Day opens this page with the class already chosen. |
| Book a make-up class for an absent student | **Classes → Makeup Classes → Schedule Makeup Class** |
| Approve or reject a student's reschedule request | **Classes → Reschedule Requests** |
| Mark times you can't teach | **Classes → My Availability** (admins: **Teacher Availability**) |
| Attendance rates by course and batch | **Classes → Attendance Reports** |

Teachers: confirm each upcoming class from **My Day** so the office knows you've seen it.

---

## 4. Customers

**Customers → All Customers** is one list of everyone: students, enquiries, makeup customers, room renters and product buyers. The same person is joined by phone number, or by name when there is no phone.

- Filter by type (Potential, Student, Makeup customer, Product buyer, Room renter, VIP) and by **Where did they come from?**
- **Add potential customer**: someone who asked but hasn't bought yet. Always choose where they came from.
- **Register student**: opens the registration form.
- The buttons on each row (**Profile**, **Enquiry**, **Bookings**) open that person's record.

Other tabs: **Student List**, **Enquiries & Sales** (follow-ups and deals), **Approval** (new registrations), **Progress**.

---

## 5. Money

**Money** group: **Outstanding Balances** (who owes, overdue first), **Installments** (record a payment), **Payment Plans**, **Receipts** (view, print, download).

---

## 6. Stock

**Stock**

- **Stock In**: products received (quantity, bill / reference no.).
- **Stock Out**: products used or sold (quantity, customer). A buyer you enter here also shows in **All Customers**.
- **Add Product**: name, category (cosmetics, documents, accessories, other) and the **low stock** warning level.
- Products at or below their warning level show on the Today page.

---

## 7. Student work and certificates

- **Student Work → Review Work** (teachers) / **Feedback**: give feedback on submitted work.
- **Submissions** and **Gallery**: everything students have handed in.
- **Completion** and **Attendance Certificates**: issue certificates.

---

## 8. Messages

**Messages → WhatsApp / Email / Broadcast / Templates.** WhatsApp messages open a ready-filled chat in your own WhatsApp for you to check and send. Templates are edited in **Settings → Message Template Editor**.

---

## 9. Settings (super admin)

- **Notification Settings**: which reminders go by in-app, WhatsApp or email.
- **Message Template Editor**: the wording of reminders.

### Connect Google Drive

1. Go to **Settings → Google Drive**. Paste the Drive folder link for each area: Students' work, Customers, Makeup jobs, Stock, Documents. Click **Save folders**.
2. Click **Test connection**. It shows whether Drive is connected and which folders it can open.
3. Share each folder with the email address the test shows (as Editor).

Students' work is copied into its folder automatically once Drive is connected. The other folders are saved links for now, so everyone opens the same place.

Connecting Drive needs a Google service account key added in Supabase (Edge Functions → drive-sync → Secrets) by whoever manages the system.
