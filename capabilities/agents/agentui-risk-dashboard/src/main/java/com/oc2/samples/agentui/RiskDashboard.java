package com.oc2.samples.agentui;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

final class RiskDashboard {
  private static final String BASIC_CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
  private static final String OVERVIEW = "overview";
  private static final Pattern CHINESE = Pattern.compile("\\p{IsHan}");
  private static final Pattern REGION_GROUP =
      Pattern.compile("亚太|欧洲|美洲|\\b(?:APAC|EMEA|AMER)\\b", Pattern.CASE_INSENSITIVE);
  private static final Map<String, String> GROUPS = Map.of("亚太", "APAC", "欧洲", "EMEA", "美洲", "AMER");
  private static final List<RiskRow> SAMPLE_ROWS = List.of(
      new RiskRow("Singapore", "APAC", 32, 78, 24, 43),
      new RiskRow("Hong Kong", "APAC", 41, 65, 37, 52),
      new RiskRow("London", "EMEA", 25, 46, 38, 34),
      new RiskRow("New York", "AMER", 37, 55, 40, 47));

  record RiskRow(String region, String group, int credit, int market, int liquidity, int ops) {}

  static Map<String, Object> response(String message) {
    boolean chinese = CHINESE.matcher(message).find();
    List<RiskRow> rows = selectRows(message);
    RiskRow highestMarket = rows.stream().max(Comparator.comparingInt(RiskRow::market)).orElseThrow();
    RiskRow highestOps = rows.stream().max(Comparator.comparingInt(RiskRow::ops)).orElseThrow();
    String summary = chinese
        ? "市场风险最高的是 %s（%d 分），运营风险最高的是 %s（%d 分）。"
            .formatted(highestMarket.region(), highestMarket.market(), highestOps.region(), highestOps.ops())
        : "%s has the highest market risk (%d). %s has the highest operational risk (%d)."
            .formatted(highestMarket.region(), highestMarket.market(), highestOps.region(), highestOps.ops());
    String caption = chinese
        ? "演示数据。分数范围为 0 至 100，分数越高表示风险越高。"
        : "Synthetic data. Scores range from 0 to 100, with higher scores indicating higher risk.";
    String title = chinese ? "区域运营风险热力图" : "Regional operations risk heatmap";
    if (rows.size() < SAMPLE_ROWS.size()) title += " · " + rows.getFirst().group();
    Map<String, Object> display = Map.of(
        "title", title, "asOf", chinese ? "虚构样例快照" : "Synthetic snapshot",
        "showLegend", true, "rows", rows, "overview_a2ui", overview(summary, caption));
    return Map.of("protocol_version", RiskDashboardServer.PROTOCOL, "events", List.of(
        Map.of("sequence", 1, "kind", "block", "schema_id", "oc2.finance_risk_heatmap",
            "schema_version", 1, "data", display),
        Map.of("sequence", 2, "kind", "completed", "block_type", "TEXT", "content",
            chinese ? "找到 %d 个区域的模拟风险数据。".formatted(rows.size())
                : "Showing synthetic risk data for %d region(s).".formatted(rows.size()))));
  }

  private static List<RiskRow> selectRows(String message) {
    var group = REGION_GROUP.matcher(message);
    if (!group.find()) return SAMPLE_ROWS;
    String value = group.group();
    String code = GROUPS.getOrDefault(value, value.toUpperCase(java.util.Locale.ROOT));
    return SAMPLE_ROWS.stream().filter(row -> row.group().equals(code)).toList();
  }

  private static List<Map<String, Object>> overview(String summary, String caption) {
    var components = List.of(
        Map.of("id", "root", "component", "Card", "child", "content"),
        Map.of("id", "content", "component", "Column", "children", List.of("summary", "divider", "caption")),
        Map.of("id", "summary", "component", "Text", "text", summary),
        Map.of("id", "divider", "component", "Divider"),
        Map.of("id", "caption", "component", "Text", "text", caption, "variant", "caption"));
    return List.of(
        Map.of("version", "1.0", "createSurface", Map.of("surfaceId", OVERVIEW, "catalogId", BASIC_CATALOG)),
        Map.of("version", "1.0", "updateComponents", Map.of("surfaceId", OVERVIEW, "components", components)));
  }
}
