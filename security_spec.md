# New Academy Security Specification

## 1. Data Invariants
1. **Teacher/Admin Isolation on PII**: `students`, `student_records`, `parent_alerts`, and `form_responses` (reads) contain sensitive student/parent data or respondent submissions and MUST only be readable/writable by verified center admins (`mohammedsobhy0111@gmail.com` with `email_verified == true` or explicit `/admins/{uid}` entry).
2. **Public Non-PII Portal Visibility**: `schedules` (where `isActive == true`), `accomplishments`, `announcements`, `summaries` (where `isPublished == true`), and `subject_tabs` (public non-PII curriculum tabs) are public center publications readable without sign-in; only verified admins or scoped teachers can create, update, or delete them.
3. **Unauthenticated Survey & Support Submissions**: `forms` with `isActive == true` are readable by link (`get`), and `forms` with `isActive == true && showInPortal == true` are listable. Anyone (even unauthenticated visitors) may `create` a `form_responses` document ONLY if the target `formId` exists and `isActive == true`, `submittedAt == request.time`, and strict field/size limits hold. Similarly, anyone may `create` a `support_messages` document with initial `status == 'جديد'` and `submittedAt == request.time`, while reading/updating/deleting `support_messages` is strictly restricted to center admins or the addressed scoped teacher.
4. **Relational & Temporal Integrity**: Every `student_records` write must reference an existing `/students/{studentId}` on create; `ownerId` and `createdAt` are immutable on updates; all server timestamps enforce `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` or `list` on `/students` -> DENIED.
2. Non-admin authenticated `create` on `/students` with spoofed `ownerId` -> DENIED.
3. Unauthenticated `create` on `/student_records` referencing nonexistent `studentId` -> DENIED.
4. Admin `create` on `/students` with an extra shadow field `isVerified: true` -> DENIED (`hasOnly` check).
5. Non-admin authenticated `list` on `/form_responses` or `/support_messages` -> DENIED (protects respondent & sender privacy).
6. Unauthenticated `create` on `/form_responses` targeting an inactive or nonexistent `formId` -> DENIED.
7. Unauthenticated `create` on `/form_responses` or `/support_messages` with backdated `submittedAt` (not `request.time`) -> DENIED.
8. Unauthenticated `create` on `/form_responses` with oversized `respondentName` (>120 chars) -> DENIED.
9. Non-admin `update` on `/schedules/{id}` or `/subject_tabs/{id}` trying to alter timetable/plans -> DENIED.
10. Unauthenticated `list` on `/announcements` returning unpublished drafts (`isPublished == false`) -> DENIED.
11. Unauthenticated `create` on `/summaries` with >10 `keyPoints` -> DENIED.
12. Path ID poisoning (`studentId` of length >128 or containing invalid chars like `$`) -> DENIED.
