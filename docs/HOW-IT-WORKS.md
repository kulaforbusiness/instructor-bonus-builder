# How the bonus works — in plain words

This page explains the whole bonus, start to finish, with no maths symbols.
It's written for the teachers being scored as much as for the owner doing the
scoring. Every rule here is exactly what the software does — nothing is judged,
guessed, or decided by a person (or an AI) behind the scenes. Same month, same
settings, same numbers, every time.

---

## 1. What the bonus pays for

Two things — and they're the two things a teacher can actually influence:

1. **Do your members keep coming back?**
2. **How full do you keep the room?**

That's the whole model. It doesn't score your playlist, your class type, or how
you compare to a teacher in a totally different timeslot. Each month, everyone's
results on those two questions are put side by side, and a pot of money is
shared out among the teachers who finished above the bar.

---

## 2. Coming back (retention)

Take every member who came to at least one of **your** classes this month. Next
month, how many of them showed up at the studio again — **any class, any
teacher**?

That last part matters, so here it is in bold: **a member who comes back to a
different teacher still counts for you.** People switch classes because their
shift changed, they fancied yoga, a friend dragged them to spin. You did your
job: they're still members. You are never punished because someone you kept
happy books a different class.

If 20 of your members came this month and 16 of them came back to the studio
next month, your retention is 16 out of 20 — 80%.

---

## 3. Filling the room (capacity)

### The normal way: how full is the room?

Every class you teach has a room with a set number of spots. If 18 people come
to your 20-spot class, that class ran 90% full. Your capacity result is simply
the average of that across your classes this month.

The yardstick is **the room itself, not your own history**. If you've built
your Tuesday 6pm up over three years and it's packed every week, you score high
every month — being good for a long time keeps counting. Your past success is
never turned into a bar you have to beat.

### The optional way: against the slot's usual

Some studios rotate teachers through the same timeslots a lot. For them there's
an optional mode that asks a different question: *how does the room fill when
you teach the slot, compared to how that slot usually fills?*

- A "slot" is a specific day and time — Monday 6am. It is only ever compared
  with other Monday 6ams. Never with Friday 6am, never with 6pm prime time.
- "Usual" means the middle result (the median) for that slot over roughly the
  last six months, counting **every** teacher who taught it.
- Beat the slot's usual and you score above 1; fall short and you score below.

One honest warning, and the app enforces it: this mode is **only fair when
slots genuinely rotate**. If one teacher has taught a slot for years, the
slot's "usual" *is* them — they'd be compared against themselves and always
land around par no matter how well they do. The app detects that (it warns
when one teacher taught most of a slot's recent history) and the answer is
simple: owned slots should be scored the normal way, on room fill.

If a slot doesn't have enough history to be reliable, the studio-wide usual
stands in — and the row is marked so you can see it happened.

---

## 4. Putting everyone on one ruler

Retention is a percentage of people; room fill is a percentage of seats. You
can't add those directly any more than you can add kilograms to kilometres. So
before mixing them, each one is turned into a position on a ruler:

> On each measure, the **best result in the team this month sits at the top of
> the ruler (1)** and the **lowest sits at the bottom (0)**. Everyone else sits
> in between, exactly in proportion.

So a "0" doesn't mean you did nothing — it means you had this month's lowest
result on that measure. And a "1" means you set this month's best.

Then the two ruler positions are mixed into one score. The default mix is
**60% coming-back, 40% filling-the-room** — retention weighs more because
members who stay are what actually grows a studio. (The owner can adjust the
mix; whatever it is, it's shown on every run.)

If everyone ties on a measure — genuinely identical results — there's no ruler
to place anyone on, so everyone sits in the middle for that measure and the run
says so plainly.

---

## 5. How big the pot is

The owner picks one of two ways:

- **A fixed amount.** "The pot is $1,000 this month." Done.
- **A share of teacher pay.** "The pot is 8% of what I paid teachers this
  month." Teacher pay here means classes taught × the per-class rate, super
  included.

The percentage way comes with two safety rails:

- a **floor** (off unless the owner turns it on): the pot won't fall below a
  set dollar amount;
- a **cap** (on by default, at 10% of teacher pay): the pot never exceeds this,
  full stop. **The cap always wins** — even over the floor. If the floor is
  accidentally set above the cap, the cap decides and the app tells you.

And the rule that keeps everyone's trust: **the pot is worked out in the open,
every single run, before anyone's share.** The app shows the working like a
receipt. For example:

> Total teacher pay this month: $2,000. Raw pot: 20% = $400. Floor $500:
> applied. Cap 10% of pay = $200: applied — the cap is the hard outer bound.
> **Final pot: $200.**

A percentage that silently turns into a bill is how trust dies. So it never is
silent.

---

## 6. Who shares the pot

Every eligible teacher's score is lined up, and **the bar is set at the middle
of the team** (the median score). The owner can instead set a fixed bar, but
the middle-of-the-team bar is the default.

Then:

- **Finish above the bar** → you get a slice, sized by **how far above the bar
  you finished**. Clear it by a lot, get a lot; clear it by a whisker, get a
  sliver.
- **Finish at or below the bar** → no bonus this month. You stay in the table,
  your numbers stay visible — but the below-bar results don't water down the
  pot for those above it.

Why have a bar at all? Because without one, the pot smears across everybody and
becomes a small pay rise for existing work. With the bar, it's a bonus for
beating the team's middle — something you can actually aim at.

Three promises about the sharing:

1. **The slices always add up to the pot, to the cent.** Never a cent more or
   less.
2. **The teacher exactly at the middle gets nothing above the bar** — the bar
   is theirs to beat next month.
3. **If nobody finishes above the bar** (say, everyone ties), the pot is simply
   **not paid out**, and the app says so loudly. It's never quietly split — a
   bonus the data didn't earn is a raise wearing a costume.

---

## 7. Safety nets — when the numbers can't be trusted

Small numbers lie. Eight members, one of whom skips a month, swings a retention
rate by 12 points — that's noise, not performance. So the model has guardrails,
and everything they do is shown, never hidden:

| What you might see | What it means |
|---|---|
| **Member floor** | You taught fewer than 15 distinct members this month, so your retention is too noisy to pay on. By default you're left out of this month's pot (still shown in the table, still flagged — never hidden). The owner can soften this to "flag only". |
| **Too few classes** | You taught fewer classes than the minimum (default 3) — same idea, too little data to score fairly. |
| **Capacity data looks wrong — stop** | The room capacities coming from the booking system look like one blanket number for every class type, or lots of classes are missing a capacity. Fill scores are meaningless against wrong room sizes, so the app tells the owner to fix the data before trusting the run. |
| **Owned slot warning** | (Optional slot-history mode only.) One teacher taught most of a slot's recent history, so they'd be their own yardstick. Score owned slots on room fill instead. |
| **Thin slot history** | (Slot-history mode only.) A slot didn't have enough past classes, so the studio-wide usual stood in for it. |
| **No members recorded** | No attendance was recorded against your classes, so retention couldn't be measured — the score leans on capacity alone and says so. |

---

## 8. One month, worked end-to-end

Four teachers. Every room seats 20. The pot is a fixed **$1,000**. (These are
the exact numbers the software's own test suite checks itself against.)

| Teacher | Average room fill | Members this month | Back next month | Retention |
|---|---|---|---|---|
| Maya | 90% | 20 | 16 | 80% |
| Tom | 50% | 15 | 9 | 60% |
| Priya | 70% | 20 | 8 | 40% |
| Sam | 30% | 10 | 2 | 20% |

**The rulers.** On retention, Maya's 80% is the month's best (top of the
ruler), Sam's 20% the lowest (bottom). Tom's 60% sits two-thirds of the way up;
Priya's 40% one-third. On fill, Maya's 90% is best and Sam's 30% lowest — Tom
sits one-third up, Priya two-thirds.

**The mix (60% retention / 40% fill).**

- Maya: top of both rulers → **1.00**
- Tom: 60% of two-thirds + 40% of one-third → **0.53**
- Priya: 60% of one-third + 40% of two-thirds → **0.47**
- Sam: bottom of both → **0.00**

**The bar.** The middle of 1.00, 0.53, 0.47 and 0.00 is **0.50** (halfway
between the two middle scores).

**The shares.** Maya finished 0.50 above the bar. Tom squeaked over by about
0.03. Priya and Sam finished below — no slice, and no watering-down of the
others'. Maya's distance above the bar is fifteen times Tom's, so the pot
splits fifteen-to-one:

| Teacher | Above the bar by | Bonus |
|---|---|---|
| Maya | 0.50 | **$937.50** |
| Tom | 0.03 | **$62.50** |
| Priya | — | $0 |
| Sam | — | $0 |

$937.50 + $62.50 = **$1,000.00** — the pot, to the cent.

And in the app, every one of these rows has a **Why** button that spells out
this same story for that teacher: their members, their fill, their ruler
positions, the bar, their distance above it, and their slice.

---

## For the curious: the same model in symbols

Everything above, compressed. `w_r + w_c = 1` (default 0.6 / 0.4).

```
Retention(i)   = members of i who returned next month ÷ members of i this month
Capacity(i)    = mean(attendance ÷ room capacity)                    [default]
               = mean(fill ÷ slot's trailing median fill)            [optional mode]

norm(x)        = (x − cohort min) ÷ (cohort max − cohort min)        [0.5 for all if max = min]
Score(i)       = w_r × norm(Retention(i)) + w_c × norm(Capacity(i))

Pool           = min( max(raw, floor if on), cap if on )
                 where raw = fixed $  or  Joe% × Σ(classes × (rate + super))

Bar            = median of eligible Scores   (or a fixed value)
Eligible(i)    = max(0, Score(i) − Bar)
Bonus(i)       = Pool × Eligible(i) ÷ Σ Eligible                     [cent-exact]
```

Guardrails: instructors under 15 distinct members (or under 3 classes) are
flagged and, by default, excluded from the pot. Room capacities are audited
every run (blanket values and missing capacities stop the run visibly). In the
optional slot-history mode, a slot is a day+time (Mon 06:00 ≠ Fri 06:00),
baselines are medians pooled across every teacher of that slot, and slots
dominated by one teacher trigger an ownership warning.
