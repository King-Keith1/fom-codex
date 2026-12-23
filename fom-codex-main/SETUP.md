# Phrase Holdings Community — Firebase and PayFast setup

This is the Spark-compatible Phrase Holdings Community site with a PayFast sandbox integration scaffold. Existing authentication, campaigns, moderation, co-organiser access, comments, updates and privacy-request flows are retained. Campaign photo uploads remain disabled. Ozow is not included yet.

## Important payment arrangement

All donations are collected by the Phrase Holdings PayFast merchant account. PayFast settles funds to the bank account configured and approved in that merchant account; this code cannot select or change the bank account. Phrase Holdings is responsible for the separate organiser payout process. Confirm with the merchant provider and the responsible legal/accounting advisers that the merchant arrangement is approved for collecting donations on behalf of campaign organisers before accepting real payments.

The website does not collect banking credentials. Donors are redirected to PayFast-hosted checkout. The frontend return page is not treated as proof of payment. Only a verified PayFast ITN processed by Cloud Functions can mark a donation successful and increment fundraiser totals.

## Existing Firebase setup

1. Open Firebase Console → Project settings → General → Your apps and confirm the web app configuration in `firebase-config.js`.
2. Enable Email/Password under Authentication → Sign-in method.
3. Add the Hosting domain to Authentication's authorized domains.
4. Deploy Firestore rules and indexes from this folder.
5. Keep administrator accounts protected with MFA. Admin records are created manually in the `admins` collection using the administrator's Firebase Auth UID as the document ID.
6. Confirm the Firebase CLI is targeting the `phrase-holdings-community` project (`firebase use --add` if needed).

## Quick local login test (no emulator or extra Firebase project)

Use this route first because the website already connects to the `phrase-holdings-community` Firebase project. It does not require installing Docker, the Firebase Emulator Suite, or deploying Cloud Functions.

1. In Firebase Console, open **Authentication → Sign-in method** and confirm **Email/Password** is enabled.
2. Open **Authentication → Settings → Authorized domains** and make sure `localhost` is listed. The port number (for example `3000` or `8000`) is not added to this list. Do not add a random IP address or expose account credentials.
3. In VS Code, open the project root (the folder containing `index.html`, `app.js` and `firebase-config.js`) in the integrated terminal. Start the static site with `npx serve . -l 3000`, then open `http://localhost:3000`. If port 3000 is already in use, use `npx serve . -l 8000` and open `http://localhost:8000`.
4. On the site, choose **Sign in → Create an account**. Register with an email address you control and a unique test password. This creates a real Firebase Authentication account in the existing project; it is not a fake/local-only account.
5. Open the verification email and follow its link. Return to the local website, refresh it, and sign in using that same email and password.
6. To test password reset, open **Sign in → Forgot your password?**. A separate reset window asks only for the email address. Submit once, then check the inbox (including spam). Avoid repeatedly clicking the button; Firebase can temporarily throttle repeated requests with `auth/too-many-requests`. The browser does not change the password by itself.

**Keep the test account separate from any administrator account.** Do not put its password in `app.js`, `firebase-config.js`, a `.env` file, GitHub, screenshots, or chat. The Firebase web config in `firebase-config.js` identifies the project; Firestore Security Rules are what protect its data. Because this quick test uses the existing project, test accounts are real Auth users in that project.

If login fails, read the message shown under the login form. The app now gives specific guidance for common local setup errors, including `auth/unauthorized-domain`, disabled Email/Password sign-in, and network failures. Do not repeatedly reset passwords until you have checked the displayed error.

## PayFast testing boundary

The local login test above does **not** test PayFast. The PayFast checkout button calls the `createPayfastDonation` Cloud Function. That function is not included in the static local server, and the PayFast ITN callback must be reachable by PayFast. A full sandbox payment therefore requires either a deployed sandbox Cloud Function endpoint or a carefully configured emulator/tunnel arrangement. Cloud Functions deployment requires the Firebase Blaze plan. Do not upgrade billing, set secrets, or deploy functions until the owner explicitly approves the cost and the active Firebase project has been confirmed.

## Payment fees and settlement

The donor enters the amount they intend to give. Phrase Holdings is responsible for the payment provider's processing fee; the donor is not asked to add a separate fee. The campaign is credited with the confirmed gross donation amount, while the payment provider deducts its processing fee from the merchant settlement. Phrase Holdings should reconcile the gross donation, provider fee, and net bank settlement against the merchant statement.

## Billing requirement — do not upgrade without approval

**Firebase Cloud Functions require the Blaze (pay-as-you-go) plan.** The website can remain Spark-compatible for its existing static hosting/authentication/Firestore setup, but the payment backend in this package cannot be deployed on Spark alone. Do not change the Firebase billing plan or deploy the Functions until the Phrase Holdings owner explicitly approves the required billing change. Review Firebase pricing and set budget alerts before any approved upgrade. This integration does not enable Firebase Storage or campaign photo uploads.

## PayFast sandbox credentials

1. Create a PayFast sandbox merchant account and obtain its Merchant ID, Merchant Key and passphrase.
2. Confirm the sandbox merchant account is configured for the test environment.
3. From this project folder, install the Functions dependencies:

   ```bash
   cd functions
   npm install
   cd ..
   ```

4. Set the three credentials as Firebase Secret Manager secrets (never put them in `app.js`, `firebase-config.js`, GitHub, or a public `.env` file):

   ```bash
   firebase functions:secrets:set PAYFAST_MERCHANT_ID
   firebase functions:secrets:set PAYFAST_MERCHANT_KEY
   firebase functions:secrets:set PAYFAST_PASSPHRASE
   ```

   Enter the sandbox values when prompted.

5. The `PAYFAST_MODE` parameter defaults to `sandbox`. Keep that value while testing. Do not set it to `live` until the merchant account has been approved, settlement bank details are verified, and the full test checklist has passed.

## Deploy

From the project root:

```bash
firebase deploy --only firestore:rules,firestore:indexes,functions,hosting
```

The Functions are deployed in `africa-south1`. Hosting rewrites `/api/payfast-itn` to the `payfastItn` HTTP function. The callable function `createPayfastDonation` creates pending donation records and returns a signed PayFast checkout form.

## What the integration does

- Requires a signed-in, email-verified donor, matching the existing site's account model.
- Accepts donations from R10 to R100,000, with up to two decimal places.
- Supports anonymous display names; the payment provider still receives the donor's authenticated email for payment processing.
- Creates a private pending record in `donations` before redirecting to PayFast.
- Verifies the ITN signature, merchant ID, payment status, provider payment ID, payment reference, campaign reference, expected gross amount, and PayFast server validation response.
- The current Cloud Functions scaffold does not yet enforce a PayFast source-IP allowlist. Before live launch, add and test trusted-proxy-aware source-IP validation against PayFast's current published guidance; do not treat this sandbox scaffold as production-certified.
- Uses a Firestore transaction and a provider-payment idempotency record to prevent duplicate fundraiser credits.
- Updates `campaigns.raised` and `campaigns.supporters` only after verified confirmation.
- Lets a donor read their own contribution history; browser clients cannot create, update or delete payment records.
- Shows separate return and cancellation messages. A return to the website is never treated as payment confirmation.

## Sandbox test checklist

Before considering production:

1. Use a published test fundraiser and a verified test donor account.
2. Start a sandbox donation and confirm the browser redirects to `sandbox.payfast.co.za`.
3. Complete a sandbox payment and verify the PayFast ITN reaches `/api/payfast-itn`.
4. Confirm the donation changes from `pending` to `succeeded` and the campaign totals increment exactly once.
5. Replay the same ITN and confirm totals do not increment again.
6. Test a cancelled checkout and confirm the website does not claim that payment succeeded.
7. Test altered amount, wrong merchant, invalid signature and unknown payment reference; none may increment totals.
8. Confirm one donor cannot read another donor's payment history or write payment records from the browser.
9. Review Cloud Function logs and PayFast sandbox transaction history for every test.

## Production launch gate

Do not switch `PAYFAST_MODE` to `live` until Phrase Holdings has an approved live PayFast merchant account, the correct Phrase Holdings bank settlement details are configured in the merchant portal, the merchant's permission to collect and later distribute campaign funds is confirmed, and the production ITN/checkout flow has been tested. Production settlement, fees, refunds, chargebacks, reconciliation, organiser identity checks, payout authorisation, POPIA notices and accounting controls need an owner-approved operating process.

The current scaffold is a starting integration, not a legal/compliance approval or a production certification. PayFast's current official integration guide remains authoritative for any account-specific requirements: https://developers.payfast.co.za/.
