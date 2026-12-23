const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const admin = require("firebase-admin");
const crypto = require("node:crypto");

admin.initializeApp();
const db = admin.firestore();

const PF_MERCHANT_ID = defineSecret("PAYFAST_MERCHANT_ID");
const PF_MERCHANT_KEY = defineSecret("PAYFAST_MERCHANT_KEY");
const PF_PASSPHRASE = defineSecret("PAYFAST_PASSPHRASE");
const PF_MODE = defineString("PAYFAST_MODE", { default: "sandbox" });

const SITE_URL = "https://phrase-holdings-community.web.app";
const CURRENCY = "ZAR";
const REGION = "africa-south1";

function payfastUrls() {
  const live = PF_MODE.value() === "live";
  const host = live ? "www.payfast.co.za" : "sandbox.payfast.co.za";
  return {
    process: `https://${host}/eng/process`,
    validate: `https://${host}/eng/query/validate`,
    environment: live ? "live" : "sandbox"
  };
}

function pfEncode(value) {
  // PayFast's hosted-checkout signature uses PHP urlencode semantics.
  return encodeURIComponent(String(value).trim())
    .replace(/%20/g, "+")
    .replace(/[!'()*]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

function signatureFor(fields, passphrase) {
  const parts = [];
  for (const [key, value] of Object.entries(fields)) {
    if (key === "signature" || value === undefined || value === null || value === "") continue;
    parts.push(`${key}=${pfEncode(value)}`);
  }
  if (passphrase) parts.push(`passphrase=${pfEncode(passphrase)}`);
  return crypto.createHash("md5").update(parts.join("&")).digest("hex");
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function amountInCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Math.abs(amount * 100 - cents) < 0.000001 ? cents : null;
}

exports.createPayfastDonation = onCall(
  {
    region: REGION,
    secrets: [PF_MERCHANT_ID, PF_MERCHANT_KEY, PF_PASSPHRASE]
  },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Sign in before donating.");
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError("failed-precondition", "Verify your email before donating.");
    }

    const campaignId = String(request.data?.campaignId || "").trim();
    const amountCents = amountInCents(request.data?.amount);
    const anonymous = request.data?.anonymous === true;
    if (!campaignId || campaignId.length > 150 || campaignId.includes("/")) {
      throw new HttpsError("invalid-argument", "Invalid fundraiser.");
    }
    if (amountCents === null || amountCents < 1000 || amountCents > 10000000) {
      throw new HttpsError("invalid-argument", "Donation must be between R10 and R100,000.");
    }

    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignSnap = await campaignRef.get();
    if (!campaignSnap.exists || campaignSnap.get("status") !== "published") {
      throw new HttpsError("not-found", "This fundraiser is not accepting donations.");
    }

    const donationRef = db.collection("donations").doc();
    const merchantId = PF_MERCHANT_ID.value();
    const merchantKey = PF_MERCHANT_KEY.value();
    const passphrase = PF_PASSPHRASE.value();
    const urls = payfastUrls();
    const donorName = String(request.auth.token.name || "Community supporter").trim().slice(0, 100);
    const donorEmail = String(request.auth.token.email || "").trim().slice(0, 100);

    const fields = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: `${SITE_URL}/?payment=return`,
      cancel_url: `${SITE_URL}/?payment=cancelled`,
      notify_url: `${SITE_URL}/api/payfast-itn`,
      name_first: anonymous ? "Anonymous" : donorName,
      email_address: donorEmail,
      m_payment_id: donationRef.id,
      amount: (amountCents / 100).toFixed(2),
      item_name: `Donation: ${String(campaignSnap.get("title") || "Community fundraiser").slice(0, 80)}`,
      item_description: `Contribution to fundraiser ${campaignId}`.slice(0, 255),
      custom_str1: campaignId,
      custom_str2: donationRef.id
    };
    fields.signature = signatureFor(fields, passphrase);

    await donationRef.set({
      campaignId,
      campaignTitle: String(campaignSnap.get("title") || ""),
      donorUid: request.auth.uid,
      donorLabel: anonymous ? "Anonymous supporter" : donorName,
      anonymous,
      amount: amountCents / 100,
      amountCents,
      currency: CURRENCY,
      provider: "payfast",
      providerEnvironment: urls.environment,
      status: "pending",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return {
      checkoutUrl: urls.process,
      fields,
      donationId: donationRef.id
    };
  }
);

exports.payfastItn = onRequest(
  {
    region: REGION,
    secrets: [PF_MERCHANT_ID, PF_PASSPHRASE],
    cors: false,
    maxInstances: 5,
    timeoutSeconds: 30
  },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("Method not allowed");

    try {
      // Parse the raw form body to preserve the exact parameter order used for the signature.
      const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString("utf8") : "";
      const parsed = new URLSearchParams(raw);
      const data = {};
      for (const [key, value] of parsed.entries()) data[key] = value;
      if (!Object.keys(data).length) Object.assign(data, req.body || {});

      const suppliedSignature = data.signature;
      const expectedSignature = signatureFor(data, PF_PASSPHRASE.value());
      if (!safeEqual(suppliedSignature, expectedSignature)) {
        console.error("PayFast ITN rejected: invalid signature");
        return res.status(400).send("Invalid signature");
      }

      if (String(data.merchant_id || "") !== String(PF_MERCHANT_ID.value())) {
        return res.status(400).send("Merchant mismatch");
      }
      if (String(data.payment_status || "").toUpperCase() !== "COMPLETE") {
        return res.status(200).send("Notification received; no credit applied");
      }

      if (!String(data.pf_payment_id || "").trim()) return res.status(400).send("Missing provider payment ID");
      const donationId = String(data.m_payment_id || "");
      if (!donationId || donationId.length > 150 || donationId.includes("/")) {
        return res.status(400).send("Invalid payment reference");
      }
      const donationRef = db.collection("donations").doc(donationId);
      const donationSnap = await donationRef.get();
      if (!donationSnap.exists) return res.status(404).send("Unknown donation");

      const donation = donationSnap.data();
      const receivedCents = amountInCents(data.amount_gross);
      if (receivedCents === null || receivedCents !== donation.amountCents) {
        console.error("PayFast ITN rejected: amount mismatch", donationId);
        return res.status(400).send("Amount mismatch");
      }
      if (String(data.custom_str1 || "") !== donation.campaignId || String(data.custom_str2 || "") !== donationId) {
        return res.status(400).send("Payment reference mismatch");
      }
      if (donation.provider !== "payfast") return res.status(400).send("Provider mismatch");

      // Confirm the notification directly with the matching PayFast environment.
      const live = donation.providerEnvironment === "live";
      const validateUrl = live
        ? "https://www.payfast.co.za/eng/query/validate"
        : "https://sandbox.payfast.co.za/eng/query/validate";
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(data)) {
        if (key !== "signature" && value !== undefined && value !== null) params.append(key, String(value));
      }
      const validationResponse = await fetch(validateUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        signal: AbortSignal.timeout(10000)
      });
      const validationText = (await validationResponse.text()).trim();
      if (!validationResponse.ok || validationText !== "VALID") {
        console.error("PayFast server validation failed", donationId, validationText);
        return res.status(400).send("Provider validation failed");
      }

      const campaignRef = db.collection("campaigns").doc(donation.campaignId);
      const paymentRef = db.collection("payfastPayments").doc(String(data.pf_payment_id || donationId));
      await db.runTransaction(async (tx) => {
        const [freshDonation, freshCampaign, existingPayment] = await Promise.all([
          tx.get(donationRef),
          tx.get(campaignRef),
          tx.get(paymentRef)
        ]);
        if (!freshDonation.exists || !freshCampaign.exists) throw new Error("Donation or fundraiser missing");
        if (freshDonation.get("status") === "succeeded") return;
        if (freshDonation.get("status") !== "pending") return;
        if (existingPayment.exists) throw new Error("PayFast transaction already applied to another donation");

        tx.create(paymentRef, {
          donationId,
          campaignId: donation.campaignId,
          provider: "payfast",
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        tx.update(donationRef, {
          status: "succeeded",
          providerPaymentId: String(data.pf_payment_id || ""),
          paidAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        tx.update(campaignRef, {
          raised: admin.firestore.FieldValue.increment(donation.amount),
          supporters: admin.firestore.FieldValue.increment(1)
        });
      });

      return res.status(200).send("OK");
    } catch (error) {
      console.error("PayFast ITN processing error", error);
      return res.status(500).send("Temporary processing error");
    }
  }
);
