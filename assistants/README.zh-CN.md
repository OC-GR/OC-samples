# Assistant 扩展包样例

[English version](README.md)

`welcome-card` 提供两个版本的 Java `chat.opened` Handler，读取 Assistant 级团队参数，并为两种语言返回内容。两个 Assistant 可以分别选择同一包的不同版本。`getting-started` 用模板和文案输出卡片。

在 OC 仓库使用 Java 21 打包 `capabilities.assistant` 模块。将生成的 `oc2-capabilities-assistant-0.0.1-SNAPSHOT-extension-api.jar` 传给 Java 构建。将扩展包构建到 OC 运维配置的暂存目录。

```sh
python3 assistants/build.py welcome-card 1.0.0 --api "$OC_EXTENSION_API" --out "$OC_STAGING"
python3 assistants/build.py welcome-card 1.1.0 --api "$OC_EXTENSION_API" --out "$OC_STAGING"
python3 assistants/build.py getting-started 1.0.0 --out "$OC_STAGING"
```

构建命令打印 ZIP 的 SHA-256。Platform 运维人员按摘要安装，在 Management 登记、发布，并向测试 Tenant 授予确切登记版本。在 Assistant 的 Lifecycle 页将其绑定到 `chat.opened`，然后 Save 和 Apply。Java 样例可以用 `{"team":"设计团队"}` 覆盖绑定参数。

## Onboarding Desk

`onboarding-desk` 是一个双语 Java 欢迎 Handler，提供 `desk` 和 `contact` 两个 Assistant 参数。打开 Chat 时，它会展示入职第一天的事项清单。

```sh
python3 assistants/build.py onboarding-desk 1.0.0 --format jar --api "$OC_EXTENSION_API" --out "$OC_OUTPUT"
jarsigner -keystore "$OC_SIGNING_KEYSTORE" "$OC_OUTPUT/onboarding-desk-1.0.0.jar" "$OC_SIGNER_ALIAS"
```

使用目标 Tenant 信任的发布者证书。在 **Handlers → 登记 Handler** 选择签名 JAR 并确认预览。在 **Assistant → Lifecycle → chat.opened** 添加 **Onboarding Desk 1.0.0**，填写两个参数，执行 Save Draft 和 Apply，随后打开一个新的 Chat 视图验证欢迎卡。
