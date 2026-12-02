package com.alcancia.ahorros;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Resumen de metas que la app le deja a los widgets (la base de datos está cifrada y
 * los widgets no pueden leerla). Solo contiene nombre, emoji, color, % y un texto de detalle;
 * los montos solo se incluyen si el usuario lo activa en Configuración.
 */
public final class WidgetData {
    static final String PREFS = "alcancia_widgets";
    static final String KEY_GOALS = "goals";
    static final String EXTRA_ACTION = "widgetAction";
    static final String EXTRA_GOAL = "goalId";

    private WidgetData() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONArray goals(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY_GOALS, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static JSONObject goal(Context c, int id) {
        JSONArray list = goals(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject g = list.optJSONObject(i);
            if (g != null && g.optInt("id", -1) == id) return g;
        }
        return null;
    }

    static void saveGoals(Context c, String json) {
        prefs(c).edit().putString(KEY_GOALS, json).apply();
    }

    static int widgetGoal(Context c, int widgetId) {
        return prefs(c).getInt("w_" + widgetId, -1);
    }

    static void setWidgetGoal(Context c, int widgetId, int goalId) {
        prefs(c).edit().putInt("w_" + widgetId, goalId).apply();
    }

    static void removeWidget(Context c, int widgetId) {
        prefs(c).edit().remove("w_" + widgetId).apply();
    }

    static int parseColor(String hex, int fallback) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }

    /** Intent que abre la app (y le indica qué hacer: abrir una meta o ir a "Ingresar ahorro"). */
    static PendingIntent openApp(Context c, int requestCode, String action, int goalId) {
        Intent i = new Intent(c, MainActivity.class);
        // Acción única por widget para que Android no mezcle los extras entre widgets.
        i.setAction("com.alcancia.ahorros.WIDGET." + requestCode);
        i.putExtra(EXTRA_ACTION, action);
        i.putExtra(EXTRA_GOAL, goalId);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Redibuja todos los widgets de la app. */
    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, GoalWidget.class))) GoalWidget.render(c, m, id);
        for (int id : m.getAppWidgetIds(new ComponentName(c, GoalsWidget.class))) GoalsWidget.render(c, m, id);
        for (int id : m.getAppWidgetIds(new ComponentName(c, QuickWidget.class))) QuickWidget.render(c, m, id);
    }
}