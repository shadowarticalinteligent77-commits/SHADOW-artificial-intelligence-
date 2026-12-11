package com.shadow.ai

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.shadow.ai.voice.ShadowVoicePlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ShadowVoicePlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
