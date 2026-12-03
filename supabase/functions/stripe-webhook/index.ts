// =========================================================
// stripe-webhook
// Stripe calls this when a customer finishes paying. It checks the
// message really came from Stripe, marks the order as PAID, and sends
// two emails: a confirmation to the customer and an alert to you.
//
// IMPORTANT: turn OFF "Enforce JWT verification" for this function
// (Stripe can't log in to Supabase).
//
// Secrets this function needs (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY       sk_test_... / sk_live_...
//   STRIPE_WEBHOOK_SECRET   whsec_...  (different for test and live!)
//   RESEND_API_KEY          re_...
//   EMAIL_FROM              e.g. Performance Covers Australia <orders@yourdomain.com.au>
//   OWNER_EMAIL             the inbox that gets new-order alerts
//   SITE_URL                e.g. https://your-site.netlify.app
// =========================================================
import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "");
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const env = (k: string) => Deno.env.get(k) ?? "";
const SITE_URL = env("SITE_URL").replace(/\/+$/, "");

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const aud = (cents: number) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);

async function sendEmail(to: string, subject: string, html: string, replyTo?: string) {
  if (!env("RESEND_API_KEY") || !env("EMAIL_FROM")) {
    console.warn("Email not sent: RESEND_API_KEY or EMAIL_FROM missing");
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("EMAIL_FROM"), to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) console.error("Resend error", res.status, await res.text());
}

function orderTable(o: Record<string, any>) {
  const rows: [string, string][] = [
    ["Order", o.order_number],
    ["Car", `${o.car_year} ${o.car_make} ${o.car_model}`],
    ["Size", o.size_id],
    ["Cover", o.cover_type === "indoor" ? "Indoor" : "Outdoor"],
    ["Logo", o.logo_path ? "Uploaded" : "None"],
    ["Total paid", aud(o.amount_cents)],
    ["Deliver to", `${esc(o.customer_name)}<br>${esc(o.address_line1)}${o.address_line2 ? "<br>" + esc(o.address_line2) : ""}<br>${esc(o.suburb)} ${esc(o.state)} ${esc(o.postcode)}`],
  ];
  return `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${rows
    .map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${k}</td><td>${k === "Deliver to" ? v : esc(v)}</td></tr>`)
    .join("")}</table>`;
}

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig ?? "", env("STRIPE_WEBHOOK_SECRET"), undefined, cryptoProvider);
  } catch (e) {
    console.error("Bad signature", (e as Error).message);
    return new Response("Invalid signature", { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.order_id;
    if (orderId && session.payment_status === "paid") {
      // Only flips awaiting_payment → paid once, so emails are never sent twice
      // even if Stripe repeats the message.
      const { data: order, error } = await supabase
        .from("orders")
        .update({
          status: "paid",
          paid_at: new Date().toISOString(),
          stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null,
        })
        .eq("id", orderId)
        .eq("status", "awaiting_payment")
        .select("*")
        .maybeSingle();

      if (error) {
        console.error("Update failed", error);
        return new Response("DB error", { status: 500 }); // Stripe will retry
      }

      if (order) {
        const testNote = event.livemode ? "" : `<p style="color:#b00"><strong>TEST MODE: no real money was taken.</strong></p>`;
        await sendEmail(
          order.email,
          `Order ${order.order_number} confirmed: Performance Covers Australia`,
          `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">${testNote}
            <p>Hi ${esc(order.customer_name.split(" ")[0])},</p>
            <p>Thanks for your order! We've received your payment and will start on your custom cover soon. We'll be in touch if we have any questions about your car or logo.</p>
            ${orderTable(order)}
            <p>Questions? Just reply to this email and quote <strong>${esc(order.order_number)}</strong>.</p>
            <p>Performance Covers Australia<br>Adelaide, South Australia</p></div>`,
          env("OWNER_EMAIL") || undefined,
        );
        if (env("OWNER_EMAIL")) {
          await sendEmail(
            env("OWNER_EMAIL"),
            `${event.livemode ? "" : "[TEST] "}New order ${order.order_number}: ${aud(order.amount_cents)}`,
            `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">${testNote}
              <p><strong>New paid order.</strong></p>
              ${orderTable(order)}
              <p>Customer: ${esc(order.email)} · ${esc(order.phone)}</p>
              ${order.notes ? `<p>Notes: ${esc(order.notes)}</p>` : ""}
              <p><a href="${esc(SITE_URL)}/admin.html">Open the orders page</a></p></div>`,
            order.email,
          );
        }
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
});
