package com.titandynamics.titanplannerweb;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** /relay/&lt;host&gt;/&lt;path&gt;, as apps/web/scripts/relay.ts. A test holds HOSTS to the list in apps/web/src/relay-hosts.ts. */
final class Relay {

    private static final String[] HOSTS = {
        "https://terrain.ardupilot.org",
        "https://firmware.ardupilot.org",
        "https://autotest.ardupilot.org",
        "https://firmware.cubepilot.org",
        "http://files.rfdesign.com.au",
        "https://github.com",
        "https://maps.google.com",
        "https://www.bing.com",
        "https://opendata.adsb.fi",
        "https://tfr.faa.gov",
        "https://esua.cad.gov.hk",
    };
    private static final String[] PASSED = { "Content-Type", "Content-Length", "Last-Modified", "ETag", "Cache-Control", "Date" };

    private Relay() {}

    /** Null when it is no request for the relay. */
    static WebResourceResponse answer(WebResourceRequest request) {
        Uri uri = request.getUrl();
        String path = uri.getEncodedPath();
        if (!"localhost".equals(uri.getHost()) || path == null || !path.startsWith("/relay/")) return null;
        String rest = path.substring("/relay/".length());
        int slash = rest.indexOf('/');
        String origin = slash < 0 ? null : originOf(rest.substring(0, slash));
        if (origin == null) return say(404, "Not Found", "");
        String method = request.getMethod();
        if (!"GET".equals(method) && !"HEAD".equals(method)) return say(405, "Method Not Allowed", "");
        try {
            return fetch(origin + rest.substring(slash) + (uri.getEncodedQuery() == null ? "" : "?" + uri.getEncodedQuery()), method);
        } catch (IOException e) {
            return say(502, "Bad Gateway", String.valueOf(e.getMessage()));
        }
    }

    private static String originOf(String host) {
        for (String h : HOSTS) if (h.endsWith("://" + host)) return h;
        return null;
    }

    private static WebResourceResponse fetch(String address, String method) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15_000);
        c.setReadTimeout(60_000);
        c.setRequestProperty("User-Agent", "TitanPlanner/0.1");
        c.setRequestProperty("Accept", "*/*");
        c.setRequestProperty("Accept-Encoding", "identity");
        int status = c.getResponseCode();
        // a WebView takes no answer of 300 to 399
        if (status >= 300 && status < 400) {
            c.disconnect();
            return say(502, "Bad Gateway", "It moved to " + c.getHeaderField("Location"));
        }
        Map<String, String> headers = marked();
        for (String h : PASSED) {
            String v = c.getHeaderField(h);
            if (v != null) headers.put(h, v);
        }
        InputStream body = status >= 400 ? c.getErrorStream() : c.getInputStream();
        String type = c.getContentType();
        String mime = type == null ? "application/octet-stream" : type.split(";")[0].trim();
        String reason = c.getResponseMessage();
        return new WebResourceResponse(mime, null, status, reason == null || reason.isEmpty() ? "OK" : reason, headers, body == null ? new ByteArrayInputStream(new byte[0]) : body);
    }

    private static Map<String, String> marked() {
        Map<String, String> headers = new HashMap<>();
        headers.put("X-TPN-Relay", "1");
        return headers;
    }

    private static WebResourceResponse say(int status, String reason, String text) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason, marked(), new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
    }
}
