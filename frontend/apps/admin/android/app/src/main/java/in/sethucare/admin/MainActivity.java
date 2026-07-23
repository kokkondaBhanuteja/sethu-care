package in.sethucare.admin;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.sethucare.tabbar.NativeTabBarPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register the in-app native bottom-nav plugin before the bridge loads.
        registerPlugin(NativeTabBarPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
