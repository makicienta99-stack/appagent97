# 01 — Business Model: A Profitable South Florida Cleaning Marketplace

> **Status:** research for planning, as of December 2026. Market prices come from public listings and third-party estimates, not audited data. Every number marked *assumption* is a modeling input we chose and need to check against real bookings once we have pilot data.

## 1. The use case

CleanConnect is a two-sided marketplace for the South Florida tri-county area (Miami-Dade, Broward and Palm Beach). It connects people who need cleaning with vetted independent cleaning professionals and small cleaning companies.

| Customer segment | Job to be done | Frequency | What they value most |
|---|---|---|---|
| **Homeowners and renters** | Standard, deep and move-in/move-out cleans | One-time, or recurring weekly / biweekly / monthly | Trust (background checks, reviews), easy booking, fixed price |
| **Airbnb / short-term-rental (STR) hosts** | Turnover cleaning between guests, linen changes, restocking, photo proof | Every checkout, often same-day | Reliability, fast turnaround, checklists with photos, calendar sync |
| **Landlords** | Move-out / make-ready cleans between tenants | A few times a year per unit | Fast scheduling, invoices, before/after photos |
| **Property managers** | Many units, recurring common-area and turnover work | Weekly or more | Multi-property dashboard, team assignment, monthly invoicing |
| **Real estate investors / flippers** | Post-construction and pre-listing cleans | Per project | Capacity for large jobs, fast quotes |

**Supply side:** independent cleaners and 1–10 person cleaning companies who want more steady, well-paid work without paying for ads.

**Why South Florida:** a large, dense STR market (AirDNA reports roughly 18,000–23,000 active short-term-rental listings in the city of Miami alone during 2026, and a July 2025 AirDNA-based analysis counted nearly 70,000 STR properties across the tri-county region), year-round demand with a winter peak, high move-in/move-out churn, and a bilingual (English/Spanish, plus Haitian Creole) labor pool.

## 2. Services and local pricing

Public South Florida price signals (provider-reported starting rates, so real invoices run higher):

| Signal | Value | Source |
|---|---|---|
| Miami average house-cleaning job | $158–$278 per clean (low $106, high $427) | Thumbtack cost guide |
| Miami cleaning-lady starting rate | ~$22.20/hr (Nov 2026) | Care.com |
| Miami Beach starting rate | ~$23.51/hr (Feb 2026) | Care.com |
| Fort Lauderdale housekeeping | $21.77–$28.97/hr | Care.com |
| National STR turnover | studio/1BR $50–$100; 2BR $100–$150 (some sources $80–$200); urban markets like Miami run 20–30% higher | HomeGuide, Hostfully/Uplisting guides |

**Proposed launch price list** (*assumption*; flat prices are set by home size, which customers prefer to hourly billing):

| Service | 1BR / 1BA | 2BR / 2BA | 3BR / 2BA | 4BR+ |
|---|---|---|---|---|
| Standard clean | $120 | $150 | $185 | from $230 |
| Deep clean (+ inside oven/fridge, baseboards) | $190 | $240 | $300 | from $370 |
| Move-in / move-out | $210 | $270 | $340 | from $420 |
| STR turnover (linens, restock, photo report) | $95 | $130 | $165 | from $210 |
| Post-construction | quote | quote | quote | quote |
| Add-ons | Laundry $20, inside windows $30, balcony $25, garage $40 | | | |

Recurring discounts: weekly −15%, biweekly −10%, monthly −5%. These improve retention, and retention is what drives lifetime value.

## 3. Revenue streams

1. **Commission (take rate) charged to the pro: 15%** of the job price. The pro sees the price before accepting. This is in line with or below competitors (Turno charges marketplace cleaners 5% but adds host-side fees; Handy/Angi estimates range from 15–20% to over 30%; see §8).
2. **Customer booking / trust fee: 5%** of the job price. It covers the satisfaction guarantee, payment protection and support. Members pay no booking fee.
3. **Memberships and subscriptions:**
   - **CleanConnect Plus (homeowners), $9.99/mo:** no booking fees, priority same-week booking, one free add-on per month. It pays for itself for anyone booking about twice a month.
   - **Host / PM plan, $15 per property per month:** iCal sync with Airbnb/Vrbo so turnovers are booked automatically from checkouts, photo checklists, a multi-property dashboard, monthly invoicing and backup-cleaner guarantees.
   - **Pro Boost (cleaners), $19/mo:** commission drops from 15% to 12%, plus better placement, a profile badge and instant payout.
4. **Later:** supplies and linen resale to hosts, insurance referral fees, and B2B contracts with property-management companies.

**Blended take rate: about 20% of GMV** (15% commission + 5% fee), before subscription revenue.

## 4. Unit economics per booking

Base case: an average order value (AOV) of $160 (*assumption*, between STR turnovers and standard home cleans).

| Line | Per booking | Notes |
|---|---|---|
| Customer pays | $168.00 | $160 job + $8 booking fee |
| Pro receives | $136.00 | $160 − 15% commission |
| **CleanConnect net revenue** | **$32.00** | $24 commission + $8 fee (20% of GMV) |
| Card processing | −$5.17 | 2.9% + $0.30 on $168 (Stripe standard card rate) |
| Payout to pro | −$0.59 | 0.25% + $0.25 per payout (Stripe Connect, platform-priced) |
| Trust & safety (background checks amortized, claims) | −$1.50 | *assumption* |
| Customer support | −$2.00 | *assumption*; falls with automation |
| Refunds / chargebacks / guarantee reserve | −$3.20 | 2% of GMV, *assumption* |
| Infrastructure (Supabase, Netlify, Claude API, SMS) | −$0.20 | free tiers early on, *assumption* |
| **Contribution margin** | **≈ $19.34** | **60% of net revenue, 12% of GMV** |

At an STR-turnover AOV of $130, contribution is about $14.92. At $170 it is about $20.81. Stripe Connect also charges $2 per monthly active connected account when the platform sets pricing. That is small per booking for active pros and is covered by Pro Boost revenue.

## 5. Customer lifetime value (LTV) vs. customer acquisition cost (CAC)

LTV here is **contribution margin over the customer's lifetime**, not revenue.

| Segment | Behavior (*assumptions*) | Lifetime contribution (LTV) |
|---|---|---|
| One-time homeowner | 1.6 bookings | ≈ $31 |
| Recurring homeowner | biweekly (~2.17/mo), 5% monthly churn → ~20-month life → ~43 bookings × $19.34 | ≈ $830 |
| STR host, 2 listings | ~5 turnovers/listing/mo × $14.92 + Host plan 2 × $15 at 90% margin → ≈ $176/mo; 4% monthly churn → ~25 months | ≈ $4,400 |
| **Blended** (50% one-time / 30% recurring / 20% hosts) | | **≈ $1,150** |

**CAC targets.** There is no reliable independent CAC benchmark for cleaning marketplaces. Vendor financial-model templates assume about $150 for residential cleaning, and the common rule of thumb is LTV ≥ 3× CAC.

| Channel | Target CAC (*assumption*) | Why |
|---|---|---|
| Google Search / Local Services Ads (homeowners) | $120–$200 | High intent, but competitive |
| Instagram / TikTok / Facebook (bilingual creative) | $60–$150 | Cheap reach; needs strong video |
| STR host communities, Facebook groups, property-manager outreach | $150–$400 per host | High LTV justifies direct sales |
| Referrals ($25 give / $25 get) | ~$50 | Best payback |
| Supply side (per activated pro: ads + background check + onboarding) | $60–$120 | |

With a blended CAC of about $200, **LTV:CAC ≈ 5.7×**. Payback is about 4 months for recurring homeowners and 1–2 months for hosts. The model stays healthy as long as recurring + host customers make up at least 40% of new customers. The trap is to acquire mostly one-time customers, who never pay back their CAC.

## 6. Three-year projection (base case)

Assumptions: launch in Broward and Miami-Dade, add Palm Beach in Year 2; take rate 20%; contribution per booking from §4; subscriptions at a 90% margin. Opex covers paid marketing (CAC), team, tech and G&A (insurance, legal, accounting).

| | **Year 1** | **Year 2** | **Year 3** |
|---|---|---|---|
| Completed bookings | 6,000 | 30,000 | 80,000 |
| Average order value | $160 | $165 | $170 |
| **GMV** | **$0.96M** | **$4.95M** | **$13.6M** |
| Booking net revenue (20%) | $192k | $990k | $2.72M |
| Subscription revenue | $30k | $180k | $520k |
| **Total net revenue** | **$222k** | **$1.17M** | **$3.24M** |
| Contribution (after payments, T&S, support, reserve) | $143k | $764k | $2.13M |
| Marketing | $300k | $600k | $850k |
| Team (ops, support, eng, sales) | $180k | $480k | $780k |
| Tech & tools | $20k | $50k | $100k |
| G&A (insurance, legal, accounting) | $40k | $120k | $220k |
| **EBITDA** | **≈ −$397k** | **≈ −$486k** | **≈ +$183k** |
| EBITDA margin on net revenue | — | — | ~6% |

- **Cumulative burn to break-even: about $0.9M.** The business turns profitable during Year 3, when repeat bookings make up most of volume and marketing falls as a share of revenue.
- **Conservative case** (half the bookings, same cost base minus 30%): break-even slips to Year 4 and needs about $1.4M.
- **Upside case** (one or two property-management contracts of 300+ units each): Year 3 EBITDA of $0.6M or more.

## 7. Sample investment ask and valuation

| Item | Proposal |
|---|---|
| Round | Seed (priced, or a post-money SAFE) |
| Amount | **$1.5M** |
| Valuation | **$8.5M pre-money / $10M post-money** (investors own 15%) |
| Runway | ~24 months: covers the ~$0.9M cumulative burn through break-even plus a ~$0.6M buffer for the conservative case |
| Use of funds | 45% customer and supply acquisition · 30% team (ops lead, bilingual support, one engineer) · 10% product (Stripe Connect, iCal sync, native wrapper if needed) · 10% insurance, legal, compliance · 5% reserve |
| Milestones for the next round | $5M+ annualized GMV run-rate, ≥ 45% of GMV from recurring + host customers, contribution margin ≥ 55% of net revenue, 400+ active pros |

**Valuation context.** Carta reports a 2025 median seed pre-money valuation of about $15.6M–$16M across all sectors, and a median pre-seed SAFE cap of $7.5M (for rounds under $250k), with typical pre-seed rounds around $1M at a $10M post-money cap. A pre-revenue local marketplace without an AI-product premium should price below the seed median. That puts **$8–10M post-money** in a defensible range, and traction from a pilot (e.g. $50k+ monthly GMV) would justify the upper end. At Year 3 net revenue of $3.2M and a 3–4× revenue multiple for profitable marketplaces, the company would be worth roughly $10–13M. Seed investors look for a 10× outcome, so the pitch must show a path to expanding beyond South Florida, for example to Orlando, Tampa and other STR-heavy Sun Belt metros.

## 8. Competitors

| Competitor | Model | Fees (as publicly reported) | Gap CleanConnect fills |
|---|---|---|---|
| **Turno** (formerly TurnoverBnB) | STR-cleaning marketplace + scheduling software | Marketplace cleaners pay 5% of each payment; hosts pay card/ACH processing fees (third-party reports range from 5% to 8% by card); a paid plan for non-Turno teammates is listed at about $10/property/month | STR only; national, so there is little local vetting; no homeowner or landlord segment |
| **Handy** (part of Angi) | Platform sets prices and assigns pros | No official take rate published; third-party estimates range from 15–20% to 30–40% | Pros complain about low pay; less suited to STR workflows |
| **Thumbtack** | Lead marketplace; pros pay per lead | ~$5–$25 per house-cleaning lead (third-party estimates); leads shared with several pros | Pros pay whether or not they win the job; no booking or payment protection for customers |
| **Care.com** | Directory / subscription | Pros list their rates; families pay for premium | Not built for fixed-price booking or STR turnovers |
| **Properly, TIDY** | STR operations software | Subscription / per-job | Software first; small local supply |
| **Local agencies** (franchises and independents) | Employee-based cleaning companies | Full margin | Higher prices, limited scheduling flexibility; possible supply partners |

**Positioning:** "The local, bilingual, trust-first marketplace for every kind of South Florida property, from a Coral Springs family home to a 10-unit Miami Beach STR portfolio." Fees are lower and clearer than Handy's, CleanConnect covers more segments than Turno, and pros pay only when they get paid, unlike Thumbtack.

## 9. Key risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| **Worker misclassification** | Florida's Department of Revenue applies a common-law control test, and what counts is how workers are actually treated, not the contract or a 1099. Cleaning companies have faced misclassification suits (e.g. *Reyes v. Anago Cleaning Systems*, S.D. Fla.) | Pros set their own availability and accept or decline jobs freely; no mandatory uniforms or methods; outcome-based checklists only; review with an employment lawyer before launch |
| **Disintermediation (leakage)** | Recurring customers and pros may move off-platform | Make staying worth it: satisfaction guarantee, damage coverage, instant payouts, member pricing, lower commission for loyal pros (Pro Boost) |
| **Trust & safety** (theft, damage, injury) | One incident can damage the brand | Identity and background checks, a damage-claims process, occupational accident and general liability insurance (or partners), photo check-in/out |
| **Supply quality and churn** | Bad cleans drive customer churn | Ratings, re-clean guarantee, earnings transparency, fast payouts |
| **Seasonality and hurricanes** | Winter peak; storms disrupt June–November | Storm-prep and post-storm cleanup services; flexible cancellation policy |
| **STR regulation** | Local STR rules (e.g. in Miami Beach) can shrink host supply; AirDNA shows Miami STR supply down in 2026 | Diversify across homeowner, landlord and property-manager segments |
| **Sales tax** | Florida taxes some nonresidential cleaning services; how STR units are treated needs confirmation | Confirm with a Florida CPA / DOR guidance before launch and configure Stripe Tax accordingly |
| **Payments fraud and chargebacks** | Marketplace exposure | Stripe Radar, payment held until job completion, reserve in unit economics |
| **Platform limits** | The Supabase Free plan pauses projects after a week of inactivity and caps the database at 500 MB | Fine for the MVP; budget for Supabase Pro ($25/mo) before public launch |

## Sources

- Thumbtack, *How much does house cleaning cost in Miami?* — https://www.thumbtack.com/p/house-cleaning-prices-miami
- Care.com cost pages: Miami — https://www.care.com/cost/cleaning-lady/miami-fl · Miami Beach — https://www.care.com/cost/house-cleaning/miami-beach-fl · Fort Lauderdale — https://www.care.com/cost/housekeeping/fort-lauderdale-fl
- HomeGuide, Airbnb cleaning cost — https://homeguide.com/costs/airbnb-cleaning-service-cost
- Hostfully, Airbnb cleaning fee — https://www.hostfully.com/blog/airbnb-cleaning-fee/ · Uplisting — https://www.uplisting.io/blog/airbnb-cleaning-cost-basics
- AirDNA Miami supply — https://www.airdna.co/vacation-rental-data/app/us/florida/miami/supply · Miami overview — https://www.airdna.co/city/us/florida/miami
- South Florida STR count (AirDNA data, July 2025) — https://peterzalewski.substack.com/p/nearly-70000-airbnb-type-properties
- IBISWorld, Residential Cleaning Services in the US (~$18.8B) — https://www.ibisworld.com/united-states/industry/residential-cleaning-services/6542/
- Turno help center, fees — https://intercom.help/turnoapp/en/articles/2142069-what-are-the-fees-for-using-turno · Capterra pricing — https://www.capterra.com/p/166734/Turno/pricing/ · Properly comparison — https://getproperly.com/turno-alternative
- Handy take-rate estimates — https://www.sharetribe.com/create/how-to-build-website-like-handy/ · https://www.earnifyhub.com/surveys-tasks/taskrabbit-vs-thumbtack-vs-handy-pay
- Thumbtack lead pricing — https://www.housecallpro.com/resources/what-is-thumbtack-how-it-works/ · https://pipelineon.com/blog/how-much-does-thumbtack-charge-per-lead/
- Stripe Connect pricing — https://stripe.com/connect/pricing · https://support.stripe.com/questions/monetizing-payments-with-stripe-connect
- CAC/LTV rule of thumb — https://financialmodelslab.com/blogs/kpi-metrics/residential-cleaning · https://www.zenmaid.com/magazine/marketing-numbers-you-need/
- Carta, State of Private Markets Q3 2025 — https://carta.com/data/state-of-private-markets-q3-2025-full-report · State of Pre-Seed Q2 2025 — https://carta.com/data/state-of-pre-seed-q2-2025-full-report/
- Florida DOR, employee vs. contractor — https://floridarevenue.com/taxes/taxesfees/Pages/rt_employee.aspx · *Reyes v. Anago* complaint — https://www.classaction.org/media/reyes-v-anago-cleaning-systems.pdf
- Supabase pricing and pausing — https://supabase.com/pricing · https://supabase.com/docs/guides/platform/free-project-pausing
