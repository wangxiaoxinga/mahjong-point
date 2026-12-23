package com.mahjongpoint.practice;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("practice")
public record PracticeProperties(Duration questionTtl, int maxQuestions, int rateLimitPerMinute,
        int maxClients, int engineContexts, boolean trustProxy, List<String> allowedOrigins) {
    public PracticeProperties {
        if (questionTtl == null || questionTtl.isNegative() || questionTtl.isZero()
                || maxQuestions < 1 || rateLimitPerMinute < 1 || maxClients < 1 || engineContexts < 1 || engineContexts > 16) {
            throw new IllegalArgumentException("Invalid practice configuration");
        }
        allowedOrigins = allowedOrigins == null ? List.of() : List.copyOf(allowedOrigins);
        if (allowedOrigins.contains("*")) throw new IllegalArgumentException("Wildcard origins are not permitted");
    }
}
