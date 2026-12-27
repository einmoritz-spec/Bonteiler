package de.bonteiler.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.RemoteViews;

import java.util.List;

/** Die Einkaufsliste auf dem Startbildschirm: antippen hakt ab, Pfeil lädt Bons hoch, + schreibt auf. */
public class ListWidget extends AppWidgetProvider {
    private static final String TICK = "de.bonteiler.app.TICK";
    private static final int MAX_ROWS = 100;
    private static final Handler LATER = new Handler(Looper.getMainLooper());

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { m.updateAppWidget(ids, build(c)); }

    @Override public void onReceive(Context c, Intent i) {
        if (!TICK.equals(i.getAction())) { super.onReceive(c, i); return; }
        String name = i.getStringExtra("name");
        if (name == null) return;
        Store.tick(c, name, i.getBooleanExtra("done", true));
        refresh(c);
        // Kurz durchgestrichen stehen lassen, dann ausblenden. Klappt das nicht mehr,
        // verschwindet der Artikel beim nächsten Zeichnen.
        Context app = c.getApplicationContext();
        LATER.removeCallbacksAndMessages(null);
        LATER.postDelayed(() -> refresh(app), ShoppingList.GRACE_MS + 100);
    }

    static void refresh(Context c) {
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, ListWidget.class), build(c));
    }

    private static RemoteViews build(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        List<ShoppingList.Item> items = Store.visible(c);
        RemoteViews.RemoteCollectionItems.Builder rows = new RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(1);
        for (int n = 0; n < Math.min(items.size(), MAX_ROWS); n++) rows.addItem(n, row(c, items.get(n)));
        v.setRemoteAdapter(R.id.list, rows.build());
        v.setViewVisibility(R.id.list, items.isEmpty() ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.empty, items.isEmpty() ? View.VISIBLE : View.GONE);

        // Veränderlich, weil jede Zeile ihren Artikel einsetzt. Das Ziel steht fest.
        v.setPendingIntentTemplate(R.id.list, PendingIntent.getBroadcast(c, 0,
            new Intent(c, ListWidget.class).setAction(TICK), PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setOnClickPendingIntent(R.id.title, open(c, MainActivity.LIST));
        v.setOnClickPendingIntent(R.id.upload, open(c, MainActivity.UPLOAD));
        v.setOnClickPendingIntent(R.id.add, PendingIntent.getActivity(c, 0,
            new Intent(c, AddActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE));
        return v;
    }

    private static PendingIntent open(Context c, String action) {
        return PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).setAction(action)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
    }

    private static RemoteViews row(Context c, ShoppingList.Item x) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        String text = (x.qty > 1 ? x.qty + "×  " : "") + x.name;
        r.setTextViewText(R.id.name, text);
        r.setColor(R.id.name, "setTextColor", x.done ? R.color.muted : R.color.text);
        r.setInt(R.id.name, "setPaintFlags", Paint.ANTI_ALIAS_FLAG | (x.done ? Paint.STRIKE_THRU_TEXT_FLAG : 0));
        r.setImageViewResource(R.id.check, x.done ? R.drawable.ic_done : R.drawable.ic_ring);
        r.setContentDescription(R.id.row, c.getString(x.done ? R.string.untick : R.string.tick, x.name));
        r.setOnClickFillInIntent(R.id.row, new Intent().putExtra("name", x.name).putExtra("done", !x.done));
        return r;
    }
}
