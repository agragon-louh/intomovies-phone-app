package com.intomovies.app;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

/**
 * Extra ad domains from the update repo, on top of the built-in assets/blocklist.txt.
 * The last download is kept on the phone, so it works offline; a new copy is fetched at most
 * once a day. It can only add blocks: the hosts the site needs (NEVER_BLOCK) always win.
 */
final class RemoteBlocklist {

    private static final long MAX_AGE_MS = 24L * 60 * 60 * 1000;
    private static final int MAX_BYTES = 512 * 1024;
    private static final Pattern DOMAIN = Pattern.compile("^[a-z0-9-]+(\\.[a-z0-9-]+)+$");

    private RemoteBlocklist() { }

    /** Adds the saved list to {@code into}, then refreshes it in the background if it's old. */
    static void load(Context ctx, Set<String> into, Executor bg) {
        File saved = new File(ctx.getFilesDir(), "remote_blocklist.txt");
        bg.execute(() -> {
            if (saved.exists()) {
                try {
                    parse(new String(Files.readAllBytes(saved.toPath()), StandardCharsets.UTF_8), into);
                } catch (IOException ignored) { }
                long age = System.currentTimeMillis() - saved.lastModified();
                if (age >= 0 && age < MAX_AGE_MS) return;
            }
            try {
                String text = Net.fetchText(RemoteConfig.BLOCKLIST, MAX_BYTES);
                Set<String> fresh = parse(text, new HashSet<>());
                File tmp = new File(saved.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
                if (!tmp.renameTo(saved)) tmp.delete();
                into.addAll(fresh);
            } catch (IOException ignored) { }   // offline or repo not set up: keep what we have
        });
    }

    /** One domain per line, '#' starts a comment; anything that isn't a plain domain is skipped. */
    static Set<String> parse(String text, Set<String> out) {
        for (String line : text.split("\n")) {
            int hash = line.indexOf('#');
            if (hash >= 0) line = line.substring(0, hash);
            line = line.trim().toLowerCase(Locale.ROOT);
            if (DOMAIN.matcher(line).matches()) out.add(line);
        }
        return out;
    }
}
