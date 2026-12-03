// =========================================================
// create-checkout
// Called by the order page. Checks the order, works out the price
// FROM THE DATABASE (never trusts a price sent by the browser),
// saves the order as "awaiting payment", and returns a Stripe
// payment page link.
//
// Secrets this function needs (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY   sk_test_... while testing, sk_live_... when live
//   SITE_URL            e.g. https://your-site.netlify.app  (no slash at end)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// =========================================================
import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "");
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SITE_URL = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const STATES = ["SA", "NSW", "VIC", "QLD", "WA", "TAS", "ACT", "NT"];

function text(v: unknown, max: number, required = true): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) return null;
  return s.slice(0, max);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  if (!Deno.env.get("STRIPE_SECRET_KEY") || !SITE_URL) {
    console.error("Missing STRIPE_SECRET_KEY or SITE_URL secret");
    return json({ error: "Payments aren't set up yet. Please contact us to order." }, 500);
  }

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const o = {
    customer_name: text(b.customer_name, 100),
    email: text(b.email, 200),
    phone: text(b.phone, 30),
    address_line1: text(b.address_line1, 150),
    address_line2: text(b.address_line2, 150, false),
    suburb: text(b.suburb, 80),
    state: text(b.state, 3),
    postcode: text(b.postcode, 4),
    car_make: text(b.car_make, 60),
    car_model: text(b.car_model, 80),
    car_year: text(b.car_year, 4),
    size_id: text(b.size_id, 30),
    cover_type: text(b.cover_type, 10),
    notes: text(b.notes, 1000, false),
    logo_path: text(b.logo_path, 200, false) || null,
  };

  for (const [k, v] of Object.entries(o)) {
    if (v === null && !["logo_path"].includes(k)) return json({ error: "Please fill in all the required details." }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email!)) return json({ error: "Please check your email address." }, 400);
  if (!STATES.includes(o.state!)) return json({ error: "Please choose your state." }, 400);
  if (!/^\d{4}$/.test(o.postcode!)) return json({ error: "Please enter a 4-digit postcode." }, 400);
  if (!/^\d{4}$/.test(o.car_year!)) return json({ error: "Please enter the car's year as four digits." }, 400);
  if (!["indoor", "outdoor"].includes(o.cover_type!)) return json({ error: "Please choose indoor or outdoor." }, 400);
  if (o.logo_path && !/^uploads\/[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/.test(o.logo_path)) {
    return json({ error: "There was a problem with the logo upload. Please try again." }, 400);
  }

  const { data: size, error: sizeErr } = await supabase
    .from("sizes").select("*").eq("id", o.size_id).eq("active", true).maybeSingle();
  if (sizeErr || !size) return json({ error: "Please choose your car size." }, 400);

  const amount = o.cover_type === "indoor" ? size.indoor_price_cents : size.outdoor_price_cents;

  const { data: order, error: insErr } = await supabase
    .from("orders").insert({ ...o, amount_cents: amount }).select("id, order_number").single();
  if (insErr || !order) {
    console.error("Insert failed", insErr);
    return json({ error: "We couldn't save your order. You haven't been charged. Please try again." }, 500);
  }

  try {
    const coverName = o.cover_type === "indoor" ? "Indoor" : "Outdoor";
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: o.email!,
      client_reference_id: order.id,
      metadata: { order_id: order.id, order_number: order.order_number },
      payment_intent_data: { metadata: { order_id: order.id, order_number: order.order_number } },
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "aud",
          unit_amount: amount,
          product_data: {
            name: `${coverName} custom car cover (${size.label})`,
            description: `${o.car_year} ${o.car_make} ${o.car_model}${o.logo_path ? " · with logo" : ""}`.slice(0, 300),
          },
        },
      }],
      success_url: `${SITE_URL}/success.html?order=${encodeURIComponent(order.order_number)}`,
      cancel_url: `${SITE_URL}/order.html?cancelled=1`,
    });

    await supabase.from("orders").update({ stripe_session_id: session.id }).eq("id", order.id);
    return json({ url: session.url });
  } catch (e) {
    console.error("Stripe error", e);
    return json({ error: "We couldn't start the payment. You haven't been charged. Please try again." }, 500);
  }
});
