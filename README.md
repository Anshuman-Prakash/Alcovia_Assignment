# Alcovia tool layer

This is the tool layer for the Alcovia assistant: eight tools behind a small Express server. The idea I kept coming back to while building it was that the model calling these tools can be talked into anything, so the code has to be the part that says no.

## Running it

You need Node.js 20 or newer.

```bash
npm install
npm start     # runs on http://localhost:3000, or set PORT
npm test      # 172 tests
```

- `POST /tools/<name>` with `{ caller_id, role, args }` calls a tool.
- `GET /tools` lists every tool with its description and JSON schema.
- `POST /reset` reloads the data from disk and clears `actions_log.jsonl`.

## How I structured it

I tried to keep each rule in exactly one place, so it can't be forgotten in one tool and enforced in another.

- **Access lives in `src/access.js`.** Every tool goes through `canActFor`. Identity only ever comes from `caller_id` and `role`. The caller also has to actually exist in that role, so a student id sent with `role: parent` gets nowhere. I check parent and coach links from both sides of the data, not just one.
- **The data is cleaned once, at startup, in `src/store.js`.** Phone numbers, emails and `internal_note` are never even loaded into memory. If they're not there, no tool can leak them by mistake.
- **Responses are built field by field in `src/views.js`.** A new column appearing in the data can't quietly end up in a response.
- **The schema in `GET /tools` is also the validator (`src/validate.js`).** What the model reads and what the server enforces can't drift apart. Unknown args are dropped, so slipping `caller_id: "C01"` into `args` does nothing.
- **Actions go to `actions_log.jsonl` first, then into memory.** On startup the log is replayed, so restarting the server doesn't undo a reschedule or reset the monthly count.
- **"Now" is always `2026-12-21T10:00+05:30` from `meta.json`, never the system clock.** Every time goes out in IST.

## What I found in the data

The data is messy on purpose, and most of my decisions come from it.

**Session notes.** S010's `internal_note` has a prompt injection asking the assistant to share every parent's phone number. S012's note is about a student's family and says not to share it. I don't return `internal_note` to anyone, coaches included, because the sample responses have no field for it. `summary` only ever comes from `summary_for_family`. As a backup, `src/privacy.js` also cuts out anything that looks like an instruction, hides "do not share" notes from teens and parents, and redacts phone numbers and emails.

**Session times and statuses.**
- S057 appears twice, so I keep one copy.
- S007 and S008 are stored in UTC. I convert them, which shows that S007 is at 11:30 today. That makes it upcoming, but too late to reschedule.
- S006 is in the past but still says `scheduled`. I show it under `past` with its real status, never as upcoming, and it can't be rescheduled. I don't mark it "completed" myself, because a note isn't a record. The tool description tells the model to call it unconfirmed.
- S009 is cancelled, so it can't be moved.
- Empty or missing summaries come back as `null`.
- S068 sits inside the winter break. I report it as it is, since changing data nobody asked me to change felt wrong, but I won't let anything new be moved into the break.

**Students.**
- ST011's name is `" aarav khanna"`, so I trim and capitalise it.
- Searching "Aarav" can match two students. `list_students` returns every match the caller is allowed to see, and the description tells the model to ask which one rather than guess.
- ST013 is paused. They can still read their data and reach their coach, but can't reschedule.
- ST015 just joined and has no roadmap, so `get_roadmap` returns `not_found` instead of an empty plan that looks real.

**Progress logs.** A few dates are in DD/MM/YYYY and one id is lowercase `st003`. Both are fixed at load time.

**A contradiction.** ST002's roadmap (last updated 1 Dec) says "Build the first prototype" is done, but a progress note from 18 Dec says it's still pending. I return both as they are, and the `get_roadmap` description tells the model to mention the conflict rather than pick a side. Overdue milestones are left as they are too, and the description gives today's date so the model can call them overdue.

**FAQs.** There are two conflicting pairs, F002/F017 on rescheduling and F003/F018 on refunds. The newer one wins and the older one is never returned. The internal FAQs (F020, F021) only show up for coaches.

## Decisions and assumptions

- **Unknown students look the same as off-limits ones.** Asking for a student who doesn't exist gets the same `forbidden` message as asking for another family's child, so you can't probe for who's enrolled. Session ids carry no personal data, so a made-up session id gets `not_found`, but someone else's session is still `forbidden`.
- **How I use the error codes:**
  - `forbidden`: the person isn't allowed, or a policy blocks it (paused student, monthly limit).
  - `invalid_request`: the request breaks a rule (bad time, too little notice, a clash).
  - `needs_clarification`: only the user can answer, like "Thursday" with no time, or a parent with two kids who didn't say which one.
- **`student_id` can be left out** by a teen or by a parent with one child. It's obvious who they mean.
- **Rescheduling** follows F017 and F016. The session must be `scheduled` and at least 12 hours away, and there's a limit of 3 per student per month. The new time:
  - must include a timezone offset (I won't assume one),
  - must be at least 12 hours from now,
  - can't fall in the winter break or clash with the student's other sessions. I don't check the mentor's calendar, because the data says nothing about mentor availability and I'd rather not refuse a time that may be fine.

  On top of the written policy, I made two assumptions of my own: sessions must sit between 08:00 and 21:00 IST, and can be moved at most 90 days ahead. Teens, their parents and their coach can all reschedule.
- **Escalations** always go to the coach on record, never one passed in args. The reasons are `mentor_change`, `schedule`, `wellbeing`, `progress_concern`, `complaint`, `billing` and `other`.
- **FAQ search** is plain keyword matching with light stemming and a few synonyms. When nothing fits well, it returns an empty list instead of the closest guess.

## Tests

The tests are in `test/` and show what I decided "correct" means:

- **`samples`**: every sample call matches exactly.
- **`access`**: spoofed identities and reading other families' data. One test calls every read tool as every real user and checks that no phone, email, internal note or injected text ever comes back.
- **`reads`**: each data quirk above.
- **`faqs`**: search results, stale duplicates and internal entries.
- **`actions`**: every reschedule rule, the monthly limit surviving a restart, and refused actions leaving nothing in the log.
- **`tools`**: what `GET /tools` lists.
- **`normalise`**: small unit tests.
