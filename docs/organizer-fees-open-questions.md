# /organizer-fees: open questions (moved out of the page source)

These two notes were HTML comments in `organizer-fees.html`, readable by anyone in view-source. They are internal
working notes, so they now live here (`docs/` is not deployed). Wording is unchanged. `tests/organizer-fees.test.cjs`
checks they stay recorded here; `tests/no-internal-notes-shipped.test.cjs` keeps them out of shipped pages.

## Section 3, after "The same rule is in the Ticket Terms ... and the Terms of Service."

OPEN FOR GROK (mechanics, no code or Stripe setting changed here): today refunds are issued from KEEPITIL's platform account and, by Stripe's defaults on a destination charge, KEEPITIL pays the refund while the organizer keeps the transferred funds unless reverse_transfer=true is set on the refund; dispute amounts and fees are debited from the platform. Deducting from payouts needs reverse_transfer on refunds and a way to recover dispute losses, fees and Connect charges from the organizer's balance. Whether Stripe's Connect per-account and per-payout fees apply to Express accounts is not stated on stripe.com/connect/pricing.

## Section 4, before "5. KEEPITIL's rules"

OPEN FOR GROK: whether paid KEEPITIL competition entry fees (Create / challenge entries, paid through Stripe) fall under Stripe's gambling and prize-games category (contests, games of skill with a prize, entry fees promising a prize). Not decided here; needs Stripe or counsel.
