import { fireEvent, screen } from "@testing-library/react-native";

interface Choice {
    key: string;
    title: string;
    items?: Choice[];
}
const menu = (label: string | RegExp) =>
    screen.getByLabelText(label, {
        // A row is read as one thing, and hides the button in it.
        includeHiddenElements: true,
    });
const choices = (label: string | RegExp) => (menu(label).props.groups as Choice[][]).flat();

/** What the native menu of that button offers, from top to bottom. */
export const menuChoices = (label: string | RegExp) => choices(label).map(({ title }) => title);

/** What opens from one of the choices. */
export const subChoices = (label: string | RegExp, of: string) =>
    (choices(label).find(({ title }) => title === of)?.items ?? []).map(({ title }) => title);

/** Chooses one, as the system tells it, also one inside another. */
export function chooseFrom(label: string | RegExp, title: string) {
    const choice = choices(label)
        .flatMap((one) => [one, ...(one.items ?? [])])
        .find((one) => one.title === title);
    if (!choice) throw new Error(`no ${title} in ${menuChoices(label).join(", ")}`);
    return fireEvent(menu(label), "choose", { nativeEvent: { key: choice.key } });
}
