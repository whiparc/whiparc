// checkd: the Arena case check engine.
//
//   checkd serve [address]   gRPC server, default 0.0.0.0:50051
//   checkd eval --stdin      grade one JSON request from stdin, for local play
//   checkd health [address]  exit 0 when a running server answers, for Docker
#include <chrono>
#include <iostream>
#include <memory>
#include <sstream>
#include <string>

#include <grpcpp/grpcpp.h>
#include <grpcpp/health_check_service_interface.h>

#include "checks.grpc.pb.h"
#include "engine.hpp"
#include "health.grpc.pb.h"

namespace {

namespace pb = whiparc::checks::v1;
using nlohmann::json;

constexpr int kMaxMessageBytes = 1 << 20;
constexpr int kMaxJsonDepth = 32;

// Parses a document, refusing one nested deep enough to threaten the stack.
json Parse(const std::string& text, const char* what, json fallback) {
  if (text.empty()) return fallback;
  int depth = 0;
  bool quoted = false, escaped = false;
  for (const char c : text) {
    if (escaped) {
      escaped = false;
    } else if (quoted) {
      if (c == '\\') escaped = true;
      if (c == '"') quoted = false;
    } else if (c == '"') {
      quoted = true;
    } else if (c == '{' || c == '[') {
      if (++depth > kMaxJsonDepth) throw checkd::BadRequest(std::string(what) + " is nested too deeply");
    } else if (c == '}' || c == ']') {
      --depth;
    }
  }
  json parsed = json::parse(text, nullptr, false);
  if (parsed.is_discarded()) throw checkd::BadRequest(std::string(what) + " is not valid JSON");
  return parsed;
}

class CheckEngineService final : public pb::CheckEngine::Service {
  grpc::Status Evaluate(grpc::ServerContext*, const pb::EvaluateRequest* in, pb::EvaluateResponse* out) override {
    const auto started = std::chrono::steady_clock::now();
    try {
      checkd::Request request;
      switch (in->mode()) {
        case pb::MODE_LOAD: request.mode = checkd::Mode::kLoad; break;
        case pb::MODE_VALIDATE: request.mode = checkd::Mode::kValidate; break;
        case pb::MODE_RUN: request.mode = checkd::Mode::kRun; break;
        default: throw checkd::BadRequest("mode is required");
      }
      request.checks = Parse(in->checks_json(), "checks_json", json::array());
      request.graph = Parse(in->graph_json(), "graph_json", json::object());
      request.resources = Parse(in->resources_json(), "resources_json", json::array());
      request.probes = Parse(in->probes_json(), "probes_json", json::object());

      const checkd::Response response = checkd::Evaluate(request);
      out->set_engine(checkd::kEngineVersion);
      for (const auto& r : response.results) {
        pb::CheckResult* result = out->add_results();
        result->set_id(r.id);
        result->set_kind(r.kind);
        result->set_pass(r.pass);
        result->set_evaluated(r.evaluated);
        result->set_detail(r.detail);
      }
      out->set_passed(response.passed);
      out->set_total(response.total);
      const auto elapsed = std::chrono::steady_clock::now() - started;
      out->set_ms(static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(elapsed).count()));
      return grpc::Status::OK;
    } catch (const checkd::BadRequest& e) {
      return {grpc::StatusCode::INVALID_ARGUMENT, e.what()};
    } catch (const std::exception& e) {
      std::cerr << "[checkd] evaluate " << in->case_slug() << ": " << e.what() << std::endl;
      return {grpc::StatusCode::INVALID_ARGUMENT, "the request could not be graded"};
    }
  }
};

int Serve(const std::string& address) {
  grpc::EnableDefaultHealthCheckService(true);
  CheckEngineService service;
  grpc::ServerBuilder builder;
  builder.AddListeningPort(address, grpc::InsecureServerCredentials());
  builder.SetMaxReceiveMessageSize(kMaxMessageBytes);
  builder.RegisterService(&service);
  std::unique_ptr<grpc::Server> server = builder.BuildAndStart();
  if (!server) {
    std::cerr << "[checkd] could not listen on " << address << std::endl;
    return 1;
  }
  std::cout << "[checkd] " << checkd::kEngineVersion << " listening on " << address << std::endl;
  server->Wait();
  return 0;
}

int Health(const std::string& address) {
  auto channel = grpc::CreateChannel(address, grpc::InsecureChannelCredentials());
  auto stub = grpc::health::v1::Health::NewStub(channel);
  grpc::ClientContext context;
  context.set_deadline(std::chrono::system_clock::now() + std::chrono::seconds(2));
  grpc::health::v1::HealthCheckRequest request;
  grpc::health::v1::HealthCheckResponse response;
  const grpc::Status status = stub->Check(&context, request, &response);
  return status.ok() && response.status() == grpc::health::v1::HealthCheckResponse::SERVING ? 0 : 1;
}

int EvalStdin() {
  std::string text;
  char buffer[4096];
  while (std::cin.read(buffer, sizeof buffer) || std::cin.gcount() > 0) {
    text.append(buffer, static_cast<std::size_t>(std::cin.gcount()));
    if (text.size() > kMaxMessageBytes) {
      std::cerr << "request is too large" << std::endl;
      return 2;
    }
  }
  try {
    const json document = Parse(text, "request", json::object());
    std::cout << checkd::ResponseToJson(checkd::Evaluate(checkd::RequestFromJson(document))).dump() << std::endl;
    return 0;
  } catch (const std::exception& e) {
    std::cerr << e.what() << std::endl;
    return 2;
  }
}

}  // namespace

int main(int argc, char** argv) {
  const std::string command = argc > 1 ? argv[1] : "serve";
  if (command == "serve") return Serve(argc > 2 ? argv[2] : "0.0.0.0:50051");
  if (command == "health") return Health(argc > 2 ? argv[2] : "127.0.0.1:50051");
  if (command == "eval" && argc == 3 && std::string(argv[2]) == "--stdin") return EvalStdin();
  std::cerr << "usage: checkd serve [address] | checkd eval --stdin | checkd health [address]" << std::endl;
  return 2;
}
