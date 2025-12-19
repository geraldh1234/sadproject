# Econnect Backend (summary)

## Setup
- Install deps: `npm install`
- Create `.env` file with the following variables:
  ```
  PORT=5000
  DB_HOST=localhost
  DB_USER=root
  DB_PASSWORD=changeme
  DB_NAME=ptc_econnect
  JWT_SECRET=change_this_secret
  ```
- Initialize database: Import `backend/ptc_econnect_clean.sql` into your MySQL database
- Run database migrations (if needed):
  ```sql
  -- Add completed_subject_ids column for irregular student credited subjects
  ALTER TABLE enrollees 
  ADD COLUMN completed_subject_ids LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL 
  CHECK (json_valid(`completed_subject_ids`)) 
  AFTER selected_subjects;
  ```
- Start: `node server.js`

## Auth
- Admin login: `POST /api/auth/login` `{ email, password }`
- Student login: `POST /api/auth/login-student` `{ email, password }`
- Use `Authorization: Bearer <token>` for admin/cashier/supervisor routes.

## Payment verification flow (admin/cashier)
1) List pending payments: `GET /api/admin/pending-payments`
2) Verify: `POST /api/admin/verify-payment/:payment_id` (requires token)
3) Reject: `POST /api/admin/reject-payment/:payment_id` (requires token)

## Applicant flow (public)
- Validate code: `POST /api/enrollee/validate-code`
- Start enrollment: `POST /api/enrollee/start-enrollment`
- Select subjects (irregular): `POST /api/enrollee/select-subjects`
- Fee breakdown: `POST /api/enrollee/fee-breakdown`
- Submit payment + proof: `POST /api/enrollee/submit-payment` (multipart `proof`)

## Notes
- Enrollment status uses DB enum: `pending | approved | rejected`.
- COR records are stored as provisional with a placeholder path; add PDF generation later.

