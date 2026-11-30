# TripSync test plan

Run these by hand after running the migration and changing the auth settings in the README. Use two test accounts (A and B) so you can check that accounts can't see each other's data. Write Pass or Fail and the date next to each one.

## Authentication

| # | Steps | Expected |
|---|---|---|
| A1 | Sign up with a new email and a strong password | "We emailed you a verification code" and the code screen opens |
| A2 | Sign up with an empty field, a bad email, a 7-character password, a weak password, or passwords that don't match | A clear error for each, nothing is sent |
| A3 | Sign up without ticking Terms | "Please accept the Terms of Service…" |
| A4 | Sign up again with an email that already has an account | "An account with this email already exists" |
| A5 | Enter a wrong code, then a letter-only code | "That code is wrong or has expired" / "Enter the 6-digit code" |
| A6 | Press Resend code | Button counts down from 60s, a new email arrives |
| A7 | Enter the right code | "Email verified! You can now log in." with the email filled in |
| A8 | Refresh the page while on the code screen | Code screen is still there |
| A9 | Log in before verifying | Code screen opens with "Please confirm your email first" |
| A10 | Log in with a wrong password | "Wrong email or password" |
| A11 | Log in with the right password | Goes to the Overview |
| A12 | Open `index/index.html` while logged in | Goes straight to the Overview |
| A13 | Log in with Remember me unticked, close the browser, open the app | Asked to log in again |
| A14 | Log out, then press the browser Back button | Login page, not the dashboard |
| A15 | Open any dashboard page in a private window | Sent to the login page |
| A16 | Forgot password with an empty email | "Type your email in the Login form first" |
| A17 | Forgot password with your email, open the link | Reset page shows the form |
| A18 | On the reset page, try a weak password, then mismatched passwords | Same errors as sign up |
| A19 | Save a strong new password | "Password updated!" then the login page, new password works |
| A20 | Open the reset link a second time, or open `reset-password.html` directly | "This reset link is invalid or has expired" |
| A21 | Terms of Service and Privacy Policy links | Each opens its page in a new tab |
| A22 | Google/Facebook/Apple buttons with `OAUTH_PROVIDERS = []` | Buttons and "or continue with" are hidden |

## Trips

| # | Steps | Expected |
|---|---|---|
| T1 | Plan a trip starting next week | Saved, shows as Planning |
| T2 | Try to pick yesterday as the start date | Date picker blocks it; typing it gives "can't start in the past" |
| T3 | End date before start date | Error |
| T4 | A trip whose dates overlap another trip | "These dates overlap …" |
| T5 | Plan a trip starting today | Shows as Ongoing |
| T6 | Edit an ongoing trip (change its name) | Saves, the past start date is kept |
| T7 | Shorten a trip that has plans on the last day | Warning with the counts; Save anyway keeps them as "Outside trip dates" |
| T8 | Delete a trip | Gone from lists; Deleted tab appears |
| T9 | Restore it from the Deleted tab | Back in the list |
| T10 | Search, each filter, each sort | List updates and counts are right |
| T11 | Travelers 0 or 100, a trip longer than 60 days, cover link without http | Error for each |
| T12 | Overview: press 🎲 Surprise me, a destination card, and a Popular chip | Trip form opens with the destination filled in |

## Itinerary

| # | Steps | Expected |
|---|---|---|
| I1 | Add a plan with only a title | Shows under "Anytime" on the chosen day |
| I2 | Add a plan with an end time before the start | Error |
| I3 | Add two plans with overlapping times | "⚠ overlaps …" on the later one and in the toast |
| I4 | Edit a plan and move it to another day | Moves, stays after refresh |
| I5 | Delete a plan | Gone after refresh |
| I6 | On an ongoing trip | Today's card is highlighted, the current plan shows "Now" |
| I7 | Plans outside the trip dates (after T7) | Shown in a dashed "Outside trip dates" card; editing lets you pick a trip day |

## Where to go and maps

| # | Steps | Expected |
|---|---|---|
| W1 | Open Where to go for a trip | Map with numbered pins matching the numbered cards |
| W2 | Set your stay, switch to My location and City center, change 2/5/10 km | List and pins update each time |
| W3 | Press ＋ Itinerary | Day picker opens; today (or the first day) is picked; past days are greyed out |
| W4 | Pick Day 2, set 2:00–4:00 PM, add | Toast names the day; the plan is on Day 2 in Itinerary |
| W5 | Press ♡ then ♡ again | Saved, then removed; Saved page matches |
| W6 | Press ⤢ on the Where to go map and on the Overview map | Map fills the screen; scroll-zoom works; ✕ or Esc closes it and the map redraws properly |
| W7 | Do W6 on a phone | Map fills the whole screen; pinch zoom works |
| W8 | Turn off Wi-Fi and reload Where to go | "Couldn't load places" message, no crash |

## Saved, checklist, security

| # | Steps | Expected |
|---|---|---|
| S1 | Save a destination on the Overview, open Saved | It's there; Plan a trip opens the form |
| S2 | Remove it on Saved | Heart is empty on the Overview |
| S3 | Checklist: add, tick, untick and remove items | Count and bar update and stay after refresh |
| S4 | Log in as B | None of A's trips, plans, stays or saved places appear |
| S5 | In the browser console as B, try `supabaseClient.from('itinerary_items').insert({ trip_id: '<A trip id>', user_id: '<B id>', title: 'x', item_date: '2030-01-01' })` | Row-level security error |
| S6 | In the console, try inserting a trip with a past start date | "A trip can't start in the past." |

## Full trip-planning scenario

| # | Steps | Expected |
|---|---|---|
| P1 | Trips → Plan a new trip: 4 days, a note | Opens Itinerary with 4 day cards |
| P2 | Add stay Hotel One for Day 1–2 (check-out Day 3) | Listed with 2 nights; warning about the uncovered nights |
| P3 | Add stay Hotel Two from Day 3, check-out the day after the trip | No more warning. Day 1 "Check in to Hotel One", Day 2 "Staying at Hotel One", Day 3 "Check out of Hotel One → 🗺 Directions → Check in to Hotel Two", Day 4 "Staying at Hotel Two" |
| P4 | Try a stay overlapping Hotel One, one with check-out = check-in, one outside the trip, one without dates | Each is blocked with a clear message |
| P5 | Add activities on each day; try the same place twice on one day | Saved; the duplicate is blocked |
| P6 | Move an untimed activity with ↑/↓ and refresh; try moving a 2 PM activity above a 10 AM one | New order stays; the second is blocked with "Change the start time instead" |
| P7 | Day 2 → 🗺 Directions | Numbered pins: Hotel One, each activity, Hotel One; a list of legs; km and time marked as an estimate; Google Maps and Public transport links |
| P8 | Switch leg, then Walk / Bike / Drive; press 🗺 on Day 3's hotel change and on a Day 4 activity | Route and links update; hotel change opens Hotel One → Hotel Two; the activity opens the leg that ends there |
| P9 | Timeline tab | Everything in time order across all days |
| P10 | Where to Go → Restaurants → ＋ Itinerary on one → pick Day 3 | Modal asks for trip and day; the restaurant appears on Day 3 in Itinerary |
| P11 | Add the same restaurant to Day 3 again | Day 3 says "already added" and adding is blocked |
| P12 | Where to Go → Attractions → ♡ one; open Saved | It's under Attractions; search finds it; "Add to a trip" asks for the day |
| P13 | Saved → Add travel idea | Shows under Ideas |
| P14 | Refresh every page | Everything is still there and the same trip is selected |
| P15 | Try to shorten the trip so a stay no longer fits | Blocked: "Change or delete that stay in Itinerary first" |
| P16 | Delete Hotel One | Day 1–2 show "No stay booked" |
| P17 | Log out and open Itinerary | Sent to the login page |
| P18 | As account B, in the console: `supabaseClient.from('accommodations').insert({ user_id: '<B id>', trip_id: '<A trip id>', name: 'x', check_in: '2030-01-01', check_out: '2030-01-02' })` | Row-level security error |
