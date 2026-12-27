package de.bonteiler.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

/** Speichert die {@link ShoppingList}. Wird vom Widget, der Eingabe und der Web-App (eigener Thread) benutzt. */
final class Store {
    private Store() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("list", Context.MODE_PRIVATE); }
    private static ShoppingList load(Context c) { return new ShoppingList(prefs(c).getString("list", "{}")); }
    private static void save(Context c, ShoppingList l) { prefs(c).edit().putString("list", l.toString()).commit(); }
    private static String minute() { return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")); }

    static synchronized void publish(Context c, String json, long ack) throws JSONException {
        ShoppingList l = load(c);
        l.publish(json, ack);
        save(c, l);
    }
    static synchronized String pending(Context c) { return load(c).pending(); }
    static synchronized void tick(Context c, String name, boolean done) {
        ShoppingList l = load(c);
        l.tick(name, done, minute(), System.currentTimeMillis());
        save(c, l);
    }
    static synchronized String add(Context c, String text) {
        ShoppingList l = load(c);
        String name = l.add(text, minute(), System.currentTimeMillis());
        save(c, l);
        return name;
    }
    static synchronized List<ShoppingList.Item> visible(Context c) { return load(c).visible(System.currentTimeMillis()); }
    static synchronized int qty(Context c, String text) { return load(c).parse(text).qty; }
    static synchronized List<ShoppingList.Known> suggest(Context c, String text) { return load(c).suggest(text, 3); }
}
