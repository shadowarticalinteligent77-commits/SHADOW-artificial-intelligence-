package com.shadow.ai.voice

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "ShadowVoice",
    permissions = [
        Permission(
            alias = "microphone",
            strings = [Manifest.permission.RECORD_AUDIO]
        ),
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class ShadowVoicePlugin : Plugin() {

    private var wakeReceiver: BroadcastReceiver? = null

    override fun load() {
        val filter = IntentFilter().apply {
            addAction(ShadowWakeWordService.ACTION_WAKE_DETECTED)
            addAction(ShadowWakeWordService.ACTION_STATE_CHANGED)
        }
        wakeReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                when (intent?.action) {
                    ShadowWakeWordService.ACTION_WAKE_DETECTED -> {
                        val payload = JSObject().apply {
                            put("phrase", intent.getStringExtra(ShadowWakeWordService.EXTRA_WAKE_PHRASE) ?: "Hey Shadow")
                            put("timestamp", java.time.Instant.now().toString())
                        }
                        notifyListeners("wakeWordDetected", payload)
                    }
                    ShadowWakeWordService.ACTION_STATE_CHANGED -> {
                        val payload = JSObject().apply {
                            put("running", intent.getBooleanExtra("running", false))
                            put("reason", intent.getStringExtra("reason") ?: "")
                        }
                        notifyListeners("serviceStateChanged", payload)
                    }
                }
            }
        }
        ContextCompat.registerReceiver(
            context,
            wakeReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun handleOnDestroy() {
        wakeReceiver?.let {
            try {
                context.unregisterReceiver(it)
            } catch (_: Exception) {
            }
        }
        wakeReceiver = null
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        val mic = getPermissionState("microphone").toString().lowercase()
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getPermissionState("notifications").toString().lowercase()
        } else {
            "granted"
        }
        call.resolve(JSObject().apply {
            put("microphone", mic)
            put("notifications", notif)
        })
    }

    @PluginMethod
    fun requestMicrophonePermission(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("microphone", "granted"))
            return
        }
        requestPermissionForAlias("microphone", call, "micPermissionCallback")
    }

    @PermissionCallback
    private fun micPermissionCallback(call: PluginCall) {
        val state = getPermissionState("microphone").toString().lowercase()
        call.resolve(JSObject().put("microphone", state))
    }

    @PluginMethod
    fun startWakeWordService(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "startAfterMicPermission")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "startAfterNotifPermission")
            return
        }

        launchForegroundService(call)
    }

    @PermissionCallback
    private fun startAfterMicPermission(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.resolve(buildStatus("Microphone permission denied by user.", false))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "startAfterNotifPermission")
            return
        }
        launchForegroundService(call)
    }

    @PermissionCallback
    private fun startAfterNotifPermission(call: PluginCall) {
        launchForegroundService(call)
    }

    private fun launchForegroundService(call: PluginCall) {
        val serviceIntent = Intent(context, ShadowWakeWordService::class.java).apply {
            action = ShadowWakeWordService.ACTION_START
            putExtra(ShadowWakeWordService.EXTRA_WAKE_PHRASE, call.getString("wakePhrase", "Hey Shadow"))
            putExtra(ShadowWakeWordService.EXTRA_TITLE, call.getString("notificationTitle", "SHADOW AI · Wake Word Active"))
            putExtra(ShadowWakeWordService.EXTRA_TEXT, call.getString("notificationText", "Listening offline for 'Hey Shadow'"))
            putExtra(ShadowWakeWordService.EXTRA_BOOST, (call.getDouble("boostingScore") ?: 1.5).toFloat())
            putExtra(ShadowWakeWordService.EXTRA_THRESHOLD, (call.getDouble("triggerThreshold") ?: 0.35).toFloat())
        }

        ContextCompat.startForegroundService(context, serviceIntent)
        call.resolve(buildStatus("Foreground wake-word service started with persistent notification.", true))
    }

    @PluginMethod
    fun stopWakeWordService(call: PluginCall) {
        if (!ShadowWakeWordService.isRunning) {
            call.resolve(buildStatus("Wake-word foreground service is already stopped.", false))
            return
        }
        val stopIntent = Intent(context, ShadowWakeWordService::class.java).apply {
            action = ShadowWakeWordService.ACTION_STOP
        }
        context.startService(stopIntent)
        call.resolve(buildStatus("Wake-word foreground service stopped.", false))
    }

    @PluginMethod
    fun getWakeWordServiceStatus(call: PluginCall) {
        call.resolve(
            buildStatus(
                if (ShadowWakeWordService.isRunning) "Sherpa-ONNX foreground listener active"
                else "Foreground listener stopped",
                ShadowWakeWordService.isRunning
            )
        )
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().apply {
                put("opened", true)
                put("reason", "Opened Android battery optimization settings.")
            })
        } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
            call.resolve(JSObject().apply {
                put("opened", true)
                put("reason", "Opened SHADOW AI app info settings.")
            })
        }
    }

    private fun buildStatus(reason: String, running: Boolean): JSObject {
        val mic = getPermissionState("microphone").toString().lowercase()
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getPermissionState("notifications").toString().lowercase()
        } else {
            "granted"
        }
        return JSObject().apply {
            put("supported", true)
            put("running", running)
            put("engine", "sherpa-onnx")
            put("wakePhrase", "Hey Shadow")
            put("micPermission", mic)
            put("notificationPermission", notif)
            put("reason", reason)
        }
    }
}
