package cn.richang.ledger;

import java.util.*;

final class MonthTotals {
    long income;
    long expense;
    private final Map<String, Long> groups = new TreeMap<>();

    void add(String kind, String category, long cents) {
        if ("in".equals(kind)) {
            income += cents;
            return;
        }
        expense += cents;
        String group = Books.group(category);
        groups.put(group, groups.getOrDefault(group, 0L) + cents);
    }

    List<Map.Entry<String,Long>> topCategories() {
        List<Map.Entry<String,Long>> sorted = new ArrayList<>(groups.entrySet());
        sorted.sort((a,b) -> Long.compare(b.getValue(), a.getValue()));
        return sorted.subList(0, Math.min(3, sorted.size()));
    }
}