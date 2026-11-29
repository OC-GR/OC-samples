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

## Onboarding Desk

`onboarding-desk` is a bilingual Java welcome Handler with two Assistant parameters, `desk` and `contact`. It displays a first-day checklist when Chat opens.

```sh
python3 assistants/build.py onboarding-desk 1.0.0 --format jar --api "$OC_EXTENSION_API" --out "$OC_OUTPUT"
jarsigner -keystore "$OC_SIGNING_KEYSTORE" "$OC_OUTPUT/onboarding-desk-1.0.0.jar" "$OC_SIGNER_ALIAS"
```

Use a publisher certificate trusted for the target Tenant. In **Handlers → Register Handler**, select the signed JAR and confirm the preview. In **Assistant → Lifecycle → chat.opened**, add **Onboarding Desk 1.0.0**, set the two parameters, then Save Draft and Apply. Open a fresh Chat view to see the welcome card.
