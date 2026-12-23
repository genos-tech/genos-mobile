import { fireEvent, render, screen } from "@testing-library/react-native";

import { session } from "@/features/session/session";
import { SignInScreen } from "@/features/session/sign-in-screen";
import { markScreenOpened } from "@/platform/simulator-check";
import { testGrant } from "@/features/session/test-session";

jest.mock("@/platform/simulator-check", () => ({ markScreenOpened: jest.fn() }));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return { keyStore: new MemoryStore(), installMark: { isFreshInstall: () => false } };
});

test("records itself for the simulator job only while nobody is signed in", async () => {
    await session.restore();
    await render(<SignInScreen />);
    await fireEvent(screen.getByText("Genos"), "layout");
    expect(markScreenOpened).toHaveBeenCalledWith("sign-in");

    jest.mocked(markScreenOpened).mockClear();
    await session.start(testGrant());
    await fireEvent(screen.getByText("Genos"), "layout");
    expect(markScreenOpened).not.toHaveBeenCalled();
});
