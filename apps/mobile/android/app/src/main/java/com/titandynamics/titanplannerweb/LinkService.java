package com.titandynamics.titanplannerweb;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps the app going with the screen off while a link is open. It sends nothing itself, and stops with the app: the heartbeats
 * then stop, and the aircraft does what its ground station failsafe says.
 */
public class LinkService extends Service {

    static final String TEXT = "text";
    static volatile boolean running;
    private static final String CHANNEL = "link";
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifi;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Link", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        String text = intent == null ? null : intent.getStringExtra(TEXT);
        Notification n = new Notification.Builder(this, CHANNEL)
            .setContentTitle("Link open")
            .setContentText(text == null ? "" : text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(open)
            .setOngoing(true)
            .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        else startForeground(1, n);
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "titanplanner:link");
            awake.acquire();
            wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "titanplanner:link");
            wifi.acquire();
        }
        running = true;
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (awake != null) awake.release();
        if (wifi != null) wifi.release();
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent intent) {
        stopSelf();
        // without its window nobody flies it: the process goes, and the heartbeats with it
        android.os.Process.killProcess(android.os.Process.myPid());
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
