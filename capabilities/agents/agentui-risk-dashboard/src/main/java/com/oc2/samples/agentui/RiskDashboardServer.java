package com.oc2.samples.agentui;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.KeyStore;
import java.security.GeneralSecurityException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.Executors;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;

public final class RiskDashboardServer {
  static final String PROTOCOL = "oc2.generic-agent.v1";
  private static final String AGENT_REF = "agentui-risk-dashboard";
  private static final int MAX_REQUEST_BYTES = 65_536;
  private static final ObjectMapper JSON = new ObjectMapper();

  public static void main(String[] args) throws IOException, GeneralSecurityException {
    String token = System.getenv("OC_AGENTUI_RISK_DASHBOARD_TOKEN");
    if (token == null || token.isBlank()) {
      throw new IllegalStateException("Set OC_AGENTUI_RISK_DASHBOARD_TOKEN before starting the Agent.");
    }
    int port = Integer.parseInt(System.getenv().getOrDefault("OC_AGENTUI_RISK_DASHBOARD_PORT", "18087"));
    byte[] authorization = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
    var server = createServer(new InetSocketAddress("127.0.0.1", port));
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.createContext("/", exchange -> handle(exchange, authorization));
    server.start();
  }

  private static HttpServer createServer(InetSocketAddress address) throws IOException, GeneralSecurityException {
    String keyStorePath = System.getenv("OC_AGENTUI_RISK_DASHBOARD_KEYSTORE");
    if (keyStorePath == null || keyStorePath.isBlank()) return HttpServer.create(address, 0);
    String password = System.getenv("OC_AGENTUI_RISK_DASHBOARD_KEYSTORE_PASSWORD");
    if (password == null || password.isBlank()) {
      throw new IllegalStateException("Set OC_AGENTUI_RISK_DASHBOARD_KEYSTORE_PASSWORD to use HTTPS.");
    }
    var keyStore = KeyStore.getInstance("PKCS12");
    try (var input = Files.newInputStream(Path.of(keyStorePath))) {
      keyStore.load(input, password.toCharArray());
    }
    var managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
    managers.init(keyStore, password.toCharArray());
    var tls = SSLContext.getInstance("TLS");
    tls.init(managers.getKeyManagers(), null, null);
    var server = HttpsServer.create(address, 0);
    server.setHttpsConfigurator(new HttpsConfigurator(tls));
    return server;
  }

  private static void handle(HttpExchange exchange, byte[] authorization) throws IOException {
    try (exchange) {
      String method = exchange.getRequestMethod();
      String path = exchange.getRequestURI().getRawPath();
      if ("GET".equals(method) && "/health".equals(path)) {
        send(exchange, 200, Map.of("status", "UP"));
        return;
      }
      if (!("POST".equals(method) && "/v1/invocations".equals(path))) {
        error(exchange, 404, "not_found");
        return;
      }
      String header = exchange.getRequestHeaders().getFirst("Authorization");
      if (header == null || !MessageDigest.isEqual(authorization, header.getBytes(StandardCharsets.UTF_8))) {
        error(exchange, 401, "unauthenticated");
        return;
      }
      byte[] request = exchange.getRequestBody().readNBytes(MAX_REQUEST_BYTES + 1);
      if (request.length > MAX_REQUEST_BYTES) {
        error(exchange, 413, "request_too_large");
        return;
      }
      JsonNode invocation;
      try {
        invocation = JSON.readTree(request);
      } catch (com.fasterxml.jackson.core.JsonProcessingException malformed) {
        error(exchange, 400, "invalid_invocation");
        return;
      }
      if (invocation == null || !PROTOCOL.equals(invocation.path("protocol_version").textValue())
          || !AGENT_REF.equals(invocation.path("agent_ref").textValue()) || !invocation.path("message").isTextual()) {
        error(exchange, 400, "invalid_invocation");
        return;
      }
      send(exchange, 200, RiskDashboard.response(invocation.path("message").textValue()));
    }
  }

  private static void error(HttpExchange exchange, int status, String reason) throws IOException {
    send(exchange, status, Map.of("error", reason));
  }

  private static void send(HttpExchange exchange, int status, Map<String, ?> value) throws IOException {
    byte[] body = JSON.writeValueAsBytes(value);
    exchange.getResponseHeaders().set("Content-Type", "application/json");
    exchange.getResponseHeaders().set("Cache-Control", "no-store");
    exchange.sendResponseHeaders(status, body.length);
    exchange.getResponseBody().write(body);
  }
}
