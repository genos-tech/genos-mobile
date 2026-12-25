import { TextInput } from "react-native";

type Props = {
    placeholder: string;
    onChangeText: (event: { nativeEvent: { text: string } }) => void;
    onFocus?: () => void;
    onBlur?: () => void;
};

/** The system's search field, which has no stand-in of its own for tests. */
export const MockSearchBar = ({ placeholder, onChangeText, onFocus, onBlur }: Props) => (
    <TextInput
        accessibilityLabel={placeholder}
        onChangeText={(text) => onChangeText({ nativeEvent: { text } })}
        onFocus={onFocus}
        onBlur={onBlur}
    />
);
