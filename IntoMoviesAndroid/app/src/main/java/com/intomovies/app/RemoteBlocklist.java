package com.intomovies.app;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Collections;
import java.util.HashSet;
import java.util.function.Consumer;
import java.util.function.Predicate;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

/**
 * Extra ad domains from the update repo, on top of the built-in assets/blocklist.txt.
 * The last download is kept on the phone, so it works offline; a new copy is fetched at most
 * once a day. It can only add blocks. Required player hosts are excluded from the download.
 */
final class RemoteBlocklist {

    private static final long MAX_AGE_MS = 24L * 60 * 60 * 1000;
    private static final int MAX_BYTES = 512 * 1024;
    private static final Pattern DOMAIN = Pattern.compile("^[a-z0-9-]+(\\.[a-z0-9-]+)+$");

    private RemoteBlocklist() { }

    /**
     * Publishes the saved list, then (if it's a day old) downloads a new one and publishes that
     * in its place, so a domain taken off the repo list stops being blocked. Domains that are,
     * or are under, a host the site needs are dropped. Runs on {@code bg}; each published set
     * is new and never changed afterwards.
     */
    static void load(Context ctx, Executor bg, Predicate<String> neverBlock,
                     Consumer<Set<String>> publish) {
        File saved = new File(ctx.getFilesDir(), "remote_blocklist.txt");
        bg.execute(() -> {
            if (saved.exists()) {
                try {
                    publish.accept(clean(parse(new String(Files.readAllBytes(saved.toPath()),
                            StandardCharsets.UTF_8), new HashSet<>()), neverBlock));
                } catch (IOException ignored) { }
                long age = System.currentTimeMillis() - saved.lastModified();
                if (age >= 0 && age < MAX_AGE_MS) return;
            }
            try {
                String text = Net.fetchText(RemoteConfig.BLOCKLIST, MAX_BYTES);
                Set<String> fresh = clean(parse(text, new HashSet<>()), neverBlock);
                File tmp = new File(saved.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
                if (!tmp.renameTo(saved)) tmp.delete();
                publish.accept(fresh);
            } catch (IOException ignored) { }   // offline or repo not set up: keep what we have
        });
    }

    private static Set<String> clean(Set<String> domains, Predicate<String> neverBlock) {
        domains.removeIf(neverBlock);
        return Collections.unmodifiableSet(domains);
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
