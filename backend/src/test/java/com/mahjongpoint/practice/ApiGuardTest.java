package com.mahjongpoint.practice;

import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import static org.junit.jupiter.api.Assertions.*;

class ApiGuardTest {
    private ApiGuard guard() {
        var properties = new PracticeProperties(Duration.ofMinutes(20), 100, 2, 100, 1, true, List.of());
        return new ApiGuard(properties, TestInputs.MAPPER);
    }

    private MockHttpServletResponse call(ApiGuard guard, String address, String forwarded) throws Exception {
        var request = new MockHttpServletRequest("GET", "/api/practice/question");
        request.setRemoteAddr(address);
        request.addHeader("X-Real-IP", forwarded);
        var response = new MockHttpServletResponse();
        guard.doFilter(request, response, (incoming, outgoing) -> {});
        return response;
    }

    @Test void limitsEachTrustedProxyClientAndReturnsRetryAfter() throws Exception {
        ApiGuard guard = guard();
        assertEquals(200, call(guard, "127.0.0.1", "203.0.113.2").getStatus());
        assertEquals(200, call(guard, "127.0.0.1", "203.0.113.2").getStatus());
        var limited = call(guard, "127.0.0.1", "203.0.113.2");
        assertEquals(429, limited.getStatus());
        assertEquals("60", limited.getHeader("Retry-After"));
        assertEquals(200, call(guard, "127.0.0.1", "203.0.113.3").getStatus());
    }

    @Test void doesNotTrustSpoofedForwardingHeadersFromNonLoopbackPeers() throws Exception {
        ApiGuard guard = guard();
        assertEquals(200, call(guard, "10.0.0.2", "203.0.113.2").getStatus());
        assertEquals(200, call(guard, "10.0.0.2", "203.0.113.3").getStatus());
        assertEquals(429, call(guard, "10.0.0.2", "203.0.113.4").getStatus());
    }

    @Test void statusChecksDoNotConsumePhotoUploads() throws Exception {
        ApiGuard guard = guard();
        for (String method : List.of("GET", "GET", "POST", "POST")) {
            String endpoint = method.equals("POST") ? "recognize" : "status";
            var request = new MockHttpServletRequest(method, "/api/photo/" + endpoint);
            var response = new MockHttpServletResponse();
            guard.doFilter(request, response, (incoming, outgoing) -> {});
            assertEquals(200, response.getStatus());
        }
    }
}
