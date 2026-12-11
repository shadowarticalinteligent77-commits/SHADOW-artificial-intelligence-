package com.shadow.ai.voice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import kotlin.concurrent.thread

/**
 * SHADOW AI (com.shadow.ai) — Offline "Hey Shadow" Wake-Word Foreground Service
 *
 * Designed for Vivo Y29 5G (6GB RAM, Android 14/15):
 * - Uses Sherpa-ONNX quantized INT8 KWS (~30-70 MB RAM, 100% offline, ₹0 cost).
 * - Enforces RECORD_AUDIO runtime check before startForeground(MICROPHONE).
 * - Displays a persistent ongoing notification with a 1-tap "Stop Listening" action.
 * - Immediately releases AudioRecord & ONNX resources in onDestroy().
 */
class ShadowWakeWordService : Service() {

    companion object {
        const val CHANNEL_ID = "shadow_wake_word_channel"
        const val NOTIFICATION_ID = 5051
        const val ACTION_START = "com.shadow.ai.voice.START_WAKE_WORD"
        const val ACTION_STOP = "com.shadow.ai.voice.STOP_WAKE_WORD"
        const val ACTION_WAKE_DETECTED = "com.shadow.ai.voice.WAKE_WORD_DETECTED"
        const val ACTION_STATE_CHANGED = "com.shadow.ai.voice.STATE_CHANGED"

        const val EXTRA_WAKE_PHRASE = "wakePhrase"
        const val EXTRA_TITLE = "notificationTitle"
        const val EXTRA_TEXT = "notificationText"
        const val EXTRA_THRESHOLD = "triggerThreshold"
        const val EXTRA_BOOST = "boostingScore"

        @Volatile
        var isRunning: Boolean = false
            private set

        private const val SAMPLE_RATE = 16000
    }

    private var audioRecord: AudioRecord? = null
    private var spotter: KeywordSpotter? = null
    private var workerThread: Thread? = null

    @Volatile
    private var keepListening = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelfCleanly("Stopped by user privacy control")
            return START_NOT_STICKY
        }

        // Respect Android 14+ restriction: never start microphone foreground service without RECORD_AUDIO
        val micGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!micGranted) {
            broadcastState(false, "RECORD_AUDIO permission not granted")
            stopSelf()
            return START_NOT_STICKY
        }

        val wakePhrase = intent?.getStringExtra(EXTRA_WAKE_PHRASE) ?: "Hey Shadow"
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "SHADOW AI · Wake Word Active"
        val text = intent?.getStringExtra(EXTRA_TEXT)
            ?: "Listening offline for \"$wakePhrase\" · Tap Stop to mute mic"
        val threshold = intent?.getFloatExtra(EXTRA_THRESHOLD, 0.35f) ?: 0.35f
        val boost = intent?.getFloatExtra(EXTRA_BOOST, 1.5f) ?: 1.5f

        createNotificationChannel()
        val notification = buildPersistentNotification(title, text)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        if (!keepListening) {
            startSherpaKwsLoop(wakePhrase, threshold, boost)
        }

        // Never allow Android OS to silently restart microphone capture without user intent
        return START_NOT_STICKY
    }

    private fun startSherpaKwsLoop(wakePhrase: String, threshold: Float, boost: Float) {
        keepListening = true
        isRunning = true
        broadcastState(true, "Listening offline with Sherpa-ONNX")

        workerThread = thread(start = true, name = "shadow-kws-thread") {
            try {
                val modelConfig = OnlineModelConfig(
                    transducer = OnlineTransducerModelConfig(
                        encoder = "sherpa-onnx/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
                        decoder = "sherpa-onnx/decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
                        joiner = "sherpa-onnx/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
                    ),
                    tokens = "sherpa-onnx/tokens.txt",
                    numThreads = 2,
                    debug = false,
                    provider = "cpu",
                    modelType = "zipformer2"
                )

                val kwsConfig = KeywordSpotterConfig(
                    featConfig = FeatureConfig(
                        sampleRate = SAMPLE_RATE,
                        featureDim = 80
                    ),
                    modelConfig = modelConfig,
                    maxActivePaths = 4,
                    keywordsFile = "sherpa-onnx/keywords.txt",
                    keywordsScore = boost,
                    keywordsThreshold = threshold
                )

                val kws = KeywordSpotter(assetManager = assets, config = kwsConfig)
                spotter = kws
                val stream = kws.createStream()

                val minBuffer = AudioRecord.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                )
                val bufferSizeInBytes = maxOf(minBuffer, SAMPLE_RATE / 5 * 2) // ~200ms buffer
                val recorder = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSizeInBytes
                )

                if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                    throw IllegalStateException("AudioRecord failed to initialize on microphone")
                }

                audioRecord = recorder
                recorder.startRecording()

                // Process 100ms chunks (1600 samples) to balance instant trigger vs battery on Vivo Y29 5G
                val pcmChunk = ShortArray(1600)
                val floatChunk = FloatArray(1600)

                while (keepListening) {
                    val read = recorder.read(pcmChunk, 0, pcmChunk.size)
                    if (read == AudioRecord.ERROR_INVALID_OPERATION || read == AudioRecord.ERROR_BAD_VALUE) {
                        broadcastState(false, "AudioRecord stream interrupted (code $read)")
                        break
                    }
                    if (read > 0) {
                        for (i in 0 until read) {
                            floatChunk[i] = pcmChunk[i] / 32768.0f
                        }
                        stream.acceptWaveform(floatChunk.copyOfRange(0, read), SAMPLE_RATE)
                        while (kws.isReady(stream)) {
                            kws.decode(stream)
                            val detected = kws.getResult(stream).keyword
                            if (detected.isNotBlank()) {
                                val hitIntent = Intent(ACTION_WAKE_DETECTED).apply {
                                    setPackage(packageName)
                                    putExtra(EXTRA_WAKE_PHRASE, wakePhrase)
                                }
                                sendBroadcast(hitIntent)
                                kws.reset(stream)
                            }
                        }
                    }
                }

                stream.release()
            } catch (ex: Exception) {
                broadcastState(false, ex.message ?: "Sherpa-ONNX wake-word engine error")
            } finally {
                releaseAudioAndModel()
                isRunning = false
                keepListening = false
                stopSelf()
            }
        }
    }

    private fun releaseAudioAndModel() {
        try {
            audioRecord?.stop()
        } catch (_: Exception) {
        }
        try {
            audioRecord?.release()
        } catch (_: Exception) {
        }
        audioRecord = null
        try {
            spotter?.release()
        } catch (_: Exception) {
        }
        spotter = null
    }

    private fun stopSelfCleanly(reason: String) {
        keepListening = false
        isRunning = false
        releaseAudioAndModel()
        broadcastState(false, reason)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        keepListening = false
        isRunning = false
        releaseAudioAndModel()
        broadcastState(false, "Service destroyed")
        super.onDestroy()
    }

    private fun broadcastState(running: Boolean, reason: String) {
        val intent = Intent(ACTION_STATE_CHANGED).apply {
            setPackage(packageName)
            putExtra("running", running)
            putExtra("reason", reason)
        }
        sendBroadcast(intent)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SHADOW Wake-Word Microphone",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Persistent privacy indicator while SHADOW listens offline for 'Hey Shadow'."
                setShowBadge(false)
            }
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildPersistentNotification(title: String, text: String): Notification {
        val openIntent = packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent().apply {
                setClassName(packageName, "$packageName.MainActivity")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, ShadowWakeWordService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_media_pause, "Stop Listening", stopPending)
            .build()
    }
}
