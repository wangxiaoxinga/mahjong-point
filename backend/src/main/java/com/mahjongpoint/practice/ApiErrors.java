package com.mahjongpoint.practice;

import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class ApiErrors {
    private static final Logger LOG = LoggerFactory.getLogger(ApiErrors.class);

    @ExceptionHandler(ApiException.class)
    ResponseEntity<?> expected(ApiException exception) {
        return ResponseEntity.status(exception.status()).body(Map.of("error", exception.getMessage()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<?> malformed() {
        return ResponseEntity.badRequest().body(Map.of("error", "无效的 JSON 请求"));
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<?> mediaType(HttpMediaTypeNotSupportedException exception) {
        boolean photo = exception.getSupportedMediaTypes().contains(org.springframework.http.MediaType.IMAGE_JPEG);
        return ResponseEntity.status(415).body(Map.of("error", photo ? "请上传 JPEG 照片" : "需要 JSON 请求"));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<?> method() { return ResponseEntity.status(405).body(Map.of("error", "不支持的请求方法")); }

    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<?> missing() { return ResponseEntity.status(404).body(Map.of("error", "接口不存在")); }

    @ExceptionHandler(Exception.class)
    ResponseEntity<?> unexpected(Exception exception) {
        LOG.error("Practice request failed", exception);
        return ResponseEntity.status(503).body(Map.of("error", "题库暂时不可用，请稍后重试"));
    }
}
