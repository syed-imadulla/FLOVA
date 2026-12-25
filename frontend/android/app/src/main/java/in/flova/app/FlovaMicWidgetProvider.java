package in.flova.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * Speak widget (2x2): the whole card opens voice capture.
 * Deep links directly to in.flova.app://voice?autoRecord=true.
 */
public class FlovaMicWidgetProvider extends AppWidgetProvider {

    /** Redraw every placed copy. Called when the app opens, so widgets recover after the app was stopped. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, FlovaMicWidgetProvider.class));
        for (int id : ids) {
            updateWidget(context, manager, id);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
    }

    private static void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_compact_mic);

        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("in.flova.app://voice?autoRecord=true"));
        intent.setPackage(context.getPackageName());
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(MainActivity.EXTRA_WIDGET_TAP, true);

        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            1001,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        views.setOnClickPendingIntent(R.id.widget_compact_mic_root, pendingIntent);
        views.setOnClickPendingIntent(R.id.btn_widget_mic_action, pendingIntent);

        FlovaWidgetInsets.apply(context, views);
        appWidgetManager.updateAppWidget(appWidgetId, views);
    }
}
