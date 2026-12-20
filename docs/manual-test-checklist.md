# Manual test checklist (before showing the system)

Written 2026-12-11. Run it on your own computer with the **Moyasar sandbox** (test keys only). Tick each box when the
result matches the "Expected" column exactly. If anything differs, write down the step number, what you saw and the
time, and stop that section: do not show the client a part that failed.

Takes about 2 hours the first time. Use two browsers (for example Chrome and Edge, or one normal and one private
window): one for the customer, one for staff. Use made-up customer names and phone numbers in the Saudi format
(`05` + 8 digits), never real customer data.

---

## 0. Start the system

| #   | Do                                                                                                                                                                           | Expected                                                                                                          | ✓   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --- |
| 0.1 | Start Docker Desktop, then in the project folder: `docker compose up -d`                                                                                                     | `docker ps` shows `ramz-booking-postgres-1` and `ramz-booking-redis-1` as **healthy**                             | [ ] |
| 0.2 | Check `server/.env` has `MOYASAR_PUBLISHABLE_KEY=pk_test_...`, `MOYASAR_SECRET_KEY=sk_test_...` and `MOYASAR_WEBHOOK_SECRET` (32+ characters). **Never** `pk_live`/`sk_live` | the keys start with `pk_test_` and `sk_test_`                                                                     | [ ] |
| 0.3 | `npm run db:deploy`                                                                                                                                                          | "All migrations have been successfully applied" or "No pending migrations"                                        | [ ] |
| 0.4 | `npm run db:seed`                                                                                                                                                            | finishes without an error; 3 categories, 3 branches (حي الغروب، حي الموسى، حي طويق) and the sample services exist | [ ] |
| 0.5 | `npm run dev`                                                                                                                                                                | the terminal shows the API on port 3000 and Vite on port 5173, no red errors                                      | [ ] |
| 0.6 | Open http://localhost:5173/healthz                                                                                                                                           | `{"status":"ok", ...}` with the database and Redis checks ok                                                      | [ ] |
| 0.7 | Only if you have no admin yet: in `server/`, `node --env-file=.env scripts/create-staff.js`, role `admin`, branch empty                                                      | "Staff created successfully"; the password is not shown while you type it                                         | [ ] |

**Know before testing:** Moyasar cannot send webhooks to your laptop. Payments are confirmed by the return page after
paying, or by the reconciliation job (every 5 minutes). That is normal here; on staging the webhook will also arrive.

**Emails:** without Mailtrap settings in `server/.env`, emails are not sent; they wait in the outbox. To look at them,
run `npm run email:preview -w server` and open `server/email-preview/*.html`. With Mailtrap, they arrive in your
Mailtrap inbox within 30 seconds.

---

## 1. Public website (customer browser)

| #    | Do                                                                             | Expected                                                                                                                                                   | ✓   |
| ---- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 1.1  | Open http://localhost:5173                                                     | Arabic, right to left. Header with logo, links (الرئيسية، من نحن، آراء العملاء، تتبع طلبك) and **احجز الآن**. The hero picture floats slowly up and down   | [ ] |
| 1.2  | Look at the browser tab                                                        | the purple book icon and the company name as the tab title                                                                                                 | [ ] |
| 1.3  | Click each header link                                                         | the page scrolls to that section and its heading is not hidden under the header                                                                            | [ ] |
| 1.4  | Scroll the whole homepage                                                      | categories (3, with service counts), how booking works (4 numbered steps), من نحن, customer reviews, a final call to action, the footer                    | [ ] |
| 1.5  | Make the window narrow (phone size, or F12 → phone view at 375 px)             | the header shows a menu button; **احجز الآن** and the links move into a side menu                                                                          | [ ] |
| 1.6  | Open the phone menu, press Tab many times, then Escape                         | focus stays inside the menu while it is open; Escape closes it and focus returns to the menu button                                                        | [ ] |
| 1.7  | Click **اسأل المساعد** and ask "كم سعر تجديد الإقامة؟" then "ما هي الفروع؟"    | a panel opens; the answers mention the matching service and price, and the branch names                                                                    | [ ] |
| 1.7a | In the assistant ask "متى تفتحون؟", then "What are your opening hours?"        | Arabic answer lists each branch with `ص`/`م` 12-hour times; English answer uses `AM`/`PM`; neither shows "Asia/Riyadh"                                     | [ ] |
| 1.8  | Open a category (for example الخدمات الطلابية)                                 | its service groups and services with prices                                                                                                                | [ ] |
| 1.9  | Open a service                                                                 | description, **المستندات المطلوبة** with a note that nothing is uploaded (ADR-067), price and button **احجز الخدمة**; the tab title shows the service name | [ ] |
| 1.9a | Scroll to the end of a category page                                           | **خدمة أخرى / لم تجد الخدمة المطلوبة؟** shows once, after the last group, not under each group; type nonsense in the search box: it is still there         | [ ] |
| 1.9b | Click it, press **إرسال الطلب** with empty fields, then type a landline (011…) | Arabic messages under each field; nothing is sent. There is no email, branch or file field                                                                 | [ ] |
| 1.9c | Fill name, a mobile (05…), service name and a 10+ character description; send  | a green panel **تم استلام طلبك** with a reference like SR-XXXXXXXX. Send the same again: «لديك طلب مماثل قيد المراجعة…»                                    | [ ] |
| 1.9d | Ask the assistant «وش المستندات المطلوبة لتجديد الإقامة؟»                      | it lists the documents of the service, one per line, and says the list is a guide and nothing is uploaded on the site                                      | [ ] |
| 1.10 | Open http://localhost:5173/this-does-not-exist                                 | "الصفحة غير موجودة" / "تعذّر العثور على الصفحة المطلوبة.", not a blank page                                                                                | [ ] |
| 1.11 | Press Tab from the top of the homepage                                         | first stop is "تخطَّ إلى المحتوى"; every link and button shows a clear purple outline when focused                                                         | [ ] |

## 2. Booking (customer browser)

| #    | Do                                                               | Expected                                                                                                                                                                                              | ✓   |
| ---- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 2.1  | On a service, click **احجز الخدمة**                              | the booking page opens with the warning "تنبيه مهم لحماية بياناتك" (never enter Absher, Nafath or Qiwa passwords or codes)                                                                            | [ ] |
| 2.2  | Press **تأكيد الطلب** with everything empty                      | nothing is created; red messages under the fields, such as "هذا الحقل مطلوب."                                                                                                                         | [ ] |
| 2.3  | Phone `12345`                                                    | "أدخل رقم جوال سعودي صحيحاً."                                                                                                                                                                         | [ ] |
| 2.4  | Phone written as `٠٥٠١٢٣٤٥٦٧` (Arabic digits) or `+966501234567` | accepted (both mean the same number)                                                                                                                                                                  | [ ] |
| 2.5  | For a service priced per unit, change the quantity               | the shown total changes with the quantity                                                                                                                                                             | [ ] |
| 2.5a | Look at the branch cards (step "اختر الفرع")                     | each branch shows its hours as `9:00 ص – 5:00 م` style text, grouped by days (for example "يوميًا: 8:00 ص – 12:00 م، 4:00 م – 11:30 م"); **no** 24-hour times like `23:30` and **no** "(Asia/Riyadh)" | [ ] |
| 2.6  | Fill everything correctly, pick a branch, **تأكيد الطلب**        | "تم استلام طلبك بنجاح", a code like `RZ-ABCD2345` with a copy button, a summary, the note "أكمل الدفع خلال 30 دقيقة...", buttons **ادفع الآن** and **تتبع طلبك**                                      | [ ] |
| 2.7  | Copy the code; write down the code and phone                     | the copy button confirms it was copied                                                                                                                                                                | [ ] |
| 2.8  | Double-click **تأكيد الطلب** quickly on a new booking            | only **one** booking is created (one code)                                                                                                                                                            | [ ] |

## 3. Payment (customer browser)

Sandbox card: **4111 1111 1111 1111**, expiry **12/28**, CVC **123**, name in Latin letters (for example
`Test Customer`; Arabic names are refused by Moyasar).

| #   | Do                                                                            | Expected                                                                                                                                                               | ✓   |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 3.1 | **ادفع الآن**                                                                 | "إتمام الدفع": service, branch, total, the auto-cancel time, the note that card data is not stored, and the card form                                                  | [ ] |
| 3.2 | Pay with the card; on Moyasar's test page choose **AUTHENTICATED** and submit | back on our site: "تم الدفع بنجاح" and "سيُسند طلبك إلى أحد موظفي الفرع..." (if it says "لم يصلنا التأكيد بعد", wait a minute and check tracking: it must become paid) | [ ] |
| 3.3 | Open the Moyasar sandbox dashboard → Payments                                 | the payment is there, status paid, same amount, and the description contains the ticket code                                                                           | [ ] |
| 3.4 | Open `/pay/<same code>` again                                                 | "تم دفع هذا الطلب من قبل. تابع حالته من صفحة التتبع." (no second payment possible)                                                                                     | [ ] |
| 3.5 | New booking, pay, but on Moyasar's test page choose **UNAUTHENTICATED**       | "لم تتم عملية الدفع" and "لم يُخصم أي مبلغ..."; tracking shows **بانتظار الدفع**                                                                                       | [ ] |
| 3.6 | Copy the pay link of a new booking and open it in the **other** browser       | "لم نتمكن من فتح صفحة الدفع لهذا الطلب. يتم الدفع من نفس المتصفح والجهاز الذي تم منه الحجز..." (accepted rule H6)                                                      | [ ] |
| 3.7 | Leave one booking unpaid for 31 minutes, then track it                        | **ملغي**: "تم إلغاء هذا الطلب..."; opening its pay link says "انتهت مهلة الدفع لهذا الطلب..."                                                                          | [ ] |

## 4. Tracking (customer browser)

| #   | Do                                                    | Expected                                                                                                                                  | ✓   |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 4.1 | **تتبع طلبك**, the paid code + its phone              | status **تم الدفع، بانتظار الإسناد** (or **تم إسناد الطلب** if an employee is online), the branch, the deadline, and the steps with times | [ ] |
| 4.2 | Same code, a wrong phone                              | "لم نجد طلباً بهذه البيانات. تأكد من رقم الطلب ورقم الجوال..." (it never says which of the two is wrong)                                  | [ ] |
| 4.3 | Code `ABC`                                            | "رقم الطلب غير صحيح. مثال: RZ-ABCD2345"                                                                                                   | [ ] |
| 4.4 | 11 wrong attempts in a row                            | from about the 11th: "محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى." It clears by itself after 15 minutes                                 | [ ] |
| 4.5 | With a result on screen, press Ctrl+P (print preview) | only the result card on white: no header, menu, form, chat or buttons                                                                     | [ ] |

## 5. Staff: first login and the work on a ticket (staff browser)

First, as admin (section 7.5), create **two employees in the branch** you booked at. Note the temporary passwords.

| #    | Do                                                                                                       | Expected                                                                                                                                      | ✓   |
| ---- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 5.1  | Open http://localhost:5173/staff/login (دخول الموظفين), log in as employee 1 with the temporary password | you must change the password before anything else                                                                                             | [ ] |
| 5.2  | Try a new password shorter than 12 characters                                                            | refused; 12 characters is the minimum                                                                                                         | [ ] |
| 5.3  | Set a proper new password                                                                                | the employee dashboard: "لوحتي", "حالتي", today's numbers, ticket lists                                                                       | [ ] |
| 5.4  | Keep the dashboard open about 1 minute                                                                   | the paid, unassigned ticket from section 3 is assigned to this employee and appears in their list; customer tracking shows **تم إسناد الطلب** | [ ] |
| 5.5  | Open the ticket                                                                                          | the customer's answers ("بيانات الطلب") and **بدء العمل**                                                                                     | [ ] |
| 5.6  | **بدء العمل**                                                                                            | status **قيد التنفيذ** for staff and on customer tracking                                                                                     | [ ] |
| 5.7  | **إنهاء الطلب**                                                                                          | asks "هل أنهيت الخدمة فعلاً؟ لا يمكن التراجع بعد الإنهاء." with **تأكيد الإنهاء** and **رجوع**                                                | [ ] |
| 5.8  | **تأكيد الإنهاء**                                                                                        | completed; the button **إبلاغ العميل عبر واتساب** appears; customer tracking shows **مكتمل**: "طلبك جاهز..."                                  | [ ] |
| 5.9  | **إبلاغ العميل عبر واتساب**                                                                              | WhatsApp (web or app) opens with a ready Arabic message to the customer's number. The system sends nothing itself                             | [ ] |
| 5.10 | Back on the ticket, confirm "هل أرسلت الرسالة للعميل فعلاً؟" → **نعم، تم الإرسال**                       | "تم إبلاغ العميل في <date>"                                                                                                                   | [ ] |
| 5.11 | **بدء استراحة**, then book and pay a new ticket at that branch                                           | the new ticket is **not** given to employee 1 (they are on a break); it goes to employee 2 if online, otherwise it waits                      | [ ] |
| 5.12 | **العودة للعمل**                                                                                         | waiting tickets are assigned within about a minute                                                                                            | [ ] |
| 5.13 | Log in 5 times with a wrong password for one employee                                                    | the next attempts get "محاولات كثيرة..." for 15 minutes; the right password then works again                                                  | [ ] |
| 5.14 | While logged in as employee, open http://localhost:5173/admin                                            | "هذه الصفحة للمدير فقط." and no admin data                                                                                                    | [ ] |
| 5.15 | Log out, then open http://localhost:5173/staff                                                           | the login page                                                                                                                                | [ ] |

## 6. Reviews (customer browser, then admin)

| #   | Do                                                                                      | Expected                                                                   | ✓   |
| --- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --- |
| 6.1 | **شاركنا رأيك** (`/review`) with the code + phone of a ticket that is **not** completed | "يمكنك تقييم الطلب بعد اكتماله فقط."                                       | [ ] |
| 6.2 | With the completed ticket: 5 stars, a name, a text with a link (`www.example.com`)      | "لا يمكن إضافة روابط في الرأي."                                            | [ ] |
| 6.3 | Same, a normal text of 10+ characters                                                   | "شكراً لمشاركتك رأيك"; nothing appears on the homepage yet                 | [ ] |
| 6.4 | Send another review for the same ticket                                                 | "تم إرسال رأي لهذا الطلب من قبل. شكراً لك."                                | [ ] |
| 6.5 | Admin → **آراء العملاء** → waiting → **نشر**                                            | the review shows on the homepage under "ماذا يقول عملاؤنا؟" with its stars | [ ] |
| 6.6 | Admin → **حجب** on it                                                                   | it disappears from the homepage; it stays in the "hidden" tab              | [ ] |

## 7. Admin (staff browser, log in as admin)

| #    | Do                                                                                                                                                                                                                                                                                         | Expected                                                                                                                                                                  | ✓   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 7.1  | **نظرة عامة**                                                                                                                                                                                                                                                                              | greeting and date, KPI cards, money figures, charts, employee table, alerts. Numbers match what you did (paid tickets, completed, refunded)                               | [ ] |
| 7.2  | Collapse the sidebar with its button, reload the page                                                                                                                                                                                                                                      | it stays collapsed (remembered); icons show tooltips on hover                                                                                                             | [ ] |
| 7.3  | **الطلبات**: search for one of your codes; reassign an assigned ticket to the other employee with a reason                                                                                                                                                                                 | the ticket moves; the new employee sees it; the deadline does not change                                                                                                  | [ ] |
| 7.4  | **الخدمات** → new service: name, description, price, one form field; save. Open it on the public site and book it up to the payment page                                                                                                                                                   | it appears in its category; the booking form shows your field. Try to change the address (slug) later: not possible                                                       | [ ] |
| 7.5  | **الموظفون** → add employee: name, email, branch                                                                                                                                                                                                                                           | a temporary password is shown **once**                                                                                                                                    | [ ] |
| 7.6  | **إيقاف الحساب** on an employee who holds an open ticket                                                                                                                                                                                                                                   | refused until their tickets are reassigned                                                                                                                                | [ ] |
| 7.7  | **إعادة تعيين كلمة المرور** on an employee                                                                                                                                                                                                                                                 | warns their sessions end; a new temporary password shows once; the employee's open tab is logged out                                                                      | [ ] |
| 7.8  | **الفروع** → switch off a branch that has active employees                                                                                                                                                                                                                                 | "لا يمكن إيقاف الفرع وفيه موظفون نشطون. انقلهم أو أوقفهم أولاً."                                                                                                          | [ ] |
| 7.8a | **الفروع** → **تعديل** a branch: switch Friday to open, set 2:00 م to 12:00 ص, remove Thursday's second period, save                                                                                                                                                                       | the table shows the new hours in 12-hour Arabic (Friday "2:00 م – 12:00 ص"); the booking page shows the same                                                              | [ ] |
| 7.8b | Same form: set a closing time before the opening time (for example open 9:00 ص, close 7:00 ص) and save                                                                                                                                                                                     | a red message under that day: "وقت الإغلاق يجب أن يكون بعد وقت الفتح…"; nothing is saved                                                                                  | [ ] |
| 7.8c | Open a branch whose hours were free text that could not be converted (your dev database: `test-branch`)                                                                                                                                                                                    | the form shows the old text and a button **إدخال الساعات لكل يوم**; saving the name alone keeps the old text                                                              | [ ] |
| 7.9  | **الحضور**                                                                                                                                                                                                                                                                                 | each employee with status (idle, busy, at capacity, away, offline) matching what you set                                                                                  | [ ] |
| 7.10 | **إبلاغ العملاء**                                                                                                                                                                                                                                                                          | completed tickets whose customer was not told yet; red "متأخر" after 30 minutes                                                                                           | [ ] |
| 7.11 | **الاستردادات**: if there are failed refunds (your current dev database has 2: RZ-7YZ3NVB5, RZ-JZGHYNGT; a reset database has none, so do section 8 first), for each: **إغلاق يدوي**, a note of 10+ characters                                                                             | the refund disappears from the list; the ticket becomes **تم استرداد المبلغ**; the warning "هناك مشكلة في الاسترجاعات" on the overview goes away                          | [ ] |
| 7.12 | **حسابي**: change your name                                                                                                                                                                                                                                                                | saved; the greeting uses the new name                                                                                                                                     | [ ] |
| 7.14 | **طلبات الخدمات الجديدة**: the request from 1.9c is under **جديدة (1)**; the list shows no phone. Open it                                                                                                                                                                                  | name and mobile shown; **بدء المراجعة** moves it to قيد المراجعة                                                                                                          | [ ] |
| 7.15 | **إنشاء الخدمة**: the editor is pre-filled (name, description); the documents field is empty, one document per line, and refuses «كلمة مرور أبشر»; the groups of the request’s category come first. Choose the group, type a slug and a price, add one form field, **إنشاء الخدمة ونشرها** | back on the request: status أُنشئت الخدمة with the service, its price and link; the service is on its category page and bookable                                          | [ ] |
| 7.16 | Open the same request in a second tab (opened before 7.15) and press **إنشاء الخدمة ونشرها** there                                                                                                                                                                                         | «هذا الطلب مغلق…»: no second service                                                                                                                                      | [ ] |
| 7.17 | **إبلاغ العميل عبر واتساب**                                                                                                                                                                                                                                                                | WhatsApp opens with the name, service, price and link; the request still says not notified                                                                                | [ ] |
| 7.18 | **تم إرسال الرسالة** → **نعم، تم الإرسال**                                                                                                                                                                                                                                                 | «أُبلغ العميل بواسطة … في …»; pressing again in another tab changes nothing                                                                                               | [ ] |
| 7.19 | Reject another request with a reason                                                                                                                                                                                                                                                       | status مرفوض; **إنشاء الخدمة** is gone                                                                                                                                    | [ ] |
| 7.13 | **الفروع** → open a branch → set Friday closed and Saturday 9:00 ص – 1:00 م, save. Then open the booking page and ask the chat "ما هي الفروع؟"                                                                                                                                             | the editor shows each Arabic weekday with 12-hour pickers; the public side shows the new hours in Arabic 12-hour time (ص/م), with no "(Asia/Riyadh)" and no 24-hour times | [ ] |

## 8. Automatic refund after a missed deadline (about 3 minutes)

The real deadline is 24 hours after payment. To test it today, move one **test** ticket's times into the past in your
**development** database only (never on staging or production):

```powershell
docker exec ramz-booking-postgres-1 psql -U ramz -d ramz -c "UPDATE tickets SET created_at = now() - interval '25 hours 5 minutes', paid_at = now() - interval '25 hours', due_at = now() - interval '1 minute' WHERE public_code = 'RZ-XXXXXXXX'"
```

| #   | Do                                                                                       | Expected                                                                                             | ✓   |
| --- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --- |
| 8.1 | Book and pay a new ticket, put its code in the command above, run it (answer `UPDATE 1`) | `UPDATE 1`                                                                                           | [ ] |
| 8.2 | Track it after 1-2 minutes                                                               | **تأخر التنفيذ** or **جارٍ استرداد المبلغ**                                                          | [ ] |
| 8.3 | Track again after 2-3 more minutes                                                       | **تم استرداد المبلغ**                                                                                | [ ] |
| 8.4 | Moyasar sandbox dashboard → that payment                                                 | refunded, full amount                                                                                | [ ] |
| 8.5 | Admin overview                                                                           | the refund is counted; no refund warning                                                             | [ ] |
| 8.6 | Emails (Mailtrap or `email:preview`)                                                     | a booking confirmation, a "not completed in time" email and a refund email, in Arabic, right to left | [ ] |

## 9. Phone and tablet look

| #   | Do                                                                                              | Expected                                                                       | ✓   |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --- |
| 9.1 | F12 → device toolbar → 375 px and 320 px: homepage, a service, booking, payment, tracking       | nothing cut off, no sideways scrolling, buttons big enough to tap              | [ ] |
| 9.2 | Same at 768 px and 1024 px                                                                      | the full header fits on one line at 1024; the side menu is used below that     | [ ] |
| 9.3 | Admin and employee dashboards at 375 px                                                         | the sidebar becomes a drawer; Tab stays inside it while open; Escape closes it | [ ] |
| 9.4 | If you can, open the site from your real phone on the same Wi-Fi (`http://<your PC's IP>:5173`) | same as 9.1                                                                    | [ ] |

## 10. Errors and unexpected behaviour

The rule for every step here: **the system never shows a blank page, a raw technical error, or English stack
traces; it shows a clear Arabic message, does nothing half-way, and works again by itself once the cause is gone.**
Money is never taken twice and never lost silently.

### 10A. Customer mistakes and tricks

| #    | Do                                                                                   | Expected                                                                                                                          | ✓   |
| ---- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | --- |
| 10.1 | Book with the name `<script>alert(1)</script>`; also type it into the chat assistant | either refused as an invalid name, or shown as plain text on the success page and the staff ticket. **A popup must never appear** | [ ] |
| 10.2 | Paste a very long text (a few thousand characters) into a booking field              | refused with a length message under the field; nothing is created; no crash                                                       | [ ] |
| 10.3 | Track with the code in small letters and spaces: `rz-abcd2345` (your real code)      | accepted: the code is cleaned and found                                                                                           | [ ] |
| 10.4 | Make 6 unpaid bookings with the same phone                                           | the 6th: "لديك عدة طلبات غير مدفوعة بهذا الرقم. أكمل دفعها أو انتظر 30 دقيقة ثم حاول مرة أخرى."                                   | [ ] |
| 10.5 | In the address bar, open `/anything` and `/s/not-a-real-service`                     | an Arabic message that the page or service was not found, not a blank page                                                        | [ ] |

### 10B. Payment surprises

| #     | Do                                                                                                                      | Expected                                                                                                           | ✓   |
| ----- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --- |
| 10.6  | Start paying, then close the tab on Moyasar's test page without finishing. Track the ticket                             | still **بانتظار الدفع**; the pay link (same browser) still works until the cancel time                             | [ ] |
| 10.7  | After a successful payment, press the browser Back button and try to pay again                                          | "تم دفع هذا الطلب من قبل. تابع حالته من صفحة التتبع."; the Moyasar dashboard shows **one** payment                 | [ ] |
| 10.8  | Refresh the "تم الدفع بنجاح" page 3 times                                                                               | same result every time; still one payment in Moyasar; no duplicate emails                                          | [ ] |
| 10.9  | On the return page, change the `id=` value in the address bar to another made-up id of the same shape                   | "لم نجد طلباً بهذه البيانات..."; the ticket status does not change                                                 | [ ] |
| 10.10 | Remove `?id=...` from the return page address entirely                                                                  | "رابط الرجوع من بوابة الدفع غير مكتمل."                                                                            | [ ] |
| 10.11 | On one ticket, fail the payment (UNAUTHENTICATED) 5 times, then try a 6th                                               | the 6th: "تجاوزت عدد محاولات الدفع المسموحة لهذا الطلب. تواصل مع الفرع."                                           | [ ] |
| 10.12 | F12 → Network → set **Offline**, then press any button (track, book). Then back to **No throttling** and press it again | offline: "تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى."; online again: works without reloading the page | [ ] |

### 10C. Parts of the system stop

Do these one at a time and restart what you stopped before the next step. They are safe on your laptop.

| #     | Do                                                                                                 | Expected                                                                                                                                                                                                                             | ✓   |
| ----- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| 10.13 | Stop the database: `docker compose stop postgres`. Open `/healthz`, then try to track a ticket     | `/healthz` answers `"status":"degraded"`; tracking shows a red Arabic message (for example "الخدمة مشغولة أو غير متاحة الآن. حاول مرة أخرى بعد قليل."), not a blank page                                                             | [ ] |
| 10.14 | `docker compose start postgres`, wait 10 seconds, track again                                      | works again **without** restarting `npm run dev`                                                                                                                                                                                     | [ ] |
| 10.15 | Stop Redis: `docker compose stop redis`, then try to book or log in                                | **Known issue F21:** the page waits (spinner) instead of showing an error. This is recorded and not new. `docker compose start redis` → the waiting request finishes within a few seconds and everything works again                 | [ ] |
| 10.16 | With an employee dashboard open, stop `npm run dev` (Ctrl+C), click something, then start it again | while stopped: a red error message, the page stays visible (in development the text is usually "حدث خطأ غير متوقع..."; on the real server it is "الخدمة غير متاحة مؤقتاً..."). After the restart the employee is **still logged in** | [ ] |
| 10.17 | After 10.16, leave a paid unassigned ticket waiting                                                | it is assigned 1-2 minutes after the restart (background jobs first run 60 seconds after the app starts)                                                                                                                             | [ ] |

### 10D. Staff and admin surprises

| #     | Do                                                                                                        | Expected                                                                                   | ✓   |
| ----- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --- |
| 10.18 | Employee logged in: F12 → Application → Cookies → delete all for localhost, then click any action         | sent to the login page; after logging in again they are back at work                       | [ ] |
| 10.19 | Open the same ticket in two tabs as the employee. Finish it in tab 1, then press **إنهاء الطلب** in tab 2 | tab 2 refuses with a message and shows the real state (**مكتمل**); nothing happens twice   | [ ] |
| 10.20 | Employee has a ticket open; admin reassigns it to the other employee; employee 1 presses **بدء العمل**    | refused with a message; the ticket is no longer in employee 1's list; employee 2 has it    | [ ] |
| 10.21 | Two admin tabs: reassign the same ticket from both, one after the other, without refreshing               | the second: "تغيّرت حالة هذا الطلب، والمعروض الآن هو آخر وضع له."                          | [ ] |
| 10.22 | Admin → service form builder: add a field named "كلمة مرور أبشر" or "رمز التحقق"                          | refused: "لا يُسمح بحقول تطلب كلمات مرور أو رموز تحقق أو بيانات دخول (أبشر، نفاذ، قوى)..." | [ ] |
| 10.23 | Log out, then press the browser Back button                                                               | no staff data is shown; you end up on the login page                                       | [ ] |
| 10.24 | As a customer (logged out), open `/admin/tickets` and `/staff`                                            | the staff login page; no data loads                                                        | [ ] |
| 10.25 | Leave the admin dashboard open and untouched for over 2 hours (optional, do it during lunch)              | logged out automatically; the next click goes to the login page                            | [ ] |

**If a step here fails:** note the step number, the time, and what the screen showed. Also copy the last lines of the
`npm run dev` terminal: every server error has a request id, and that id is how the cause is found in the log.

## 11. What not to show the client as finished

These are not verified yet (see [handover.md](handover.md) "NOT VERIFIED"): real Moyasar webhooks, live payments,
real emails through Resend, speed under heavy load, anything on a real server and domain. Say "next step: staging
server", not "done".

## After testing

- The test bookings stay in your development database. That is fine; it is not the production database.
- Stop the system: Ctrl+C in the `npm run dev` terminal; `docker compose stop` stops Postgres and Redis (data kept).
- Write the date, who tested, and any failed step numbers at the top of this file or in your notes.
