/** Where the app starts. `phone-host.ts` first: iOS may want a call answered before any screen. */
import "@/platform/android-test-switches";
import { startPhoneCalls } from "@/features/huddle/phone-host";

import "expo-router/entry";

startPhoneCalls();
