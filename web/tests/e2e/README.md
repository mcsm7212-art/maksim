# End-to-end test: sign-up and booking flow

Runs the real site against a small local Supabase stand-in (Postgres, GoTrue auth, PostgREST, Mailpit for emails).

What it checks, in a browser:
1. Company owner signs in with an email code, registers a company, creates a technician invite.
2. Technician opens the invite and creates a profile; a solo pro registers with a license.
3. Client sends "Request a visit" to the company; the office assigns the technician; the client sees who is coming.
4. Client books the solo pro for a time slot; the pro confirms, starts and finishes the job; the job counter goes up.
5. Client posts a five-skill review; the pro rates the client, which publishes the review; the pro replies.
Also: an admin approves the company and pros with buttons, the pro edits the profile, client and pro chat.

Quick start: `bash tests/e2e/local-stack.sh /tmp/nf` starts everything below and applies the migrations.

Setup used (Docker, host network): `supabase/postgres` on 5432, `supabase/gotrue` on 9999, `postgrest/postgrest` on 3001,
`axllent/mailpit` (SMTP 54325, API 54324), `supabase/storage-api` on 5000 (file backend), and `node gateway.cjs` on 54321 (routes `/auth/v1`, `/rest/v1`, `/storage/v1`, adds CORS).
Apply the migrations (0002 as `supabase_admin`). Then build the site with `NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321` and the anon key, start it on port 3100 and run
`IMG_DIR=<folder with face.jpg, w1.jpg, w2.jpg> node signup-flow.cjs`. It also uploads an avatar, work photos and before/after job photos. The test wipes all users and data in that local database first. Never point it at the real project.

Full-height photo step: set `ROOM_IMG` to a photo of a standing person (head to shoes), for example one of the 20 test
photos from `Full_Body_20.pdf` (`pdfimages -j Full_Body_20.pdf person`). The browser downloads the cut-out model from
storage.googleapis.com; to use a local copy set `MP_MODEL=<path to selfie_multiclass_256x256.tflite>`. Without `ROOM_IMG`
the step is skipped and the run says so.

Calendar import step: run `node fake-calendar.cjs` (serves a busy block tomorrow 8–12) and start the site with
`NOVAFIDES_TEST_ICS_PREFIX=http://127.0.0.1:54398/` so the local calendar is accepted. Never set that variable in production.

Same-name sign-up: `node same-name.cjs` registers two waiting pros and two waiting companies with the same name
(they must get different page addresses) and checks that accents are dropped from the address (José Peña → jose-pena).
It also checks what the pro dashboard says about who can see the page (waiting, not approved, verified; taking jobs or
paused) and the $1,000 rule on /join. It does not wipe the database and can run after `signup-flow.cjs`.

Slow first visit: `node hydration-slow.cjs` opens eight pages in a fresh phone-sized browser while the small file of the
error page arrives late (as on a slow phone network) and checks that no page throws React error #418 and is drawn again
from scratch. One of them, a short address with no such pro (`/zz-not-real`), is always drawn by the browser: when a page
calls `notFound()`, Next 15.5 sends an empty page (the live site too), so that one passes when the "not found" text shows
without a hydration error; an address no page matches (`/zz/not/real`) is drawn on the server and checked like the rest. It guards the build-time React fix in `scripts/react-replay-fix.cjs` (`node scripts/react-replay-fix.cjs
<file>` checks the patch on one React file).

Today with no signal: `node today-offline.cjs` (production build only: the service worker that shows the "No connection"
page registers only there). A pro's Today keeps today's and tomorrow's confirmed visits and the job under way on the phone;
with the browser offline, any page shows them: time, job, the client's first name and initial, address, notes, a Call
button for the phone the client gave (only the booking's last "📞" line) and directions, in the pro's language. It checks
that requests, later visits and other pros' visits are not kept, that notes are shown as text, that the job under way
still shows after midnight and two days later, that the list fits 320 px, that it is shown only to the pro signed in on
that browser, and that it is forgotten on sign-out (an open "No connection" page too), when the sign-in ends (also with
no signal), when a client or another pro signs in, and after 3 days. It does not wipe the database.
