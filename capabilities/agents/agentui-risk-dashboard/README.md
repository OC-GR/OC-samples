# AgentUI risk dashboard

This demo Agent returns synthetic risk scores for four regions. One response contains an overview composed from the basic `Card`, `Column`, `Text` and `Divider` components, followed by the installed `finance.risk-heatmap` plugin. Both surfaces are read-only.

In the local test environment, open the Employee Services Test Desk Assistant and send “Please show the APAC regional risk heatmap” in a new Conversation. For Chinese, send “请帮我展示亚太区域风险热力图”. Omit the group to see all four regions.

With Java 21, build with `mvn package` from this directory and run `java -jar target/agentui-risk-dashboard-1.0.0.jar`. Supply `OC_AGENTUI_RISK_DASHBOARD_TOKEN` from local secrets. The default Generic HTTP endpoint is `http://127.0.0.1:18087/v1/invocations`.

For each request, `RiskDashboard.java` selects the applicable rows, calculates the summary and generates A2UI 1.0 `createSurface` and `updateComponents` messages. The `oc2.finance_risk_heatmap@1` block carries these messages in `overview_a2ui` alongside the heatmap data. Orch Chat validates the messages and resolves the installed heatmap plugin.

For local HTTPS, set `OC_AGENTUI_RISK_DASHBOARD_KEYSTORE` to a PKCS#12 file and supply `OC_AGENTUI_RISK_DASHBOARD_KEYSTORE_PASSWORD` from local secrets. The certificate must cover the loopback address and be trusted by the OC backend. In **Business Capabilities → New Capability**, choose **Generic HTTP**, set the base URL to `https://127.0.0.1:18087/` and the Agent reference to `agentui-risk-dashboard`. Supply the local token, select `oc2.finance_risk_heatmap@1` under **Structured responses**, add the routing cue “regional risk heatmap”, then save, test, and apply.

[简体中文](README.zh-CN.md)
