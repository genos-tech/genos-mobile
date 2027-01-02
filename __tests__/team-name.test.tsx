/** The team's name under the title of each tab, for a person who has more than one team. */
import { render, screen } from "@testing-library/react-native";

import { TeamName } from "@/features/teams/team-name";

const mockTeams = { teams: null as unknown, open: null as unknown };
jest.mock("@/features/teams/use-teams", () => ({ useTeams: () => mockTeams }));

const kiosk = { id: "a", name: "Kiosk Signs" };
const harbour = { id: "b", name: "Harbour Tours" };

test("the open team is named only when there are several", async () => {
    mockTeams.open = kiosk;
    mockTeams.teams = [kiosk];
    const view = await render(<TeamName />);
    expect(screen.queryByText("Kiosk Signs")).toBeNull();
    mockTeams.teams = [kiosk, harbour];
    await view.rerender(<TeamName key="two" />);
    expect(screen.getByText("Kiosk Signs")).toBeOnTheScreen();
    expect(screen.queryByText("Harbour Tours")).toBeNull();
});
