package io.github.simbio11.sikdan;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * 식단 계획을 AI 가 짜는 동안 띄워 두는 '앞쪽(foreground) 서비스'.
 * 안드로이드는 화면에서 벗어난 앱을 잠시 뒤 멈추게 하는데, 이 서비스가 떠 있는 동안은 앱이 계속 돌아서
 * 다른 앱을 써도 식단 짜기(웹 화면의 AI 요청)가 이어진다. 일이 끝나면 웹 화면이 끈다(SikdanPlugin.keepAlive).
 */
public class PlanService extends Service {

    static final String CHANNEL = "sikdan-plan";
    static final int NOTICE_ID = 4100;
    // 떠 있는 동안은 진행 글만 바꾼다(배경에서 서비스를 다시 시작하면 막힐 수 있어서)
    static volatile boolean running = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null && intent.getStringExtra("title") != null ? intent.getStringExtra("title") : "식단 계획";
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "AI가 식단을 짜는 중이에요";
        Notification n = notice(this, title, text);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0;
        try {
            ServiceCompat.startForeground(this, NOTICE_ID, n, type);
            running = true;
        } catch (Exception e) {
            // 휴대폰이 허락하지 않으면(배경에서 시작 등) 그냥 끈다. 식단 짜기는 앱을 다시 열면 이어진다.
            if (!running) stopSelf();
        }
        return START_NOT_STICKY;
    }

    // 진행 알림 글만 바꾸기
    static void update(Context ctx, String title, String text) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTICE_ID, notice(ctx, title, text));
    }

    static Notification notice(Context ctx, String title, String text) {
        makeChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_sikdan)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(0, 0, true)
            .setContentIntent(tap)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    private static void makeChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "식단 짜는 중", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("AI가 식단과 레시피를 찾는 동안 보여요");
        nm.createNotificationChannel(ch);
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        // 안드로이드 15+: 하루 쓸 수 있는 시간을 넘기면 끈다
        stopSelf();
    }
}
