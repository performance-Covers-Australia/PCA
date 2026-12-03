# Setting up your new website

Follow these parts **in order**. Don't skip ahead. Each part needs the one before it.

> **Golden rule:** secret keys (anything starting `sk_`, `whsec_`, `re_`, or the
> Supabase "service_role" key) only ever get pasted into **Supabase → Edge Functions → Secrets**.
> Never into a website file, an email, a text message or a chat.

---

## What's in this folder

| File | What it is |
|---|---|
| `site/` | **The website itself**: this is the folder you upload to Netlify |
| `site/index.html` | Home page |
| `site/order.html` | Order page (car, size, indoor/outdoor, logo, details) |
| `site/success.html` | "Thank you" page after payment |
| `site/admin.html` | Your orders page (at `/admin`), with email login link |
| `site/css/styles.css` | Colours and look. Brand colours are at the very top. |
| `site/js/config.js` | The **only** file you edit: two Supabase values go here |
| `supabase/schema.sql` | Sets up your database (paste into Supabase once) |
| `supabase/functions/…` | Two small programs: one starts a payment, one handles "payment done" + emails |

---

## Part 1: Supabase (your database)

1. Go to **supabase.com** → **Start your project** → sign up with your business email.
2. Click **New project**. Name: `performance-covers`. Region: **Sydney**.
   Create a strong database password and save it somewhere safe.
3. Wait ~2 minutes for it to finish setting up.
4. Left menu → **SQL Editor** → **New query**. Open `supabase/schema.sql`, copy **everything**,
   paste it in, click **Run**. You should see "Success".
5. Left menu → **Authentication** → **Users** → **Add user** → **Send invitation** →
   enter `perfromanceproductsaus@gmail.com`. (Only invited people can log in to `/admin`.)
6. **Authentication** → **Sign In / Providers**: turn **off** "Allow new users to sign up".
7. Copy your two public values: **Project Settings** → **API** (or "Data API"):
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **anon / public** key (long text starting `eyJ…`, or `sb_publishable_…`)

   Open `site/js/config.js` and replace the two `PASTE_…` placeholders with them. *(Or send them
   to Claude and Claude will do it. These two are safe to share.)*

---

## Part 2: Put the site online (Netlify)

1. Go to **app.netlify.com** and sign up with your business email.
2. Go to **app.netlify.com/drop**.
3. Drag the **`site` folder** (inside `PCA`) onto the page. Only that folder, not the whole `PCA` folder. It uploads and gives you a web address
   like `https://something-random.netlify.app`.
4. **Site configuration** → **Change site name** → e.g. `performancecovers-au`.
5. Write down your web address. This is your **SITE_URL** (no slash at the end).
6. Back in **Supabase** → **Authentication** → **URL Configuration**:
   - **Site URL:** your web address
   - **Redirect URLs:** add `https://YOUR-ADDRESS/admin` and `https://YOUR-ADDRESS/admin.html`

*Any time a file changes, drag the `site` folder onto the site's **Deploys** page again to update it.
(Later we can connect GitHub so this happens automatically.)*

---

## Part 3: Stripe in TEST mode

Test mode uses fake card numbers. **No real money moves.**

1. Go to **stripe.com** → sign up. You can skip the business details for now.
2. Make sure the **Test mode** switch (top right) is **ON**.
3. **Developers** → **API keys** → copy the **Secret key** (`sk_test_…`).
4. **Supabase** → **Edge Functions** → **Secrets** → add:

   | Name | Value |
   |---|---|
   | `STRIPE_SECRET_KEY` | `sk_test_…` |
   | `SITE_URL` | your Netlify address |
   | `OWNER_EMAIL` | `perfromanceproductsaus@gmail.com` |

5. **Supabase** → **Edge Functions** → **Deploy a new function** → **Via Editor**:
   - Name it exactly **`create-checkout`**. Delete the sample code, paste in all of
     `supabase/functions/create-checkout/index.ts`, click **Deploy**.
   - Do it again with the name **`stripe-webhook`** and `supabase/functions/stripe-webhook/index.ts`.
   - Open **stripe-webhook** → **Details**/settings → turn **OFF** "Enforce JWT Verification" → save.
6. **Stripe** (still in Test mode) → **Developers** → **Webhooks** → **Add endpoint**:
   - Endpoint URL: `https://YOUR-PROJECT.supabase.co/functions/v1/stripe-webhook`
   - Events: **checkout.session.completed**
   - Save, then click **Reveal** under **Signing secret** and copy it (`whsec_…`).
7. **Supabase** → **Edge Functions** → **Secrets** → add `STRIPE_WEBHOOK_SECRET` = that `whsec_…`.

### Prove it works

1. Visit your site → **Order now** → fill it in (use your own email).
2. Pay with the test card **4242 4242 4242 4242**, any future expiry date, any 3-digit CVC.
3. You should land on the **Thank you** page.
4. Go to `/admin`, log in with the email link. The order should show as **New (paid)**.

If it shows as **Unpaid**, the webhook isn't working: stop and ask Claude.
*(Emails won't arrive yet. That's Part 5.)*

---

## Part 4: Domain name

1. In **Netlify** → your site → **Domain management** → **Add a domain** → search for and buy it
   (e.g. `performancecovers.com.au`). *`.com.au` needs your ABN; some registrars like
   VentraIP or Crazy Domains are often easier for `.com.au`. Ask Claude if you go that way.*
2. Wait for **HTTPS** to show as active (can take up to a day).
3. Update the **`SITE_URL`** secret in Supabase and the **Site URL / Redirect URLs** in
   Supabase Authentication to the new domain.

---

## Part 5: Resend (order emails)

1. Go to **resend.com** → sign up with your business email.
2. **Domains** → **Add domain** → your new domain. Resend shows a few DNS records.
3. **Netlify** → **Domains** → your domain → **DNS settings** → add each record exactly as
   Resend shows it. Back in Resend click **Verify** (can take a few hours).
4. **API Keys** → **Create API key** (permission: *Sending access*) → copy it (`re_…`).
5. **Supabase** → **Edge Functions** → **Secrets** → add:

   | Name | Value |
   |---|---|
   | `RESEND_API_KEY` | `re_…` |
   | `EMAIL_FROM` | `Performance Covers Australia <orders@YOURDOMAIN>` |

6. Place another test order. You and the "customer" should both get emails marked **TEST MODE**.

---

## Part 6: Set your real prices

`/admin` → **Prices** tab. The starting prices are **made up**. Change every one, then
click **Save prices**.

---

## Part 7: Go LIVE with Stripe ⚠️ real money from here

Only do this once Parts 3–6 all work.

1. **Stripe** → **Activate payments**: enter ABN, business details and bank account.
2. Turn **Test mode OFF**.
3. **Developers** → **API keys** → copy the **live** secret key (`sk_live_…`).
4. **Developers** → **Webhooks** → **Add endpoint** *again* (live mode has its own list):
   same URL, same event (**checkout.session.completed**). Copy the **new** `whsec_…`.
5. **Supabase** → **Edge Functions** → **Secrets** → **edit** (replace):
   - `STRIPE_SECRET_KEY` → `sk_live_…`
   - `STRIPE_WEBHOOK_SECRET` → the **new live** `whsec_…`
6. Place one real order with your own card, check it shows as paid on `/admin`, then
   refund it in **Stripe** → **Payments** (Stripe keeps its small fee on refunds).

**Refunds and cancellations** are always done in Stripe. Changing an order to "Cancelled"
on the admin page does **not** refund the customer.
