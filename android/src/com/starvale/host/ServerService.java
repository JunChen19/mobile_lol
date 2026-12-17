package com.starvale.host;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import app.cash.quickjs.QuickJs;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.concurrent.atomic.AtomicInteger;

/** The activity can be destroyed or rotated without resetting the running rooms. */
public final class ServerService extends Service {
    public static volatile boolean running, starting;
    public static volatile String url = "", error = "";
    public static volatile int online, rooms, playing;
    private static final String CHANNEL = "lan";
    private static final int PORT = 4173;
    private final SecureRandom rng = new SecureRandom();
    private final AtomicInteger pending = new AtomicInteger();
    private volatile boolean stopping;
    private HandlerThread thread;
    private Handler worker;
    private QuickJs js;
    private Game game;
    private LanServer transport;
    private PowerManager.WakeLock cpu;
    private WifiManager.WifiLock wifi, latency;
    private long networkCheck;
    private String address;

    public interface NativeHost {
        void send(String id, String text);
        void close(String id);
        double now();
        String randomHex(int bytes);
        void stats(int online, int rooms, int games);
    }

    public interface Game {
        void connect(String id);
        void disconnect(String id);
        void message(String id, String text);
        double tick();
        void shutdown();
    }

    private final NativeHost bridge = new NativeHost() {
        public void send(String id, String text) { transport.send(id, text); }
        public void close(String id) { transport.close(id); }
        public double now() { return SystemClock.elapsedRealtimeNanos() / 1_000_000.0; }
        public String randomHex(int bytes) {
            byte[] data = new byte[bytes];
            rng.nextBytes(data);
            String digits = "0123456789abcdef";
            StringBuilder result = new StringBuilder(bytes * 2);
            for (byte value : data) result.append(digits.charAt((value & 255) >> 4)).append(digits.charAt(value & 15));
            return result.toString();
        }
        public void stats(int count, int roomCount, int games) {
            if (stopping) return;
            online = count;
            rooms = roomCount;
            playing = games;
        }
    };

    // The engine is thread-confined. Socket callbacks never invoke JavaScript directly.
    private final LanServer.Listener listener = new LanServer.Listener() {
        public void connect(String id) { enqueue(() -> game.connect(id)); }
        public void disconnect(String id) { enqueue(() -> game.disconnect(id)); }
        public void message(String id, String text) {
            if (pending.incrementAndGet() > 512) {
                pending.decrementAndGet();
                return;
            }
            enqueue(() -> {
                pending.decrementAndGet();
                game.message(id, text);
            });
        }
    };

    private void enqueue(Runnable action) {
        if (stopping) return;
        worker.post(() -> {
            if (stopping || game == null) return;
            try { action.run(); }
            catch (RuntimeException e) { Log.w("Starvale", "Discarding invalid player event", e); }
        });
    }

    private byte[] asset(String name) throws IOException {
        try (InputStream input = getAssets().open(name);
                ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[32768];
            int length;
            while ((length = input.read(chunk)) != -1) buffer.write(chunk, 0, length);
            return buffer.toByteArray();
        }
    }

    // Only bind to the Wi-Fi network. Cars may provide local connectivity without internet.
    private String wifiAddress() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
            LinkProperties props = manager.getLinkProperties(network);
            if (props == null) continue;
            for (LinkAddress link : props.getLinkAddresses()) {
                InetAddress ip = link.getAddress();
                if (ip instanceof Inet4Address && ip.isSiteLocalAddress()) return ip.getHostAddress();
            }
        }
        return null;
    }

    private Notification notification(String text) {
        PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("星瀑峡谷 · 局域网主机").setContentText(text)
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (thread != null) return START_NOT_STICKY;
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "主机运行状态", NotificationManager.IMPORTANCE_LOW));
        startForeground(1, notification("正在启动本地服务器"));
        error = "";
        starting = true;
        thread = new HandlerThread("Starvale-Match", android.os.Process.THREAD_PRIORITY_FOREGROUND);
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(this::startServer);
        return START_NOT_STICKY;
    }

    private void startServer() {
        try {
            address = wifiAddress();
            if (address == null) {
                fail("请先连接车载 Wi-Fi 或其他 Wi-Fi，再开启主机");
                return;
            }
            js = QuickJs.create();
            js.set("nativeHost", NativeHost.class, bridge);
            js.evaluate(new String(asset("host.js"), StandardCharsets.UTF_8), "host.js");
            game = js.get("gameHost", Game.class);
            transport = new LanServer(address, PORT, asset("index.html"), listener);
            if (stopping) return;
            transport.start();
            cpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Starvale:server");
            cpu.acquire();
            WifiManager network = getApplicationContext().getSystemService(WifiManager.class);
            // Android 10–13 can use low latency in the foreground and fall back
            // to high performance in the background. API 34 maps both to low latency.
            if (Build.VERSION.SDK_INT < 34) {
                wifi = network.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Starvale:network");
                wifi.acquire();
            }
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    latency = network.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "Starvale:latency");
                    latency.acquire();
                } catch (RuntimeException unavailable) {
                    Log.w("Starvale", "Low latency Wi-Fi unavailable", unavailable);
                }
            }
            if (stopping) return;
            url = "http://" + address + ":" + PORT + "/";
            running = true;
            starting = false;
            startForeground(1, notification("主机在线　" + url));
            tick();
        } catch (IOException e) {
            Log.e("Starvale", "Server startup", e);
            fail("无法打开局域网端口，请检查 Wi-Fi 和 4173 端口");
        } catch (RuntimeException | LinkageError e) {
            Log.e("Starvale", "Engine startup", e);
            fail("设备无法启动游戏服务，请检查系统兼容性");
        }
    }

    private void tick() {
        if (stopping) return;
        try {
            double wake = game.tick();
            long now = SystemClock.uptimeMillis();
            if (now >= networkCheck) {
                networkCheck = now + 3000;
                if (!address.equals(wifiAddress())) {
                    fail("Wi-Fi 已断开或地址已改变，请重新开启主机");
                    return;
                }
            }
            // The simulation clock includes sleep while Handler uses uptime.
            // Target an absolute deadline, independent of work in this step.
            long delay = Math.round(wake) - SystemClock.elapsedRealtime();
            worker.postDelayed(this::tick, Math.max(1, Math.min(40, delay)));
        } catch (RuntimeException e) {
            Log.e("Starvale", "Simulation stopped", e);
            fail("游戏服务已停止，请重新开启主机");
        }
    }

    private void fail(String message) {
        if (stopping) return;
        error = message;
        stopSelf();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onDestroy() {
        stopping = true;
        running = starting = false;
        url = "";
        online = rooms = playing = 0;
        if (worker != null) {
            worker.removeCallbacksAndMessages(null);
            worker.post(() -> {
                try {
                    if (transport != null) transport.stop();
                    if (game != null) game.shutdown();
                } finally {
                    if (js != null) js.close();
                    if (latency != null && latency.isHeld()) latency.release();
                    if (wifi != null && wifi.isHeld()) wifi.release();
                    if (cpu != null && cpu.isHeld()) cpu.release();
                    thread.quitSafely();
                }
            });
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
