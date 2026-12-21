# Firebase setup

This is a Spark-compatible static Firebase Hosting site. Firebase Authentication and Cloud Firestore provide shared accounts, campaigns, updates, private co-organiser invitations, comments, reports, privacy requests, and review tools. Payment collection and campaign photo uploads are intentionally disabled. The app does not initialise Firebase Cloud Storage or require a Storage bucket or Blaze billing plan.

## Connect the website

1. In Firebase Console, open **Project settings → General → Your apps → Add Firebase to your web app**. Register it as **PhraseHoldings Crowdfunding**. The app nickname does not change the project or website domain.
2. Copy the web app configuration from the console into `firebase-config.js`, replacing `PASTE_API_KEY_HERE` and `PASTE_APP_ID_HERE`. The Firebase web config is intended for the browser; the Firestore rules protect the data.
3. In **Authentication → Sign-in method**, enable **Email/Password**. Verification emails and password resets use Firebase's built-in email templates; review sender branding and delivery before inviting the public.
4. Add the Hosting domain to Firebase Authentication's authorized domains, then publish `firestore.rules` and `firestore.indexes.json` to the project. Composite indexes can take a few minutes to finish building.
5. Deploy the contents of this folder to Firebase Hosting. The default site domain can be used for review; the client's future subdomain can be attached later.

## Admin and campaign review

New fundraisers and organiser edits are saved with `status: "pending"` and are not shown publicly. To give a trusted administrator the review dashboard:

1. Have them create an account, verify the email, and copy their account ID from **My dashboard**.
2. In Firebase Console → Firestore, create a document in the `admins` collection whose document ID is that exact account ID. A simple field such as `enabled: true` is enough.
3. Keep the `admins` collection writable only from Firebase Console or trusted server code. The website rules do not allow users to create or edit admin records.
4. Require multi-factor authentication on all Google accounts with project or admin access. The browser app's email-verification check is not a replacement for MFA.
5. The admin opens **My dashboard** to review pending campaigns, reports, and private data requests. Approving a campaign publishes it; reports can be marked reviewed, and reported campaigns can be paused.

Owners can invite up to five existing users as co-organisers by account ID. The invitee must accept from **My dashboard** before getting access. Owner and editor permissions are stored separately from public fundraiser documents. Co-organisers can post updates on published campaigns. Verified members can post public comments with “Anonymous supporter” as the default; they can choose to display their community name. Email addresses and account IDs are not included in new comment records. Campaign owners and editors can share fundraisers by copied link or WhatsApp.

New account sign-up requires an eight-character minimum password and email verification. Unverified accounts can browse but cannot submit fundraisers, comment, report content, post updates, accept co-organiser invites, or file privacy requests. Members can request access, correction, or account removal from **My dashboard**. These are human-reviewed requests; removal is not automatic.

## Badges

- **Community reviewed** appears when a moderator publishes a campaign. It means only that the submission passed the site's review rules.
- **Organiser verified** can be added or removed by an admin after the organiser's identity is manually checked. It does not promise the fundraiser's outcome or use of funds.
- **Community admin** appears only when an `admins/{uid}` document exists.
- Donor badges are shown as locked until donations can be confirmed by a payment provider. Do not award donor badges manually or let a browser create them; award them from a trusted payment confirmation flow once payments are added.

## Trust, privacy, and tax

- The footer contains fundraiser and community guidelines, a privacy summary, and the South African tax note. Campaign submissions require an organiser declaration about accuracy, permission to publish, and intended use of funds.
- The privacy notice and data request flow are drafts until the responsible legal entity, privacy email, actual retention schedule, and request fulfilment process are confirmed. Account removal requests require an administrator to work through Firebase Authentication and the associated records. Finalise this process before broad public use.
- Contributions are not collected by this site, and it does not issue Section 18A receipts or tax advice. Do not advertise tax deductibility without confirming the recipient's status and circumstances with a qualified South African tax practitioner.
- Admin review does not verify identity or guarantee a campaign. Establish a real verification and escalation process before relying on trust badges.
- Keep administrator access limited, require MFA on project-owner Google accounts, and keep a written review/escalation record for moderation and identity checks.

## Firestore rules checks

Install the isolated test dependencies with `npm install --prefix security-tests`, then run `firebase emulators:exec --only firestore "npm test --prefix security-tests"` from this folder. The emulator suite checks public/private campaign records, verified-account gates, anonymous and named comments, accepted co-organiser invitations, and private data requests. It does not replace a broader security review or production monitoring.

## Notes

- No demo fundraiser, demo user, donation, or raised amount is seeded.
- Campaign images and uploads are disabled in this launch version. Campaign cards use built-in category illustrations/placeholders; no Firebase Storage SDK is loaded, no Storage rules are deployed, and no Storage bucket or Blaze billing upgrade is required for the image feature because the feature is not active. Revisit photo uploads only when the operator is ready to enable and fund Cloud Storage.
- Email/password sign-in is the only authentication method wired into this starter.
- Firestore rules are a prototype. They require rule-emulator checks and a human security review before broad public use or payments. These client rules do not provide write-rate limits or an immutable moderation audit log.
