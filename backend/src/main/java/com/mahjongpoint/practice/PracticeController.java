package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "practice.enabled", havingValue = "true")
@RequestMapping("/api/practice")
public class PracticeController {
    private final QuestionService service;

    public PracticeController(QuestionService service) { this.service = service; }

    @GetMapping("/health")
    public ResponseEntity<?> health() {
        boolean ready = service.ready();
        return ResponseEntity.status(ready ? 200 : 503).body(Map.of("ready", ready, "failed", !ready));
    }

    @GetMapping("/question")
    public JsonNode question(@RequestParam(defaultValue = "all") String platform) { return service.question(platform); }

    @PostMapping(value = "/answer", consumes = "application/json")
    public JsonNode answer(@RequestBody JsonNode payload) { return service.submit(payload); }
}
