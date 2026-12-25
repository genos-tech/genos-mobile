/**
 * Moving a native view is native code. In tests each part stands where React put it, and says by
 * its test id which place it was sent to.
 */
import type { ReactNode } from "react";
import { View } from "react-native";

export const PortalProvider = ({ children }: { children?: ReactNode }) => children;
export const PortalHost = ({ name }: { name: string }) => <View testID={`host:${name}`} />;
export const Portal = ({ hostName, children }: { hostName?: string; children?: ReactNode }) => (
    <View testID={`portal:${hostName ?? ""}`}>{children}</View>
);
