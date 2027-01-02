# genos-mobile

The Genos phone app, built with React Native and Expo. iPhone first, Android later.

In development. There is no release yet. The Android app builds from the same code and is not
finished: see [Android](#android).

## Run it

Node 22.22 or newer (`.nvmrc`), then `npm ci`.

| Command                                             | What it does                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------- |
| `npm run format:check`, `lint`, `typecheck`, `test` | The checks CI runs                                                   |
| `npm run bundle:ios`, `prebuild:ios`                | Build the JavaScript and generate the Xcode project (works on Linux) |
| `npm start`                                         | The development server                                               |

Running on a phone or simulator needs macOS with Xcode 27.2 (what CI uses): `npm run prebuild:ios`, then build the
project in `ios/`. `ios/` and `android/` are generated from `app.config.ts` and never edited or
committed. Keys, certificates and `.env` files never go into this repository.

Local builds are "Genos Dev" (`dev.genosai.app.dev`). `APP_VARIANT=production` is for releases.

## Android

`npm run prebuild:android` writes the project in `android/` (Linux or macOS, Android SDK 37).
`cd android && ./gradlew assembleRelease` builds an app to try, signed with the build tools' own
key. `scripts/emulator-check.sh <app.apk> <folder>` opens the main screens on an emulator and takes
their pictures; CI does both. The build needs `EXPO_PUBLIC_SIMULATOR_CHECK=1` and
`EXPO_PUBLIC_TEST_SESSION=1` for the pictures.

For Google Play, on the publisher's machine:

```
APP_VARIANT=production npm run prebuild:android
cd android
GENOS_UPLOAD_KEYSTORE=/path/outside/the/repository/upload.jks GENOS_UPLOAD_PASSWORD=... \
    APP_VARIANT=production ./gradlew bundleRelease
```

The bundle is `android/app/build/outputs/bundle/release/app-release.aab`. The key is made once
(`keytool -genkeypair -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`),
and it and its password are kept outside the repository. Raise `versionCode` in `app.config.ts`
before each bundle after the first.

Where Android differs: the top bar is drawn by `src/components/android-toolbar.tsx`, and lists and
one-line questions by `src/components/android-sheet.tsx`. The stand-ins in
`src/platform/android-stand-ins` (`metro.config.js` gives them to the screens) translate the symbols,
make room for the keyboard and open the system's date dialog. Colors are the app's Android resources.
Files go through `modules/genos-transfer`, which has an Android part of its own (tests:
`./gradlew :genos-transfer:testDebugUnitTest` in `android/`). Not there yet: notifications, huddles
with the phone locked, sharing into Genos, passkeys, and links of genosai.dev opening the app.

## Where things live

| Folder            | What is in it                                                                       |
| ----------------- | ----------------------------------------------------------------------------------- |
| `src/app/`        | Routes only: one file per screen or layout                                          |
| `src/features/`   | One folder per feature: its screens and logic                                       |
| `src/components/` | Parts that more than one feature uses                                               |
| `src/theme/`      | Colors, spacing and text styles, and nowhere else                                   |
| `src/i18n/`       | Every word on screen (English is the source, then Japanese)                         |
| `src/platform/`   | Code that talks to the device, behind small interfaces                              |
| `modules/`        | Native code of our own, in Swift                                                    |
| `shared/`         | Code for both this app and the web app: no React Native ([rules](shared/README.md)) |

Rules the tools check: no colors outside `src/theme/`; Start and End instead of left and right, so
right-to-left languages work; no `console` outside `src/platform/log.ts`; exact dependency
versions; `shared/` imports nothing from outside.

Tabs are listed in `src/features/navigation/tabs.ts`, colors and text styles in `src/theme/`. On
iOS 26 and later a line above the tab bar (`genos-line.tsx`) opens quick capture and Ask Genos.

## Ask Genos

The conversation is in [`shared/ask.ts`](shared/ask.ts), its screen in `src/features/ask/`. Only one
is open at a time, and it lives as long as the session, so an answer goes on arriving while another
screen is looked at. Nothing is sent before the person presses send. A question that did not reach
the server goes back into the field.

Pictures and tests never ask a model: `src/features/data/test-ask.ts` plays the server, and the
simulator check uses `scripts/ask-server.mjs` to prove that an answer is shown while it arrives,
survives a minute of silence, and ends on the server when it is stopped.

## The session

The rules are in [`shared/session.ts`](shared/session.ts): the renewal token is only in the key
store, the access token only in memory, one renewal at a time, only the server can end a session,
and sign-out clears the device. A new renewal token is saved before its access token is used.
Whatever keeps a person's data registers a wiper there.

A sign-out that the server did not confirm is asked again until it did. Only the renewal token
stays for that, under its own name in the key store, and the sign-in screen says so.

Development builds and CI can also use a test session: a local fake that reaches no data. A
release build refuses its switch.

## Signing in

The server's routes are in [`shared/app-session.ts`](shared/app-session.ts), the screens in
`src/features/session/`.

- **Email and password**, then a code from the authenticator app or a recovery code when the
  account has two-step verification.
- **The human check** at password sign-in ([`shared/human-check.ts`](shared/human-check.ts)) runs
  in a small web view of its own, which shows that one page and is given nothing.
  `EXPO_PUBLIC_TURNSTILE_SITE_KEY` is its public key, set at build time. With none there is no
  check, and the server decides whether it needs one.
- **Google and GitHub** open in the system's sign-in browser, never in a web view. The app gets a
  code that works once, and only with a secret the browser never saw
  ([`shared/browser-sign-in.ts`](shared/browser-sign-in.ts)). The app then shows which account it
  is before it opens. The browser comes back over `https://genosai.dev/oauth/app/return`, which iOS
  gives only to an app that the website names, when the server offers it and the phone has iOS 17.4
  or later. The build must be linked to the website, as for passkeys below. In every other case it
  comes back to `dev.genosai.app:/oauth`, which the server can switch off.
- A person whose team the server does not know chooses it once. Nothing is loaded before that.
- New accounts and forgotten passwords are for the website, in the browser.

## Notifications

The server (genos-api) talks to Apple itself; no push service of anybody else is in between.

- A build has notifications only when it is made with `APP_PUSH=1`, and a release always. Signing
  them needs a paid Apple developer team (a free personal team cannot), with the capabilities Push
  Notifications, Communication Notifications and App Groups for the app, and App Groups for each
  of its extensions. Choose the team in Xcode for all four targets: `Genos…`, `GenosNotifications`,
  `GenosShare` (see [Sharing into Genos](#sharing-into-genos)) and `GenosScreenShare` (see
  [A huddle as a phone call](#a-huddle-as-a-phone-call-and-the-phones-screen-in-it)).
- The permission is asked at the first chat the person opens, and only when the server sends
  notifications at all.
- A notification's words are sealed by the server with a key this phone made
  ([`modules/genos-push`](modules/genos-push)). Apple carries it and cannot read it. The
  notification service extension opens it on the phone; when it cannot, iOS shows "You have a new
  notification" and nothing of the message. `scripts/test-push-seal.sh` tries it on a sample the
  server sealed.
- A notification shows who did it: the person's picture, or the mark of the AI app that did it for
  them. Which one is sealed with the words. A message, a comment or a mention shows it in place of
  the app's icon, as a communication notification (Apple allows those for direct communications
  only); anything else shows it small, on the right. The faces are copies the app made of pictures
  it has shown, so no notification waits for a server, and without a copy it comes without one.
- Sign-out removes the key, the copies of faces and what is in the notification centre, and the
  server's registration ends with the session.
- A tap opens the chat, thread, task or note. What is on the screen is not shown again.
- A message has a Reply. The server seals a pass with the message that is good for one answer to it,
  so the native part can send the answer while the app is closed
  ([`PushReplyHost.swift`](modules/genos-push/ios/PushReplyHost.swift)). On a locked phone iOS asks
  for the unlock first. An answer that does not get through stays on the phone, a notification says
  so, and the app sends it with its own messages
  ([`replies.ts`](src/features/push/replies.ts)). A server that sends no pass: no Reply.
- A notification plays a Genos sound, or iOS's own, as chosen under Account > Notification sound.
  [`sounds.json`](modules/genos-push/sounds.json) lists the sounds and names the default: a sound is
  one line there and one `.wav` in `assets/sounds`, which
  [`make-notification-sounds.py`](scripts/make-notification-sounds.py) writes. The choice stays on
  the phone, where the extension reads it. A silent notification stays silent, and a call rings as
  before.

## A huddle as a phone call, and the phone's screen in it

Both are only in the builds with notifications. Any other build has neither the button nor the call
screen, and works as before. Neither can be tried on the simulator.

- **A call rings on iOS's own call screen**, also on a locked phone and with the app closed. The app
  gives the server a second address for that (`voip_token`), and Apple starts the app for each such
  push. [`RingHost.swift`](modules/genos-push/ios/RingHost.swift) shows the call at once, as Apple
  demands, and asks the server every two seconds whether it still rings, with a pass that came with
  the push. "Decline" is sent from there too. `scripts/test-push-seal.sh` tries the sealed words.
- An answered call is joined by the app's own code, which iOS then runs without a screen:
  [`src/index.ts`](src/index.ts) starts [`phone-host.ts`](src/features/huddle/phone-host.ts) first,
  and [`plugins/with-ring.js`](plugins/with-ring.js) gives the app the way to start like that. The
  sound begins when iOS gives it, and "mute" and "end" are the same on both screens.
- A phone in mainland China has no such call screen (Apple allows it to no app there), and neither
  has one whose server is older: the call comes as a notification, as before.
- **"Share screen"** opens iOS's own window, the only place where a person can start it. iOS then
  gives each picture to [`modules/genos-screen`](modules/genos-screen), an extension of its own that
  sends it to the app through the folder they share, and the app shows it in the call. Nothing is
  kept. No sound of the phone is sent. It ends in the call, at iOS's red sign, or with the call.
- `scripts/test-screen.sh` tries the way of the pictures from the extension to the app.

## What stands behind a person in a call

The web's five backgrounds (blur and four drawings), chosen in the huddle settings or in the window
before a huddle. [`modules/genos-background`](modules/genos-background) gets every picture of the
camera, finds the person on the phone (Apple's Vision) and blurs or replaces the rest. While one is
chosen the room is never passed on: a picture in which the person is not found is blurred as a
whole. [`huddle-room.tsx`](src/platform/huddle-room.tsx) gives each camera the background before
anybody is given its pictures, also when the library opens it again. The simulator has no camera, so
only an iPhone shows it.

Every notification of Genos is in one list that genos-api owns.
`__tests__/notification-cases.test.tsx` gives the app each one the server sends to a phone.
`npm run notification-cases` copies the list here, and CI fails when the copy is old. To change a
case: the README of genos-api, "Notifications".

## Sharing into Genos

Text, the address of a page, pictures and files of another app go into a chat or a new task.

- The share extension ([`modules/genos-share`](modules/genos-share)) copies what is shared into the
  folder it has together with the app, its app group, and opens the app. It has no sign-in and
  sends nothing. An app group needs a paid Apple developer team, so it is in the builds with
  notifications.
- The app takes it out of that folder and asks where to
  ([`src/features/share`](src/features/share)). It goes into the field of the chat, after what was
  typed there, or into a new task in quick capture. Nothing is sent before the person sends it.
- iOS gives a share extension no way of its own to open its app. This one asks the application it
  finds behind its views, as many apps do. Where that does not work it says "Saved. Open Genos to
  finish", and the app asks when it is opened.
- What waits in the folder for more than a day is deleted, and so is everything at a sign-out and at
  a sign-in: what was shared while nobody was signed in has to be shared again.
- `scripts/test-share.sh` tries the folder. All extensions are put into the Xcode project by
  [`plugins/extension.js`](plugins/extension.js).

## Links that open the app

A link of genosai.dev to a chat, a task, a note or an invitation opens the installed app; without the app it
opens in the browser. Which pages do is said by the website, in
`/.well-known/apple-app-site-association` (genos-frontend), and by the app's entitlement
`applinks:genosai.dev`, which needs a paid Apple developer team and so is in the builds with
notifications. [`shared/links.ts`](shared/links.ts) reads the address;
[`to-route.ts`](src/features/links/to-route.ts) says which screen it is. Signed out, the link waits
for the sign-in ([`waiting-link.ts`](src/features/links/waiting-link.ts)).

A link to another team of the person changes to that team first, as a tapped notification does
([`open-in-team.ts`](src/features/teams/open-in-team.ts)). The server is asked for the team only
when the person has several and the phone does not have the thing in the open one. No answer after
three seconds: it opens where the person is.

The link of an invitation (`/accept-invite`) opens "Join a team" with that team on it; a person who
is signed out sees it after signing in. Its token is kept in memory only
([`invitation.ts`](src/features/teams/invitation.ts)), and is in no route and no log. The website
names this page for iOS only once people have a version of the app that knows it.

A link typed into Safari's address bar, or followed inside genosai.dev in the browser, stays in the
browser: that is how iOS works. iOS learns which pages open the app when the app is installed, from
a copy Apple keeps of the website's file.

## Passkeys and saved passwords

The same file of the website names this app under `webcredentials`, and the app's entitlement is
`webcredentials:genosai.dev`, in the builds with notifications. With both, iOS offers the passwords
saved for genosai.dev above the keyboard, and the app may ask for a passkey of genosai.dev, in place
of the password or of the code. [`modules/genos-passkey`](modules/genos-passkey) opens the sheet of
iOS; the server makes the challenge and checks the answer. The button is there only when the server
offers it for this website. A passkey is made and removed on the website, not in the app, and a
security key works only there.

## A version that is too old

At every start and return the app asks `GET /api/v2/app/versions/` for the lowest version the server
still takes ([`shared/app-version.ts`](shared/app-version.ts)). Below it, "Update Genos" is the only
screen (`src/features/update/`), and nothing is sent or fetched any more; what waits stays on the
device for the next version. Without a clear answer nothing changes, and the app never waits for one. `EXPO_PUBLIC_STORE_PAGE`, set at build time, is the app's page in the store: with none the
screen has no Update button. The page is there only once the app is public. The build that goes to
the store sets it: `EXPO_PUBLIC_STORE_PAGE=https://apps.apple.com/app/id6852608261`.

## Data and the network

- `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_LIVE_URL` set the servers at build time. Release builds
  take https only. With none set, the app stays on the device.
- [`shared/api.ts`](shared/api.ts) sends the token and renews it once when refused.
  [`shared/live.ts`](shared/live.ts) reconnects by itself. [`shared/sync.ts`](shared/sync.ts) saves
  what arrives, fetches what was missed, and sends what was written here until the server has it,
  once: each message carries its own id. A chat's copy is removed only on the API's own word, and
  what was not sent stays.
- Search ([`shared/search.ts`](shared/search.ts)) reads the messages on the device first, then asks
  the server, by words only, without AI, for one result for each message, inside one chat or in all.
  What the server adds comes after. With a server that cannot do that, the app searches inside one
  chat by fetching older messages page by page and reading those.
- An answer of Genos arrives in pieces, one JSON object in each line
  ([`shared/ask.ts`](shared/ask.ts)). Nothing is asked before the person sends it. Stopping closes
  the connection, which also ends it on the server; one that breaks off cannot be picked up again,
  so what came stays and the question can be asked again. A name of a source in the text becomes a
  link only if the server found that source ([`shared/ask-sources.ts`](shared/ask-sources.ts)). The
  server's own words about limits are never shown, because they speak of buying.
- `/chat/<id>?messageId=<message>` opens a chat at a message, and a thread's address takes the same.
  A message the device has is there at once. For any other, [`shared/room.ts`](shared/room.ts) asks
  once for the messages around it and holds them apart from the chat's copy, which has no gap, until
  the two meet. A server that cannot give them is asked for older pages until the message is there,
  at most ten before the person is asked.
- "Copy link" on a message gives the website's address of it, with ids: a number in a project chat's
  address is a task's there. A link of the website opens here too. Where it counts in numbers,
  [`shared/linked.ts`](shared/linked.ts) finds the ids, on the device first.
- Pictures and files of messages are fetched by a small native part of our own
  ([`modules/genos-transfer`](modules/genos-transfer)): it saves straight to a file, follows no
  redirect, so the session goes to our own server only, and uses no cookies and no web cache.
  [`shared/files.ts`](shared/files.ts) says which addresses are fetched at all; the others open in
  the browser. `scripts/test-transfer.sh` tries it against real servers.
- A picture in a chat is asked for 800 wide (`?w=800`); opening, sharing and saving take the whole
  one. The server says in `X-Media-Variant` which of the two it sent, and each is kept under its
  own address.
- The system would keep answers of the server in a file of its own (`Cache.db`), outside the
  encrypted store. [`WebCacheOff.swift`](modules/genos-transfer/ios/WebCacheOff.swift) turns that
  off for the whole app before the first request, and deletes what an earlier version left. Expo's
  `fetch` ignores `cache: "no-store"`, so this cannot be done in `src/platform/http.ts`.
- A short choice opens the system's own menu where it was tapped: [`menu.tsx`](src/components/menu.tsx),
  over a native part of our own ([`modules/genos-menu`](modules/genos-menu)), so that each symbol
  keeps the color of its meaning and the simulator job can open it for a picture.
- What was fetched is in one folder, which the system never backs up and sign-out deletes.
  [`shared/file-kind.ts`](shared/file-kind.ts) reads what a file is from its content, never from
  its name: pictures are drawn, documents open in the system's viewer, and everything else, web
  pages above all, can only be shared.
- What is chosen for a message moves into a folder of its own ([`shared/outgoing.ts`](shared/outgoing.ts)),
  also deleted at sign-out and in no backup. The message is kept first, then its files are sent one
  by one, and it follows when all are on the server; until then the later messages of that chat wait
  too. A break starts only the file it hit again. It goes on while the app is open, not in the
  background.
- A chosen picture is written anew before it is sent ([`src/platform/pick.ts`](src/platform/pick.ts)),
  so where it was taken does not leave the phone. GIFs, films and other files are sent as they are. The size limit comes from the server and
  is told before anything is sent.
- What a picker left when the app was closed in the middle is deleted at sign-out and at the next
  start.
- Flags and reminders of messages are the person's own ([`shared/flags.ts`](shared/flags.ts)). A
  flag shows at once and is taken back when the server refuses it; a reminder shows once the server
  has it. Offline neither changes. The server tells only which messages are flagged, so one that is
  not on the device is fetched alone and kept apart from its chat, which must have no gaps.
- Chats, typed text and unsent messages are in an SQLite database encrypted with SQLCipher. Its
  random key is in the key store. The app refuses to write if encryption is missing, and sign-out
  deletes the file and the key.

## Several teams

A person in several teams changes between them without signing out: from Account, or by holding the
Account button, which then shows the team that is open. With one team nothing of this is there.

- One team is open at a time, with its own database and its own folder for files that are not sent
  yet ([`team-place.ts`](src/platform/team-place.ts)), so nothing of one can turn up in another. The
  team that was open first keeps the places every phone with one team has. All files have the one
  key, and a sign-out deletes all of them, of every team.
- To change ([`change-team.ts`](src/features/teams/change-team.ts)), every screen goes first, which
  keeps what was being typed; then the open team's data layer ends and the other one's starts, from
  the copy on the phone if there is one. The sign-in is the person's and stays as it is.
- What waits to be sent in a team that is not open goes out unseen, over that team's own connection
  ([`other-teams.ts`](src/features/data/other-teams.ts)), and the list of teams says how much is
  left.
- The limit for the database is the phone's, not each team's: the open team gets what the others
  leave, and at least an equal part. The folder of fetched files has one limit for all.
- When the server no longer names a team as the person's, its copy is deleted.
- A tapped notification of another team's chat opens it there.

## Web parts

[`src/platform/web-part.tsx`](src/platform/web-part.tsx) is the one way to show web content inside
the app (the note editor, screens not built for phones), except for the human check at sign-in. It
shows a page that ships with the app, or a page of the workspace at `https://genosai.dev`, and no
other address; it keeps no cookies or storage. A tapped link to elsewhere opens in the browser. The
messages it may exchange are listed in [`shared/web-part.ts`](shared/web-part.ts): a web part can
get the short-lived access token, never the renewal token.

The app keeps one web view for the pages of the workspace and moves it, as a native view, to the
screen that needs it ([`kept-view.ts`](src/features/web/kept-view.ts)), so the web app loads its
code once per run and is then only sent from page to page. It is built a moment after the app opens,
waits unseen on an empty page, and is destroyed at sign-out and for another person, team or
language. A screen shows it only once the page of that screen says it is there. What it says to the
web app and hears from it is in [`shared/kept-web.ts`](shared/kept-web.ts); a web app that does not
answer that way gets a view per screen.

A board, a project's page, the dashboard and the settings show at the tap as they last opened, until
the page itself is drawn: the app takes a picture of the page
([`modules/genos-picture`](modules/genos-picture)) and keeps it in the encrypted store
([`shared/page-pictures.ts`](shared/page-pictures.ts)), which sign-out deletes. It is only a picture,
so nothing of it can be saved back. The settings are pictured only as they open, because a key may be
shown there once.

A screen uses [`GenosPage`](src/features/web/genos-page.tsx) with one of the addresses in
[`shared/web-address.ts`](shared/web-address.ts). They all start with `/app/workspace`: there the
web app takes its token from the app and leaves out its own menus (`src/features/webPart` in
genos-frontend). A new kind of page has to be let in there first.

## The app switcher

iOS shows an app's screen in the app switcher and keeps a picture of it on the phone.
[`modules/genos-cover`](modules/genos-cover) covers the screen with the Genos mark as soon as the app
stops being active, so neither shows a chat, note or task, and takes the cover away when the app is
active again. It is therefore also behind Control Center, the notification list and a permission
question of the system. A keyboard that is up stays: it is the system's, above every window of the
app.

## Libraries, and why

| Library                                                                                                                                | Why                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `expo`, `react`, `react-native`                                                                                                        | The framework                                               |
| `expo-router` (with `@expo/metro-runtime`, `expo-constants`, `expo-linking`, `react-native-screens`, `react-native-safe-area-context`) | Native tabs, stacks, sheets and links                       |
| `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`                                                     | Expo Router needs them; pinned to the SDK's versions        |
| `expo-notifications`                                                                                                                   | The system's permission, address, taps and icon number      |
| `expo-application`                                                                                                                     | Whether Apple's test or live server sends to this build     |
| `expo-secure-store`                                                                                                                    | The device's key store, for the session                     |
| `expo-sqlite` (with SQLCipher)                                                                                                         | The store on the device: queries, transactions, encryption  |
| `expo-crypto`                                                                                                                          | Random keys and message ids                                 |
| `expo-file-system`                                                                                                                     | The folder for pictures and files, and the system's viewer  |
| `expo-image-picker`                                                                                                                    | The system's photo picker, without a permission, and camera |
| `expo-image-manipulator`                                                                                                               | Writes a chosen picture anew: smaller, without its place    |
| `expo-web-browser`                                                                                                                     | The system's sign-in browser, for Google and GitHub         |
| `@react-native-community/datetimepicker`                                                                                               | The system's calendar, for a due date                       |
| `react-native-webview`                                                                                                                 | Web parts, with our own rules for addresses and messages    |
| `@emoji-mart/data`                                                                                                                     | The emoji list and its English words, the web picker's own  |
| `react-native-enriched-html`                                                                                                           | The message field with formatting, a native text view       |
| `react-native-teleport`                                                                                                                | Moves the one kept web view into the screen that needs it   |
| `socket.io-client`                                                                                                                     | The protocol genos-sockets speaks                           |
| `expo-symbols`                                                                                                                         | Apple's symbols inside our own views                        |
| `react-native-keyboard-controller`                                                                                                     | The message field follows the keyboard, also under a finger |
| `expo-glass-effect`                                                                                                                    | The system's glass behind the message field                 |
| `expo-clipboard`                                                                                                                       | Copying a message                                           |
| `expo-localization`                                                                                                                    | The device's language and right-to-left                     |
| `@react-native-community/datetimepicker`                                                                                               | Apple's own date and time picker, for a reminder            |
| `expo-splash-screen`                                                                                                                   | No blank frame at start                                     |
| `@livekit/react-native`, `@livekit/react-native-webrtc`, `livekit-client`                                                              | Sound and pictures of a huddle; the web's client too        |
| `@livekit/react-native-expo-plugin`, `@config-plugins/react-native-webrtc`                                                             | Put LiveKit and its permission texts into the iOS project   |
| `expo-keep-awake`                                                                                                                      | The screen stays on while the call is looked at             |

No crash reporting service and no analytics: adding one is a decision still to be made.

## How to move to a new Expo version

Expo releases several SDKs a year. Move one SDK at a time.

1. Read the release notes on <https://expo.dev/changelog>, above all the upgrade and
   breaking-change parts, and which Xcode it needs.
2. On a branch: `npm install expo@<exact version>`, then `npx expo install --fix`. Replace every
   `~` or `^` it wrote with the exact version installed (a test checks this).
3. `npx expo-doctor@<exact version>`, then all the checks above.
4. Update the Xcode path in `.github/workflows/ci.yml` if needed. `ios/` is generated again, so
   there is nothing to migrate in it.
5. Look at the simulator screenshots, then try the app on a real iPhone.
6. Update `scripts/audit-allow.json` for advisories that are gone.
7. Remove the `overrides` in `package.json` that the new versions no longer need. The `glob` and
   `minimatch` entries hold those two on patched releases.
