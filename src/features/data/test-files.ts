/**
 * An invented picture and an invented file for the pictures of the simulator check. They take the
 * same way as real ones, only that they come from here instead of a server. In the bundle under the
 * same condition as `test-chats.ts`.
 */
import { File, Paths } from "expo-file-system";

import type { Downloader } from "@shared/files";
import type { Outgoing } from "@shared/outgoing";

const CONTENT: Record<string, string> = {
    // Two emoji of the invented team.
    "test-emoji-party.png":
        "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAA2klEQVR42u2aMQ6AIAxFvYSbg5P3P4gn" +
        "ctFN42AE+uGXT5swou8lCqVlmiKeOPb5TBldQruTsYLTRNDgzURqg1cVaQ0PlWDBQyTY8CYJL/BFEt7g" +
        "syW6FvAKnyzRtYB3+F+J3Aety3aPlnPh8LkglrmfElb4VBDLXF0BxOfTWuAlUbISsP8BswBzFYIJuNkP" +
        "QiAEQmAgAdQmRN2NrS+n50KlKUGVNAKdTpQM2KGGIUE9kVkl3J2La4PrVyWiMhf1UdEK9bgNDokWk0ST" +
        "T6LNKtPolrlqIHPZgx0XbNqPpnAYFJ8AAAAASUVORK5CYII=",
    "test-emoji-genos.png":
        "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAApklEQVR42u2Z2w2AIBAEqcvabNkaNP6a" +
        "EKMex6y3m/BJmCE8LtCa08+6bPvZpOFlJaQFrvBSEj14GQlpgTt4vIQFFOCxEhawwEO4aIFQyTcwWX1C" +
        "wWc1afhfSEgvI/l9MOQUQsFTJVLuAxQ8RWJarYMBzxbBVp/46rT07KcKSO8Bn0AWqHyRfYGQFMA9u5QR" +
        "wD4ARw6KFMD/5IwcJE0gs1hsjuPUyAH6XkdUmZ7xFgAAAABJRU5ErkJggg==",
    // Three small moving pictures for the GIF search.
    "test-gif-1.gif":
        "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",
    "test-gif-2.gif":
        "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",
    "test-gif-3.gif":
        "R0lGODlhyACWAIEAAODy/ji9+A6l6QKExyH/C05FVFNDQVBFMi4wAwEAAAAh+QQAHgAAACwAAAAAyACWAAAI" +
        "/wABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzBjypxJs6bN" +
        "mzhz6tzJs6fPn0CDCh1KtKjRo0iTKl3KtKnTp1CjSp1KtarVq1izat3KtavXr2DDih1LtqzZs2jTql3Ltq3b" +
        "t3Djyp1Lt67du3jz6t3Lt6/fv4ADCx5MuLDhw4gTK17MuPHBAJAjSw7QcbLlypYlY84MeTPnjJxDd6YoOnTF" +
        "0p9Jo76serVmia5NQ4yd+iHtzBFvs7at+3XD3rUVAsfNcPhu4cZ9I08+OiFz4o+fT3YuXXnB6tYJYo+McHt2" +
        "AN65G/8M31w7+ejkKQtM75u9ePDu1cN3PzB+Z/v38c+Pv58+/v8ABijggAQWaOCBCCao4IIMNujggxBGKOGE" +
        "FFZo4YUYZqjhhhx26OGHIIYo4ogklmjiiSimqOKKLLbo4oswxijjjDTWaOONOOao44489hibAEAGKaQA2w1p" +
        "ZJFGColkkkAuySRkTQLH5JRR9kbllMNd+aSUWh7JZZde/gjmlmKOGaZrZiZ5W5pnrsammqi9SaZocsJZWp1t" +
        "cobnkG7uyaeefuYZWaCCQkmokoAeWqVliiI6WaOOSgZpkJlNuuigllZqaZWbOtoppYZ+iqmooYr6qZKnUppq" +
        "k6sS2eqrsMb/KuustNZq66245qrrrrz26uuvwAYr7LDEFmvsscgmq+yyzDbr7LPQRivttNRWa+212Gar7bbc" +
        "duvtt+CGK+645JZr7rnopqvuuuymOcC78A7QaLz0vjtvvfHei6+9iu4Lr77+/itnwP7WSfC+Bh9cb8IK5ztw" +
        "wwubCTHCEk8c8ZgWXwxmxvS6y3HHWn6Mb5ciazxlySBfibLDKq/MspEumyxkzCnDTLPASd6Ms806y8tzzzn3" +
        "zO+QQg89c9FBF+2zAEqz3DTOTw8d9dJTy1u11VUznfXVWl/t9ddghy322GSXbfbZaKet9tpst+3223DHLffc" +
        "dNdt991456333nz3P+3334AHLvjghBdu+OGIJ6744ow37vjjkEcu+eSUV2755ZhnrvnmnHfu+eeghy766KSX" +
        "bvrpqKeu+uqst25xQAAh+QQBHgAEACwAADIAyABEAIHg8v44vfgOpekChMcI/wADBCBAsKDBgwQAKFzIEABB" +
        "gRAjCkRIsWDDiw8lSqxY8WLDjBohcqTokSHIkANHHiy58CRKkSRZtjz4MmJHmQoR1oSJEGdOmjtT9vSpM+hN" +
        "nEWDCk1IlKNSgz4dOjVqsWnFp1WRTt0J1SpFpQKjqiyoVOxYAmW9jkyrdSxbmWfR1uzqMa7Bl3Qx2nVpM6ve" +
        "vXj9ftwrN2TewYANr/xLWPHhn4QL930sNbJjwZAbaxyKOHLhkTM9k53IMbToz6Uzi+YZs/Jp1pxP3x3rWvbS" +
        "jrJnq6z9mnZusr5/Cx9OvLjx48iTK1/OvLnz59CjS59Ovbr169iza9/Ovbv37+DDi/8fT768+fPo06tfz769" +
        "+/fw48ufT7++/fv48+vfz7+///8ABijggAQWaOCBCCY4nQAMNuigAIkF9uCEEaJE0IQPVqgYhg5quBkBHDbo" +
        "4UYFhdjhV1QZZKKIKHJ10IoMXpViiTDK6KKKNbY4F0UwQjjajTzmyNdlCPV414xFCilZYBUZ+eOOI/WI1VhS" +
        "IslRlUBGCeOUKmEJ5VkhHkkkmByK+eFeYT5JIpplqjmZXWkOSRphGCb1JpsZArUmnRTqeSecfZoJG6B5Cjqn" +
        "Zyza+FuiLS4a41aO+qhobowmJZykTg2H6VWautWpSredtulXCpZq6qmopqrqqqy26uqrsMbhKuustNZq6624" +
        "5qrrrrz26uuvwAYr7LDEFmvsscgme2mfAzTr7LMD4NkmtNRKWycB1EJrLbPZOrttnt16S2igBYX7bJNKEmSu" +
        "uEmuiNC6zaLr7kHwRhvkvAbVK2+bFelLI74U+XthuvTCiyPA7xr8r4kjCQwiw2fV6+RYEhPcL7wTq1Qxwhxt" +
        "HGdc4R5MLsjdilyoXSEvfDLJ2Zp84l4pD3wtYS2/ODLK1dq8Ms7a6vwyzTm7PCrL5/pcKdD2yvsbu/cuHe+V" +
        "j8rGdLtOJ9300lQOZ3WTWmct3NY8dt3lQQEBACH5BAEeAAQALAAAMgDIAE0AgeDy/ji9+A6l6QKExwj/AAEA" +
        "IEAggMGDCAMQXMiwIUGBECMKJJiwosOLCyVqpFgRIUaMGiVy7Gjw48WQEUeSNOkQ5cCGJBOCdAnRYUyPJ2lO" +
        "hHmzZE6dNnsq/EkzaM+ZQC8KHfpQ50uMSxk6fapUqFSnJqNmxPpRa9OkWYVOZblw6ViyBcVyJWt2Lcu2YNHG" +
        "vBoSLc+OdDfaLbtya929KmX61Qt47mCRgAP7zFszsWKmh3c6xtvw72SLlQknpsxYsuO0kFt6/gzaZGPSI02P" +
        "/nxQNVXSrT+eRl2Q7GvUoU/SZpi75e6ytn9TDC68uPHjyJMrX868ufPn0KNLn069uvXr2LNr3869u/fv4MOL" +
        "/x9Pvrz58+jTq1/Pvr379/Djy59Pv779+/jz69/Pv7///wAGKOCABBZo4IEIJqjgguAdRYAAEEYooQCF3UTQ" +
        "hBhWaBiGE2rYF4cSekgZiBGKiBNDJIZYlYMopgghVFY15OKLK1oo44wwsrjQjBTWyNlFPPIWI0ZB8qWjQ0U+" +
        "hhmROBppI5MuCmkYWTx6xVKVQ145o5UmYXnkR172BRiJUi65F5lOCjYmiGWqeSabaZ74JodtxuYYnXfJuWaH" +
        "edqZGJ519oYWoHEKSmWGff5WYleLobZojorSCOluj64YaY+TUspWcZh2xemmwnUK1advMWjqqaimquqqrLbq" +
        "6quwxv0q66y01mrrrbjmquuuvPbq66/ABivssMQWa+yxyCarrKMpEjTAs9BGO8CecEprLbV4WisttohqGy23" +
        "fHoL7aFRNiTut0A2ydC546Zb7rrsTutus+bGCyW98LKLpLoXxSvvhfw65G+L7/Zr744B16svwgULfHCSLPkL" +
        "sUkSJ4xRxQ1/hDG+EbNrccfaEowoYOKKzCfJ3pqsIsohMzzyXiVnbFfLKosK87U3npwYzS5XyjK6NZPWMpq0" +
        "tQvlb0a7i/SzXUqKWtL72uxY0nAiTWVx/4KJ9dXCZU3k1kEvSx6hYoP3ctlmr4x2eDqv/V3bbnendtzezU03" +
        "d3bfrV1AADs=",
    // Two small screens on a table.
    "test-chat-kiosks.png":
        "iVBORw0KGgoAAAANSUhEUgAAAsQAAAG8BAMAAAAr4q6BAAAAFVBMVEX7+PDm3M3JtJi5r6IuXn3FVmsr" +
        "MDbGoZXcAAADl0lEQVR42u3csXGDQBBAUSLnTlTABcSacQMEKsCJC5AC+i9BqcceGDiEdg/er2DvzUJw" +
        "YtR9auc6BIgRCzFixEKMWIgRIxZixIiFGLEQI0YsxIgRCzFiIUaMWIgRIxZixEKMGLEQI0YsxIiFGDFi" +
        "IUaMWIgRCzFixEKMGPFkl/H9tTpVHfEY0r3JqeqILzGHGVucqo446izzp8k5VSVx2FlmH8qcU9URx63L" +
        "3MLknApxVuLAs8w8kzmnqiOOXJfphck5FWLEpyUOPcvkay/nVIgRI0aMGDFixIgRI0bcAHH3xj4WE6ea" +
        "CjFixIgRI0aMGDFixIgRI0aMGDFixIgRI0aMGDFixIgRI0Z8NuLbtoZ9iG+7NSBGjBgxYsSIESNGjBgx" +
        "YsSIESNGjBgxYsSIESNGjBgxYj/y+44CMWLEiBEjRowYMWLEiBEj3nxHMSBGjBgxYsSI44i/duuKGDFi" +
        "xIgRI0aMGDFixIgRI0aM2E0bYsSIEfuRHzFixIgRI0aMGHFTxC+/kUCMGDFixIgRI0aMGDFixIgRIz4M" +
        "cYavOw5+04YYMWLEiBEjRowYMWLEiBEjRuxrIMSIESNGjBgxYsSIESNGjPhkdxRXxIgRI0aMGDFixIgR" +
        "I0aMGDFixG7aECNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgx" +
        "YsQriX9263sDcYapECNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNG" +
        "jBgxYsSIESNGjBgxYsSIESNGjBgx4hpif5aAGDFixIgRI0aMGDFixIgRI0aMGDFixIgRI0aMGDFixIgR" +
        "Iz45cUj3pqZCjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjLiKuCwr9jCPpqb6E2LEiBEjRowYMWLE" +
        "iBEjRowYMWLEv+pDD9PWVIgRn5a45HzpNfAqXk7cp1yXPv8SI05EXHI+kfnfEyuI+5Tr0qdf4hXEYadp" +
        "capK4pLzgUz+mlhHHLIxrU5VSfyyjX+UmEKmQowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLE" +
        "iBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowY8SGIhRgxYiFGjFiIEQsxYsRC" +
        "jBixECMWYsSIhRgxYiFGLMSIEQsxYsRCjFj/egLVJEdXqfCq7gAAAABJRU5ErkJggg==",
    // One page with opening hours.
    "test-chat-hours.pdf":
        "JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9i" +
        "ago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBl" +
        "L1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA0MjAgNTk1XS9Db250ZW50cyA0IDAgUi9SZXNv" +
        "dXJjZXM8PC9Gb250PDwvRiA1IDAgUj4+Pj4+PgplbmRvYmoKNCAwIG9iago8PC9MZW5ndGggMTY3Pj5z" +
        "dHJlYW0KQlQgL0YgMjggVGYgNDAgNTIwIFRkIChPcGVuaW5nIGhvdXJzKSBUaiAvRiAxNCBUZiAwIC01" +
        "MCBUZCAoTW9uZGF5IHRvIEZyaWRheSAxMDowMCB0byAxODowMCkgVGogMCAtMjYgVGQgKFNhdHVyZGF5" +
        "IDEwOjAwIHRvIDE2OjAwKSBUaiAwIC0yNiBUZCAoQ2xvc2VkIG9uIFN1bmRheSkgVGogRVQKZW5kc3Ry" +
        "ZWFtCmVuZG9iago1IDAgb2JqCjw8L1R5cGUvRm9udC9TdWJ0eXBlL1R5cGUxL0Jhc2VGb250L0hlbHZl" +
        "dGljYT4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAg" +
        "biAKMDAwMDAwMDA1NCAwMDAwMCBuIAowMDAwMDAwMTA1IDAwMDAwIG4gCjAwMDAwMDAyMTYgMDAwMDAg" +
        "biAKMDAwMDAwMDQzMSAwMDAwMCBuIAp0cmFpbGVyPDwvU2l6ZSA2L1Jvb3QgMSAwIFI+PgpzdGFydHhy" +
        "ZWYKNDk0CiUlRU9GCg==",
};

const download: Downloader = ({ url, to }) => {
    // A picture that is drawn small is asked for with "?w=800" behind its name.
    const content = CONTENT[url.split("?")[0]!.split("/").pop() ?? ""];
    if (content) new File(to).writeSync(content, { encoding: "base64" });
    return {
        answer: Promise.resolve({ status: content ? 200 : 404, problem: "" }),
        cancel: () => {},
    };
};

export const TEST_FILES = {
    base: "https://files.example.test",
    token: async () => "test",
    download,
};

/** Chosen for the third chat, and not sent. */
export async function chooseTestFiles(outgoing: Outgoing): Promise<void> {
    const key = "test-chat-3";
    if (outgoing.chosen(key).length) return;
    const copy = (name: string) => {
        const file = new File(Paths.cache, name);
        file.writeSync(CONTENT[name]!, { encoding: "base64" });
        return file.uri;
    };
    await outgoing.add(key, [
        { uri: copy("test-chat-kiosks.png"), name: "kiosk-versions.png", mime: "image/png" },
        { uri: copy("test-chat-hours.pdf"), name: "opening-hours.pdf", mime: "application/pdf" },
    ]);
}
