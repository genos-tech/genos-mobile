/** Where this build's servers are. Set at build time; with none, the app stays on the device. */
import { serverBase } from "@shared/url";

export const servers = {
    api: serverBase(process.env.EXPO_PUBLIC_API_URL, __DEV__),
    live: serverBase(process.env.EXPO_PUBLIC_LIVE_URL, __DEV__),
};
