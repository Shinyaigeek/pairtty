// react-lang ships a React Native build whose only host elements are View, Text, Pressable and
// ActivityIndicator from "react-native". tsconfig.json points "react-native" here and
// "@openuidev/react-lang" at that build, so react-lang renders into Ink with no bundler step.
// Its web build wraps output in <div>, which Ink drops silently (a blank screen).
// test/seams.test.tsx fails if either alias stops applying.
import { Box, Text as InkText, type BoxProps } from "ink";
import type { ReactNode } from "react";

type ViewProps = BoxProps & { style?: unknown; hidden?: boolean; role?: string; children?: ReactNode };

export function View({ style: _style, hidden, role: _role, ...props }: ViewProps) {
  return hidden ? null : <Box flexDirection="column" {...props} />;
}

export const Text = InkText;
export const Pressable = View;
export const ActivityIndicator = () => null;
