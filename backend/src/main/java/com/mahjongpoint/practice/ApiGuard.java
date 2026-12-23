package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class ApiGuard extends OncePerRequestFilter {
    private static final String PHOTO_PREFIX = "/api/photo/";
    private final PracticeProperties properties;
    private final ObjectMapper mapper;
    private final Cache<String, Window> clients;

    private static class Window {
        long minute;
        int requests;
        synchronized boolean permit(long currentMinute, int limit) {
            if (minute != currentMinute) { minute = currentMinute; requests = 0; }
            return ++requests <= limit;
        }
    }

    public ApiGuard(PracticeProperties properties, ObjectMapper mapper) {
        this.properties = properties;
        this.mapper = mapper;
        clients = Caffeine.newBuilder().maximumSize(properties.maxClients()).expireAfterAccess(Duration.ofMinutes(2)).build();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return !path.startsWith("/api/practice/") && !path.startsWith(PHOTO_PREFIX) && !path.startsWith("/api/discard/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "no-referrer");
        String origin = request.getHeader("Origin");
        if (origin != null && !properties.allowedOrigins().contains(origin)) { reject(response, 403, "不允许的请求来源"); return; }
        String address = request.getRemoteAddr();
        if (properties.trustProxy() && List.of("127.0.0.1", "::1", "0:0:0:0:0:0:0:1").contains(address)) {
            String forwarded = request.getHeader("X-Real-IP");
            if (forwarded != null && forwarded.matches("[0-9a-fA-F:.]{3,64}")) address = forwarded;
        }
        boolean photo = request.getRequestURI().startsWith(PHOTO_PREFIX);
        boolean upload = photo && request.getMethod().equals("POST");
        int rate = upload ? Math.min(12, properties.rateLimitPerMinute()) : properties.rateLimitPerMinute();
        String bucket = upload ? "photo:" : photo ? "photo-status:" : "";
        if (!clients.get(bucket + address, key -> new Window()).permit(System.currentTimeMillis() / 60000, rate)) {
            response.setHeader("Retry-After", "60");
            reject(response, 429, "请求过于频繁，请稍后重试");
            return;
        }
        if (upload) {
            // PhotoRecognition bounds streamed bodies after acquiring the inference slot.
            if (request.getContentLengthLong() > PhotoRecognition.MAX_BYTES) { reject(response, 413, "上传照片不能超过 6 MB"); return; }
            chain.doFilter(request, response);
        } else if (request.getMethod().equals("POST")) {
            int limit = 8192;
            if (request.getContentLengthLong() > limit) { reject(response, 413, "请求过大"); return; }
            byte[] body = request.getInputStream().readNBytes(limit + 1);
            if (body.length > limit) { reject(response, 413, "请求过大"); return; }
            HttpServletRequestWrapper wrapped = new HttpServletRequestWrapper(request) {
                @Override
                public ServletInputStream getInputStream() {
                    ByteArrayInputStream input = new ByteArrayInputStream(body);
                    return new ServletInputStream() {
                        @Override public int read() { return input.read(); }
                        @Override public boolean isFinished() { return input.available() == 0; }
                        @Override public boolean isReady() { return true; }
                        @Override public void setReadListener(ReadListener listener) { throw new UnsupportedOperationException("Synchronous requests only"); }
                    };
                }
                @Override public BufferedReader getReader() { return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8)); }
            };
            chain.doFilter(wrapped, response);
        } else chain.doFilter(request, response);
    }

    private void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        mapper.writeValue(response.getWriter(), Map.of("error", message));
    }
}
