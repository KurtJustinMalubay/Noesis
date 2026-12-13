# Google Play Store listing guide

This is the current store-submission reference for **Noesis v2.0.1**. Review
the values in Google Play Console before publishing because store policies,
questionnaire answers, and the required public privacy-policy URL can change.

## App identity

- App name: `Noesis`
- Package name: `com.sashimiprod.noesis`
- Developer name: `SASHIMI`
- Support email: `sashimidev.support@gmail.com`
- Category: `Education`
- Tags: `Study planner`, `Learning`, `AI tutor`, `Flashcards`, `Curriculum`
- Pricing: `Free`
- Ads: `No`
- In-app purchases: `No`
- Content rating: Complete the Google Play questionnaire for the final build.
- Target audience: General audience; confirm the final age range in Play
  Console.
- Minimum Android version: Android 7.0 / API 24

## Short description

Use up to 80 characters:

> Build curricula, study with AI, practice quizzes, and review with flashcards.

## Full description

Use this copy in the Play Console:

> Noesis is a local-first learning studio that helps you turn a subject into a
> clear, connected curriculum.
>
> Build prerequisite-based curriculum maps, create study spaces, and organize
> lessons, documents, quizzes, flashcards, boards, tutor conversations, and
> study progress in one focused app. Curriculum section headers describe each
> stage of the learning path, while the canvas keeps related subjects easy to
> understand and navigate.
>
> Key features:
> - Curriculum maps with semantic sections and prerequisite connections
> - AI-generated lessons, worked examples, quizzes, and tutoring
> - Choice, matching, ordering, fill-in, open-ended, coding, and diagram
>   questions
> - Spaced-repetition flashcards and a study calendar
> - Local PDF, Markdown, and text document vault with searchable extracted text
> - Editable boards and diagrams
> - Flexible light and dark themes
> - Local SQLite storage with backup and restore controls
> - Android keyboard, touch, pinch-to-zoom, and responsive layout support
>
> Noesis does not require an account or provide cloud sync. Study data stays on
> your device unless you export a backup or choose to send a request to an AI
> provider that you configure. Provider credentials are stored using supported
> platform secure storage.

## Release notes for 2.0.1

> - Added meaningful curriculum section names such as Core Foundations,
>   Systems & Engineering, and Applied & Electives.
> - Improved DAG card spacing, linked-node visibility, prerequisite edges,
>   collapsed navigation, and toolbar clearance.
> - Fixed mobile Tutor keyboard spacing and canvas connection gestures.
> - Added guarded database clearing in Settings → Storage.
> - Improved responsive quiz, App Guide, typography, icon consistency, and
>   Android layout behavior.
> - Added safer local backup and restore handling.

## Required graphics

Prepare and upload the following in Play Console:

- App icon: 512 x 512 px, 32-bit PNG, no transparency.
- Feature graphic: 1024 x 500 px.
- Phone screenshots: at least 2; 1080 x 1920 or an equivalent 9:16 ratio is
  recommended.
- Tablet screenshots: recommended for 7-inch and 10-inch tablets.
- Optional promo video: a short demonstration of curriculum maps, AI tutoring,
  quizzes, and mobile canvas interaction.

Recommended screenshot sequence:

1. Curriculum map with semantic section headers.
2. Study-space canvas and linked progress.
3. AI lesson or Tutor view.
4. Quiz arena on a phone.
5. Dashboard and study calendar.
6. Settings and local backup/storage controls.

## Data safety draft

Base the Play Console answers on the final build and verify every answer before
submission.

### Data collected by Noesis

- Noesis does not operate a backend account or analytics service.
- The app stores study content, lessons, quizzes, tutor conversations,
  progress, preferences, boards, and extracted document text locally.
- Noesis does not intentionally collect personal information on its servers.
- AI requests may send the selected prompt, study context, profile details,
  and other text the user chooses to a configured Gemini, OpenAI-compatible,
  or OpenCode endpoint.
- Credentials are stored locally with supported secure storage.

### Data shared

- User-selected text and study context can be shared with the AI provider the
  user configures.
- Noesis does not sell user data or use it for advertising.
- Noesis does not share local study data with a Noesis server.

### Security and control

- Data is encrypted in transit when the configured provider uses HTTPS.
- Local app data is stored on the device; backups are not encrypted, so users
  should keep them private.
- Users can delete study content, clear database records, export backups, and
  remove app data through Android settings.
- The app includes a public Terms of Service and Privacy Notice.

### Play Console declarations

- Data encryption in transit: `Yes` where HTTPS providers are used; explain
  that self-hosted HTTP endpoints are user-configured.
- Data deletion: `Yes`, through in-app deletion and app-data removal.
- Account creation: `No`.
- Ads: `No`.
- Third-party sharing: `Yes`, only when the user chooses an AI provider and
  sends a request.
- Analytics or crash reporting: `No` unless a future build adds a service.
- Health, financial, location, contacts, microphone, camera, and precise
  location: `No`.

## Privacy and legal checklist

Before submission:

1. Publish a reviewed public Privacy Policy and Terms of Service URL.
2. Confirm that the URL matches the in-app policy and support email.
3. Review the policy for the configured AI providers and their data handling.
4. Confirm that the app does not collect analytics, advertising identifiers,
   device identifiers, or contacts without a matching Play Console disclosure.
5. Complete the Data Safety section using the final build and provider behavior.
6. Complete the content rating, target audience, ads, and app-access declarations.
7. Verify that the release APK/AAB is signed with the existing release key.
8. Test a clean install and an upgrade from v2.0.0 on a physical Android device.

## Release and submission checklist

1. Confirm `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`,
   `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, Android
   `tauri.properties`, and the generated Android config all report `2.0.1`.
2. Run `npm run build`, `npm test`, and `cargo clippy`.
3. Build the signed universal APK and Play Store AAB.
4. Verify the APK signature and AAB signing.
5. Push the `v2.0.1` tag; GitHub Actions builds and publishes the APK/AAB to the
   GitHub Release.
6. Download the AAB from the GitHub Release and upload it to the Play Console.
7. Complete Store listing, screenshots, content rating, Data Safety, and
   declarations.
8. Roll out to internal testing first, then closed/open testing, and finally
   production.
