package com.mahjongpoint.practice;

import java.io.InputStream;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/photo")
public class PhotoController {
    private final PhotoRecognition recognition;

    public PhotoController(PhotoRecognition recognition) { this.recognition = recognition; }

    @GetMapping("/status")
    Map<String, Boolean> status() { return Map.of("available", recognition.available()); }

    @PostMapping(value = "/recognize", consumes = MediaType.IMAGE_JPEG_VALUE)
    Map<String, List<PhotoRecognition.Tile>> recognize(InputStream photo) {
        return Map.of("tiles", recognition.recognize(photo));
    }
}
