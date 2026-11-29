# AgentUI 运营风险看板

这个示例 Agent 返回四个区域的模拟风险分数。同一条回复先用基础 `Card`、`Column`、`Text` 和 `Divider` 组合出概览，再显示已安装的 `finance.risk-heatmap` 插件。两个界面均为只读。

在本地测试环境打开「员工服务测试台」，新建 Conversation 后发送「请帮我展示亚太区域风险热力图」。英文可以发送 “Please show the APAC regional risk heatmap”。省略分组即可查看全部四个区域。

使用 Java 21，在本目录执行 `mvn package`，再运行 `java -jar target/agentui-risk-dashboard-1.0.0.jar`。从本地凭据提供 `OC_AGENTUI_RISK_DASHBOARD_TOKEN`。默认 Generic HTTP 接口为 `http://127.0.0.1:18087/v1/invocations`。

每次请求到达后，`RiskDashboard.java` 筛选区域数据、计算摘要，并生成 A2UI 1.0 `createSurface` 和 `updateComponents` 消息。`oc2.finance_risk_heatmap@1` 结构化块在 `overview_a2ui` 中携带这些消息，同时返回热力图数据。Orch Chat 校验消息，并解析已安装的热力图插件。

本地 HTTPS 使用 `OC_AGENTUI_RISK_DASHBOARD_KEYSTORE` 指定 PKCS#12 文件，并从本地凭据提供 `OC_AGENTUI_RISK_DASHBOARD_KEYSTORE_PASSWORD`。证书需覆盖回环地址并受 OC 后端信任。在 **Business Capabilities → New Capability** 选择 **Generic HTTP**，服务地址填 `https://127.0.0.1:18087/`，Agent 引用填 `agentui-risk-dashboard`。填入本地 token，在**结构化响应**勾选 `oc2.finance_risk_heatmap@1`，添加「区域风险热力图」作为路由示例，然后保存、测试并应用。

[English](README.md)
