import type { CapacitorConfig } from "@capacitor/cli";
import { KeyboardResize } from "@capacitor/keyboard";

const config: CapacitorConfig = {
  appId: "in.sethucare.provider",
  appName: "SETHU-CARE Partner",
  webDir: "dist",
  // Native reflows the WebView around the keyboard instead of the OS drawing it OVER the content —
  // without this, the OTP field (the one a technician fills in mid-job, every job) sits under the
  // keyboard on a small Android handset. `packages/core/src/native/keyboard.ts`'s
  // `configureNativeKeyboard()` applies the same mode at runtime as a defensive second half.
  plugins: {
    Keyboard: {
      resize: KeyboardResize.Native,
    },
  },
};

export default config;
