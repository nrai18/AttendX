package com.attendx.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class RingerForegroundService extends Service {
    public static final String ACTION_START_CLASS_MUTE = "com.attendx.app.ACTION_START_CLASS_MUTE";
    public static final String ACTION_STOP_CLASS_MUTE = "com.attendx.app.ACTION_STOP_CLASS_MUTE";
    public static final String EXTRA_CLASS_NAME = "extra_class_name";
    public static final String EXTRA_UNMUTE_EPOCH = "extra_unmute_epoch";
    public static final int NOTIF_ID = 7001;
    public static final String CHANNEL_ID = "class_silent_session";

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static final String TAG = "RingerForegroundService";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP_CLASS_MUTE.equals(action)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (ACTION_START_CLASS_MUTE.equals(action)) {
            String className = intent.getStringExtra(EXTRA_CLASS_NAME);
            long unmuteEpoch = intent.getLongExtra(EXTRA_UNMUTE_EPOCH, 0L);
            Notification notification = buildNotification(this, className, unmuteEpoch);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    // Compatible with Android 14+ foreground service types
                    startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                } else {
                    startForeground(NOTIF_ID, notification);
                }
            } catch (Exception e) {
                // Prevent Android 12–15 ForegroundServiceStartNotAllowedException / DidNotStartInTime crashes
                Log.w(TAG, "Unable to promote RingerForegroundService to foreground", e);
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            return START_NOT_STICKY;
        }
        stopSelf(startId);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    public static void ensureSilentChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel channel = nm.getNotificationChannel(CHANNEL_ID);
            if (channel == null) {
                channel = new NotificationChannel(CHANNEL_ID, "Silent Mode & Class Session", NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Pinned notification while class is actively running and phone is muted.");
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setBypassDnd(true); // Ensures notification remains visible during DND
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(channel);
            }
        }
    }

    public static Notification buildNotification(Context context, String className, long unmuteEpochMs) {
        ensureSilentChannel(context);
        SimpleDateFormat timeFormat = new SimpleDateFormat("hh:mm a", Locale.getDefault());
        String timeStr = timeFormat.format(new Date(unmuteEpochMs));
        String cleanTitle = (className != null && !className.trim().isEmpty()) ? className.trim() : "Class";
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tapPending = PendingIntent.getActivity(context, 0, tapIntent, piFlags);
        Intent unmuteIntent = new Intent(context, RingerAlarmReceiver.class);
        unmuteIntent.setAction(RingerAlarmReceiver.ACTION_MANUAL_UNMUTE);
        PendingIntent unmutePending = PendingIntent.getBroadcast(context, 1, unmuteIntent, piFlags);
        Intent deleteIntent = new Intent(context, RingerAlarmReceiver.class);
        deleteIntent.setAction(RingerAlarmReceiver.ACTION_NOTIFICATION_DISMISSED);
        PendingIntent deletePending = PendingIntent.getBroadcast(context, 2, deleteIntent, piFlags);
        Notification notif = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_attendx)
            .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.drawable.attendx_notification_icon))
            .setContentTitle("Class in Session")
            .setContentText("Phone is silenced until " + timeStr)
            .setSubText("Do Not Disturb Active")
            .setStyle(new NotificationCompat.BigTextStyle()
                .setBigContentTitle("Class in Session")
                .setSummaryText("Do Not Disturb Active")
                .bigText("🔕 Current Class: " + cleanTitle + "\n\nYour phone is muted via AttendX. It will automatically unmute at " + timeStr + "."))
            .setColor(0xFF10B981)
            .setOngoing(true)
            .setAutoCancel(false)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(tapPending)
            .setDeleteIntent(deletePending)
            .addAction(R.drawable.ic_stat_attendx, "🔊 Unmute Phone", unmutePending)
            .build();
        notif.flags |= Notification.FLAG_ONGOING_EVENT | Notification.FLAG_NO_CLEAR;
        return notif;
    }
}
