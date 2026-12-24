package in.flova.app;

import android.content.Context;
import android.os.Build;
import android.widget.RemoteViews;

/**
 * HyperOS / MIUI system widgets leave a small gap above the card so it sits square in its cell,
 * with the widget name underneath. Third-party widgets get the full cell, so they look taller.
 * Add the same gap on Xiaomi phones; other launchers keep the card edge to edge.
 */
final class FlovaWidgetInsets {
    private static final int HYPEROS_TOP_GAP_DP = 8;

    private FlovaWidgetInsets() {}

    static void apply(Context context, RemoteViews views) {
        if (!"xiaomi".equalsIgnoreCase(Build.MANUFACTURER)) return;
        int top = Math.round(HYPEROS_TOP_GAP_DP * context.getResources().getDisplayMetrics().density);
        views.setViewPadding(R.id.widget_frame, 0, top, 0, 0);
    }
}
