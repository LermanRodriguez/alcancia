package com.alcancia.ahorros;

import android.content.Intent;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Puente entre la app y los widgets:
 * - update(): guarda el resumen de metas y redibuja los widgets.
 * - consumeLaunchAction(): acción con la que se abrió la app desde un widget (arranque en frío).
 * - evento "widgetAction": acción al tocar un widget con la app ya abierta.
 */
@CapacitorPlugin(name = "AlcanciaWidgets")
public class WidgetBridgePlugin extends Plugin {
    private JSObject pending;

    @Override
    public void load() {
        pending = extract(getActivity().getIntent());
    }

    private JSObject extract(Intent intent) {
        if (intent == null || !intent.hasExtra(WidgetData.EXTRA_ACTION)) return null;
        JSObject o = new JSObject();
        o.put("action", intent.getStringExtra(WidgetData.EXTRA_ACTION));
        o.put("goalId", intent.getIntExtra(WidgetData.EXTRA_GOAL, -1));
        intent.removeExtra(WidgetData.EXTRA_ACTION);
        intent.removeExtra(WidgetData.EXTRA_GOAL);
        return o;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject o = extract(intent);
        if (o != null) notifyListeners("widgetAction", o, true);
    }

    @PluginMethod
    public void update(PluginCall call) {
        JSArray goals = call.getArray("goals", new JSArray());
        WidgetData.saveGoals(getContext(), goals.toString());
        WidgetData.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumeLaunchAction(PluginCall call) {
        JSObject r = pending != null ? pending : new JSObject();
        pending = null;
        call.resolve(r);
    }
}