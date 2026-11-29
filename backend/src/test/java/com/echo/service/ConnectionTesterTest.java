package com.echo.service;

import com.echo.platform.common.PlatformCredentials;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class ConnectionTesterTest {

    private HttpServer server;
    private String base;
    private final AtomicReference<String> seenKey = new AtomicReference<>();
    private volatile int status = 200;
    private volatile String body = "{}";

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            seenKey.set(ex.getRequestHeaders().getFirst("api-key") != null
                    ? ex.getRequestHeaders().getFirst("api-key") : ex.getRequestHeaders().getFirst("Authorization"));
            byte[] out = body.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(status, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        base = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach
    void stop() { server.stop(0); }

    private ConnectionTester tester() { return new ConnectionTester(base, base + "/graphql"); }

    @Test
    void devtoReturnsUsernameWhenKeyWorks() {
        body = "{\"username\":\"asha\"}";
        var r = tester().test("devto", new PlatformCredentials(" key-1 ", null, null, null, null));
        assertThat(r.ok()).isTrue();
        assertThat(r.account()).isEqualTo("@asha");
        assertThat(seenKey.get()).isEqualTo("key-1");
    }

    @Test
    void devtoExplainsRejectedKey() {
        status = 401; body = "{\"error\":\"unauthorized\"}";
        var r = tester().test("devto", new PlatformCredentials("bad", null, null, null, null));
        assertThat(r.ok()).isFalse();
        assertThat(r.message()).contains("didn't accept");
    }

    @Test
    void hashnodeDetectsProPlanRequirement() {
        body = "{\"errors\":[{\"message\":\"API access requires a Pro plan\",\"extensions\":{\"code\":\"FORBIDDEN\"}}]}";
        var r = tester().test("hashnode", new PlatformCredentials(null, "tok", null, null, null));
        assertThat(r.ok()).isFalse();
        assertThat(r.message()).contains("Pro plan");
    }

    @Test
    void hashnodeReturnsUsername() {
        body = "{\"data\":{\"me\":{\"username\":\"asha\"}}}";
        var r = tester().test("hashnode", new PlatformCredentials(null, "tok", null, null, null));
        assertThat(r.ok()).isTrue();
        assertThat(r.account()).isEqualTo("@asha");
        assertThat(seenKey.get()).isEqualTo("tok");
    }

    @Test
    void missingKeyAndUnknownPlatformAreClearFailures() {
        assertThat(tester().test("devto", new PlatformCredentials(null, null, null, null, null)).message()).contains("Paste");
        assertThat(tester().test("medium", null).ok()).isFalse();
    }
}
