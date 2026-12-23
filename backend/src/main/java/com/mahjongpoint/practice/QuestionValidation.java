package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.mahjongpoint.practice.QuestionRepository.StoredQuestion;
import java.util.Arrays;

final class QuestionValidation {
    private QuestionValidation() {}

    static void verify(StoredQuestion question, JsonNode result) {
        boolean expectedDouble = question.platform().equals("majsoul");
        if (question.input().path("rules").path("doubleYakuman").asBoolean() != expectedDouble
                || result.path("fu").asInt() != question.fu() || result.path("han").asInt() != question.han()
                || result.path("yakumanCount").asInt() != question.yakuman() || result.path("totalScore").asInt() != question.points()) {
            throw new IllegalStateException("Engine regression mismatch for win " + question.id());
        }
        int winner = question.winner();
        int dealer = (winner - question.input().path("seatWind").asInt() + 5) % 4;
        int[] deltas = new int[4];
        deltas[winner] = result.path("totalIncome").asInt();
        JsonNode payments = result.path("payments");
        if (question.input().path("winType").asText().equals("ron")) {
            if (payments.size() != 1 || payments.get(0).path("count").asInt() != 1) throw new IllegalStateException("Invalid ron payment groups");
            deltas[question.target()] = -payments.get(0).path("withHonba").asInt();
        } else if (winner == dealer) {
            if (payments.size() != 1 || payments.get(0).path("count").asInt() != 3) throw new IllegalStateException("Invalid dealer payment groups");
            for (int seat = 0; seat < 4; seat++) if (seat != winner) deltas[seat] = -payments.get(0).path("withHonba").asInt();
        } else {
            if (payments.size() != 2 || payments.get(0).path("count").asInt() != 1 || payments.get(1).path("count").asInt() != 2) throw new IllegalStateException("Invalid child payment groups");
            deltas[dealer] = -payments.get(0).path("withHonba").asInt();
            for (int seat = 0; seat < 4; seat++) if (seat != dealer && seat != winner) deltas[seat] = -payments.get(1).path("withHonba").asInt();
        }
        int[] expected = new int[4];
        if (!question.expected().isArray() || question.expected().size() != 4) throw new IllegalStateException("Invalid source payment vector");
        for (int seat = 0; seat < 4; seat++) expected[seat] = question.expected().get(seat).asInt();
        int principal = 0;
        int paymentSum = 0;
        int honbaEach = question.honba() * (question.input().path("winType").asText().equals("ron") ? 300 : 100);
        for (JsonNode payment : payments) {
            principal += payment.path("amount").asInt() * payment.path("count").asInt();
            paymentSum += payment.path("withHonba").asInt() * payment.path("count").asInt();
            if (payment.path("withHonba").asInt() - payment.path("amount").asInt() != honbaEach) throw new IllegalStateException("Invalid payment display");
        }
        if (!Arrays.equals(expected, deltas) || principal != question.points()
                || paymentSum + question.sticks() * 1000 != result.path("totalIncome").asInt()
                || result.path("honbaTotal").asInt() != question.honba() * 300 || result.path("riichiPoints").asInt() != question.sticks() * 1000) {
            throw new IllegalStateException("Source payment mismatch for win " + question.id());
        }
    }
}
