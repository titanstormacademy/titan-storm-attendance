# Titan Storm Basketball Academy

React, Supabase, and Cloudflare Pages application for managing students, classes, attendance, payments, coaches, payouts, and branch operations.

## Google Forms student registration

Apply `supabase/migrations/202612180001_google_form_registration.sql` before using
the registration controls. Deploy the frontend normally; no additional Edge
Function, service-role key, or Google API key is needed. The existing Supabase
REST API exposes the narrowly scoped import function.

In **Settings → Branches → Edit branch → Registration form**, paste the full
Google Form editor URL, save the connection, and copy the one-time connection key.
Copy the setup code into that form's **⋮ → Script editor**, preserving any existing
scripts. In **Project Settings → Script Properties**, set `TITAN_FORM_KEY` to the
connection key. Run `setupTitanRegistration` once and approve Google's permissions.
Use one Google account to install the trigger. Do not add a separate manual trigger.

The form must contain required Short answer questions named `Player Name`, `Age`,
`Parent Name`, and `Parent Contact Number`. Change `TITAN_QUESTIONS` in the script
before setup if labels differ. Setup maps question IDs, so reordering and renaming
are safe afterward. Replacing a question requires running setup again with the
matching labels. Age must be a whole number from 0 to 120; phone numbers stay text.

Submit a test response and refresh Students in the configured branch. Only the four
agreed fields are imported, using the existing Active status, with no enrolments,
fees, payments, or inferred date of birth. Existing Google responses are not
backfilled. Each distinct response creates a student; the same response can safely
be retried without duplication or overwriting a student. This does not detect a
parent registering the same child in two separate submissions.

Connection settings save separately from branch details. “Connection enabled”
means the endpoint is enabled, not that Google setup is complete. The last
successful import appears when reopening the branch. Saving the connection again
rotates its key; update `TITAN_FORM_KEY` afterward. Disable imports to revoke access.
Inactive branches reject submissions. A form used for one branch cannot be reused
for another branch. Only admins can configure connections; the database stores
only a hash of the private form key. Never share the key or put it in a form question.

Temporary delivery failures retry up to three attempts. For persistent failures,
check Apps Script **Executions** or Google's trigger failure email. Fix the cause,
add `TITAN_RETRY_RESPONSE_ID` in Script Properties using the response ID from the
error, and run `retryTitanResponse`. The original response remains in Google Forms.

Verification:

```sh
node --test scripts/google_form_registration.test.mjs
npm run test:e2e -- --grep "branch registration|registration settings failure"
supabase test db
```

## Stack

- React + TypeScript + Vite
- Mantine UI
- Supabase Auth, PostgreSQL, Storage, and Edge Functions
- Cloudflare Pages

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Configure `.env.local` with the Supabase project URL and publishable key. Never expose a Supabase secret or service-role key in frontend variables.

## Database

Cross-branch walk-ins require `202612210001_cross_branch_walkins.sql` and
`202612210002_walkin_bulk_attendance_compatibility.sql`. Add walk-in
can filter existing students by their home branch; attendance remains attached to
the receiving session. Reports count present, non-trial walk-ins in the month
attended, including historical visits, without increasing enrollment-based targets.

Apply the SQL files in `supabase/migrations/` in filename order. Existing installations that already ran the initial schema must also run `202607300002_legacy_parity.sql`. New accounts always start as staff. To bootstrap the first account administrator, create the account and run this once in the Supabase SQL Editor, replacing the email:

```sql
update public.profiles
set role = 'admin', login_kind = 'account'
where id = (select id from auth.users where email = 'owner@example.com');
```

After bootstrap, that administrator can assign roles from Settings.

## Verification

```bash
npm run lint
npm run typecheck
npm run build
npm run test:e2e
npx supabase test db
```

## Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
