import { render, screen } from "@testing-library/react-native";

import { ChatAskLine } from "@/features/chat/chat-ask-line";
import { type Api } from "@shared/api";
import { createChatAsks } from "@shared/chat-asks";

const mockState = { status: "ready", data: {} as object };
jest.mock("@/features/data/data", () => ({ useDataState: () => mockState }));

const BODY = [
    {
        type: "paragraph",
        content: [{ type: "mention", props: { userId: "00000000-0000-4000-a000-0000000000a1" } }],
    },
];

test("shows what came of the ask under the message, and nothing without the mention", async () => {
    const get = jest.fn().mockResolvedValue({
        supported: true,
        asks: [{ ask_id: 7, message_id: "m-1", state: "done", result: "Nothing to change." }],
    });
    mockState.data = { chatAsks: createChatAsks({ api: { get } as unknown as Api }) };
    const props = { channelId: "c-1", messageId: "m-1", version: "1" };

    await render(<ChatAskLine {...props} body={[]} />);
    expect(get).not.toHaveBeenCalled();

    await render(<ChatAskLine {...props} body={BODY} />);
    // The menu covers both lines for VoiceOver, so they are found as hidden ones.
    const hidden = { includeHiddenElements: true };
    expect(await screen.findByText("Nothing to change.", hidden)).toBeTruthy();
    expect(screen.getByTestId("chat-ask-7", hidden)).toBeTruthy();
});
