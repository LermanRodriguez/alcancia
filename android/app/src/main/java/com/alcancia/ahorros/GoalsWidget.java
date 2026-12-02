package com.alcancia.ahorros;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/** Widget "Mis metas" (4x2): hasta 3 metas activas. */
public class GoalsWidget extends AppWidgetProvider {
    private static final int[] ROWS = {R.id.row1, R.id.row2, R.id.row3};
    private static final int[] EMOJIS = {R.id.emoji1, R.id.emoji2, R.id.emoji3};
    private static final int[] NAMES = {R.id.name1, R.id.name2, R.id.name3};
    private static final int[] PCTS = {R.id.pct1, R.id.pct2, R.id.pct3};
    private static final int[] BARS = {R.id.bar1, R.id.bar2, R.id.bar3};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
    }

    static void render(Context c, AppWidgetManager m, int widgetId) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_goals);
        JSONArray goals = WidgetData.goals(c);
        int shown = 0;
        for (int i = 0; i < ROWS.length; i++) {
            JSONObject g = goals.optJSONObject(i);
            if (g == null) {
                v.setViewVisibility(ROWS[i], View.GONE);
                continue;
            }
            shown++;
            int pct = Math.max(0, Math.min(100, g.optInt("pct", 0)));
            int color = WidgetData.parseColor(g.optString("color", "#1F8A5B"), Color.rgb(31, 138, 91));
            v.setViewVisibility(ROWS[i], View.VISIBLE);
            v.setTextViewText(EMOJIS[i], g.optString("emoji", "🎯"));
            v.setTextViewText(NAMES[i], g.optString("name", ""));
            v.setTextViewText(PCTS[i], pct + "%");
            v.setProgressBar(BARS[i], 100, pct, false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                v.setColorStateList(BARS[i], "setProgressTintList", ColorStateList.valueOf(color));
            }
            int goalId = g.optInt("id", -1);
            v.setOnClickPendingIntent(ROWS[i], WidgetData.openApp(c, 200000 + widgetId * 10 + i, "goal", goalId));
        }
        v.setViewVisibility(R.id.empty, shown == 0 ? View.VISIBLE : View.GONE);
        v.setOnClickPendingIntent(R.id.widget_root, WidgetData.openApp(c, 300000 + widgetId, "open", -1));
        m.updateAppWidget(widgetId, v);
    }
}