# Daymark — Daily Habit Tracker

A lightweight daily habit tracker built with plain HTML, CSS, and JavaScript.
Habits can be saved locally or synced between devices with Google sign-in and
Cloud Firestore.

## Live demo

Visit [Daymark Habit Tracker](https://mahamudul-hasan7.github.io/Daily-Improve-/).
The app is public and does not require an account.

## Run it

Serve the files over HTTP so browser modules work. No package installation or
build step is needed.

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`.

## Enable Google sign-in and cloud sync

1. Create a Firebase project, add a Web app, and copy `apiKey`, `authDomain`,
   `projectId`, and `appId` from the Firebase web config into `firebase-config.js`.
2. In Firebase Authentication, enable Google as a sign-in provider. Add
   `mahamudul-hasan7.github.io` and `localhost` to Authorized domains.
3. Create a Cloud Firestore database and publish the rules from `firestore.rules`.
4. Commit and push the updated `firebase-config.js`; GitHub Pages will deploy it.

Firebase's web configuration is public client configuration, not a server
credential. Never put a service-account key in this repository. Firestore rules
restrict each signed-in user to their own habits.

Until Firebase is configured, the app continues to save habits in the current
browser. On first Google sign-in, local habits are imported if the cloud account
has none. If both have different habits, Daymark asks before merging.

The public demo's Google button remains in local-only mode until a project owner
adds the Firebase web config and redeploys the site.

## Features

- Add and remove habits with simple categories.
- Mark habits complete or undo a completion for today.
- See today's completion progress, per-habit streaks, and the last seven days.
- Save data locally or sync it across devices with Google and Firestore.

Local data stays on this device until imported. Clearing this browser's site data
will remove its local copy.
