/** The live connection over socket.io, namespace `/v3` of genos-sockets. */
import { io } from "socket.io-client";

import type { LiveSocket } from "@shared/live";

const ANSWER_MS = 15_000;

export function connectSocket(
    base: string,
    identity: { userId: string; teamId: string },
    token: string
): LiveSocket {
    const socket = io(`${base}/v3`, {
        transports: ["websocket"],
        query: identity,
        // In a header, so it is in no address and no server's access log.
        extraHeaders: { Authorization: token },
        forceNew: true,
        // `LiveConnection` reconnects, each time with a current token.
        reconnection: false,
    });
    return {
        onConnect: (handler) => void socket.on("connect", handler),
        onClose: (handler) => {
            socket.on("disconnect", handler);
            socket.on("connect_error", handler);
        },
        onEvent: (handler) => void socket.onAny(handler),
        request: (name, payload) => socket.timeout(ANSWER_MS).emitWithAck(name, payload),
        close: () => {
            socket.removeAllListeners();
            socket.offAny();
            socket.disconnect();
        },
    };
}
