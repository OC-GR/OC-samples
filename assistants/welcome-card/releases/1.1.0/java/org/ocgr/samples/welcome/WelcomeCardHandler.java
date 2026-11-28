package org.ocgr.samples.welcome;

import com.oc2.capabilities.assistant.handlers.extension.WelcomeHandler;
import java.util.Map;

public final class WelcomeCardHandler implements WelcomeHandler {
  @Override public Map<String, String> welcome(Map<String, String> input, Map<String, String> parameters) {
    return Map.of("team", parameters.get("team"), "guideEn", "project planning assistant", "guideZh", "项目规划助手");
  }
}
