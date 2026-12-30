package com.specs.shop;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WhatsAppCampaignPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
