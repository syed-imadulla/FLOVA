package in.flova.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;

/**
 * Quick actions at one fixed size. HyperOS does not resize system-style widgets; like its own
 * Gallery widget, FLOVA offers each size as its own widget in the picker.
 */
abstract class FlovaQuickActionsFixedProvider extends AppWidgetProvider {

    abstract int layoutId();

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            manager.updateAppWidget(id, FlovaQuickActionsWidgetProvider.createQuickActionViews(context, layoutId()));
        }
    }

    /** Redraw every placed copy of the given size. */
    static void refreshAll(Context context, Class<? extends FlovaQuickActionsFixedProvider> type, int layoutId) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, type))) {
            manager.updateAppWidget(id, FlovaQuickActionsWidgetProvider.createQuickActionViews(context, layoutId));
        }
    }
}
