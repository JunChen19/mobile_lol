package com.starvale.host;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.io.IOException;
import java.io.InputStream;
import java.util.EnumMap;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

/** A thin local control surface. ServerService owns the host across Activity recreation. */
public final class MainActivity extends Activity {
    private static final int CREAM = 0xffffeabe, GOLD = 0xfff6cf84, MUTED = 0xffb6cfdf;
    private static final int MINT = 0xff76ebc3, WARN = 0xffffab97;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            refresh();
            handler.postDelayed(this, 1000);
        }
    };
    private final TextView[] counters = new TextView[3];
    private TextView heading, status, prompt, message, address, hint;
    private LinearLayout instructions, pairing, metrics;
    private Button toggle, copy;
    private ImageView qr;
    private Dialog zoom, confirmation;
    private boolean compact, wide, stopAction;
    private int pending;
    private long deadline, copiedUntil;
    private String currentUrl = "", localError = "";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(0x66061524);
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        else window.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        Configuration conf = getResources().getConfiguration();
        int width = conf.screenWidthDp, height = conf.screenHeightDp;
        wide = width >= 580 && width > height;
        compact = height < (wide ? 510 : 680) || width < 360;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff061523);
        root.addView(new Landscape(), MATCH_PARENT, MATCH_PARENT);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.setVerticalScrollBarEnabled(false);
        root.addView(scroll, MATCH_PARENT, MATCH_PARENT);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                scroll.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                scroll.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        LinearLayout deck = stack(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        int side = dp(wide ? Math.max(16, (width - 1100) / 2) : 14);
        int top = dp(compact ? 12 : 26);
        deck.setPadding(side, top, side, top);
        scroll.addView(deck, new ScrollView.LayoutParams(MATCH_PARENT, WRAP_CONTENT));

        LinearLayout brand = stack(LinearLayout.VERTICAL);
        TextView subtitle = text("局域网主机", 14, GOLD, true);
        subtitle.setLetterSpacing(0.25f);
        subtitle.setShadowLayer(dp(4), 0, dp(1), Color.BLACK);
        add(brand, subtitle, 0);
        TextView title = text("星瀑峡谷", compact ? 34 : wide ? 51 : 41, CREAM, true);
        title.setTypeface(Typeface.SERIF, Typeface.BOLD);
        title.setLetterSpacing(0.09f);
        title.setShadowLayer(dp(6), 0, dp(2), 0xff041223);
        add(brand, title, 4);
        LinearLayout crest = stack(LinearLayout.HORIZONTAL);
        crest.addView(rule(), dp(56), dp(1));
        crest.addView(text("  ◆  ", 12, GOLD, false));
        crest.addView(rule(), dp(56), dp(1));
        add(brand, crest, 2);

        if (wide) {
            LinearLayout.LayoutParams left = new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f);
            left.gravity = Gravity.TOP;
            left.topMargin = dp(compact ? 0 : 7);
            deck.addView(brand, left);
        } else {
            add(deck, brand, 0);
            deck.addView(new View(this), new LinearLayout.LayoutParams(1, dp(compact ? 42 : 86), 1f));
        }

        int cardWidth = wide ? Math.min(484, Math.max(310, (int) (width * .53f))) : Math.min(456, width - 28);
        LinearLayout panel = stack(LinearLayout.VERTICAL);
        panel.setBackground(surface(0xf21a3d54, 0xf9091e31, 0xffc7a466, 12));
        int pad = dp(compact ? 15 : 21);
        panel.setPadding(pad, pad, pad, pad);
        panel.setElevation(dp(9));
        deck.addView(panel, Math.max(dp(240), dp(cardWidth)), WRAP_CONTENT);

        LinearLayout row = stack(LinearLayout.HORIZONTAL);
        heading = text("", compact ? 19 : 23, CREAM, true);
        heading.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        row.addView(heading, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f));
        status = text("", 13, MINT, true);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        row.addView(status);
        add(panel, row, 0);
        add(panel, rule(), compact ? 9 : 15, dp(1));

        instructions = stack(LinearLayout.VERTICAL);
        prompt = text("", compact ? 17 : 19, Color.WHITE, true);
        add(instructions, prompt, 0);
        message = text("", 14, MUTED, false);
        message.setLineSpacing(dp(2), 1.12f);
        add(instructions, message, 8);
        add(panel, instructions, compact ? 15 : 26);

        pairing = stack(LinearLayout.HORIZONTAL);
        qr = new ImageView(this);
        qr.setScaleType(ImageView.ScaleType.FIT_XY);
        qr.setContentDescription("加入大厅的二维码，点按放大");
        qr.setOnClickListener(v -> enlarge());
        int qrSize = dp(Math.min(compact ? 124 : 172, Math.round(cardWidth * .38f)));
        pairing.addView(qr, qrSize, qrSize);
        LinearLayout how = stack(LinearLayout.VERTICAL);
        how.setPadding(dp(compact ? 10 : 14), 0, 0, 0);
        add(how, text("连接同一 Wi-Fi", compact ? 14 : 16, CREAM, true), 0);
        add(how, text("手机扫码，或在浏览器中打开下方网址", 13, MUTED, false), 6);
        copy = button(false);
        copy.setOnClickListener(v -> copyAddress());
        add(how, copy, compact ? 7 : 12);
        pairing.addView(how, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        add(panel, pairing, compact ? 10 : 18);

        address = text("", 18, 0xffb4f1ff, true);
        address.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        address.setTextIsSelectable(true);
        address.setMaxLines(1);
        address.setAutoSizeTextTypeUniformWithConfiguration(11, 19, 1, TypedValue.COMPLEX_UNIT_SP);
        address.setBackground(surface(0xff061a2b, 0xff0a2439, 0xff36566a, 5));
        add(panel, address, compact ? 8 : 13, dp(compact ? 35 : 44));

        metrics = stack(LinearLayout.HORIZONTAL);
        String[] labels = {"在线玩家", "房间", "对局进行中"};
        for (int i = 0; i < labels.length; i++) {
            if (i > 0) metrics.addView(rule(), dp(1), dp(28));
            LinearLayout unit = stack(LinearLayout.VERTICAL);
            counters[i] = text("0", compact ? 20 : 24, GOLD, true);
            add(unit, counters[i], 0);
            add(unit, text(labels[i], 12, MUTED, false), 2);
            metrics.addView(unit, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f));
        }
        add(panel, metrics, compact ? 9 : 16);
        toggle = button(true);
        toggle.setOnClickListener(v -> toggleHost());
        add(panel, toggle, compact ? 12 : 22, dp(compact ? 46 : 54));
        hint = text("本机仅托管对局，游戏在手机浏览器中运行", 12, MUTED, false);
        add(panel, hint, compact ? 8 : 13);
        setContentView(root);
        root.requestApplyInsets();
    }

    private void toggleHost() {
        if (pending != 0 || ServerService.starting) return;
        if (!ServerService.running) {
            command(true);
        } else if (ServerService.online == 0 && ServerService.playing == 0) {
            command(false);
        } else {
            confirmation = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("关闭主机？")
                    .setMessage("在线玩家将全部断开，进行中的对局会立即结束。")
                    .setNegativeButton("保持运行", null)
                    .setPositiveButton("确认关闭", (d, which) -> command(false)).show();
        }
    }

    private void command(boolean start) {
        localError = "";
        pending = start ? 1 : -1;
        deadline = SystemClock.elapsedRealtime() + 3000;
        Intent intent = new Intent(this, ServerService.class);
        try {
            if (start) {
                if (startForegroundService(intent) == null) {
                    pending = 0;
                    localError = "未能开启主机，请稍后重试。";
                }
            } else if (!stopService(intent)) pending = 0;
        } catch (RuntimeException e) {
            pending = 0;
            if (start) localError = "系统未允许启动服务，请保持应用在前台并重试。";
            else Toast.makeText(this, "未能关闭主机，请重试", Toast.LENGTH_SHORT).show();
        }
        refresh();
    }

    private void refresh() {
        long now = SystemClock.elapsedRealtime();
        boolean running = ServerService.running;
        boolean starting = ServerService.starting;
        String link = ServerService.url, error = ServerService.error;
        link = link == null ? "" : link.trim();
        if (error == null) error = "";
        if (!localError.isEmpty()) error = localError;
        if (now >= deadline || (pending == 1 && (starting || running || !error.isEmpty()))
                || (pending == -1 && !running))
            pending = 0;
        boolean ready = running && !link.isEmpty();
        boolean busy = starting || pending != 0;
        String state = pending == -1 ? "正在关闭" : busy ? "正在启动" : ready ? "主机在线"
                : running ? "等待网络" : error.isEmpty() ? "未开启" : "已停止";
        set(heading, ready ? "手机加入大厅" : "游戏主机");
        set(status, "●  " + state);
        status.setTextColor(busy ? GOLD : ready ? MINT : running || !error.isEmpty() ? WARN : MUTED);
        instructions.setVisibility(ready ? View.GONE : View.VISIBLE);
        pairing.setVisibility(ready ? View.VISIBLE : View.GONE);
        address.setVisibility(ready ? View.VISIBLE : View.GONE);
        metrics.setVisibility(running ? View.VISIBLE : View.GONE);
        set(prompt, busy ? "请稍候" : !error.isEmpty() ? "主机未运行" : running ? "请检查 Wi-Fi" : "在手机上加入对战");
        set(message, busy ? state + "游戏服务…" : !error.isEmpty() ? error : running
                ? "网络连接已断开，请重新连接 Wi-Fi。\n连接恢复后请使用新显示的网址。"
                : "开启主机后，让手机连接同一 Wi-Fi。\n扫码或在浏览器中打开屏幕上的网址。");
        message.setTextColor(!busy && !error.isEmpty() ? WARN : MUTED);
        set(counters[0], String.valueOf(ServerService.online));
        set(counters[1], String.valueOf(ServerService.rooms));
        set(counters[2], String.valueOf(ServerService.playing));
        String activeUrl = ready ? link : "";
        if (!currentUrl.equals(activeUrl)) {
            if (zoom != null) zoom.dismiss();
            currentUrl = activeUrl;
            copiedUntil = 0;
            qr.setImageDrawable(null);
            if (ready) makeCode(link);
        }
        set(hint, !ready ? "本机仅托管对局，游戏在手机浏览器中运行"
                : qr.getDrawable() == null ? "二维码暂不可用，请在手机浏览器中输入上方网址"
                : "轻触二维码放大　·　关闭主机会结束所有对局");
        if (!running && confirmation != null) confirmation.dismiss();
        set(address, activeUrl);
        set(copy, now < copiedUntil ? "已复制" : "复制网址");
        set(toggle, busy ? state + "…" : running ? "关闭主机" : error.isEmpty() ? "开启主机" : "重新启动");
        toggle.setEnabled(!busy);
        toggle.setAlpha(busy ? .65f : 1f);
        if (stopAction != running) {
            stopAction = running;
            styleButton(toggle, !running);
            getWindow().getDecorView().setKeepScreenOn(running);
        }
    }

    private void makeCode(String link) {
        try {
            EnumMap<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.MARGIN, 4);
            BitMatrix matrix = new QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 600, 600, hints);
            int side = matrix.getWidth();
            int[] pixels = new int[side * side];
            for (int y = 0; y < side; y++) {
                for (int x = 0; x < side; x++) pixels[y * side + x] = matrix.get(x, y) ? 0xff061827 : Color.WHITE;
            }
            Bitmap image = Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888);
            BitmapDrawable drawable = new BitmapDrawable(getResources(), image);
            drawable.setFilterBitmap(false);
            qr.setImageDrawable(drawable);
            qr.setVisibility(View.VISIBLE);
        } catch (WriterException | IllegalArgumentException e) {
            qr.setVisibility(View.GONE);
        }
    }

    private void copyAddress() {
        if (!ServerService.running || !currentUrl.equals(ServerService.url) || currentUrl.isEmpty()) {
            refresh();
            return;
        }
        try {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("星瀑峡谷", currentUrl));
            copiedUntil = SystemClock.elapsedRealtime() + 2000;
            set(copy, "已复制");
        } catch (RuntimeException e) {
            Toast.makeText(this, "可长按网址手动复制", Toast.LENGTH_SHORT).show();
        }
    }

    private void enlarge() {
        if (qr.getDrawable() == null || !ServerService.running || !currentUrl.equals(ServerService.url)) return;
        zoom = new Dialog(this);
        zoom.requestWindowFeature(Window.FEATURE_NO_TITLE);
        ImageView image = new ImageView(this);
        image.setImageBitmap(((BitmapDrawable) qr.getDrawable()).getBitmap());
        image.setContentDescription("轻触关闭二维码");
        image.setOnClickListener(v -> zoom.dismiss());
        zoom.setContentView(image);
        zoom.setCanceledOnTouchOutside(true);
        zoom.show();
        int size = (int) (Math.min(getResources().getDisplayMetrics().widthPixels,
                getResources().getDisplayMetrics().heightPixels) * .85f);
        zoom.getWindow().setBackgroundDrawable(new ColorDrawable(Color.WHITE));
        zoom.getWindow().setLayout(size, size);
    }

    @Override protected void onStart() {
        super.onStart();
        tick.run();
    }

    @Override protected void onStop() {
        handler.removeCallbacks(tick);
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (zoom != null) zoom.dismiss();
        if (confirmation != null) confirmation.dismiss();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout stack(int orientation) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(orientation);
        layout.setGravity(Gravity.CENTER);
        return layout;
    }

    private void add(LinearLayout parent, View child, int margin) {
        add(parent, child, margin, WRAP_CONTENT);
    }

    private void add(LinearLayout parent, View child, int margin, int height) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(MATCH_PARENT, height);
        lp.topMargin = dp(margin);
        parent.addView(child, lp);
    }

    private View rule() {
        View view = new View(this);
        view.setBackgroundColor(0x80eac784);
        view.setMinimumHeight(dp(1));
        return view;
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView label = new TextView(this);
        label.setGravity(Gravity.CENTER);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        label.setTextColor(color);
        label.setIncludeFontPadding(false);
        if (bold) label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setText(value);
        return label;
    }

    private static void set(TextView view, String text) {
        if (!text.contentEquals(view.getText())) view.setText(text);
    }

    private GradientDrawable surface(int start, int end, int edge, int radius) {
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{start, end});
        bg.setCornerRadius(dp(radius));
        bg.setStroke(dp(1), edge);
        return bg;
    }

    private Button button(boolean primary) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setMinHeight(dp(42));
        button.setMinimumHeight(dp(42));
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, primary ? 17 : 14);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        styleButton(button, primary);
        return button;
    }

    private void styleButton(Button button, boolean primary) {
        button.setTextColor(primary ? 0xff372408 : GOLD);
        GradientDrawable fill = primary
                ? surface(0xffffebaf, 0xffdfa64e, 0xffffe8a4, 6)
                : surface(0xff21435a, 0xff0c273d, 0xffbda066, 5);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x45ffffff), fill, null));
        button.setPadding(dp(6), dp(6), dp(6), dp(6));
    }

    // Keep the swordsman on the left of the console even on a tall phone.
    private final class Landscape extends View {
        private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
        private final RectF target = new RectF();
        private Bitmap art;
        private LinearGradient tint;

        Landscape() {
            super(MainActivity.this);
            try (InputStream input = getAssets().open("lobby.webp")) {
                art = BitmapFactory.decodeStream(input);
            } catch (IOException ignored) {
                // The solid background keeps controls legible if the asset cannot load.
            }
        }

        @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) {
            if (w == 0 || h == 0) return;
            if (art != null) {
                float height = wide ? h : h * .64f;
                float scale = Math.max(w / (float) art.getWidth(), height / art.getHeight());
                float width = scale * art.getWidth(), depth = scale * art.getHeight();
                float left = (w - width) * (wide ? .22f : .12f);
                float top = (height - depth) * .21f;
                target.set(left, top, left + width, top + depth);
            }
            tint = new LinearGradient(0, 0, 0, h, new int[]{
                    0xb7051727, 0x10051727, wide ? 0x17051727 : 0xff061523, wide ? 0x9c051727 : 0xff061523},
                    new float[]{0f, .22f, .64f, 1f}, Shader.TileMode.CLAMP);
        }

        @Override protected void onDraw(Canvas canvas) {
            paint.setShader(null);
            if (art != null) canvas.drawBitmap(art, null, target, paint);
            paint.setShader(tint);
            canvas.drawRect(0, 0, getWidth(), getHeight(), paint);
        }
    }
}
