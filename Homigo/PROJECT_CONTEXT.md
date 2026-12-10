# Local Services - Project Context

## 1. Project Summary

**Local Services** is a React/Vite marketplace for customers to find and hire nearby local professionals. The interface supports customer and worker account types, location-based city detection, Mapbox map previews, urgency-based scheduling, worker approval, live service requests, accept/reject decisions, and counteroffers.

The application is a single-page app. It does not use a React router; the top-level `view` state renders one of several page components. Supabase provides authentication, database storage, real-time updates, RPC functions, and row-level security.

- Project location: `/Users/legacy/development/Local Services/my-site`
- Repository: `Shriyansh-Guptaa/Local-Services`
- Current branch: `main`
- Current commit: `7cf357c` (`maps`)
- Package name: `my-site`
- Application framework: React 19 + Vite 8
- Primary language: JavaScript + JSX
- Backend: Supabase
- Map provider: Mapbox GL JS

## 2. Repository Layout

```text
my-site/
├── .env.local                  # Local environment variables; gitignored
├── .gitignore
├── README.md                   # Minimal Vite template notes
├── index.html                  # Vite HTML entry
├── package.json
├── package-lock.json
├── eslint.config.js
├── vite.config.js
├── supabase-auth-setup.sql     # Supabase schema, trigger, RLS, RPC setup
├── public/
│   ├── favicon.svg
│   └── icons.svg
├── src/
│   ├── main.jsx                # React DOM entry
│   ├── App.jsx                 # Main UI, state, auth, and request flows
│   ├── App.css                 # Application/component styling
│   ├── index.css               # Global reset/base styles
│   ├── TestDatabase.jsx        # Manual database test component
│   ├── testSupabase.js         # Supabase profile query test
│   ├── assets/
│   │   ├── hero.png
│   │   ├── react.svg
│   │   └── vite.svg
│   ├── components/
│   │   └── MapView.jsx         # Lazy-loaded Mapbox preview
│   └── lib/
│       ├── location.js         # Browser geolocation + Mapbox reverse geocoding
│       └── supabaseClient.js   # Supabase browser client
├── dist/                       # Generated build output; ignored by Git
└── node_modules/               # Installed dependencies; ignored by Git
```

The parent workspace also contains `my-site.zip` and a `.DS_Store` file. Both are currently untracked.

## 3. Technology and Dependencies

### Runtime dependencies

- `@supabase/supabase-js` `^2.120.0`
- `mapbox-gl` `^3.36.1`
- `react` `^19.3.1`
- `react-dom` `^19.3.1`

### Development dependencies

- Vite `^8.4.0`
- `@vitejs/plugin-react` `^6.3.0`
- ESLint `^10.15.0`
- `@eslint/js` `^10.0.1`
- `eslint-plugin-react-hooks` `^7.1.1`
- `eslint-plugin-react-refresh` `^0.5.8`
- `globals` `^17.14.0`

### Package scripts

```bash
npm run dev      # Start Vite development server
npm run build    # Create production build in dist/
npm run lint     # Run ESLint across the project
npm run preview  # Preview the production build locally
```

## 4. Environment Configuration

Vite loads environment files from the parent directory through:

```js
export default defineConfig({
  envDir: '..',
  plugins: [react()],
})
```

The expected variables are:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_MAPBOX_ACCESS_TOKEN`

All values are currently kept in `.env.local`. `.env.local` is ignored by Git. The Mapbox and Supabase values must not be copied into source files or committed to documentation. Supabase publishable keys are client-facing by design, but URL/key configuration should still be managed through environment settings.

The Mapbox reverse-geocoding implementation and map component fail gracefully with configuration or network errors when the token is absent.

## 5. Application Entry and Rendering

`src/main.jsx` mounts `App` under React `StrictMode` and imports the global reset stylesheet.

`src/App.jsx` owns the application state and page switching:

- `home`
- `authChoice`
- `login`
- `role`
- `customerSignup`
- `worker`

It is not a URL-based routed application. State changes switch page views in-place, and `view` changes scroll the window to the top.

The `MapView` component is lazy-loaded to reduce the initial bundle.

## 6. Major UI and Domain Components

### Shared content

`App.jsx` defines:

- `BRAND`: `Local Services`
- Core service cards
- Supported service options
- Existing-system and proposed-system comparison content
- Booking workflow steps
- Four urgency levels:
  - Normal/flexible
  - Scheduled
  - Same-day
  - Emergency

The service options are Electrical, Cleaning, Carpentry & Handyman, Plumbing, Appliance repair, Landscaping, and Other.

### Public marketing page

The home page contains:

- Sticky navigation
- Mobile menu
- Hero section
- Quick booking card
- Core services section
- Existing vs proposed comparison
- Five-step booking workflow
- Urgency/pricing explanation
- Footer
- Fixed light/dark mode toggle

An unauthenticated quick booking card requires authentication before proceeding. It captures service, problem text, location text, urgency, and an optional scheduled date.

### Calendar

Scheduled bookings use a custom portal-rendered calendar modal.

- The earliest selectable date is today.
- The latest selectable date is seven days ahead.
- Previous/next month navigation is restricted to the allowed range.
- Escape and backdrop actions close the modal.

### Authentication choice and login

Users can choose login or signup. Login uses email/password sign-in. Signup is separated into customer and worker flows.

Customer signup stores:

- Full name
- Phone number
- Email
- Password

Worker signup additionally stores:

- Profession/skill
- Work area
- Availability
- Years of experience
- Starting price

Passwords must be at least six characters. Worker accounts begin with `approval_status = pending`.

### Customer request flow

The authenticated customer page:

1. Selects a service or enters a custom “Other” service.
2. Describes the problem.
3. Enters a service area/address.
4. Chooses normal, scheduled, same-day, or emergency urgency.
5. Requests browser geolocation.
6. Sends coordinates to the Mapbox reverse-geocoding API to identify a city.
7. Displays a lazy-loaded Mapbox map preview.
8. Inserts a `service_requests` row in Supabase.

The location request requires geolocation permission and uses high accuracy with a 15-second timeout.

### Worker dashboard

The worker dashboard:

- Loads the worker profile and approval state.
- Shows pending profile state until approved.
- Loads matching open/accepted requests.
- Subscribes to Supabase Realtime inserts on `service_requests`.
- Supports refresh fallback if the live subscription fails.
- Allows accept, reject, or counteroffer actions.
- Prevents workers from seeing unrelated or unapproved request flows where RLS permits otherwise.

Counteroffers require a positive offer price and optionally accept a message.

## 7. Supabase Client

`src/lib/supabaseClient.js` creates the browser client:

```js
createClient(supabaseUrl, supabaseKey)
```

The URL is normalized to remove an optional `/rest/v1` suffix.

The app uses Supabase client methods for:

- Auth session retrieval
- Auth state subscription
- Email/password signup and login
- Profile reads/upserts
- Service request inserts and reads
- Worker response upserts
- Realtime subscriptions
- RPC execution

## 8. Database Schema and Behavior

The source of setup is `supabase-auth-setup.sql`.

### `profiles`

Expected fields:

- `id` UUID, matching `auth.users.id`
- `full_name`
- `phone`
- `role`: `customer` or `worker`

The auth signup metadata is used to create profile and worker-profile records.

RLS allows authenticated users to read and edit their own profile. Insert/update policies are restricted to the current auth UID.

### `worker_profiles`

Expected fields:

- `id`
- `skills` text array
- `experience` integer
- `pricing` numeric
- `area` text
- `availability` text
- `approval_status`: normally `pending` or `approved`

Workers can read their own record and update/insert only records with `approval_status = pending`.

The setup SQL creates worker profiles through an auth trigger instead of relying entirely on client writes. The trigger inserts or updates:

- Base profile
- Worker profile for worker signups

### `service_requests`

Fields:

- `id`
- `customer_id`
- `service`
- `description`
- `area`
- `city`
- `urgency`
- `scheduled_date`
- `status`
- `accepted_by`
- `created_at`

Status values:

- `open`
- `accepted`
- `completed`
- `cancelled`

Urgency values:

- `normal`
- `scheduled`
- `sameday`
- `emergency`

Customers can insert requests when they are identified as customers and provide a city. Matching approved workers can view open requests or requests they accepted.

Workers match based on:

- `area` containing the request city as a comma-separated city name
- Empty worker skills, or a skill matching the requested service
- Approved worker status

The table is added to Supabase Realtime when it is not already published.

### `worker_request_responses`

Fields:

- `id`
- `request_id`
- `worker_id`
- `status`
- `offer_price`
- `message`
- `updated_at`

Status values:

- `accepted`
- `counteroffer`
- `rejected`

The table enforces one response per `(request_id, worker_id)` pair. Counteroffers require an offer price; rejected/accepted responses are not allowed to retain a counteroffer price.

Customers can read responses for their own requests. Workers can read/update their own responses. Insert/update policies also verify worker approval, city area, and skill matching.

### `accept_service_request` RPC

The SQL function atomically changes an open request to `accepted` and assigns `accepted_by` to the authenticated approved worker.

It verifies:

- User is signed in.
- Worker is approved.
- Worker area contains the request city.
- Worker skill matches or the worker has no explicit skill restriction.
- Request is still open.

After assignment, it upserts an accepted worker response.

The function is executable only by authenticated users.

## 9. Location and Map Integration

`src/lib/location.js` wraps the browser Geolocation API.

Configuration:

- `enableHighAccuracy: true`
- Timeout: 15 seconds
- Maximum age: 0

It maps browser geolocation error codes to user-facing messages.

City lookup calls Mapbox Geocoding API v6 reverse search:

```text
https://api.mapbox.com/search/geocode/v6/reverse
```

The returned `features[0].properties.context` is searched for `place` or `locality`, and the first available name becomes the city.

`MapView.jsx` creates a Mapbox map centered on the supplied latitude/longitude, adds navigation controls, and updates the marker using `flyTo`.

## 10. Styling and Responsive Behavior

Global styling is split across:

- `src/index.css`: reset, typography, body defaults
- `src/App.css`: theme variables and application components

The app supports persisted light/dark mode:

- Stored in `localStorage` under `local-services-theme`
- Applied through `document.documentElement.dataset.theme`
- Default is light unless the stored value is `dark`

Theme variables include primary, soft, ink, muted, background, surface, navigation, border, and radius values.

Responsive breakpoints cover:

- 900px: layout adjustments
- 760px: mobile navigation
- 700px: role/service layouts
- 520px: compact mobile layout

The request table is horizontally scrollable on narrow screens.

## 11. Authentication and State Lifecycle

At startup, the app:

1. Calls `supabase.auth.getSession()`.
2. Subscribes to auth state changes.
3. Loads `profiles.role`, `full_name`, and `phone` when a session exists.
4. Applies session-specific rendering:
   - Worker: worker dashboard
   - Customer: customer landing/request flow
   - Unknown/no role: role error state
   - No session: public/auth views

For customer signup, the app calls `signUp()` with metadata and also attempts a direct profile upsert when an immediate Supabase session exists.

For worker signup, the auth trigger is responsible for creating the pending worker profile. The setup SQL also performs profile upserts through user metadata.

## 12. Data Flow Summary

```text
Customer
  -> selects service/problem/location/urgency
  -> browser geolocation
  -> Mapbox city lookup
  -> authenticated Supabase service_request insert
  -> approved matching workers receive request via RLS/realtime

Worker
  -> worker signup
  -> auth trigger creates pending profile
  -> profile must be approved
  -> dashboard loads matching requests
  -> accept / reject / counteroffer
  -> accept RPC assigns request atomically
```

## 13. Development and Testing

The project has no dedicated test framework or test script. `src/TestDatabase.jsx` and `src/testSupabase.js` provide a manual browser-console database connection check:

- Queries the first five `profiles.id` values
- Logs success or Supabase errors to the browser console

These files are not mounted by `src/main.jsx` and are unused in the current application entry flow.

Recommended verification commands:

```bash
cd "/Users/legacy/development/Local Services/my-site"
npm run lint
npm run build
npm run dev
```

## 14. Security and Operational Notes

- The README contains a plaintext database password that should be removed and rotated if it is real or sensitive.
- `.env.local` contains local service credentials/configuration and is gitignored.
- Supabase RLS policies are a core security boundary and should be kept in sync with application queries.
- Worker approval is expected to be changed by a trusted admin/backend process. The worker cannot approve themselves because of the RLS policy on `approval_status = pending`.
- Service request insertion requires the authenticated customer role and a non-empty city.
- Worker request visibility depends on RLS matching city, skill, approval status, and accepted/request status.
- The Mapbox token is exposed to the browser through Vite's `VITE_*` mechanism and is therefore public/client-side; restrict it using Mapbox allowed URLs and scopes where supported.
- Realtime updates do not replace RLS: the channel can receive only data permitted to the authenticated user.
- `supabase-auth-setup.sql` assumes `profiles`, `worker_profiles`, and `service_requests` may need schema adjustments. It includes `create table if not exists` and `add column if not exists` compatibility statements for service requests.

## 15. Known Gaps and Risk Areas

- No automated unit, integration, or end-to-end test suite.
- No React Router or URL/deep-link state.
- The unauthenticated hero booking form collects data but requires account creation before submission.
- Worker matching and `area` parsing depend on comma-separated city text and exact case-insensitive city comparisons.
- Worker skill matching requires exact case-insensitive skill equality.
- Customer geolocation is required for request submission, even when the user manually entered an area.
- No database migration tool or versioned migration directory is present; setup is maintained in one SQL file.
- The SQL setup file contains DDL and RLS changes that may need to be executed/re-reviewed if tables were previously created differently.
- `README.md` is mostly the original Vite template and does not document the actual project setup.
- `dist/` and `node_modules/` are generated/local state and may not reflect source consistently until rebuilt.
- Some UI labels and success text describe feedback or matching behavior but do not add separate post-service review functionality.
- The manual database test component and test utility are not wired into the app.
- The parent-level `my-site.zip` is an untracked archive and should not be treated as source of truth.

## 16. Recent Repository History

Recent commits:

- `7cf357c maps`
- `c9d5256 login`
- `70326d8 new changes`
- `0348719 api`
- `ef5c596 schedule dates`

The remote is `https://github.com/Shriyansh-Guptaa/Local-Services.git`.

## 17. Quick Onboarding for Future Development

1. Install dependencies with `npm install`.
2. Create or verify `.env.local` with the three required Vite variables.
3. Apply `supabase-auth-setup.sql` in the Supabase SQL editor when setting up a new backend.
4. Confirm all RLS policies and worker approval procedures.
5. Run `npm run dev`.
6. Test customer signup and request submission.
7. Test worker signup and approval to `approved`.
8. Test worker matching, Realtime updates, accept, reject, and counteroffer flows.
9. Test geolocation and Mapbox behavior in a browser with location permission enabled.
10. Run `npm run lint` and `npm run build` before committing.
