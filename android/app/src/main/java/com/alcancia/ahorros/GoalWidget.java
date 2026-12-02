package com.alcancia.ahorros;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** Widget "Mi meta" (2x2). */
public class GoalWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) WidgetData.removeWidget(context, id);
    }

    static void render(Context c, AppWidgetManager m, int widgetId) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_goal);
        int goalId = WidgetData.widgetGoal(c, widgetId);
        JSONObject g = goalId >= 0 ? WidgetData.goal(c, goalId) : null;

        if (g == null) {
            v.setTextViewText(R.id.emoji, "🐷");
            v.setTextViewText(R.id.pct, "");
            v.setTextViewText(R.id.name, c.getString(R.string.widget_empty));
            v.setTextViewText(R.id.detail, "");
            v.setProgressBar(R.id.progress, 100, 0, false);
            v.setOnClickPendingIntent(R.id.widget_root, WidgetData.openApp(c, widgetId, "open", -1));
        } else {
            int pct = Math.max(0, Math.min(100, g.optInt("pct", 0)));
            int color = WidgetData.parseColor(g.optString("color", "#1F8A5B"), Color.rgb(31, 138, 91));
            v.setTextViewText(R.id.emoji, g.optString("emoji", "🎯"));
            v.setTextViewText(R.id.pct, pct + "%");
            v.setTextViewText(R.id.name, g.optString("name", ""));
            v.setTextViewText(R.id.detail, g.optString("detail", ""));
            v.setProgressBar(R.id.progress, 100, pct, false);
            // Círculo del emoji con el color de la meta, suave.
            v.setInt(R.id.emoji_bg, "setColorFilter", Color.argb(70, Color.red(color), Color.green(color), Color.blue(color)));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                v.setColorStateList(R.id.progress, "setProgressTintList", ColorStateList.valueOf(color));
            }
            v.setOnClickPendingIntent(R.id.widget_root, WidgetData.openApp(c, widgetId, "goal", goalId));
        }
        m.updateAppWidget(widgetId, v);
    }
}