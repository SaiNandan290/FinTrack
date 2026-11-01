package app.fintrack.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpiQueuePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
