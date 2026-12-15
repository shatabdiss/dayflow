# DayFlow – Activity & Reflection Tracker

A personal space to track your time, organize daily activities, and save meaningful thoughts. Built with Next.js and React.

## 🚀 Live Demo

[Visit DayFlow](YOUR_VERCEL_DEPLOYMENT_URL)

## ✨ Features

- **Activity Timer:** Start, pause, resume, and stop activity timers.
- **Activity Categories:** Track Study, Work, Cooking, Cleaning, Organizing, and Other activities.
- **Custom Activities:** Add custom activity names and descriptions.
- **Daily Summary:** View total tracked hours and time spent on individual activities.
- **Weekly Overview:** Visualize activity trends through a seven-day chart.
- **Activity History:** View all completed activity sessions.
- **Date Filtering:** Filter activity history using start and end dates.
- **Edit Sessions:** Update activity names, categories, descriptions, and session times.
- **Delete Sessions:** Remove completed activity records.
- **CSV Export:** Download activity history as a CSV file.
- **Thoughts & Inspiration:** Save, search, filter, and favourite journal entries.
- **Backup and Restore:** Export a complete JSON backup and merge it into or replace the data in another DayFlow browser profile.

## 🛠️ Technologies Used

- JavaScript
- React
- Next.js
- Tailwind CSS
- Recharts
- Lucide React
- Browser LocalStorage
- Vercel

## 💻 Getting Started

### Prerequisites

- Node.js
- npm

### Installation

1. Clone the repository:

```bash
git clone https://github.com/shatabdiss/activity-time-tracker.git
```

2. Navigate to the project directory:

```bash
cd activity-time-tracker
```

3. Install dependencies:

```bash
npm install
```

4. Start the development server:

```bash
npm run dev
```

5. Open [http://localhost:3000](http://localhost:3000) in your browser.

## 📊 Data Storage

DayFlow uses browser LocalStorage to save completed sessions, custom activities, the current timer, and journal entries.

- Sign-in is optional.
- Data remains available in the same browser after refreshing the page.
- Data is stored separately for each browser and device.
- Clearing browser storage may remove all saved records. Under **Data Management**, use **Export Backup** to download a complete copy. **Import Backup** lets you merge missing records or replace your data after confirmation.

### Optional account setup

Signing in never migrates browser data on its own. When account sync is enabled, signed-in edits are stored in the account. The browser’s data and the local backup tools remain available through **Use This Browser**.

1. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in your private `.env.local`. Use the Supabase **publishable** key. Set the same public variables in Vercel before rebuilding for production.
2. Apply the [initial migration](supabase/migrations/20261212000000_dayflow_initial_schema.sql) once. Choose one method:
   - **Supabase Dashboard**. Open **SQL Editor**, paste the entire migration file into a new query, and run it.
   - **Supabase CLI**. From the project root, run `supabase init` if the CLI has not been initialized, then run `supabase login`, `supabase link --project-ref <project-ref>`, `supabase db push --dry-run`, then `supabase db push` after reviewing the migration list. If you already applied it through the Dashboard and later switch to the CLI, mark the existing migration applied with `supabase migration repair 20261212000000 --status applied` before pushing future migrations.
3. Keep Supabase’s default clickable **Magic link** and **Confirm sign up** templates. Under **Authentication → URL Configuration**, add both exact redirect URLs:
   - `http://localhost:3000/auth/callback`
   - `https://get-dayflow.vercel.app/auth/callback`
4. Restart the local app or rebuild the deployed app. Choose **Sign in** for an existing account or **Create an account** for a new one. Open the newest email link in the same browser profile that requested it. Under **Account**, check the signed-in email and reload to verify the session persists. **Continue without an account** keeps DayFlow usable locally.

A confirmation or sign-in link can only be used once. If it is rejected, request a fresh link from DayFlow. Supabase’s default mail service has delivery restrictions for addresses outside the project team.

The [RLS assertions](supabase/tests/owner_access.sql) are for a disposable database after the migration. They create and roll back two test users and exercise all tables as authenticated owners, another account, and the anonymous role.

[Supabase email link setup](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

### Rehearse a production backup in staging

1. In the browser profile with your production data, use **Data Management → Export Backup**. Keep the version-1 JSON file private. Export reads your records and downloads a copy.
2. Copy the project reference, project URL, and **publishable key** from the Supabase project named **dayflow-staging**. Use a separate, ignored `.env.staging.local` file in the local DayFlow checkout:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<staging-project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<staging-publishable-key>
   NEXT_PUBLIC_DAYFLOW_STAGING_PROJECT_REF=<staging-project-ref>
   NEXT_PUBLIC_DAYFLOW_CLOUD_IMPORT_ENABLED=true
   ```

3. In **staging** Supabase Auth, allow the exact redirect `http://localhost:3001/auth/callback` if it is missing. Start the local staging-connected app with `node --env-file=.env.staging.local node_modules/next/dist/bin/next dev --port 3001`. Sign in at `http://localhost:3001` and open the emailed link in the browser that requested it.
4. If you are viewing the cloud account, choose **Use This Browser**. Open **Data Management → Preview Staging Backup**, select the exported file, and verify the displayed project reference and staging account email. Use **Check Cloud Conflicts** and reconcile the preview against the production counts. Reflections share a row with their planner day, and a running or paused timer is deferred. Stop here for a dry run.
5. After the staging upload is approved, tick the acknowledgement and choose **Import Backup to Staging**. The database aborts on a conflict without overwriting existing rows. Keep the receipt and check the verification result. **View Import Receipts** can retry verification without another upload.

The staging backup reader only accepts a localhost app connected to the explicitly configured staging project. It reads the file in memory and leaves browser data alone. The regular **Import Backup** button still restores to browser storage.

### Enable account sync

1. In the **staging** Supabase project, confirm the existing migrations are applied and apply [the cloud sync migration](supabase/migrations/20261215000000_cloud_sync.sql). Keep both project environments separate.
2. Run the staging app with `NEXT_PUBLIC_DAYFLOW_CLOUD_SYNC_ENABLED=true`. Sign in to the account holding the imported records. Confirm the imported data is visible. Test edits on synthetic records, then check from a second browser or device that they sync. Test start, pause, resume, and stop across browsers, plus local mode and JSON backup.
3. After staging passes, review the production migration ledger and take a production database backup. Apply only the migrations that are missing, in filename order. Existing imports and sync transactions share an account lock. Set `NEXT_PUBLIC_DAYFLOW_CLOUD_SYNC_ENABLED=true` and `NEXT_PUBLIC_DAYFLOW_CLOUD_IMPORT_ENABLED=true` for the production Vercel build. Leave `NEXT_PUBLIC_DAYFLOW_STAGING_PROJECT_REF` unset in production.
4. Deploy the production build. Sign in on the original browser, select **Use This Browser**, and open **Data Management → Preview Cloud Migration**. Review that browser’s records or select the original private JSON backup. Confirm your production account, review the expected 55 records, and run **Check Cloud Conflicts**. Continue with **Import to Cloud** only if the records and destination match. The import inserts missing records, accepts identical rows, and aborts on conflicts. Return to **View Cloud Data** and check the records on a second device before removing any backup copies.

The original local data stays available through **Use This Browser**. New cloud edits sync automatically. If cloud authorizations or availability fail during rollout, switching the Vercel sync flag off and rebuilding restores the local dashboard while leaving cloud records intact.

## 🌐 Deployment

The application is deployed using [Vercel](https://get-dayflow.vercel.app/).

## 👩‍💻 Author

**Shatabdi Sarker**

- GitHub: [@shatabdiss](https://github.com/shatabdiss)
- LinkedIn: [Shatabdi Sarker](https://www.linkedin.com/in/shatabdi-sarker-s/)

---

⭐ If you find this project useful, consider giving the repository a star!
