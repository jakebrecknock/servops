# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static page in `docs/` (GitHub Pages, served at jakebrecknock.com/servops, all paths relative) plus a Cloudflare Worker in `worker/` with D1 (accounts) and one Durable Object per venue (live game-night state over WebSockets). Same stack as the founder's Resume Tailor. The demo also runs entirely in the browser when the API is unreachable.

## Users

- **Bar backs and runners (crew):** on their own phone, on their feet, in a loud arena concourse or club bar, often in their first few shifts. Job: know their bar, partner and next task; count stock; get a restock without hunting down a manager.
- **Bar leads:** run one bar or stand. Same phone view, plus they can count and request for any bar they lead.
- **Warehouse:** at a desk or tablet in the stockroom. Job: see every out-of-stock in one queue, assign a runner, track it to delivered.
- **Managers (office):** laptop in the office, phone on the floor. Job: set the schedule and pars, then only handle what genuinely needs a person; read the night report.

## Product Purpose

Prep and game-day operations for arena food and beverage. Counts, restocks and an ops assistant on every crew phone, so the manager stops being the switchboard. Success: fewer calls to the manager, faster restocks, no paper counts, and a per-bar usage report at close.

## Positioning

Built for the crew on the floor across a whole building, not the back office (Yellow Dog), a single bar (BevSpot, WISK, Backbar) or generic checklists (Jolt, Connecteam). Every hand-off between bar, warehouse and runner is on record.

## Operating Context

Game nights: doors, game, close. Before doors: schedule, opening count vs par, prep checklist. During: "out" or "low" taps, runner deliveries, crew questions. After: closing count; Used = opening + delivered − closing, per bar per item. Buyers are hospitality operators (Levy, Aramark, Delaware North), not teams.

## Capabilities and Constraints

- Roles: crew, lead, warehouse, manager.
- Sign-in: office roles by emailed 6-digit code; crew by invite link or QR from a manager, name only, revocable.
- Assistant: code handles clear intents (out/low of an item, which bar, what next, facilities issues) with no AI cost. A Claude Haiku 5.5 path is built but stays off until an API key is set; until then anything unclear goes to the manager.
- Voice counts use the browser's speech recognition where available; typing always works.
- Reports are per bar and per event, never per-person performance scores.
- Legal entity: ServOps. Founders: Beacan Mottl and Jake Brecknock. Contact: helpdesk@servops.com.

## Brand Commitments

Name: ServOps. Line: "Game night, minus the chaos." Voice: plain, floor-level, specific (from the pitch deck).

## Evidence on Hand

Pitch deck (ServOps Pitch.pptx). No pilot, customers or revenue yet: never claim any. All demo data is sample data and labelled as such (Enterprise Center-style club level and concourse bars, invented crew names).

## Product Principles

1. Learnable in one shift: every crew action is one or two taps.
2. The manager sees only what needs a person.
3. Every hand-off is on record, with a time.
4. Works on a cheap phone in a loud, dim building with bad signal.
5. Honest numbers: sample data is labelled; nothing is invented about traction.

## Accessibility & Inclusion

WCAG 2.1 AA. Large tap targets for gloved, wet hands; nothing relies on sound or color alone; works one-handed.
