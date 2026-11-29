package org.ocgr.samples.onboarding;

import com.oc2.capabilities.assistant.handlers.extension.WelcomeHandler;
import java.util.Map;

public final class OnboardingDeskHandler implements WelcomeHandler {
    @Override
    public Map<String, String> welcome(Map<String, String> input, Map<String, String> parameters) {
        return Map.of(
                "desk", parameters.get("desk"),
                "contact", parameters.get("contact"));
    }
}
