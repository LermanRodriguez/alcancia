package com.alcancia.ahorros;

import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bloquea capturas y grabaciones de pantalla (FLAG_SECURE).
 * También oculta el contenido de la app en la vista de apps recientes.
 */
@CapacitorPlugin(name = "SecureScreen")
public class SecureScreenPlugin extends Plugin {

    @PluginMethod
    public void enable(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    @PluginMethod
    public void disable(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        int flags = getActivity().getWindow().getAttributes().flags;
        JSObject ret = new JSObject();
        ret.put("enabled", (flags & WindowManager.LayoutParams.FLAG_SECURE) != 0);
        call.resolve(ret);
    }
}
