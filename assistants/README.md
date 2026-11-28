# Assistant extension examples

[简体中文版](README.zh-CN.md)

`welcome-card` has two releases of a Java `chat.opened` Handler. It uses an Assistant-level team parameter and returns content for both locales. Two Assistants can select different releases of this one package. `getting-started` produces a card from templates and messages.

From OC, package the `capabilities.assistant` reactor module with Java 21. Pass the generated `oc2-capabilities-assistant-0.0.1-SNAPSHOT-extension-api.jar` to the Java builds. Build and stage the packages in the directory configured by the OC operator.

```sh
python3 assistants/build.py welcome-card 1.0.0 --api "$OC_EXTENSION_API" --out "$OC_STAGING"
python3 assistants/build.py welcome-card 1.1.0 --api "$OC_EXTENSION_API" --out "$OC_STAGING"
python3 assistants/build.py getting-started 1.0.0 --out "$OC_STAGING"
```

The builder prints the SHA-256 of the ZIP. The platform operator installs that digest, registers and releases its execution in Management, and grants the exact registration to the test Tenant. Bind it to `chat.opened` on the Assistant's Lifecycle tab, then Save and Apply. The Java example's optional binding override is `{"team":"Design Studio"}`.
