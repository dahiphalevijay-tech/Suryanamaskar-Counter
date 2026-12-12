package app.suryacount;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Home-screen widget: the same rising sun as the app's home screen, with today's count inside it and the
 * streak (or days this month) above. The app writes the numbers whenever they change; after midnight the
 * widget shows 0 until the app is opened again. Tapping it opens the app.
 */
public class SunWidget extends AppWidgetProvider {
    static final String PREFS = "widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, views(context));
    }

    /** Redraws every widget on the home screen (called by the app when the numbers change). */
    static void refresh(Context context) {
        AppWidgetManager m = AppWidgetManager.getInstance(context);
        if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(context, SunWidget.class));
        if (ids == null || ids.length == 0) return;
        RemoteViews v = views(context);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    private static RemoteViews views(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        boolean fresh = today.equals(p.getString("day", ""));
        int count = fresh ? p.getInt("count", 0) : 0;
        int goal = p.getInt("goal", 0);
        String label = fresh ? p.getString("label", "") : p.getString("todayWord", "");
        if (label.isEmpty()) label = context.getString(R.string.widget_today);
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_sun);
        v.setImageViewBitmap(R.id.widget_image, draw(count, goal, label, p.getString("line", ""), p.getBoolean("dev", false)));
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.widget_image, PendingIntent.getActivity(context, 4, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        v.setContentDescription(R.id.widget_image, count + " " + label);
        return v;
    }

    /** The picture: dawn sky, the sun with rays lit up to the day's goal, the sea, the numbers. */
    /** 24 → २४ for Marathi and Hindi. */
    static String digits(int n, boolean dev) {
        String s = String.valueOf(n);
        if (!dev) return s;
        StringBuilder b = new StringBuilder();
        for (char ch : s.toCharArray()) b.append(ch >= '0' && ch <= '9' ? (char) ('\u0966' + (ch - '0')) : ch);
        return b.toString();
    }

    private static Bitmap draw(int count, int goal, String label, String line, boolean dev) {
        int W = 600, H = 400;
        float s = W / 300f;   // drawn on the app's 300 x 200 plan
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float horizon = 152 * s, cy = 152 * s, cx = 150 * s;
        RectF all = new RectF(0, 0, W, H);
        // rounded card
        android.graphics.Path clip = new android.graphics.Path();
        clip.addRoundRect(all, 36, 36, android.graphics.Path.Direction.CW);
        c.clipPath(clip);
        p.setShader(new LinearGradient(0, 0, 0, horizon, new int[]{0xFFF7A8A0, 0xFFFFC98A, 0xFFFFE29A}, new float[]{0f, 0.6f, 1f}, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, W, horizon, p);
        // rays: lit up to the share of the goal done (all lit with no goal once anything is done)
        int lit = goal > 0 ? Math.min(12, (int) Math.floor(12.0 * count / goal)) : Math.min(12, count);
        p.setShader(null);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(5 * s);
        for (int i = 0; i < 12; i++) {
            double a = Math.PI + (i + 0.5) * Math.PI / 12;
            p.setColor(i < lit ? 0xFFFFFFFF : 0x59FFFFFF);
            c.drawLine(cx + (float) Math.cos(a) * 86 * s, cy + (float) Math.sin(a) * 86 * s,
                    cx + (float) Math.cos(a) * 112 * s, cy + (float) Math.sin(a) * 112 * s, p);
        }
        p.setColor(0xFFFFFFFF);   // full strength again: the faint rays left the paint see-through
        p.setShader(new RadialGradient(cx, cy, 72 * s, new int[]{0xFFFFF6C9, 0xFFFFC94A}, null, Shader.TileMode.CLAMP));
        c.drawCircle(cx, cy, 72 * s, p);
        p.setShader(new LinearGradient(0, horizon, 0, H, new int[]{0xFF3FB6B0, 0xFF1D8A8C}, null, Shader.TileMode.CLAMP));
        c.drawRect(0, horizon, W, H, p);
        p.setShader(null);
        p.setColor(0xD9FFFFFF);
        p.setStrokeWidth(4 * s);
        float[][] lines = {{96, horizon + 12 * s}, {56, horizon + 25 * s}, {24, horizon + 37 * s}};
        for (float[] l : lines) c.drawLine(cx - l[0] * s / 2, l[1], cx + l[0] * s / 2, l[1], p);
        // numbers
        p.setStyle(Paint.Style.FILL);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        p.setColor(0xFF4A1B0C);
        p.setTextSize((String.valueOf(count).length() > 3 ? 38 : 48) * s);
        c.drawText(digits(count, dev), cx, cy - 30 * s, p);
        p.setTypeface(Typeface.DEFAULT);
        p.setColor(0xFF6B3417);
        p.setTextSize(13 * s);
        c.drawText(label, cx, cy - 12 * s, p);
        if (line != null && !line.isEmpty()) {
            p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            p.setTextAlign(Paint.Align.RIGHT);
            p.setColor(0xFF6B2E12);   // dark brown: white on the pink sky was hard to read
            p.setTextSize(14 * s);
            c.drawText(line, 284 * s, 24 * s, p);
        }
        return b;
    }
}
