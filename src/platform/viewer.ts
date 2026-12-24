/** The system's own viewer and share sheet. */
import { File } from "expo-file-system";
import { Share } from "react-native";

/** False when the system has no viewer for it. */
export async function view(uri: string, title: string): Promise<boolean> {
    const file = new File(uri);
    if (!(await file.canPreview())) return false;
    await file.preview({ title });
    return true;
}

/** To save it, or to give it to another app. */
export async function share(uri: string): Promise<void> {
    await Share.share({ url: uri });
}
