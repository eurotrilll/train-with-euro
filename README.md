# Train With Euro

Euro's coaching app: adaptive programs, set-by-set logging, form checks, and a coach approval queue. It installs on a phone's home screen like an app (PWA) and runs on Euro's own domain.

## How the adaptive part works

| When | What the client does | What the app does |
|---|---|---|
| First open of the day, app or landing page | **Opening animation** (about 5 seconds in the app, 3 on the landing page): the logo turns, the gym video fades in, "Welcome to Range Gang". Tap to skip. Not shown when a link or notification opens a screen. With Reduce Motion on, it only fades | Replay it at `/?intro`; timings are under `.opening` in `src/styles.css` and `public/start.html` |
| Every day | **Morning warm-up**: Euro's 10-move somatic routine (5 min), guided by his own video (each move loops its slice), with his cue, a timer that moves on by itself, and an easier version of every move; a streak, and "Do the 5-min warm-up first" before workouts | A line in the change log each time; edit moves, cues and timings in `src/lib/warmup.ts`, the video is `public/warmup/morning.mp4` |
| Opening a workout | Sees the overview first: blocks (A, B, C), each move with its video thumbnail and prescription at a glance, ⓘ for the how-to, expand for every set, equipment needed, total exercises and sets. **Start workout** | Coach sees the same screen in a phone preview (client page and Programs → Preview), with a kg/lb switch |
| Before a session | 30-second check-in: sleep, energy, soreness, time, gym/hotel/home | Builds today's version: lighter on a low day, shorter when time is short, travel swaps away from the gym, pain swaps |
| Every set | Logs weight, reps, RPE; ✓ or ✗ | A failed set opens a drop set; the weaker side sets the weight on single-arm and single-leg moves |
| Something hurts | Taps **Something hurts?** (or **Pain** if the coach turned pain tracking on) | Inside the limit: keep going. Over it: swap to a pre-approved move, or stop that move today |
| Between sets | Taps ✓ on a set | Rest timer starts from the exercise's `restSec` (in a superset, it waits until the last move); +15s or skip; buzzes when it's time |
| After the session | Rates pump, soreness and workload per muscle | Suggests next week's weights and sets; shows any new PRs |
| A run is logged | Time, distance, heart rate, effort per run or interval (pace worked out) | Runs progress on their own track: about 10% more time or one more interval when it felt easy, hold the build when it felt much harder. Low-energy days shorten runs ~20% |
| Life outside the gym | Logs pilates, yoga, climbing, swimming, boxing, MMA, dance… with minutes and Easy / Moderate / Hard | The coach sees total weekly activity (program + outside). Hidden for gym-only clients until they log something or the coach turns it on |
| Weekly check-in | Pops up on their check-in day (Sunday by default): weight, sleep, energy, stress, recovery, eating (1–5), wins, what was hard, notes. "Later" brings it back next open; a catch-up card for 2 days after | The coach sees it under **Check-ins** with the change from last week, flags (poor sleep, high stress, big drops) and who hasn't checked in, and replies; the reply shows on the client's home screen. Day or off per client |
| No signal at the gym | Keeps logging: everything saves on the phone and sends when there's signal ("Saved on this phone") | Nothing is lost; the app also opens offline with the last known program |
| Things happen | Gets a notification for the Sunday check-in (10 am their time), Euro's replies, plan changes and new programs | Gets one for check-ins, finished workouts (PRs, pain, changes to review) and form checks |
| Weekly review | | **Coach → Weekly review**: one page per client per week (check-in, training, outside activity, every change waiting), approve together and reply. Poor sleep / high stress / lots of hard outside sessions suggest a lighter week; a hard session yesterday eases today's matching muscles |
| A lift stops moving | Nothing | After 3 sessions with no new best estimated max, suggests a deload week: about 10% lighter, 1 less set |
| Last set of a lift | **Full range on every rep?** Yes / Cut some short | Range over ego: a "cut short" holds the weight next week whatever the reps say, and doesn't count as a PR. The coach sees it under "What they did" |
| A mobility move | Sees its level ("Level 1 of 3 · Find it"), taps Done, then **Hard to hold / Just right / Easy, in control** | Holds and stretches climb **Find it → Own it (end-range lift-offs) → Load it**; a move can carry its own `ladder` instead (e.g. bear crawl). Easy twice in a row suggests the next level for the rest of the program, hard twice suggests a step back; the coach approves |
| Every 8 weeks | **Mobility check**: knee to wall (each side), toe touch, deep squat, sit to stand (scored 0–10), arms up the wall, about 5 minutes. A card on the home screen for the first one and whenever it's due | Results next to last time and the first check, on the client's **Progress → Range** and on the coach's client page. Off per client in Settings |
| Back after 10+ days | Sees **"Welcome back. Your strength is still there."** on the first workout back | That session starts about 10% lighter (at least one step down on kettlebells), counts as a lighter day, and doesn't stack with a low-energy day |
| Weekly check-in, eating | Also answers **days you hit your protein** (0–7) against their **daily protein goal**: the coach's grams, or about 0.8 g per lb of their latest weight | Flags 2 or fewer protein days. For clients with a **Lose** or **Gain** weight goal only (optional, in their Settings): **weight flat 3 weeks** (4 weekly weigh-ins within ½ kg / 1 lb) with "change one thing" advice |
| Progress | **One screen, three lanes**: Strength (est. max change), Range (mobility check), Body & habits (weight trend, workouts done, warm-up streak, protein, sleep and energy averages). Each lane shows its headline number on top | |
| kg or lb | Sees every weight in their own units | One unit per client (Settings → Units). Assigning a library program converts its weights to a training client's units (a brand-new client takes the program's units instead); copying a program to another client converts; switching a client's units converts their program and logged weights. A program typed in the wrong unit: **Wrong unit?** under the program converts it, or switches the client's label |
| Sessions (Calendly) | In person 1:1 / Virtual 1:1 clients see their next session (video link, reschedule, cancel) and a **Book** button on their home screen | **Sessions** page: today, attendance to mark (**Attended / No-show**), the next 2 weeks, and bookings from unknown emails to link once. Attended sessions count toward adherence |
| Clients still in Relay | | **Dashboard**: every Relay client on one page, read live: done today, last 7 days, 4 weeks, what's next, who needs a look, who has nothing scheduled. Tap a client for their last and next 7 days with comments. Read-only |
| Progress photos | | **Progress photos** page (and a card on the Dashboard): a folder per client with front, side and back photos every 4 weeks, who's due, side-by-side compare of any two dates, notes, "OK to post?" and a reminder text to copy. Only the coach can open them |
| Clients table | | **Balance** per client (Clients table and client page): this week's working sets by movement. Flags pulling less than pushing, hamstrings light vs quads, no hamstring curls, no single-leg, no side-to-side, no rotation, each with what to add |

**Nothing changes the program until Euro approves it.** Every suggestion lands in **Coach → Approvals**, where it can be approved, edited, or declined. Today's check-in changes can apply right away (default) or wait for approval too, set per client. Locked exercises are never touched. Every change gets a dated line in the change log.

Pain tracking is **off by default** per client. Turn it on and set limits (e.g. knee ≤ 3, shoulder ≤ 2) in the client's settings.

## Checks (run on every change)

| What | Command | Covers |
|---|---|---|
| Types | `npm run typecheck` | The whole app and the worker |
| Unit tests | `npm test` | The engine, mobility, balance, units, check-ins, offline, push, crash reports |
| Browser tests | `npm run e2e` | The app in demo mode, clicked through as a client and as the coach (mobility check, workout, comeback, check-in flags, data download, units, deleting a client, Problems) |
| Database | `npm run test:db` | Every migration on a scratch Postgres (twice), then client A, client B, the coach and a signed-out visitor try what they should and shouldn't be able to do |
| All of it | `npm run check` | Types, unit tests, build and browser tests |

GitHub runs all four on every pull request (`.github/workflows/checks.yml`).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # adaptive engine tests
npm run build      # outputs dist/
```

With no Supabase keys it runs in **demo mode**: a sample client, everything saved on the device.

## Who signs in

Clients train in **Relay**, so the front page (`trainwitheuro.app`, `src/ui/Apply.tsx`) is the application form (Jotform) with links to the Relay app, not a sign-in. Euro signs in at **`trainwitheuro.app/coach`** (the small "Coach" link at the bottom of the front page). The client screens are still in the code: someone already signed in stays signed in, and invite links still work.

## Go live (one time)

1. **Supabase** → SQL Editor → paste `supabase/migrations/001_init.sql` → Run.
   The email `eurotrilll@gmail.com` becomes the coach on first sign-in; change it in that file if needed.
2. **Supabase → Authentication → URL Configuration**: set Site URL to `https://YOUR-DOMAIN` and add it to Redirect URLs.
3. **Cloudflare** → Workers & Pages → Create → Import a repository → this repo.
   - Build command: `npm run build`; deploy command: `npx wrangler deploy` (reads `wrangler.jsonc`)
   - Settings → Build → **Build variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (from Supabase → Project Settings → API), and `NODE_VERSION` = `20`. These must be *build* variables: Vite bakes them in at build time.
4. Settings → Domains & Routes → add your custom domain.

5. **Exercise library** (one time): run `supabase/migrations/002_exercise_library.sql` in the SQL Editor, and create an R2 bucket named `twe-videos` (Cloudflare → R2 → Create bucket). Demo videos upload to R2 through `worker/index.ts`; only the coach can upload.

6. **Activity outside the gym** (one time): run `supabase/migrations/003_activities.sql` in the SQL Editor.

7. **Client invites** (one time): run `supabase/migrations/004_invites.sql` in the SQL Editor. Then in **Supabase → Authentication → URL Configuration → Redirect URLs**, add `https://trainwitheuro.app/**` (with the two stars) so sign-in links can land on the invite page.
   Supabase's built-in email sender only allows a few emails an hour. For more, connect your own sender under **Authentication → Emails → SMTP Settings** (Resend, Postmark and others work). Until then, the invite link and code can be texted or DM'd from the app.

8. **Weekly check-ins** (one time): run `supabase/migrations/005_checkins.sql` in the SQL Editor.

9. **Sign-in email with a 6-digit code** (one time, recommended for the home-screen app, where tapping a link opens Safari instead):
   **Supabase → Authentication → Emails → Templates → Magic Link**, replace the message body with:
   ```html
   <h2>Sign in to Train With Euro</h2>
   <p><a href="{{ .ConfirmationURL }}">Tap here to sign in</a></p>
   <p>Or type this code in the app: <b style="font-size:22px;letter-spacing:4px">{{ .Token }}</b></p>
   <p>The link and code work once and expire soon.</p>
   ```
   Do the same in the **Confirm signup** template (first-time sign-ins use it).

10. **Continue with Google** (optional; the button only appears once this is on):
    1. **Google Cloud Console** (console.cloud.google.com) → create a project → **APIs & Services → OAuth consent screen**: External, app name "Train With Euro", your email, add `trainwitheuro.app` as an authorized domain → publish.
    2. **Credentials → Create credentials → OAuth client ID → Web application**. Under **Authorized redirect URIs** add `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (copy the exact one from Supabase's Google provider page). Create, then copy the **Client ID** and **Client secret**.
    3. **Supabase → Authentication → Sign In / Providers → Google**: turn it on, paste the Client ID and secret, Save.
    The same email signs in to the same account either way (your Gmail stays the coach).

    - **Continue with Apple** works the same way (Supabase → Providers → Apple). Apple needs a paid developer account and a secret that expires every 6 months: the coach's **Settings → Sign-in options → Set up** walks through Apple's steps and makes the secret in the browser from the .p8 key file.
11. **Notifications** (one time):
    1. Run `supabase/migrations/006_push.sql` in the SQL Editor.
    2. In the app as coach, open **Weekly review**: the **Set up notifications** card makes the key pair in your browser. In **Cloudflare → Workers & Pages → train-with-euro → Settings → Variables and Secrets → Add**, add three **Secrets**:
       - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: copy them from that card. Keep the private one secret; if it's ever lost, make new keys there (everyone then turns notifications on again). `node scripts/vapid-keys.mjs` makes a pair too.
       - `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API keys → **service_role** (secret). It stays on the server and is never sent to a phone.
    3. Redeploy (or merge anything). The hourly check-in reminder runs on its own (`triggers.crons` in `wrangler.jsonc`).
    On iPhone, notifications need the app on the home screen (Share → Add to Home Screen); the app explains this to clients.

12. **Intake** (one time): run `supabase/migrations/007_intake.sql` in the SQL Editor. New clients without a program are asked whether they've filled out the intake form (Jotform "range over ego | 2026 training intake", link in `src/lib/types.ts` → `INTAKE_FORM`); the coach matches it in Jotform, ticks "Matched" on the client page, then adds their program.
13. **Mobility check** (one time): run `supabase/migrations/008_mobility.sql` in the SQL Editor. Until then the check's card still shows, but saving says the table is missing.
14. **Safety** (one time): run `supabase/migrations/009_safety.sql` in the SQL Editor. Turns on **Delete client** (client page → Their data) and crash reports (**Problems** in the sidebar), and tightens two rules: clients can only change their own name and intake answer, and a client's phone can't write change-log lines that claim to come from the coach.
15. **Sessions with Calendly** (one time): run `supabase/migrations/010_sessions.sql` in the SQL Editor. Then in the app, **Settings → Sessions (Calendly)**:
    1. Paste the link of your in-person and your virtual Calendly event types, and **Save links**. Clients tagged **In person 1:1** get "Book in person", **Virtual 1:1** get "Book a virtual session".
    2. In Calendly: **Integrations & apps → API and webhooks → Personal access tokens → Generate new token**, paste it, **Connect Calendly** (needs Calendly Standard or higher, and the `SUPABASE_SERVICE_ROLE_KEY` secret in Cloudflare, the one notifications use). The next 90 days of bookings come in straight away; new ones, reschedules and cancellations come in as they happen, with a notification to you and the client.
16. **Relay** (one time, while clients still train there): in the app, **Dashboard → Connect Relay**, sign in with the Relay coach login, check the access goes to trainwitheuro.app and tap **Allow access**. Needs steps 11 (`SUPABASE_SERVICE_ROLE_KEY`) and 15 (`010_sessions.sql`) done. The sign-in and what was read stay on the server; clients can't see any of it. **Disconnect Relay** at the bottom of the page forgets both.
17. **Payments (Stripe)** (one time): in the app, **Settings → Payments (Stripe)**, follow the 2 steps there. Clients pay at `trainwitheuro.app/pay`; the landing page links to it once a live key is connected. Prices are in `src/lib/packs.ts`, `public/pay.html` and `public/start.html` (a test keeps them equal). There are two prices: cash or Zelle (paid to Euro directly) and card, which adds no more than the card fee, as New York requires. The in-person 10-pack can be 2 card payments of $309; the second is a Stripe subscription schedule that charges once and ends. Promo codes are made in Stripe (Product catalog → Coupons) and work when paying in full. Needs steps 11 and 15.
18. **Progress photos** (one time): run `supabase/migrations/011_photos.sql` and `012_photo_extras.sql` in the SQL Editor. **Import** on the photos page takes the file the claude.ai photo page makes ("Save all for my app"). Photos go to the same R2 bucket as the exercise videos (`twe-videos`), in a folder only the coach's sign-in can open; keep the bucket's public access **off** in Cloudflare. Folders aren't tied to app accounts, so **Delete client** doesn't remove them: use **Delete folder** on the photos page too.

Coach → Clients shows each client's week, 4-week adherence, last workout and recent pain, with anyone slipping at the top. Open a client to see **what they did** in each workout (check-in, every set, feedback, their note), or to **copy their program** to someone else or run it again from a new start date.

**Inviting clients:** Coach → Clients → **+ Invite client**. Add their name, and optionally their email, tags and a program from your library with a start date. You get a link and a code (like `7LFN-LB6A`) to text or DM, and if you added their email the app emails them the sign-in link too. They open the link, enter their email, tap the sign-in link, and land on their program: name, tags, settings and program are already set up. Pending invites stay listed until they join; copy, resend or cancel them there. Someone can also type the code on the sign-in screen.

## Program library

`programs/*.json` are built into the app: **Coach → Programs** lists them, and **Add a program** on a client page can pick one with a start date. Each client gets their own copy. The Relay programs were converted with `scripts/relay-to-twe.py` (the `.relay.txt` next to each file is the source); add a new one by saving its outline and running the script.

## Program format

Programs are JSON so Claude can write them from any log or plan. See the example in **Coach → client → Add a program**. Each exercise can carry:
`muscles` (first = primary, used for volume feedback), `equipment` (sets weight jumps), `sets`, `reps` (`"8-10"`), `load`, `rpe`, `restSec`, `tempo`, `cue`, `eachSide`,
`painAreas` + `swaps` (pain swaps, best first), `travelSwap`, `accessory` (dropped first when short on time), `warmup`, `locked`,
`kind: "cardio"` with `targetSec` / `targetM` for runs and rows (logged as time, distance, heart rate, effort). A program can carry `units` (`kg` / `lb`) and a `description`.

## Code map

- `src/lib/engine.ts`: the adaptive rules (pure functions, tested in `engine.test.ts`)
- `src/lib/adherence.ts`: who's on track, who's missing sessions (coach → Clients)
- `src/lib/actions.ts`: start/finish session, approve/decline
- `src/lib/store.ts`: Supabase + demo storage
- `src/ui/client/*`, `src/ui/coach/*`: screens
- `worker/index.ts`: video API (R2), notifications (`/api/push/*`) and the hourly check-in reminder; `worker/webpush.ts`: Web Push encryption and signing
- `worker/relay.ts`, `src/lib/relay.ts`, `src/ui/coach/RelayDashboard.tsx`: the Relay dashboard (sign-in, reading Relay's answers, the screen)
- `worker/pay.ts`, `src/lib/packs.ts`, `public/pay.html`: paying for session packs with Stripe
- `src/lib/offline.ts`: save-on-the-phone-first outbox and offline reads
- `src/ui/coach/Library.tsx`, `src/ui/ExerciseDemo.tsx`, `src/ui/MuscleMap.tsx`: exercise library, client demo view, anatomical muscle map
- `supabase/migrations/001_init.sql`: tables and row-level security (clients only see their own data)

## Next up

- AI form-check ratings and meal macro estimates (needs an Anthropic API key in a Cloudflare Pages Function)
- Retest weeks
- Group program sign-ups
