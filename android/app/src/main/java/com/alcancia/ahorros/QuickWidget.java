package com.alcancia.ahorros;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** Widget "Ingreso rápido" (1x1): abre la app en "Ingresar ahorro" de la meta elegida. */
public class QuickWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) WidgetData.removeWidget(context, id);
    }

    static void render(Context c, AppWidgetManager m, int widgetId) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_quick);
        int goalId = WidgetData.widgetGoal(c, widgetId);
        JSONObject g = goalId >= 0 ? WidgetData.goal(c, goalId) : null;
        String label = c.getString(R.string.widget_quick_text);
        v.setTextViewText(R.id.quick_label, g != null ? g.optString("emoji", "") + " " + label : label);
        v.setOnClickPendingIntent(R.id.widget_root, WidgetData.openApp(c, 100000 + widgetId, g != null ? "deposit" : "open", goalId));
        m.updateAppWidget(widgetId, v);
    }
}