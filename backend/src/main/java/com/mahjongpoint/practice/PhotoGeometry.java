package com.mahjongpoint.practice;

import java.awt.image.BufferedImage;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pixel geometry used to refine detector boxes and arrange tiles for review. */
final class PhotoGeometry {
    record Box(int x, int y, int w, int h) {
        double aspect() { return (double) w / h; }
        double centerY() { return y + h / 2.0; }
    }
    private record Column(int top, int bottom, int span) {}
    private static final class Row {
        double y;
        final List<Box> tiles = new ArrayList<>();
        List<List<Box>> runs;
        void add(Box tile) {
            tiles.add(tile);
            y += (tile.centerY() - y) / tiles.size();
        }
    }

    private final int width;
    private final int height;
    private final int[] levels;
    private final int threshold;

    PhotoGeometry(BufferedImage image) {
        width = image.getWidth();
        height = image.getHeight();
        levels = image.getRGB(0, 0, width, height, null, 0, width);
        for (int i = 0; i < levels.length; i++) {
            int rgb = levels[i];
            levels[i] = (77 * (rgb >> 16 & 255) + 150 * (rgb >> 8 & 255) + 29 * (rgb & 255)) >> 8;
        }
        threshold = foregroundThreshold();
    }

    private int foregroundThreshold() {
        int[] histogram = new int[256];
        long total = 0;
        for (int value : levels) { histogram[value]++; total += value; }
        long lowCount = 0, lowTotal = 0;
        double bestVariance = 0;
        int selected = 110;
        for (int value = 0; value < 255; value++) {
            lowCount += histogram[value];
            lowTotal += (long) value * histogram[value];
            long highCount = levels.length - lowCount;
            if (lowCount == 0 || highCount == 0) continue;
            double difference = (double) lowTotal / lowCount - (double) (total - lowTotal) / highCount;
            double variance = (double) lowCount * highCount * difference * difference;
            if (variance > bestVariance) { bestVariance = variance; selected = value; }
        }
        return Math.max(105, Math.min(200, selected));
    }

    /** Locate bright faces, including a connected row and faces touching either side. */
    List<Box> locate() {
        List<Box> regions = brightRegions();
        double[] aspects = regions.stream().mapToDouble(Box::aspect)
                .filter(aspect -> aspect >= .48 && aspect <= 1.15).toArray();
        double typicalAspect = aspects.length == 0 ? .77 : clamp(median(aspects), .65, 1.12);
        // Two touching upright tiles can be narrower than the former fixed row threshold.
        double splitAspect = clamp(typicalAspect * 1.65, 1.20, 1.38);
        List<Box> candidates = new ArrayList<>();
        for (Box box : regions) {
            if (box.aspect() >= .48 && box.aspect() < splitAspect) candidates.add(refine(box));
            else if (box.aspect() >= splitAspect) candidates.addAll(separateRow(box, typicalAspect));
        }
        candidates.removeIf(box -> box.w < width * .014);
        if (candidates.size() >= 3) {
            double typicalHeight = median(candidates.stream().mapToDouble(Box::h).toArray());
            candidates.removeIf(box -> box.h < typicalHeight * .65 || box.h > typicalHeight * 1.49);
        }
        return candidates;
    }

    private List<Box> brightRegions() {
        int[] pixels = levels.clone(), queue = new int[pixels.length];
        List<Box> regions = new ArrayList<>();
        for (int first = 0; first < pixels.length; first++) {
            if (pixels[first] <= threshold) continue;
            pixels[first] = 0;
            queue[0] = first;
            int end = 1, left = width, right = 0, top = height, bottom = 0;
            for (int head = 0; head < end; head++) {
                int index = queue[head], x = index % width, y = index / width;
                left = Math.min(left, x); right = Math.max(right, x);
                top = Math.min(top, y); bottom = Math.max(bottom, y);
                if (x > 0 && pixels[index - 1] > threshold) { pixels[index - 1] = 0; queue[end++] = index - 1; }
                if (x + 1 < width && pixels[index + 1] > threshold) { pixels[index + 1] = 0; queue[end++] = index + 1; }
                if (y > 0 && pixels[index - width] > threshold) { pixels[index - width] = 0; queue[end++] = index - width; }
                if (y + 1 < height && pixels[index + width] > threshold) { pixels[index + width] = 0; queue[end++] = index + width; }
            }
            int w = right - left + 1, h = bottom - top + 1;
            double fill = (double) end / (w * h);
            // A tray continuing beyond the top/bottom is not a complete face.
            if (w < 12 || h < 18 || top == 0 || bottom == height - 1 || fill < .41
                    || h < height * .027 || h > height * .32) continue;
            regions.add(new Box(left, top, w, h));
        }
        return regions;
    }

    private Column[] scanColumns(Box box, int cutoff) {
        Column[] result = new Column[box.w];
        for (int x = 0; x < box.w; x++) {
            int top = box.y + box.h, bottom = box.y - 1;
            for (int y = box.y; y < box.y + box.h; y++) {
                if (levels[y * width + box.x + x] <= cutoff) continue;
                top = Math.min(top, y); bottom = y;
            }
            result[x] = new Column(top, bottom, Math.max(0, bottom - top + 1));
        }
        return result;
    }

    private Box refine(Box box) {
        Column[] columns = scanColumns(box, Math.min(204, threshold + 55));
        int left = box.w, right = 0, top = box.y + box.h, bottom = box.y - 1, count = 0;
        for (int x = 0; x < columns.length; x++) {
            Column column = columns[x];
            if (column.span < box.h * .42) continue;
            count++;
            left = Math.min(left, x); right = x;
            top = Math.min(top, column.top); bottom = Math.max(bottom, column.bottom);
        }
        if (count < box.w * .61) return box;
        left = Math.max(0, left - 1); right = Math.min(box.w - 1, right + 1);
        top = Math.max(box.y, top - 1); bottom = Math.min(box.y + box.h - 1, bottom + 1);
        return bottom - top < box.h * .64 ? box : new Box(box.x + left, top, right - left + 1, bottom - top + 1);
    }

    private List<Box> separateRow(Box box, double typicalAspect) {
        Column[] edges = scanColumns(box, Math.min(210, threshold + 30));
        double faceHeight = median(Arrays.stream(edges).filter(column -> column.span >= box.h * .48)
                .mapToDouble(Column::span).toArray());
        if (faceHeight == 0) return List.of();
        Column[] highlights = scanColumns(box, Math.min(230, threshold + 85));
        Column[] signal = median(Arrays.stream(highlights).mapToDouble(Column::span).toArray()) > faceHeight * .45 ? highlights : edges;
        int minTiles = Math.max(2, (int) Math.ceil(box.w / (faceHeight * 1.24)));
        int maxTiles = Math.min(14, (int) Math.floor(box.w / (faceHeight * .57)));
        double bestScore = Double.POSITIVE_INFINITY;
        int[] cuts = new int[0];
        for (int count = minTiles; count <= maxTiles; count++) {
            double step = (double) box.w / count, cost = 0;
            int[] proposed = new int[count + 1];
            proposed[count] = box.w;
            for (int i = 1; i < count; i++) {
                int expected = (int) Math.round(step * i), window = (int) (step * .14), seam = expected;
                double best = Double.POSITIVE_INFINITY;
                for (int x = Math.max(1, expected - window); x <= Math.min(box.w - 1, expected + window); x++) {
                    double weight = signal[x].span / faceHeight + .19 * Math.abs(x - expected) / Math.max(1.0, window);
                    if (weight < best) { best = weight; seam = x; }
                }
                cost += best; proposed[i] = seam;
            }
            double score = cost / (count - 1) + .65 * Math.abs(step / faceHeight - typicalAspect);
            if (score < bestScore) { bestScore = score; cuts = proposed; }
        }
        List<Box> faces = new ArrayList<>();
        for (int i = 1; i < cuts.length; i++) {
            int start = cuts[i - 1], w = cuts[i] - start, inset = (int) (w * .17);
            Column[] inner = Arrays.stream(edges, start + inset, cuts[i] - inset)
                    .filter(column -> column.span > faceHeight * .56).toArray(Column[]::new);
            if (inner.length == 0) continue;
            int top = (int) median(Arrays.stream(inner).mapToDouble(Column::top).toArray());
            int bottom = (int) median(Arrays.stream(inner).mapToDouble(Column::bottom).toArray());
            faces.add(new Box(box.x + start, top, w, bottom - top + 1));
        }
        return faces;
    }

    /** Clockwise slope of the bright top edge, or zero if evidence is insufficient. */
    double tilt(Box box) {
        Column[] edges = scanColumns(box, Math.min(210, threshold + 25));
        double[] left = edgeSample(edges, box, .18, .35), right = edgeSample(edges, box, .65, .82);
        if (left.length == 0 || right.length == 0) return 0;
        double angle = Math.atan2(median(right) - median(left), box.w * .47);
        return Math.abs(angle) >= .035 && Math.abs(angle) <= .27 ? angle : 0;
    }

    private static double[] edgeSample(Column[] columns, Box box, double from, double to) {
        return Arrays.stream(columns, (int) (box.w * from), (int) Math.ceil(box.w * to))
                .filter(column -> column.span >= box.h * .50).mapToDouble(Column::top).toArray();
    }

    /** Group by row, keeping unknown extras for explicit user assignment. */
    Map<String, List<Box>> group(List<Box> boxes) {
        Map<String, List<Box>> groups = new LinkedHashMap<>();
        if (boxes.isEmpty()) return groups;
        double faceWidth = median(boxes.stream().mapToDouble(Box::w).toArray());
        double faceHeight = median(boxes.stream().mapToDouble(Box::h).toArray());
        List<Row> rows = new ArrayList<>();
        for (Box box : boxes.stream().sorted(Comparator.comparingDouble(Box::centerY)).toList()) {
            Row nearest = rows.stream().filter(row -> Math.abs(row.y - box.centerY()) <= faceHeight * .53
                    || row.tiles.stream().anyMatch(neighbor -> Math.abs(neighbor.centerY() - box.centerY()) <= faceHeight * .48
                    && Math.abs(neighbor.x - box.x) <= faceWidth * 2.2)).findFirst().orElse(null);
            if (nearest == null) { nearest = new Row(); rows.add(nearest); }
            nearest.add(box);
        }
        rows.forEach(row -> row.runs = runs(row.tiles, faceWidth));
        Row main = rows.stream().max(Comparator.comparingDouble(row -> handScore(row, rows))).orElseThrow();
        List<List<Box>> handRuns = new ArrayList<>(main.runs);
        if (handRuns.size() > 1 && handRuns.get(handRuns.size() - 1).size() == 1) {
            groups.put("win", handRuns.remove(handRuns.size() - 1));
        }
        groups.put("hand", handRuns.stream().flatMap(List::stream).toList());
        List<Box> above = rows.stream().filter(row -> row.y < main.y).flatMap(row -> row.tiles.stream()).toList();
        List<List<Box>> indicators = runs(above, faceWidth * 2);
        if (!indicators.isEmpty()) groups.put("dora", indicators.get(0));
        if (indicators.size() > 1) groups.put("ura", indicators.get(1));
        List<Box> unassigned = new ArrayList<>(indicators.stream().skip(2).flatMap(List::stream).toList());
        int meldIndex = 0;
        for (Row row : rows) {
            if (row.y <= main.y) continue;
            for (List<Box> run : row.runs) {
                if (run.size() < 2 || run.size() > 4 || meldIndex >= 4) unassigned.addAll(run);
                else groups.put("meld" + ++meldIndex, run);
            }
        }
        if (!unassigned.isEmpty()) groups.put("unassigned", unassigned);
        return groups;
    }

    private double handScore(Row candidate, List<Row> rows) {
        int melds = 0, extras = 0;
        for (Row row : rows) {
            if (row.y <= candidate.y) continue;
            for (List<Box> run : row.runs) {
                if ((run.size() == 3 || run.size() == 4) && melds < 4) melds++;
                else extras += run.size();
            }
        }
        // A complete hand has 14 - 3*m concealed/winning tiles even when a meld is a kong.
        // This lets the short concealed row win over twelve tiles in four separate melds.
        double completeness = Math.abs(candidate.tiles.size() - (14 - 3 * melds));
        double longestRun = candidate.runs.stream().mapToInt(List::size).max().orElse(0);
        boolean separateWinner = candidate.runs.size() > 1
                && candidate.runs.get(candidate.runs.size() - 1).size() == 1 && candidate.tiles.size() <= 14;
        return longestRun + candidate.tiles.size() * .22 - Math.abs(candidate.y / height - .50) * 4
                - completeness * 2 - extras * .5 + (separateWinner ? 8 : 0);
    }

    private static List<List<Box>> runs(List<Box> tiles, double faceWidth) {
        List<List<Box>> runs = new ArrayList<>();
        for (Box tile : tiles.stream().sorted(Comparator.comparingInt(Box::x)).toList()) {
            List<Box> run = runs.isEmpty() ? null : runs.get(runs.size() - 1);
            Box previous = run == null ? null : run.get(run.size() - 1);
            if (previous == null || tile.x - (previous.x + previous.w) > faceWidth * .38) {
                run = new ArrayList<>(); runs.add(run);
            }
            run.add(tile);
        }
        return runs;
    }

    private static double median(double[] values) {
        if (values.length == 0) return 0;
        Arrays.sort(values);
        return values[values.length / 2];
    }

    private static double clamp(double value, double min, double max) {
        return Math.max(min, Math.min(max, value));
    }
}
