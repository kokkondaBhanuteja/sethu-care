import type { CapacitorConfig } from "@capacitor/cli";
import { KeyboardResize } from "@capacitor/keyboard";

const config: CapacitorConfig = {
  appId: "in.sethucare.customer",
  appName: "SETHU-CARE",
  webDir: "dist",
  // Native reflows the WebView around the keyboard instead of the OS drawing it OVER the content —
  // without this, the sign-in phone/OTP fields sit under the keyboard on a small Android handset.
  // `packages/core/src/native/keyboard.ts`'s `configureNativeKeyboard()` applies the same mode at
  // runtime as a defensive second half.
  plugins: {
    Keyboard: {
      resize: KeyboardResize.Native,
    },
  },
};

export default config;
