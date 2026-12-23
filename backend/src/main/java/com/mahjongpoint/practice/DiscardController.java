package com.mahjongpoint.practice;

import java.io.IOException;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class DiscardController {
    private static final Logger LOG = LoggerFactory.getLogger(DiscardController.class);
    private final List<DiscardBank.Question> questions;

    public DiscardController(@Value("${discard.bank-path:}") String path) {
        questions = load(path);
    }

    private static List<DiscardBank.Question> load(String path) {
        if (path.isBlank()) return List.of();
        try {
            return DiscardBank.read(Path.of(path));
        } catch (IOException | InvalidPathException | SecurityException e) {
            // Parser and filesystem messages can contain private paths or arbitrary file contents.
            LOG.warn("无法读取 DISCARD_BANK_PATH，请检查路径、读取权限和 JSON 格式 ({})", e.getClass().getSimpleName());
        } catch (IllegalArgumentException e) {
            LOG.warn("DISCARD_BANK_PATH 校验失败，{}", e.getMessage());
        }
        return List.of();
    }

    @GetMapping("/api/discard/questions")
    List<DiscardBank.Question> questions() {
        if (questions.isEmpty()) throw new ApiException(503, "何切题库未启用或配置无效");
        return questions;
    }
}
